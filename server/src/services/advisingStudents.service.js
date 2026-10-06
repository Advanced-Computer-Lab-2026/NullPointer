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
    advisor: s.advisor ? {
      _id: s.advisor._id,
      fullName: s.advisor.fullName,
      email: s.advisor.email
    } : null,
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: null,
    lastUpdated: s.updatedAt,
  }));
};

export const assignOrReassignAdvisor = async (studentId, advisorId) => {
  const student = await Student.findById(studentId);
  if (!student) {
    throw new Error('Student not found.');
  }

  const newAdvisor = await User.findOne({ _id: advisorId, role: 'advisor' });
  if (!newAdvisor) {
    throw new Error('Invalid advisor ID or user is not an advisor.');
  }

  if (student.advisor && student.advisor.toString() !== advisorId) {
    const activeHistory = student.advisorHistory?.find(h => !h.unassignedAt);
    if (activeHistory) {
      activeHistory.unassignedAt = new Date();
    }
  }

  if (!student.advisor || student.advisor.toString() !== advisorId) {
    if (!student.advisorHistory) student.advisorHistory = [];
    student.advisorHistory.push({
      advisor: advisorId,
      assignedAt: new Date()
    });
  }

  student.advisor = advisorId;
  await student.save();
  return student;
};