import Student from '../models/Student.js';
import User from '../models/User.js';
import { ADVISING_BLOCKING_STEPS, BLOCKING_STEP_NONE, ROLES, STUDENT_ID_REGEX } from '../config/constants.js';
import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import Preference from '../models/Preference.js';
import { getCreditHourAllowance } from './creditRules.service.js';
import { getBachelorProjectEligibility } from './bachelorProject.service.js';
import { findOpenAdvisingTerm, findLatestTerm } from './termLookup.js';

export const getAllAdvisingStudents = async () => {
  const userIds = await User.find({ role: ROLES.ADVISING_STUDENT }).distinct('_id');

  const students = await Student.find({ user: { $in: userIds } })
    .populate('user', 'fullName email')
    .populate('advisor', 'fullName email')
    .lean();

  return students.map((s) => ({
    ...s,
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: s.blockingStep ?? null,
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
    blockingStep: s.blockingStep ?? null,
    lastUpdated: s.updatedAt,
  }));




}

//filter advising students by Advisor, major, advising reason, schedule status and pending-request type (the student's blocking step)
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

  const blockingStep = asText(filters.blockingStep);
  if (blockingStep) {
    if (blockingStep === BLOCKING_STEP_NONE) {
      query.blockingStep = null;
    } else if (!ADVISING_BLOCKING_STEPS.includes(blockingStep)) {
      throw ApiError.badRequest('Invalid blocking step');
    } else {
      query.blockingStep = blockingStep;
    }
  }


  const students = await Student.find(query).populate('user', 'fullName email')
    .populate('advisor', 'fullName email')
    .lean();

  return students.map((s) => ({
    ...s,
    workflowStatus: s.workflowStatus || 'Not Started',
    blockingStep: s.blockingStep ?? null,
    lastUpdated: s.updatedAt,
  }));

}


//view and select an advising student from the displayed search or filter results to open the student's advising details

export const getAdvisingStudentDetailsById = async (studentId) => {
  if (!mongoose.isValidObjectId(studentId)) throw ApiError.badRequest('Invalid student id');

  const student = await Student.findById(studentId)
    .populate('user', 'fullName email role')
    .populate('advisor', 'fullName email')
    .lean();

  if (!student || student.user?.role !== ROLES.ADVISING_STUDENT) throw ApiError.notFound('Advising student not found');

  return {
    ...student,
    user: { _id: student.user._id, fullName: student.user.fullName, email: student.user.email },
    workflowStatus: student.workflowStatus || 'Not Started',
    blockingStep: student.blockingStep ?? null,
    lastUpdated: student.updatedAt,
  };
}

//view an advising student's submitted scheduling preferences while creating or updating the draft schedule

export const getAdvisingStudentPreferences = async (studentId) => {
  if(!mongoose.isValidObjectId(studentId)) throw ApiError.badRequest('Invalid student id');

  const student = await Student.findById(studentId).populate('user', 'role').lean();
    if (!student || student.user?.role !== ROLES.ADVISING_STUDENT) throw ApiError.notFound('Advising student not found');

    const term = await findOpenAdvisingTerm() || await findLatestTerm();
    if (!term) return {term: null, submitted: false, preferences: null}; // No term found

    //    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    const doc = await Preference.findOne({student: studentId, term: term._id}).lean();

    return {
    term: { id: term._id, academicYear: term.academicYear, season: term.season },
    submitted: Boolean(doc),
    // A student who submitted nothing still gets a schedule, so this is an empty state, not an error
    preferences: doc
      ? {
          items: [...doc.items].sort((a, b) => a.priority - b.priority),
          note: doc.note ?? '',
          submittedAt: doc.submittedAt,
          lastUpdated: doc.updatedAt,
        }
      : null,
  };
}

// REQ-059: advising reasons, credit-hour allowance, schedule status and bachelor-project eligibility.
export const getAdvisingStudentSummary = async (studentId) => {
  if (!mongoose.isValidObjectId(studentId)) throw ApiError.badRequest('Invalid student id');

  const student = await Student.findById(studentId).populate('user', 'fullName email role').lean();
  if (!student || student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.notFound('Advising student not found');
  }

  return {
    student: {
      studentId: student.studentId,
      fullName: student.user.fullName,
      email: student.user.email,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    advisingReason: student.advisingReasons ?? [],
    creditHourAllowance: getCreditHourAllowance(student),
    scheduleStatus: student.workflowStatus || 'Not Started',
    bachelorProject: await getBachelorProjectEligibility(student),
  };
};

// REQ-059: find ONE advising student by exact student ID. It returns no list (the list is REQ-050, advisors only).
export const findAdvisingStudentByStudentId = async (studentId) => {
  const code = asText(studentId);
  if (!code || !STUDENT_ID_REGEX.test(code)) {
    throw ApiError.badRequest('Enter a student ID like 64-10001');
  }

  const student = await Student.findOne({ studentId: code }).populate('user', 'fullName role').lean();
  if (!student || student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.notFound('No advising student has this student ID');
  }

  return { id: student._id, studentId: student.studentId, fullName: student.user.fullName };
};