import Student from '../models/Student.js';
import User from '../models/User.js';
import { ROLES } from '../config/constants.js';

export const getAllAdvisingStudents = async () => {
  const userIds = await User.find({ role: ROLES.ADVISING_STUDENT }).distinct('_id');

  const students = await Student.find({ user: { $in: userIds } })
    .populate('user', 'fullName email')
    .populate('advisor', 'fullName email')
    .lean();

  return students.map((s) => ({
    ...s,
    user: s.user,
    advisor: s.advisor,
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: null,
    lastUpdated: s.updatedAt,
  }));
};
