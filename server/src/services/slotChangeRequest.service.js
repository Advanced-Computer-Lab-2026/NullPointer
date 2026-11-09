import SlotChangeRequest from '../models/SlotChangeRequest.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Offering from '../models/Offering.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { ADVISING_SCHEDULE_STATUS, SLOT_CHANGE_STATUS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';

// REQ-040 to 042, the student side of slot-change requests. The staff side (REQ-043 to 048: list, search, decide) is
// a separate area and is not in this file.
//   040: request a change to one assigned slot of a Ready for Student Review schedule, before the advising deadline,
//        with an optional preference note. The student cannot change the slot directly.
//   041: view my requests, their statuses and the Advisor or Coordinator response (with any replacement slot).
//   042: withdraw my pending request. Only a pending request can be withdrawn.

const NOT_READY = 'Slot changes can be requested only while your schedule is ready for your review';

// Formats a term as "Season YYYY/YYYY" for messages (the same order as the advising schedule messages).
const termLabel = (term) => `${term.season} ${term.academicYear}`;

// True once the deadline has passed (approved rule: actions are blocked strictly after the deadline).
export const isPastDeadline = (deadline, now = new Date()) =>
  !deadline || now.getTime() > new Date(deadline).getTime();

// REQ-040: a schedule with a pending slot-change request cannot be processed until the request is decided or
// withdrawn. Used by processSchedule() in advisingSchedule.service.js as { code, message } issues.
export async function pendingSlotChangeBlockers(scheduleId) {
  const pending = await SlotChangeRequest.exists({
    advisingSchedule: scheduleId,
    status: SLOT_CHANGE_STATUS.PENDING,
  });
  return pending
    ? [
        {
          code: 'pendingSlotChange',
          message: 'A slot-change request is still pending. Decide it or ask the student to withdraw it',
        },
      ]
    : [];
}

// Finds the advising student's profile (id, user, advisor), or throws 404.
async function findStudentForUser(userId) {
  const student = await Student.findOne({ user: userId }).select('_id user advisor').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
}

// The student's current advising schedule: the one ready for review if there is one, otherwise the newest.
async function currentScheduleOf(studentId) {
  const schedules = await AdvisingSchedule.find({ student: studentId })
    .select('term status entries')
    .sort({ createdAt: -1 })
    .lean();
  return (
    schedules.find((s) => s.status === ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW) ??
    schedules[0] ??
    null
  );
}

// Loads the offerings that contain the given slots, keyed by id.
async function offeringsById(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (unique.length === 0) return new Map();
  const offerings = await Offering.find({ _id: { $in: unique } })
    .select('slots')
    .lean();
  return new Map(offerings.map((o) => [String(o._id), o]));
}

// Day, time and room of one slot of an offering, or null when it no longer exists.
function slotDetails(offering, slotId) {
  const slot = offering?.slots?.find((s) => String(s._id) === String(slotId));
  if (!slot) return null;
  return {
    slotId: slot._id,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
  };
}

// Why a request cannot be made now, or '' when it can.
function blockedReason(schedule, term, now = new Date()) {
  if (!schedule) return 'You do not have an advising schedule yet';
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW) return NOT_READY;
  if (isPastDeadline(term?.advisingDeadline, now)) {
    return `The advising deadline for ${termLabel(term)} has passed`;
  }
  return '';
}

// REQ-040: what the request form needs: the schedule, whether a request can be made now (and why not), and every
// assigned slot with its day, time and room, marked when it already has a pending request.
export async function getSlotChangeOptions(userId) {
  const student = await findStudentForUser(userId);
  const schedule = await currentScheduleOf(student._id);
  if (!schedule) {
    return {
      schedule: null,
      term: null,
      canRequest: false,
      reason: blockedReason(null),
      slots: [],
    };
  }
  const term = await Term.findById(schedule.term)
    .select('academicYear season advisingDeadline')
    .lean();
  const [byId, pending] = await Promise.all([
    offeringsById(schedule.entries.map((e) => e.offering)),
    SlotChangeRequest.find({ advisingSchedule: schedule._id, status: SLOT_CHANGE_STATUS.PENDING })
      .select('currentSlotId')
      .lean(),
  ]);
  const pendingSlots = new Set(pending.map((r) => String(r.currentSlotId)));
  const reason = blockedReason(schedule, term);
  return {
    schedule: { _id: schedule._id, status: schedule.status },
    term: term
      ? {
          _id: term._id,
          academicYear: term.academicYear,
          season: term.season,
          advisingDeadline: term.advisingDeadline,
        }
      : null,
    canRequest: reason === '',
    reason,
    slots: schedule.entries.map((entry) => ({
      offering: entry.offering,
      courseCode: entry.courseCode,
      slotType: entry.slotType,
      week: entry.week ?? null,
      ...slotDetails(byId.get(String(entry.offering)), entry.slotId),
      slotId: entry.slotId,
      hasPendingRequest: pendingSlots.has(String(entry.slotId)),
    })),
  };
}

// Sends an advisor notification (REQ-119) after a change is saved; skipped when the student has no advisor.
async function notifyAdvisor(student, eventKey, actorId, request) {
  if (!student.advisor) return;
  const user = await User.findById(student.user).select('fullName').lean();
  await notifyEvent(eventKey, {
    users: [student.advisor],
    actor: actorId,
    requestId: request._id,
    studentName: user?.fullName,
    courseCode: request.courseCode,
  });
}

// REQ-040: creates a pending request for one slot of the student's Ready for Student Review schedule. The slot is
// identified by its offering and slot id and must be in the schedule; the course and component type are copied from
// that entry. The deadline is read again immediately before saving.
export async function createSlotChangeRequest(user, { offeringId, slotId, preferenceNote = '' }) {
  const student = await findStudentForUser(user._id);
  const schedule = await currentScheduleOf(student._id);
  const term = schedule
    ? await Term.findById(schedule.term).select('academicYear season advisingDeadline').lean()
    : null;
  const reason = blockedReason(schedule, term);
  if (reason) {
    if (!schedule) throw ApiError.notFound(reason);
    throw schedule.status !== ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW
      ? ApiError.conflict(reason)
      : ApiError.forbidden(reason);
  }

  const entry = schedule.entries.find(
    (e) => String(e.offering) === String(offeringId) && String(e.slotId) === String(slotId),
  );
  if (!entry) {
    throw ApiError.badRequest('Choose a slot from your schedule', [
      { path: 'slotId', message: 'This slot is not in your schedule' },
    ]);
  }
  const alreadyPending = await SlotChangeRequest.exists({
    advisingSchedule: schedule._id,
    currentSlotId: entry.slotId,
    status: SLOT_CHANGE_STATUS.PENDING,
  });
  if (alreadyPending) throw ApiError.conflict('You already have a pending request for this slot');

  // Read the stored deadline again right before saving (it may have been changed meanwhile).
  const freshTerm = await Term.findById(schedule.term)
    .select('academicYear season advisingDeadline')
    .lean();
  if (isPastDeadline(freshTerm?.advisingDeadline)) {
    throw ApiError.forbidden(
      `The advising deadline for ${termLabel(freshTerm ?? term)} has passed`,
    );
  }

  // Read the schedule status again right before saving: it may have been processed or reopened meanwhile.
  const stillReady = await AdvisingSchedule.exists({
    _id: schedule._id,
    status: ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
  });
  if (!stillReady) throw ApiError.conflict(NOT_READY);

  let request;
  try {
    request = await SlotChangeRequest.create({
      student: student._id,
      advisingSchedule: schedule._id,
      term: schedule.term,
      offering: entry.offering,
      courseCode: entry.courseCode,
      slotType: entry.slotType,
      currentSlotId: entry.slotId,
      preferenceNote,
      status: SLOT_CHANGE_STATUS.PENDING,
      history: [{ status: SLOT_CHANGE_STATUS.PENDING, by: user._id, at: new Date(), note: '' }],
    });
  } catch (error) {
    // Another submission for the same slot won the race (unique pending index).
    if (error?.code === 11000)
      throw ApiError.conflict('You already have a pending request for this slot');
    throw error;
  }

  await recomputeWorkflowState(student._id);
  await notifyAdvisor(student, 'slotChange.submitted', user._id, request);
  return {
    _id: request._id,
    status: request.status,
    courseCode: request.courseCode,
    slotType: request.slotType,
  };
}

// REQ-041: the student's requests, newest first, with the current slot, the status, the Advisor or Coordinator
// response (note, who and when) and the approved replacement slot, if any.
export async function listMySlotChangeRequests(user, { page, limit }) {
  const student = await findStudentForUser(user._id);
  const { items, meta } = await paginate(
    SlotChangeRequest,
    { student: student._id },
    { page, limit, sort: { createdAt: -1 } },
  );

  const [byId, deciders] = await Promise.all([
    offeringsById(items.map((r) => r.offering)),
    User.find({ _id: { $in: items.map((r) => r.decidedBy).filter(Boolean) } })
      .select('fullName role')
      .lean(),
  ]);
  const deciderById = new Map(deciders.map((u) => [String(u._id), u]));

  return {
    items: items.map((request) => {
      const offering = byId.get(String(request.offering));
      const decider = request.decidedBy ? deciderById.get(String(request.decidedBy)) : null;
      return {
        _id: request._id,
        courseCode: request.courseCode,
        slotType: request.slotType,
        currentSlot: slotDetails(offering, request.currentSlotId),
        preferenceNote: request.preferenceNote,
        status: request.status,
        createdAt: request.createdAt,
        response: {
          note: request.responseNote,
          decidedAt: request.decidedAt,
          decidedBy: decider ? { fullName: decider.fullName, role: decider.role } : null,
          replacementSlot: request.replacementSlotId
            ? slotDetails(offering, request.replacementSlotId)
            : null,
        },
      };
    }),
    meta,
  };
}

// REQ-042: withdraws the student's own pending request. "Only a Pending request may be withdrawn." The update is
// conditional on the request still being pending, so a decision made at the same moment either wins or loses cleanly.
// Another student's request answers 404.
export async function withdrawSlotChangeRequest(user, requestId) {
  const student = await findStudentForUser(user._id);
  const request = await SlotChangeRequest.findById(requestId)
    .select('student status courseCode')
    .lean();
  if (!request || String(request.student) !== String(student._id)) {
    throw ApiError.notFound('Slot-change request not found');
  }
  if (request.status !== SLOT_CHANGE_STATUS.PENDING) {
    throw ApiError.conflict(`This request is ${request.status} and cannot be withdrawn`);
  }

  const result = await SlotChangeRequest.updateOne(
    { _id: request._id, status: SLOT_CHANGE_STATUS.PENDING },
    {
      $set: { status: SLOT_CHANGE_STATUS.WITHDRAWN },
      $push: {
        history: { status: SLOT_CHANGE_STATUS.WITHDRAWN, by: user._id, at: new Date(), note: '' },
      },
    },
  );
  if (result.modifiedCount !== 1) {
    throw ApiError.conflict('This request is no longer pending and cannot be withdrawn');
  }

  await recomputeWorkflowState(student._id);
  await notifyAdvisor(student, 'slotChange.withdrawn', user._id, request);
  return { _id: request._id, status: SLOT_CHANGE_STATUS.WITHDRAWN };
}
