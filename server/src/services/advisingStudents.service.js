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
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: null,
    lastUpdated: s.updatedAt,
  }));
};

// search for an advising student using the student ID, full name or GUC email

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const searchAdvisingStudent = async (search = '') => {
  const regex = new RegExp(escapeRegex(String(search).trim()), 'i');

  const userIds = await User.find({ role: ROLES.ADVISING_STUDENT }).distinct('_id');

  const matchingUsers = await User.find({
    _id: { $in: userIds },
    $or: [{ fullName:  regex }, { email: regex }]
  });

  const matchingUserIds = matchingUsers.map(u => u._id);

  const matchingStudent = await Student.find({
    user: { $in: userIds },
    $or: [{ studentId: regex }, { user: { $in: matchingUserIds } }]
  }).populate('user', 'fullName email')
    .populate('advisor', 'fullName email')
    .lean();

  return matchingStudent.map((s) => ({
    ...s,
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: null,
    lastUpdated: s.updatedAt,
  }));




}
