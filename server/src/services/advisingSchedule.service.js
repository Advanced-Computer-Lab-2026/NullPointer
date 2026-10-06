import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Preference from '../models/Preference.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { ROLES, ADVISING_SCHEDULE_STATUS } from '../config/constants.js';
import { findTermById, findOpenAdvisingTerm } from './termLookup.js';
import { isAdvisingOpen, PREFERENCES_DISCLAIMER } from './preference.service.js';

// REQ-062: an Advisor or Coordinator creates an open (empty) draft schedule for an advising student,
// while seeing the student's submitted scheduling preferences (REQ-057). Preferences are optional.
// Courses and slots are added later (REQ-063, 071, 076); saving and editing drafts is REQ-074.

const idOf = (value) => String(value?._id ?? value ?? '');

// The advising student with this student ID, if this Advisor or Coordinator may build their schedule.
// Advisors build schedules only for the advising students assigned to them; Coordinators for anyone.
async function advisingStudentFor(viewer, studentId) {
  const student = await Student.findOne({ studentId })
    .populate('user', 'fullName email role')
    .populate('advisor', 'fullName email')
    .lean();
  if (!student) throw ApiError.notFound(`No student found with ID ${studentId}`);
  if (student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.badRequest(`${studentId} is not an advising student`);
  }
  if (viewer.role === ROLES.ADVISOR && idOf(student.advisor) !== idOf(viewer._id)) {
    throw ApiError.forbidden('You can only build schedules for advising students assigned to you');
  }
  return student;
}

// The requested term, otherwise the term currently being advised (null when no term is open).
async function termFor(termId) {
  if (!termId) return findOpenAdvisingTerm();
  const term = await findTermById(termId);
  if (!term) throw ApiError.notFound('Academic term not found');
  return term;
}

const termLabel = (term) => `${term.season} ${term.academicYear}`;

function present(student, term, preference, schedule) {
  return {
    student: {
      studentId: student.studentId,
      fullName: student.user?.fullName ?? '',
      email: student.user?.email ?? '',
      major: student.major ?? null,
      currentSemester: student.currentSemester,
      advisingReasons: student.advisingReasons ?? [],
      advisor: student.advisor?.fullName
        ? { fullName: student.advisor.fullName, email: student.advisor.email }
        : null,
    },
    term: term
      ? {
          id: idOf(term),
          academicYear: term.academicYear,
          season: term.season,
          advisingDeadline: term.advisingDeadline,
        }
      : null,
    isOpen: isAdvisingOpen(term),
    // REQ-062: the submitted preferences are shown while the draft is created (null if none)
    preferences: preference
      ? {
          items: preference.items ?? [],
          note: preference.note ?? '',
          submittedAt: preference.submittedAt ?? null,
          updatedAt: preference.updatedAt ?? null,
          revision: preference.revision ?? null,
        }
      : null,
    disclaimer: PREFERENCES_DISCLAIMER,
    schedule: schedule
      ? {
          id: idOf(schedule),
          status: schedule.status,
          entryCount: schedule.entries?.length ?? 0,
          createdAt: schedule.createdAt ?? null,
          updatedAt: schedule.updatedAt ?? null,
        }
      : null,
  };
}

async function preferenceAndSchedule(student, term) {
  if (!term) return [null, null];
  const filter = { student: student._id, term: term._id };
  return Promise.all([Preference.findOne(filter).lean(), AdvisingSchedule.findOne(filter).lean()]);
}

// GET: what the Advisor or Coordinator sees before creating the draft.
export async function getDraftSetup(viewer, studentId, { termId } = {}) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor(termId);
  const [preference, schedule] = await preferenceAndSchedule(student, term);
  return present(student, term, preference, schedule);
}

// POST: create the open draft. Only before the term's advising deadline, and only once per term.
export async function createDraft(viewer, studentId, { termId } = {}) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor(termId);
  if (!term) throw ApiError.notFound('No academic term is open for advising');
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(
      `The advising deadline for ${termLabel(term)} has passed. A draft can no longer be created`,
    );
  }

  const [preference, existing] = await preferenceAndSchedule(student, term);
  const alreadyExists = () =>
    ApiError.conflict(`${studentId} already has a schedule for ${termLabel(term)}`);
  if (existing) throw alreadyExists();

  let schedule;
  try {
    schedule = await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: ADVISING_SCHEDULE_STATUS.DRAFT,
      entries: [],
      createdBy: viewer._id,
      updatedBy: viewer._id,
    });
  } catch (err) {
    if (err?.code === 11000) throw alreadyExists(); // created by someone else at the same moment
    throw err;
  }
  return present(student, term, preference, schedule.toObject?.() ?? schedule);
}
