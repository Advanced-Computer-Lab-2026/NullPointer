import Student from '../models/Student.js';
import { ROLES, ADVISING_WORKFLOW_STATUSES } from '../config/constants.js';

// One row of the coordinator/administrator students list (never the password hash or reset fields).
// `doc` is a lean Student with `user` and `advisor` populated.
export const toStudentRow = (doc) => {
  const user = doc.user ?? null;
  const studentType = user?.role ?? null;
  const defaultStatus =
    studentType === ROLES.ADVISING_STUDENT ? ADVISING_WORKFLOW_STATUSES.NOT_STARTED : null;

  return {
    _id: doc._id,
    studentId: doc.studentId,
    fullName: user?.fullName ?? null,
    email: user?.email ?? null,
    studentType,
    major: doc.major ?? null,
    currentSemester: doc.currentSemester,
    academicStanding: doc.academicStanding,
    advisor: doc.advisor
      ? { _id: doc.advisor._id, fullName: doc.advisor.fullName, email: doc.advisor.email }
      : null,
    workflowStatus: doc.workflowStatus ?? defaultStatus,
    blockingStep: doc.blockingStep ?? null,
    isActive: user?.isActive ?? null,
    lastUpdated: doc.updatedAt,
  };
};

// REQ-006: every student (normal and advising) with their current workflow status, newest update first.
// REQ-007/008 will build `filter` from search and filter params.
export const listStudents = async ({ page = 1, limit = 20 } = {}) => {
  const filter = {};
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
