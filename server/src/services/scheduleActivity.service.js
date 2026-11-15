import ScheduleActivity from '../models/ScheduleActivity.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';
import { SCHEDULE_ACTIVITY_ACTIONS } from '../config/constants.js';

// Schedule activity history (REQ-081/082 write it, REQ-123/124 read it). Owner: Omar Elhousseiny.
// Append-only: this service has no update or delete.

const idOf = (value) => (value && value._id ? value._id : value);
const hasStaffFields = (user) => Boolean(user && user._id && user.fullName && user.email && user.role);

/**
 * Writes one ScheduleActivity row after the caller has saved the schedule (never inside runInTransaction).
 * Never throws: a failure is logged and null is returned, so the caller's change is never undone (like notifyEvent).
 *
 * Version numbering: a schedule starts at version 1 and every reopening starts a new version.
 * priorReopens = number of 'reopened' rows for this schedule BEFORE this row is inserted.
 *   processed -> version = priorReopens + 1 (the version being processed)
 *   reopened  -> version = priorReopens + 2 (the new version this reopening opens)
 * Example: processed v1, reopened v2, processed v2, reopened v3, ...
 *
 * @param {{ schedule: object, action: string, performedBy: object|string, reason?: string }} input
 *   schedule: AdvisingSchedule doc or lean object with _id, student, term.
 *   performedBy: User doc / lean object, or a User id (fullName, email and role are then loaded).
 * @returns {Promise<object|null>} the created row, or null when it could not be written
 */
export async function recordScheduleActivity({ schedule, action, performedBy, reason } = {}) {
  try {
    if (!schedule?._id || !schedule.student) throw new Error('schedule with _id and student is required');
    if (!Object.values(SCHEDULE_ACTIVITY_ACTIONS).includes(action)) throw new Error(`unknown action "${action}"`);
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (action === SCHEDULE_ACTIVITY_ACTIONS.REOPENED && !trimmedReason) {
      throw new Error('a reason is required to reopen a schedule');
    }

    const staff = hasStaffFields(performedBy)
      ? performedBy
      : await User.findById(idOf(performedBy), 'fullName email role').lean();
    if (!staff) throw new Error('performedBy user not found');

    const [student, priorReopens] = await Promise.all([
      Student.findById(idOf(schedule.student), 'studentId').lean(),
      ScheduleActivity.countDocuments({ schedule: schedule._id, action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED }),
    ]);
    if (!student) throw new Error('student not found');

    const version = priorReopens + (action === SCHEDULE_ACTIVITY_ACTIONS.REOPENED ? 2 : 1);
    return await ScheduleActivity.create({
      student: student._id,
      studentId: student.studentId,
      term: idOf(schedule.term),
      schedule: schedule._id,
      action,
      version,
      performedBy: staff._id,
      staffName: staff.fullName,
      staffEmail: staff.email,
      staffRole: staff.role,
      ...(trimmedReason ? { reason: trimmedReason } : {}),
    });
  } catch (error) {
    console.error(`[scheduleActivity] could not record "${action}":`, error.message);
    return null;
  }
}

const studentSummary = (student) =>
  student && student._id
    ? { id: String(student._id), studentId: student.studentId, fullName: student.user?.fullName ?? null }
    : null;

const toItem = (row) => ({
  id: String(row._id),
  student: studentSummary(row.student) ?? { id: String(row.student), studentId: row.studentId, fullName: null },
  action: row.action,
  version: row.version,
  staffName: row.staffName,
  staffEmail: row.staffEmail,
  staffRole: row.staffRole,
  reason: row.reason ?? null,
  createdAt: row.createdAt,
});

// `student` is a Student _id (24 hex) or a GUC student ID; 404 when no student matches.
async function findStudent(value) {
  const filter = /^[a-f\d]{24}$/i.test(value) ? { _id: value } : { studentId: value };
  const student = await Student.findOne(filter).select('studentId user').populate('user', 'fullName').lean();
  if (!student) throw ApiError.notFound('Student not found');
  return student;
}

/**
 * REQ-123/124: one page of schedule activity, newest first.
 * @param {{ student?: string, action?: string, from?: Date, to?: Date }} query (already validated)
 * @param {{ page: number, limit: number }} paging from parsePage()
 * @returns {Promise<{ items: object[], meta: object, student?: object }>}
 */
export async function listScheduleActivity(query = {}, { page, limit }) {
  const filter = {};
  let student = null;
  if (query.student) {
    student = await findStudent(query.student);
    filter.student = student._id;
  }
  if (query.action) filter.action = query.action;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = query.from;
    if (query.to) filter.createdAt.$lte = query.to;
  }

  const { items, meta } = await paginate(ScheduleActivity, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    populate: { path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } },
  });
  return { items: items.map(toItem), meta, ...(student ? { student: studentSummary(student) } : {}) };
}
