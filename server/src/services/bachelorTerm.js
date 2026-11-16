import BachelorProject from '../models/BachelorProject.js';
import Course from '../models/Course.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { EXTRA_HOURS_DECISION, SETTLEMENT_STATUS, TERM_SEASONS } from '../config/constants.js';
import { CODE_COLLATION, codeKey } from '../utils/courseCode.js';

// REQ-060: the "bachelor term" rule (docs/schema.md, "Bachelor term").
// A student with an active bachelor project takes, in the project's term, ONLY the project and the courses of its
// extra-hours request (at most two core and two humanities, all charged as extra hours). Those courses enter the
// draft only once the Coordinator approved the request (REQ-087); processing still waits for the payment choice.
// Every feature that adds courses to a term or counts a term's hours calls bachelorTermOf() and follows it.
// This file only reads the database and imports no other service, so any service may import it.

// The project is a catalogue course (seed 03); its credit hours count towards the 34-hour maximum.
export const BACHELOR_PROJECT_COURSE_CODE = 'CSEN 6801';

// The project is taken in Winter or Spring, never in Summer (the first two entries of TERM_SEASONS).
export const BACHELOR_PROJECT_SEASONS = TERM_SEASONS.slice(0, 2);

const idOf = (value) => String(value?._id ?? value ?? '');

export const isProjectCourse = (code) => codeKey(code) === codeKey(BACHELOR_PROJECT_COURSE_CODE);

// A project added with an extra-hours request only stands while that request stands: pending or approved, and not
// cancelled or refunded later (the same rule as ACTIVE in extraHours.service.js).
export const isActiveRequest = (request) =>
  [EXTRA_HOURS_DECISION.PENDING, EXTRA_HOURS_DECISION.APPROVED].includes(request?.status) &&
  ![SETTLEMENT_STATUS.CANCELLED, SETTLEMENT_STATUS.REFUNDED].includes(request?.settlement?.status);

// The project's extra-hours request (null when it has no courses) and whether the project still stands.
export async function projectStanding(project) {
  if (!project.extraHoursRequest) return { request: null, active: true }; // no courses: it depends on no request
  const request = await ExtraHoursRequest.findById(project.extraHoursRequest, 'status settlement').lean();
  return { request, active: Boolean(request) && isActiveRequest(request) };
}

export const isProjectActive = async (project) => (await projectStanding(project)).active;

// The project course's credit hours from the catalogue; null when the course is missing.
export async function projectCourseHours() {
  const course = await Course.findOne({ code: BACHELOR_PROJECT_COURSE_CODE })
    .collation(CODE_COLLATION)
    .select('creditHours')
    .lean();
  return course ? Number(course.creditHours ?? 0) : null;
}

// Is this the project's term? A project saved before its season had a term matches that season's term that starts
// after the project was added.
function isProjectTerm(project, term) {
  if (project.term) return idOf(project.term) === idOf(term);
  if (project.season !== term.season) return false;
  return !term.termStart || !project.createdAt || new Date(term.termStart) >= new Date(project.createdAt);
}

/**
 * The bachelor term of this student, or null when `term` is a normal term for them.
 * Returns { projectId, projectHours, courseCodes, requestStatus, approved, allowedCodes } where `allowedCodes` are
 * the courses that may be in the draft now (the project's courses once its request is approved, otherwise none).
 */
export async function bachelorTermOf(studentId, term) {
  if (!studentId || !term) return null;
  const project = await BachelorProject.findOne({ student: idOf(studentId) }).lean();
  if (!project || !isProjectTerm(project, term)) return null;
  const { request, active } = await projectStanding(project);
  if (!active) return null; // released: its request was withdrawn, rejected, cancelled or refunded

  const courseCodes = (project.courses ?? []).map((c) => c.courseCode);
  const approved = request?.status === EXTRA_HOURS_DECISION.APPROVED;
  return {
    projectId: idOf(project._id),
    projectHours: (await projectCourseHours()) ?? 0,
    courseCodes,
    requestStatus: request?.status ?? null,
    approved,
    allowedCodes: approved ? courseCodes : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Pure checks (no database) for the draft schedule. `bachelor` is what bachelorTermOf() returned.
// ---------------------------------------------------------------------------------------------------------------

const projectCoursesText = (bachelor) =>
  bachelor.courseCodes.length ? bachelor.courseCodes.join(', ') : 'none';

// The reason a draft save may not add these entries in the bachelor term, or null. Only NEW courses are checked, so
// removing courses is always possible. `before` are the draft's entries before the save.
export function bachelorAddProblem(bachelor, before = [], entries = []) {
  if (!bachelor) return null;
  const had = new Set(before.map((e) => codeKey(e.courseCode)));
  const allowed = new Set(bachelor.allowedCodes.map(codeKey));
  const added = entries.find((e) => !had.has(codeKey(e.courseCode)) && !allowed.has(codeKey(e.courseCode)));
  if (!added) return null;

  const isProjectPick = bachelor.courseCodes.some((code) => codeKey(code) === codeKey(added.courseCode));
  if (isProjectPick) {
    return `${added.courseCode} can be added once the Coordinator approves the bachelor project's extra-hours request`;
  }
  return (
    `${added.courseCode} cannot be added: this is the student's bachelor term, so the schedule holds only the ` +
    `bachelor project's courses (${projectCoursesText(bachelor)}). Pick courses on the Bachelor project page`
  );
}

// The validation issues of a draft in the bachelor term: every course that is not one of the project's approved
// courses. [{ code: 'BACHELOR_TERM', message }]
export function bachelorTermIssues(bachelor, entries = []) {
  if (!bachelor) return [];
  const allowed = new Set(bachelor.allowedCodes.map(codeKey));
  const seen = new Set();
  const issues = [];
  for (const entry of entries) {
    const key = codeKey(entry.courseCode);
    if (seen.has(key) || allowed.has(key)) continue;
    seen.add(key);
    issues.push({
      code: 'BACHELOR_TERM',
      message: bachelor.courseCodes.some((code) => codeKey(code) === key)
        ? `${entry.courseCode} waits for the Coordinator to approve the bachelor project's extra-hours request`
        : `${entry.courseCode} is not one of the bachelor project's courses (${projectCoursesText(bachelor)}). ` +
          'Remove it: in the bachelor term only the project and its courses are taken',
    });
  }
  return issues;
}

// A mandatory course in the bachelor term can only be taken as one of the project's courses.
export function isOutsideProject(bachelor, courseCode) {
  return Boolean(bachelor) && !bachelor.courseCodes.some((code) => codeKey(code) === codeKey(courseCode));
}

// What the hours summary (REQ-073) and the eligible-courses panel (REQ-070) show about the bachelor term.
export const bachelorTermView = (bachelor) =>
  bachelor && {
    courseCode: BACHELOR_PROJECT_COURSE_CODE,
    projectHours: bachelor.projectHours,
    courseCodes: bachelor.courseCodes,
    requestStatus: bachelor.requestStatus,
    approved: bachelor.approved,
    message: bachelor.approved
      ? `This is the student's bachelor term. Only the bachelor project's courses can be taken: ${projectCoursesText(bachelor)}.`
      : bachelor.courseCodes.length
        ? `This is the student's bachelor term. The bachelor project's courses (${projectCoursesText(bachelor)}) can be added once the Coordinator approves their extra-hours request.`
        : "This is the student's bachelor term. The bachelor project was added without other courses, so no course can be added.",
  };
