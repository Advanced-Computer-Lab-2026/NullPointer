import SlotChangeRequest from '../models/SlotChangeRequest.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import Offering from '../models/Offering.js';
import { ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';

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
