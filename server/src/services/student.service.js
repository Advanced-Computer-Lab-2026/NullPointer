import Student from '../models/Student.js';
import User from '../models/User.js';
import {
  ROLES,
  STUDENT_ROLES,
  ADVISING_WORKFLOW_STATUSES,
  ACCOUNT_STATUSES,
  BLOCKING_STEP_NONE,
} from '../config/constants.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { ApiError } from '../utils/ApiError.js';

// One row of the coordinator/administrator students list (never the password hash or reset fields).
// `doc` is a lean Student with `user` and `advisor` populated.
export const toStudentRow = (doc) => {
  const user = doc.user ?? null;
  const studentType = user?.role ?? null;
  const defaultStatus =
    studentType === ROLES.ADVISING_STUDENT ? ADVISING_WORKFLOW_STATUSES.NOT_STARTED : null;

  return {
    _id: doc._id,
    studentId: doc.studentId ?? null,
    fullName: user?.fullName ?? null,
    email: user?.email ?? null,
    studentType,
    major: doc.major ?? null,
    currentSemester: doc.currentSemester ?? null,
    academicStanding: doc.academicStanding ?? null,
    advisor: doc.advisor
      ? { _id: doc.advisor._id, fullName: doc.advisor.fullName, email: doc.advisor.email }
      : null,
    workflowStatus: doc.workflowStatus ?? defaultStatus,
    blockingStep: doc.blockingStep ?? null,
    isActive: user?.isActive ?? null,
    lastUpdated: doc.updatedAt,
  };
};

// REQ-009: one student's details = the list row plus the academic profile fields.
export const toStudentDetails = (doc) => ({
  ...toStudentRow(doc),
  faculty: doc.faculty ?? null,
  gpa: doc.gpa ?? null,
  completedHours: doc.completedHours ?? 0,
  advisingReasons: doc.advisingReasons ?? [],
  groupNumber: doc.groupNumber ?? null,
  createdAt: doc.createdAt ?? null,
  // REQ-118: the probation counter and when its warning email went out.
  probationStreak: doc.probationStreak ?? 0,
  probationWarningSentAt: doc.probationWarningSentAt ?? null,
});

// REQ-009: 404 when the Student is missing or its user is missing or not a student (orphan / staff).
export const getStudentDetails = async (id) => {
  const doc = await Student.findById(id)
    .populate('user', 'fullName email role isActive')
    .populate('advisor', 'fullName email')
    .lean();
  if (!doc || !STUDENT_ROLES.includes(doc.user?.role)) throw ApiError.notFound('Student not found');
  return toStudentDetails(doc);
};

// REQ-006: every student (normal and advising) with their current workflow status, newest update first.
// REQ-007: `q` searches student ID, full name or GUC email. REQ-008: filters. All combine with AND.
export const listStudents = async ({
  page = 1,
  limit = 20,
  q,
  studentType,
  advisor,
  major,
  currentSemester,
  academicStanding,
  workflowStatus,
  blockingStep,
  accountStatus,
} = {}) => {
  const conditions = [];

  // User-level fields (role, isActive) live on the User, so they become a list of user ids.
  const userCond = { role: studentType ?? { $in: STUDENT_ROLES } };
  if (accountStatus) userCond.isActive = accountStatus === ACCOUNT_STATUSES.ACTIVE;
  if (studentType || accountStatus) {
    const ids = await User.find(userCond).distinct('_id');
    conditions.push({ user: { $in: ids } });
  }

  const search = q?.trim();
  if (search) {
    const re = new RegExp(escapeRegex(search), 'i');
    const textIds = await User.find({
      ...userCond,
      $or: [{ fullName: re }, { email: re }],
    }).distinct('_id');
    conditions.push({ $or: [{ studentId: re }, { user: { $in: textIds } }] });
  }

  if (advisor) conditions.push({ advisor });
  if (major) conditions.push({ major });
  if (currentSemester) conditions.push({ currentSemester });
  if (academicStanding) conditions.push({ academicStanding });
  // REQ-008: `none` = no blocking step; `null` also matches a missing field.
  if (blockingStep === BLOCKING_STEP_NONE) conditions.push({ blockingStep: null });
  else if (blockingStep) conditions.push({ blockingStep });

  if (workflowStatus === ADVISING_WORKFLOW_STATUSES.NOT_STARTED) {
    // An advising student with no stored status is shown as Not Started, so match those too.
    const advisingIds = await User.find({ role: ROLES.ADVISING_STUDENT }).distinct('_id');
    conditions.push({
      $or: [
        { workflowStatus: ADVISING_WORKFLOW_STATUSES.NOT_STARTED },
        { workflowStatus: null, user: { $in: advisingIds } },
      ],
    });
  } else if (workflowStatus) {
    conditions.push({ workflowStatus });
  }

  const filter = conditions.length ? { $and: conditions } : {};
  const [students, total] = await Promise.all([
    Student.find(filter)
      .populate('user', 'fullName email role isActive')
      .populate('advisor', 'fullName email')
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Student.countDocuments(filter),
  ]);

  return {
    items: students.map(toStudentRow),
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  };
};
