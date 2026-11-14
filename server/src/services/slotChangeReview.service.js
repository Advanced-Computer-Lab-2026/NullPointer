import SlotChangeRequest from '../models/SlotChangeRequest.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import Offering from '../models/Offering.js';
import { ADVISING_SCHEDULE_STATUS, ROLES, SLOT_CHANGE_STATUS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';

// Escapes user-entered text before it is used as a case-insensitive MongoDB substring search.
function searchPattern(value) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

// Turns optional submitted calendar dates into an inclusive UTC timestamp range.
function submittedDateRange(submittedFrom, submittedTo) {
  const range = {};
  if (submittedFrom) range.$gte = new Date(submittedFrom);
  if (submittedTo) {
    const end = new Date(submittedTo);
    end.setUTCDate(end.getUTCDate() + 1);
    range.$lt = end;
  }
  return range;
}

// Lists the course codes that have requests inside the staff viewer's authorized scope.
export async function listSlotChangeReviewCourses(viewer) {
  const filter = {};
  if (viewer.role === ROLES.ADVISOR) {
    const assigned = await Student.find({ advisor: viewer._id }).select('_id').lean();
    filter.student = { $in: assigned.map((student) => student._id) };
  }
  const courses = await SlotChangeRequest.distinct('courseCode', filter);
  return courses.sort((left, right) => left.localeCompare(right));
}

// Reads each offering once and indexes it by id for the list response.
async function offeringsById(ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return new Map();
  const offerings = await Offering.find({ _id: { $in: uniqueIds } }).select('slots').lean();
  return new Map(offerings.map((offering) => [String(offering._id), offering]));
}

// Returns the persisted timetable details for one slot, or null when the historical slot no longer exists.
function slotDetails(offering, slotId) {
  const slot = offering?.slots?.find((item) => String(item._id) === String(slotId));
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

// Returns the capacity facts used when staff compare the requested slot with another option.
function slotComparisonDetails(slot, week = null) {
  if (!slot) return null;
  const remainingSeats = slot.maxCapacity - slot.assignedCount;
  return {
    slotId: slot._id,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    week,
    maxCapacity: slot.maxCapacity,
    assignedCount: slot.assignedCount,
    remainingSeats,
    hasAvailableSeat: remainingSeats > 0,
  };
}

// Determines whether two selected timetable sessions overlap in a week when both are held.
function sessionsClash(first, second) {
  const sameWeek = !first.week || !second.week || first.week === second.week;
  return (
    sameWeek &&
    first.day === second.day &&
    first.startTime < second.endTime &&
    second.startTime < first.endTime
  );
}

// Resolves the student's other persisted advising-schedule entries into timetable sessions.
function scheduledSessions(entries, offeringsById, excludedSlotId) {
  return entries.flatMap((entry) => {
    if (String(entry.slotId) === String(excludedSlotId)) return [];
    const slot = offeringsById.get(String(entry.offering))?.slots?.find(
      (item) => String(item._id) === String(entry.slotId),
    );
    if (!slot) return [];
    return [
      {
        courseCode: entry.courseCode,
        slotType: entry.slotType,
        week: entry.week ?? null,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
      },
    ];
  });
}

// Adds the timetable-clash facts that let staff judge whether a candidate slot can replace the current slot.
function compareSlot(candidate, scheduled) {
  if (!candidate) return null;
  const clashesWith = scheduled.filter((session) => sessionsClash(candidate, session));
  return { ...candidate, hasTimetableClash: clashesWith.length > 0, clashesWith };
}

// Builds the atomic filter used to claim one remaining seat in an embedded offering slot.
function availableSeatFilter(offeringId, slotId) {
  return {
    _id: offeringId,
    $expr: {
      $anyElementTrue: [
        {
          $map: {
            input: '$slots',
            as: 'slot',
            in: {
              $and: [
                { $eq: ['$$slot._id', slotId] },
                { $lt: ['$$slot.assignedCount', '$$slot.maxCapacity'] },
              ],
            },
          },
        },
      ],
    },
  };
}

// Verifies that an Advisor may decide the request owner, while Coordinators retain global visibility.
function canDecideForStudent(viewer, student) {
  return viewer.role === ROLES.COORDINATOR || String(student.advisor) === String(viewer._id);
}

// REQ-048: approves or rejects a pending staff-visible slot-change request without leaving partial seat changes.
export async function decideSlotChangeRequest(viewer, id, { decision, replacementSlotId, responseNote = '' }) {
  const decidedAt = new Date();
  const approving = decision === SLOT_CHANGE_STATUS.APPROVED;
  // Performs the request, schedule, and capacity mutations as one retriable transaction.
  const { request, student } = await runInTransaction(async (session) => {
    const current = await SlotChangeRequest.findOne({ _id: id }, null, { session }).lean();
    if (!current) throw ApiError.notFound('Slot-change request not found');
    if (current.status !== SLOT_CHANGE_STATUS.PENDING) {
      throw ApiError.conflict(`This request is already ${current.status} and cannot be decided`);
    }

    const student = await Student.findById(current.student)
      .select('_id user advisor')
      .session(session)
      .lean();
    if (!student || !canDecideForStudent(viewer, student)) {
      throw ApiError.notFound('Slot-change request not found');
    }

    if (approving) {
      const schedule = await AdvisingSchedule.findOne(
        {
          _id: current.advisingSchedule,
          student: current.student,
          status: ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
        },
        null,
        { session },
      ).lean();
      if (!schedule) {
        throw ApiError.conflict('The advising schedule is no longer ready for student review');
      }
      const currentEntry = schedule.entries.find(
        (entry) =>
          String(entry.offering) === String(current.offering) &&
          String(entry.slotId) === String(current.currentSlotId) &&
          entry.slotType === current.slotType,
      );
      if (!currentEntry) {
        throw ApiError.conflict('The requested slot is no longer assigned in this advising schedule');
      }

      const offeringIds = [...new Set(schedule.entries.map((entry) => String(entry.offering)))];
      const offerings = await Offering.find({ _id: { $in: offeringIds } })
        .select('slots')
        .session(session)
        .lean();
      const byOfferingId = new Map(offerings.map((offering) => [String(offering._id), offering]));
      const offering = byOfferingId.get(String(current.offering));
      const replacementSlot = offering?.slots?.find(
        (slot) => String(slot._id) === String(replacementSlotId),
      );
      if (
        !replacementSlot ||
        replacementSlot.type !== current.slotType ||
        String(replacementSlot._id) === String(current.currentSlotId)
      ) {
        throw ApiError.badRequest('Choose another slot of the requested component', [
          { path: 'replacementSlotId', message: 'Choose another slot of the requested component' },
        ]);
      }

      const scheduled = scheduledSessions(schedule.entries, byOfferingId, current.currentSlotId);
      if (scheduled.some((session) => sessionsClash({ ...replacementSlot, week: currentEntry.week ?? null }, session))) {
        throw ApiError.conflict('The replacement slot clashes with the student timetable');
      }

      const claimed = await Offering.updateOne(
        availableSeatFilter(current.offering, replacementSlot._id),
        { $inc: { 'slots.$[seat].assignedCount': 1 } },
        { session, arrayFilters: [{ 'seat._id': replacementSlot._id }] },
      );
      if (claimed.modifiedCount !== 1) {
        throw ApiError.conflict('The replacement slot is no longer available');
      }
      const released = await Offering.updateOne(
        {
          _id: current.offering,
          slots: { $elemMatch: { _id: current.currentSlotId, assignedCount: { $gt: 0 } } },
        },
        { $inc: { 'slots.$.assignedCount': -1 } },
        { session },
      );
      if (released.modifiedCount !== 1) {
        throw ApiError.conflict('The current slot changed while this request was being decided');
      }
      const updatedSchedule = await AdvisingSchedule.updateOne(
        {
          _id: schedule._id,
          status: ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
          entries: {
            $elemMatch: {
              offering: current.offering,
              slotId: current.currentSlotId,
              slotType: current.slotType,
            },
          },
        },
        { $set: { 'entries.$[entry].slotId': replacementSlot._id, updatedBy: viewer._id } },
        {
          session,
          arrayFilters: [
            {
              'entry.offering': current.offering,
              'entry.slotId': current.currentSlotId,
              'entry.slotType': current.slotType,
            },
          ],
        },
      );
      if (updatedSchedule.modifiedCount !== 1) {
        throw ApiError.conflict('The advising schedule changed while this request was being decided');
      }
    }

    const saved = await SlotChangeRequest.findOneAndUpdate(
      { _id: current._id, status: SLOT_CHANGE_STATUS.PENDING },
      {
        $set: {
          status: decision,
          replacementSlotId: approving ? replacementSlotId : null,
          decidedBy: viewer._id,
          decidedAt,
          responseNote,
        },
        $push: { history: { status: decision, by: viewer._id, at: decidedAt, note: responseNote } },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!saved) {
      throw ApiError.conflict('This request was decided or withdrawn meanwhile. Reload it to see what happened');
    }
    return { request: saved, student };
  });

  await recomputeWorkflowState(student._id);
  await notifyEvent('slotChange.decided', {
    users: [student.user],
    actor: viewer._id,
    requestId: request._id,
    decision,
    courseCode: request.courseCode,
    note: responseNote,
  });
  return getSlotChangeReview(viewer, id);
}

// Lists requests visible to the staff member with optional search and request filters.
export async function listSlotChangeReviews(
  viewer,
  { q = '', status, advisorId, courseCode = '', submittedFrom, submittedTo, page, limit },
) {
  let filter = {};
  let assignedStudentIds = null;
  if (viewer.role === ROLES.ADVISOR) {
    const assigned = await Student.find({ advisor: viewer._id }).select('_id').lean();
    assignedStudentIds = assigned.map((student) => student._id);
    filter = { student: { $in: assignedStudentIds } };
    if (advisorId && String(advisorId) !== String(viewer._id)) {
      filter = { student: { $in: [] } };
    }
  } else if (advisorId) {
    const assigned = await Student.find({ advisor: advisorId }).select('_id').lean();
    assignedStudentIds = assigned.map((student) => student._id);
    filter = { student: { $in: assignedStudentIds } };
  }
  if (status) filter.status = status;
  if (courseCode) filter.courseCode = courseCode;
  if (submittedFrom || submittedTo) filter.createdAt = submittedDateRange(submittedFrom, submittedTo);
  if (q) {
    const pattern = searchPattern(q);
    const matchingUsers = await User.find({ fullName: pattern }).select('_id').lean();
    const studentSearchFilter = {
      $or: [{ studentId: pattern }, { user: { $in: matchingUsers.map((user) => user._id) } }],
    };
    if (assignedStudentIds) studentSearchFilter._id = { $in: assignedStudentIds };
    const matchingStudents = await Student.find(studentSearchFilter).select('_id').lean();
    filter = {
      ...filter,
      $or: [
        { courseCode: pattern },
        { student: { $in: matchingStudents.map((student) => student._id) } },
      ],
    };
  }
  const { items, meta } = await paginate(SlotChangeRequest, filter, {
    page,
    limit,
    sort: { createdAt: -1 },
  });

  // Only the students and offerings on this page are read, so a coordinator does not load every student.
  const students = await Student.find({ _id: { $in: items.map((item) => item.student) } })
    .select('_id user studentId advisor')
    .lean();
  const [users, offerings] = await Promise.all([
    User.find({
      _id: { $in: students.flatMap((student) => [student.user, student.advisor]).filter(Boolean) },
    })
      .select('fullName email')
      .lean(),
    offeringsById(items.map((item) => item.offering)),
  ]);
  const studentById = new Map(students.map((student) => [String(student._id), student]));
  const userById = new Map(users.map((user) => [String(user._id), user]));

  return {
    items: items.map((item) => {
      const student = studentById.get(String(item.student));
      const user = student ? userById.get(String(student.user)) : null;
      const advisor = student?.advisor ? userById.get(String(student.advisor)) : null;
      return {
        _id: item._id,
        student: student
          ? {
              _id: student._id,
              studentId: student.studentId,
              fullName: user?.fullName ?? '',
              email: user?.email ?? '',
            }
          : null,
        advisor: student?.advisor
          ? {
              _id: student.advisor,
              fullName: advisor?.fullName ?? '',
              email: advisor?.email ?? '',
            }
          : null,
        courseCode: item.courseCode,
        slotType: item.slotType,
        currentSlot: slotDetails(offerings.get(String(item.offering)), item.currentSlotId),
        preferenceNote: item.preferenceNote,
        status: item.status,
        createdAt: item.createdAt,
      };
    }),
    meta,
  };
}

// Reads one request with its original and replacement slots, while preserving the staff viewer's boundary.
export async function getSlotChangeReview(viewer, id) {
  let filter = { _id: id };
  if (viewer.role === ROLES.ADVISOR) {
    const assigned = await Student.find({ advisor: viewer._id }).select('_id').lean();
    filter = { ...filter, student: { $in: assigned.map((student) => student._id) } };
  }
  const request = await SlotChangeRequest.findOne(filter).lean();
  if (!request) throw ApiError.notFound('Slot-change request not found');

  const schedule = await AdvisingSchedule.findById(request.advisingSchedule).select('entries').lean();
  const entries = schedule?.entries ?? [];
  const [students, offeringById] = await Promise.all([
    Student.find({ _id: { $in: [request.student] } }).select('_id user studentId advisor').lean(),
    offeringsById([request.offering, ...entries.map((entry) => entry.offering)]),
  ]);
  const student = students[0] ?? null;
  const userIds = [student?.user, student?.advisor, request.decidedBy].filter(Boolean);
  const users = await User.find({ _id: { $in: userIds } }).select('fullName email role').lean();
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const studentUser = student ? userById.get(String(student.user)) : null;
  const advisor = student?.advisor ? userById.get(String(student.advisor)) : null;
  const decisionMaker = request.decidedBy ? userById.get(String(request.decidedBy)) : null;
  const offering = offeringById.get(String(request.offering));
  const currentEntry = entries.find((entry) => String(entry.slotId) === String(request.currentSlotId));
  const scheduled = scheduledSessions(entries, offeringById, request.currentSlotId);
  const currentSlot = offering?.slots?.find((slot) => String(slot._id) === String(request.currentSlotId));
  const currentComparison = compareSlot(
    slotComparisonDetails(currentSlot, currentEntry?.week ?? null),
    scheduled,
  );
  const alternatives = (offering?.slots ?? [])
    .filter((slot) => slot.type === request.slotType && String(slot._id) !== String(request.currentSlotId))
    .map((slot) => compareSlot(slotComparisonDetails(slot, currentEntry?.week ?? null), scheduled));

  return {
    _id: request._id,
    student: student
      ? {
          _id: student._id,
          studentId: student.studentId,
          fullName: studentUser?.fullName ?? '',
          email: studentUser?.email ?? '',
        }
      : null,
    advisor: student?.advisor
      ? {
          _id: student.advisor,
          fullName: advisor?.fullName ?? '',
          email: advisor?.email ?? '',
        }
      : null,
    courseCode: request.courseCode,
    slotType: request.slotType,
    currentSlot: slotDetails(offering, request.currentSlotId),
    comparison: { currentSlot: currentComparison, alternatives },
    preferenceNote: request.preferenceNote,
    status: request.status,
    createdAt: request.createdAt,
    response: {
      note: request.responseNote,
      decidedAt: request.decidedAt,
      decidedBy: decisionMaker
        ? { _id: decisionMaker._id, fullName: decisionMaker.fullName, role: decisionMaker.role }
        : null,
      replacementSlot: slotDetails(offering, request.replacementSlotId),
    },
    history: request.history ?? [],
  };
}
