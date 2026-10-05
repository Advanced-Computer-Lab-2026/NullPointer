import Student from '../models/Student.js';
import User from '../models/User.js';
import { ROLES } from '../config/constants.js';
import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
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
    $or: [{ fullName: regex }, { email: regex }]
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

//filter advising students by Advisor, major, advising reason, schedule status and pending-request type
//Filters may be combined and cleared. An Advisor can choose themselves in the Advisor filter to display 'My assigned students', but may also view students assigned to other Advisors.

const asText = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);


export const filterAdvisingStudents = async (filters = {}) => {

  const userIds = await User.find({ role: ROLES.ADVISING_STUDENT }).distinct('_id');

  const query = { user: { $in: userIds } };

  const advisor = asText(filters.advisor);
  if (advisor) {
    if (!mongoose.isValidObjectId(advisor)) throw ApiError.badRequest('Invalid advisor id');
    query.advisor = advisor;
  }

  const major = asText(filters.major);
  if (major) {
    query.major = major;
  }

  const advisingReason = asText(filters.advisingReason);
  if (advisingReason) {
    query.advisingReasons = advisingReason;
  }

  const scheduleStatus = asText(filters.scheduleStatus);
  if (scheduleStatus) {
    query.workflowStatus = scheduleStatus === 'Not Started' ? { $in: ['Not Started', null] } : scheduleStatus;
  }


  const students = await Student.find(query).populate('user', 'fullName email')
    .populate('advisor', 'fullName email')
    .lean();

  return students.map((s) => ({
    ...s,
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: null,
    lastUpdated: s.updatedAt,
  }));

}
