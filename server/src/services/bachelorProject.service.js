import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import BachelorProject from '../models/BachelorProject.js';
import {
  EXTRA_HOURS_DECISION,
  MAJOR_TO_CATALOGUE,
  ROLES,
  SETTLEMENT_STATUS,
  STUDENT_ID_REGEX,
  TERM_SEASONS,
} from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { getRequestOptions, requestExtraHours } from './extraHours.service.js';

// The English courses of the curriculum sheet ("MET and DMET Curriculum"). All of them, RPW included, must be passed.
export const ENGLISH_COURSE_CODES = ['AS 102', 'SM 101', 'CPS 402', 'RPW 401'];

// REQ-059: all courses of semesters 1 to 6 must be completed, but one or two may be failed.
const LAST_REQUIRED_SEMESTER = 6;
const MAX_FAILED_COURSES = 2;
const MANDATORY_TYPES = ['core', 'huma']; // electives are a choice, so they are not required

const normalise = (code) => String(code).trim().toLowerCase();
const englishKeys = new Set(ENGLISH_COURSE_CODES.map(normalise));

// The rule itself, with no database: easy to test.
// requiredCodes: the codes of the courses of semesters 1 to 6. records: the student's passed and failed attempts.
export function evaluateBachelorProject({ requiredCodes, records }) {
  const passed = new Set();
  const failed = new Set();
  for (const record of records) {
    const key = normalise(record.courseCode);
    if (record.status === 'passed') passed.add(key);
    else if (record.status === 'failed') failed.add(key);
  }

  // A course failed in the regular sitting and passed in a makeup counts as passed
  const stateOf = (code) => {
    const key = normalise(code);
    if (passed.has(key)) return 'passed';
    if (failed.has(key)) return 'failed';
    return 'incomplete'; // never taken, in progress or unattended
  };

  const missingEnglishCourses = ENGLISH_COURSE_CODES.filter((code) => stateOf(code) !== 'passed');
  // English courses are checked on their own list, so they are never counted twice
  const required = requiredCodes.filter((code) => !englishKeys.has(normalise(code)));
  const failedCourses = required.filter((code) => stateOf(code) === 'failed');
  const incompleteCourses = required.filter((code) => stateOf(code) === 'incomplete');

  const reasons = [];
  if (missingEnglishCourses.length) {
    reasons.push(`English courses not passed: ${missingEnglishCourses.join(', ')}`);
  }
  if (incompleteCourses.length) {
    reasons.push(`Courses from semesters 1 to 6 not completed: ${incompleteCourses.join(', ')}`);
  }
  if (failedCourses.length > MAX_FAILED_COURSES) {
    reasons.push(
      `${failedCourses.length} failed courses from semesters 1 to 6 (at most ${MAX_FAILED_COURSES} allowed): ${failedCourses.join(', ')}`,
    );
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    failedCourses,
    incompleteCourses,
    missingEnglishCourses,
  };
}

// REQ-059: is this student eligible for the bachelor project?
export async function getBachelorProjectEligibility(student) {
  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];
  if (!catalogueMajor) {
    return {
      eligible: false,
      reasons: ['The student has no declared major'],
      failedCourses: [],
      incompleteCourses: [],
      missingEnglishCourses: [],
    };
  }

  const [records, catalogue] = await Promise.all([
    AcademicRecord.find({ student: student._id, status: { $in: ['passed', 'failed'] } })
      .select('courseCode status')
      .lean(),
    Course.find({
      type: { $in: MANDATORY_TYPES },
      recommendedSemesters: {
        $elemMatch: { major: catalogueMajor, semester: { $lte: LAST_REQUIRED_SEMESTER } },
      },
    })
      .select('code')
      .lean(),
  ]);

  return evaluateBachelorProject({ requiredCodes: catalogue.map((c) => c.code), records });
}


// ---------------------------------------------------------------------------------------------------------------
// REQ-060: add the bachelor project (Winter or Spring) and up to four courses with it
// ---------------------------------------------------------------------------------------------------------------

export const MAX_CORE_COURSES = 2;
export const MAX_HUMANITIES_COURSES = 2;
// The project is taken in Winter or Spring (the first two entries of TERM_SEASONS)
const [WINTER, SPRING] = TERM_SEASONS;
// The bachelor project is itself a catalogue course: its credit hours count towards the 34-hour maximum (REQ-060)
export const BACHELOR_PROJECT_COURSE_CODE = 'CSEN 6801';


// The workbook lists the humanities: German courses, Seminar, Introduction to Management and Project Management.
// The catalogue types some of them as core (Seminar, Introduction to Management), so they are matched by name.
const HUMANITIES_NAMES = [/^german\b/i, /^seminar$/i, /^introduction to management$/i, /^project management$/i];

export const courseGroup = (course) => {
  if (HUMANITIES_NAMES.some((re) => re.test(String(course?.name ?? '').trim()))) return 'humanities';
  return course?.type === 'core' ? 'core' : null;
};

// At most two core and two humanities courses; any other course is refused.
export function checkProjectCourses(courses) {
  const problems = [];
  const items = [];
  for (const course of courses) {
    const group = courseGroup(course);
    if (!group) {
      problems.push(
        `${course.code} cannot be taken with the bachelor project (only core courses, German, Seminar, Introduction to Management and Project Management)`,
      );
      continue;
    }
    items.push({ course: course._id, courseCode: course.code, group });
  }
  const count = (group) => items.filter((item) => item.group === group).length;
  if (count('core') > MAX_CORE_COURSES) {
    problems.push(`At most ${MAX_CORE_COURSES} core courses are allowed with the bachelor project`);
  }
  if (count('humanities') > MAX_HUMANITIES_COURSES) {
    problems.push(`At most ${MAX_HUMANITIES_COURSES} humanities courses are allowed with the bachelor project`);
  }
  return { problems, items };
}

// A project added together with an extra-hours request only stands while that request stands.
// Same idea as ACTIVE in extraHours.service.js: pending or approved, and not cancelled or refunded later.
export const isActiveRequest = (request) =>
  [EXTRA_HOURS_DECISION.PENDING, EXTRA_HOURS_DECISION.APPROVED].includes(request?.status) &&
  ![SETTLEMENT_STATUS.CANCELLED, SETTLEMENT_STATUS.REFUNDED].includes(request?.settlement?.status);

async function standingOf(project) {
  const request = project.extraHoursRequest
    ? await ExtraHoursRequest.findById(project.extraHoursRequest, 'status settlement').lean()
    : null;
  const active = project.extraHoursRequest ? Boolean(request) && isActiveRequest(request) : true;
  return { request, active };
}

export const isProjectActive = async (project) => (await standingOf(project)).active;

async function advisingStudentByCode(studentId) {
  const code = typeof studentId === 'string' ? studentId.trim() : '';
  if (!STUDENT_ID_REGEX.test(code)) throw ApiError.badRequest('Enter a student ID like 64-10001');
  const student = await Student.findOne({ studentId: code }).populate('user', 'fullName role').lean();
  if (!student || student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.notFound('No advising student has this student ID');
  }
  return student;
}

// ASSUMPTION: "Winter or Spring" means the most recent term of that season. null when that season has no term yet.
async function findTermForSeason(season) {
  if (![WINTER, SPRING].includes(season)) throw ApiError.badRequest('Choose Winter or Spring');
  return Term.findOne({ season }).sort({ termStart: -1 }).lean();
}

const presentProject = (project, request = null) =>
  project && {
    id: String(project._id),
    season: project.season,
    term: project.term ? { academicYear: project.term.academicYear, season: project.term.season } : null,
    courses: project.courses.map(({ courseCode, group }) => ({ courseCode, group })),
    extraHours: project.extraHoursRequest
      ? { status: request?.status ?? null, settlementStatus: request?.settlement?.status ?? null }
      : null,
  };

async function bachelorProjectHours() {
  const project = await Course.findOne({ code: BACHELOR_PROJECT_COURSE_CODE })
    .collation({ locale: 'en', strength: 2 }) // the same collation as CODE_COLLATION in utils/courseCode.js
    .select('creditHours')
    .lean();
  if (!project) {
    throw ApiError.notFound(`The bachelor project course ${BACHELOR_PROJECT_COURSE_CODE} is not in the catalogue`);
  }
  return project.creditHours;
}

// GET: the student's eligibility, their project if any, and the courses that can be picked for a season
export async function getBachelorProjectView(viewer, studentId, { season } = {}) {
  const student = await advisingStudentByCode(studentId);
  const [eligibility, found] = await Promise.all([
    getBachelorProjectEligibility(student),
    BachelorProject.findOne({ student: student._id }).populate('term', 'academicYear season').lean(),
  ]);

  const standing = found ? await standingOf(found) : null;
  const project = standing?.active ? found : null; // a released project is not shown

  let courseOptions = [];
  let optionsMessage = null;
  if (!project && season) {
    const term = await findTermForSeason(season);
    if (!term) {
      optionsMessage = `No ${season} term has been set up yet, so extra courses cannot be picked for ${season}. The project can still be added without courses.`;
    } else {
      try {
        // Eslam's list: offered, not passed, not already scheduled
        const options = await getRequestOptions(viewer, student.studentId, {
          termId: String(term._id),
          bachelorProject: true,
        });
        const types = await Course.find({ _id: { $in: options.courses.map((c) => c.id) } }, 'type').lean();
        const typeOf = new Map(types.map((c) => [String(c._id), c.type]));
        courseOptions = options.courses
          .map((c) => ({ ...c, group: courseGroup({ name: c.name, type: typeOf.get(c.id) }) }))
          .filter((c) => c.group);
      } catch (err) {
        // Only the assigned advisor may request extra hours (Eslam's rule): others can still add the project itself
        if (!(err instanceof ApiError)) throw err;
        optionsMessage = err.message;
      }
    }
  }

  return {
    student: { studentId: student.studentId, fullName: student.user.fullName },
    eligibility,
    project: presentProject(project, standing?.request),
    courseOptions,
    optionsMessage,
  };
}

// POST: add the project. The courses become an extra-hours request (approval and payment flow of REQ-083 on).
export async function createBachelorProject(viewer, { studentId, season, courseIds = [] }) {
  const student = await advisingStudentByCode(studentId);

  const eligibility = await getBachelorProjectEligibility(student);
  if (!eligibility.eligible) {
    throw ApiError.badRequest(
      'This student is not eligible for the bachelor project',
      eligibility.reasons.map((message) => ({ path: 'eligibility', message })),
    );
  }

  const existing = await BachelorProject.findOne({ student: student._id }).lean();
  if (existing) {
    if (await isProjectActive(existing)) throw ApiError.conflict('This student already has a bachelor project');
    // released: its extra-hours request was withdrawn, rejected or cancelled, so the student can be given a new one
    await BachelorProject.deleteOne({ _id: existing._id });
  }

  const term = await findTermForSeason(season);

  const ids = [...new Set(courseIds.map(String))];
  if (ids.length && !term) {
    throw ApiError.notFound(`No ${season} term has been set up yet, so extra courses cannot be requested`);
  }
  const courses = ids.length ? await Course.find({ _id: { $in: ids } }, 'code name type').lean() : [];
  if (courses.length !== ids.length) throw ApiError.badRequest('One of the courses was not found');
  const { problems, items } = checkProjectCourses(courses);
  if (problems.length) {
    throw ApiError.badRequest(
      problems[0],
      problems.map((message) => ({ path: 'courseIds', message })),
    );
  }

  let request = null;
  if (ids.length) {
    // ASSUMPTION (REQ-060, PO not answered yet): all bachelor-project course hours are extra hours (option A).
    // Eslam's requestExtraHours takes the project's own hours in bachelor-project mode (his change, see the message to him).
    const projectHours = await bachelorProjectHours();
    request = await requestExtraHours(
      viewer,
      student.studentId,
      { termId: String(term._id), courseIds: ids },
      { bachelorProject: true, projectHours },
    );
  }

  const project = await BachelorProject.create({
    student: student._id,
    term: term?._id,
    season,
    courses: items,
    extraHoursRequest: request?.id,
    createdBy: viewer._id,
  });

  return presentProject({ ...project.toObject(), term });
}