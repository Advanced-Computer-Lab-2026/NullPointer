import Student from '../models/Student.js';
import { ROLES, STUDENT_ROLES } from '../config/constants.js';

// REQ-004: builds the profile the API returns. Pure function (no database), so it is easy to test.
// `student` is the Student document (with `advisor` populated as { fullName, email }) or null.
export function buildProfile(user, student) {
  const profile = {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    student: null,
  };

  if (!STUDENT_ROLES.includes(user.role) || !student) return profile;

  const isAdvising = user.role === ROLES.ADVISING_STUDENT;

  profile.student = {
    studentId: student.studentId,
    studentType: isAdvising ? 'advising' : 'normal',
    major: student.major ?? null,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    // Only advising students have an assigned advisor.
    advisor:
      isAdvising && student.advisor
        ? { fullName: student.advisor.fullName, email: student.advisor.email }
        : null,
    // Until the Schedule model exists, the schedule status is the workflow status (same default as REQ-050).
    scheduleStatus: student.workflowStatus || 'Not Started',
  };

  return profile;
}

// REQ-004: the profile of the logged-in user only. `user` is req.user.
export async function getMyProfile(user) {
  if (!STUDENT_ROLES.includes(user.role)) return buildProfile(user, null);

  const student = await Student.findOne({ user: user._id })
    .populate('advisor', 'fullName email')
    .lean();
  return buildProfile(user, student);
}
