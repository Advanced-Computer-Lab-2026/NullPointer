import AcademicRecord from '../models/AcademicRecord.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import Course from '../models/Course.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import BachelorProject from '../models/BachelorProject.js';
import { MAJOR_TO_CATALOGUE, ROLES, STUDENT_ID_REGEX } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { getRequestOptions, requestExtraHours } from './extraHours.service.js';
import { findOpenAdvisingTerm } from './termLookup.js';
import {
  BACHELOR_PROJECT_COURSE_CODE,
  BACHELOR_PROJECT_SEASONS,
  isProjectCourse,
  projectCourseHours,
  projectStanding,
} from './bachelorTerm.js';

// The release rule lives in bachelorTerm.js (shared with the draft, hours and extra-hours services)
export { BACHELOR_PROJECT_COURSE_CODE, isActiveRequest, isProjectActive } from './bachelorTerm.js';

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
// REQ-060: add the bachelor project (Winter or Spring) and up to four courses with it.
// The term it is added to becomes the student's bachelor term (bachelorTerm.js, docs/schema.md "Bachelor term").
// ---------------------------------------------------------------------------------------------------------------

export const MAX_CORE_COURSES = 2;
export const MAX_HUMANITIES_COURSES = 2;

// The workbook lists the humanities: German courses, Seminar, Introduction to Management and Project Management.
// The catalogue types some of them as core (Seminar, Introduction to Management), so they are matched by name.
const HUMANITIES_NAMES = [/^german\b/i, /^seminar$/i, /^introduction to management$/i, /^project management$/i];

export const courseGroup = (course) => {
  if (isProjectCourse(course?.code ?? '')) return null; // the project is never one of its own courses
  if (HUMANITIES_NAMES.some((re) => re.test(String(course?.name ?? '').trim()))) return 'humanities';
  return course?.type === 'core' ? 'core' : null;
};

// At most two core and two humanities courses; any other course is refused.
export function checkProjectCourses(courses) {
  const problems = [];
  const items = [];
  for (const course of courses) {
    if (isProjectCourse(course.code)) {
      problems.push(`${course.code} is the bachelor project itself, so it cannot be picked as one of its courses`);
      continue;
    }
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

async function advisingStudentByCode(studentId) {
  const code = typeof studentId === 'string' ? studentId.trim() : '';
  if (!STUDENT_ID_REGEX.test(code)) throw ApiError.badRequest('Enter a student ID like 64-10001');
  const student = await Student.findOne({ studentId: code }).populate('user', 'fullName role').lean();
  if (!student || student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.notFound('No advising student has this student ID');
  }
  return student;
}

// The term the project is taken in: the term open for advising when it is of that season, otherwise the next term of
// that season that has not started yet. Never a past term. null when that season has no such term yet.
export async function findTermForSeason(season) {
  if (!BACHELOR_PROJECT_SEASONS.includes(season)) throw ApiError.badRequest('Choose Winter or Spring');
  const open = await findOpenAdvisingTerm();
  if (open?.season === season) return open;
  return Term.findOne({ season, termStart: { $gt: new Date() } })
    .sort({ termStart: 1 })
    .lean();
}

const termLabel = (term) => `${term.season} ${term.academicYear}`;

// The courses already in the student's draft for that term. The bachelor term holds only the project's courses, so a
// project cannot be added on top of them.
async function draftCourseCodes(student, term) {
  if (!term) return [];
  const schedule = await AdvisingSchedule.findOne({ student: student._id, term: term._id }, 'entries').lean();
  return [...new Set((schedule?.entries ?? []).map((e) => e.courseCode))];
}

const draftMessageFor = (term, codes) =>
  codes.length
    ? `The ${termLabel(term)} draft already holds ${codes.join(', ')}. In the bachelor term the schedule holds only the project's courses, so remove them from the draft first, then pick them here.`
    : null;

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

// GET: the student's eligibility, their project if any, and the courses that can be picked for a season
export async function getBachelorProjectView(viewer, studentId, { season } = {}) {
  const student = await advisingStudentByCode(studentId);
  const [eligibility, found] = await Promise.all([
    getBachelorProjectEligibility(student),
    BachelorProject.findOne({ student: student._id }).populate('term', 'academicYear season').lean(),
  ]);

  const standing = found ? await projectStanding(found) : null;
  const project = standing?.active ? found : null; // a released project is not shown

  let courseOptions = [];
  let optionsMessage = null;
  let draftMessage = null;
  if (!project && season) {
    const term = await findTermForSeason(season);
    if (!term) {
      optionsMessage = `No ${season} term has been set up yet, so extra courses cannot be picked for ${season}. The project can still be added without courses.`;
    } else {
      draftMessage = draftMessageFor(term, await draftCourseCodes(student, term));
      try {
        // Eslam's list: offered, not passed, not already scheduled
        const options = await getRequestOptions(viewer, student.studentId, {
          termId: String(term._id),
          bachelorProject: true,
        });
        const types = await Course.find({ _id: { $in: options.courses.map((c) => c.id) } }, 'type').lean();
        const typeOf = new Map(types.map((c) => [String(c._id), c.type]));
        courseOptions = options.courses
          .map((c) => ({ ...c, group: courseGroup({ code: c.code, name: c.name, type: typeOf.get(c.id) }) }))
          .filter((c) => c.group);
      } catch (err) {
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
    draftMessage,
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
  if (existing && (await projectStanding(existing)).active) {
    throw ApiError.conflict('This student already has a bachelor project');
  }

  const term = await findTermForSeason(season);

  const ids = [...new Set(courseIds.map(String))];
  if (ids.length && !term) {
    throw ApiError.badRequest(`No ${season} term has been set up yet, so extra courses cannot be requested`);
  }
  const draftMessage = draftMessageFor(term, await draftCourseCodes(student, term));
  if (draftMessage) throw ApiError.conflict(draftMessage);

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
    // The project's own hours count towards the 34-hour maximum, so they come from the catalogue course.
    const projectHours = await projectCourseHours();
    if (projectHours === null) {
      throw ApiError.notFound(`The bachelor project course ${BACHELOR_PROJECT_COURSE_CODE} is not in the catalogue`);
    }
    // A released project's old request is withdrawn, rejected, cancelled or refunded, so it does not block this one
    request = await requestExtraHours(
      viewer,
      student.studentId,
      { termId: String(term._id), courseIds: ids },
      { bachelorProject: true, projectHours },
    );
  }

  // released: its extra-hours request no longer stands, so the new project replaces it
  if (existing) await BachelorProject.deleteOne({ _id: existing._id });

  const project = await BachelorProject.create({
    student: student._id,
    term: term?._id,
    season,
    courses: items,
    extraHoursRequest: request?.id,
    createdBy: viewer._id,
  });

  return presentProject({ ...project.toObject(), term }, request);
}
