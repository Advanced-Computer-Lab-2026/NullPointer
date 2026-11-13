import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';

// REQ-103 and REQ-104: the terms a plan can use, and the checks of the terms an advisor sends. Nothing is placed
// here: the advisor chooses the term of every course, these functions only say which terms exist and whether the
// choice is allowed. Pure: no database.

// The program is 5 years = 10 semesters. Odd semesters are in Winter, even ones in Spring, and one Summer follows
// each Spring. A Summer is not a semester of its own: it keeps the number of the Spring before it.
export const PROGRAM_SEMESTERS = 10;

// "Winter 9", "Summer 10": how a term is named in messages and on the page.
export const termLabel = (term) => `${term.season} ${term.semester}`;

const keyOf = (term) => `${term.season}|${term.semester}`;

// A plan covers only the next 3 terms after the one the student is in now.
export const PLAN_TERM_COUNT = 3;

// The next PLAN_TERM_COUNT terms of a student in `currentSemester`, in order. `currentSeason` is the season of the term
// the student is in now (Winter, Spring or Summer). The Summer of the current year is still ahead only when the student
// is in Spring now: an even semester alone is not enough. There is no last semester: a student may go past semester 10.
// Examples: Winter 7 -> Spring 8, Summer 8, Winter 9. Spring 8 -> Summer 8, Winter 9, Spring 10.
// Summer 10 -> Winter 11, Spring 12, Summer 12.
export function remainingTerms(currentSemester, currentSeason) {
  const terms = [];
  if (currentSeason === 'Spring' && currentSemester % 2 === 0) {
    terms.push({ season: 'Summer', semester: currentSemester });
  }
  for (let semester = currentSemester + 1; terms.length < PLAN_TERM_COUNT; semester += 1) {
    if (semester % 2 === 1) terms.push({ season: 'Winter', semester });
    else terms.push({ season: 'Spring', semester }, { season: 'Summer', semester });
  }
  return terms.slice(0, PLAN_TERM_COUNT);
}

// The status of a failed remaining course (one of RECORD_STATUSES). Only a failed course can be covered by an exit exam.
const FAILED = 'failed';

// True when an approved exit exam for `exitExamCourseCode` may replace a course of this plan: the course is a FAILED
// remaining course of the student and it is not placed in any of `terms` (a course in a term needs no exit exam).
export function exitExamCovers({ exitExamCourseCode, remainingCourses, terms }) {
  if (!exitExamCourseCode) return false;
  const key = codeKey(exitExamCourseCode);
  const course = remainingCourses.find((item) => codeKey(item.code) === key);
  if (!course || course.status !== FAILED) return false;
  return !terms.some((term) => (term.courseCodes ?? []).some((code) => codeKey(code) === key));
}

// requestedTerms: [{ season, semester, courseCodes: [...] }]. Order and credit hours are always worked out here.
// plannedTerms: the student's remaining terms in order, each with its credit-hour `limit` ([{ season, semester, limit }]).
// requireComplete: every remaining course must be placed (REQ-103, REQ-104 and REQ-107). Without it the plan may be
// unfinished.
// exitExamCourseCode: the course of an approved exit exam. It may stay unplaced only if it is the failed course.
// Returns { terms, exitExamCourseCode }; the second value is the course the exit exam really replaced, or null.
export function checkPlanTerms({
  requestedTerms,
  remainingCourses,
  plannedTerms,
  requireComplete = false,
  exitExamCourseCode = null,
}) {
  const problems = [];
  const byKey = new Map(remainingCourses.map((course) => [codeKey(course.code), course]));
  const termIndex = new Map(plannedTerms.map((term, index) => [keyOf(term), index]));
  const placedIn = new Map(); // course key -> index of the planned term it is placed in
  const coursesByTerm = plannedTerms.map(() => []);

  const seenTerms = new Set();
  for (const term of requestedTerms) {
    if (!termIndex.has(keyOf(term))) {
      problems.push(`${termLabel(term)} is not one of the remaining terms of this student`);
    } else if (seenTerms.has(keyOf(term))) {
      problems.push(`${termLabel(term)} appears more than once`);
    }
    seenTerms.add(keyOf(term));
  }

  // 1. Every code must be a remaining course of this student, placed only once.
  plannedTerms.forEach((planned, index) => {
    const requested = requestedTerms.filter((term) => keyOf(term) === keyOf(planned));
    for (const code of requested.flatMap((term) => term.courseCodes ?? [])) {
      const course = byKey.get(codeKey(code));
      if (!course) {
        problems.push(`${code} is not a remaining course of this student`);
      } else if (placedIn.has(codeKey(course.code))) {
        problems.push(`${course.code} is placed more than once`);
      } else {
        placedIn.set(codeKey(course.code), index);
        coursesByTerm[index].push(course);
      }
    }
  });

  // 2. Hours, offering season and prerequisite order of every placed course.
  plannedTerms.forEach((planned, index) => {
    const placed = coursesByTerm[index];
    const hours = placed.reduce((sum, course) => sum + course.creditHours, 0);
    if (hours > planned.limit) {
      problems.push(
        `${termLabel(planned)} has ${hours} credit hours, which is above its limit of ${planned.limit} credit hours`,
      );
    }

    for (const course of placed) {
      if (!(course.offeringSeasons ?? []).includes(planned.season)) {
        problems.push(`${course.code} is not offered in ${planned.season}`);
      }
      for (const prerequisite of course.prerequisites ?? []) {
        const key = codeKey(prerequisite);
        if (!byKey.has(key)) continue; // already passed or being taken now
        const at = placedIn.get(key);
        if (at === undefined) {
          problems.push(
            `${course.code} needs ${prerequisite}, which is not placed in an earlier term`,
          );
        } else if (at >= index) {
          problems.push(`${course.code} must come after its prerequisite ${prerequisite}`);
        }
      }
    }
  });

  // 3. Completeness: only the failed course of an approved exit exam may stay unplaced.
  let coveredByExitExam = null;
  if (requireComplete) {
    const exitKey = exitExamCourseCode ? codeKey(exitExamCourseCode) : null;
    const unassigned = [];
    for (const course of remainingCourses) {
      if (placedIn.has(codeKey(course.code))) continue;
      if (exitKey && codeKey(course.code) === exitKey && course.status === FAILED) {
        coveredByExitExam = course;
      } else {
        unassigned.push(course.code);
      }
    }
    if (unassigned.length > 0) {
      problems.push(`these remaining courses are not assigned to a term: ${unassigned.join(', ')}`);
    }
  }

  if (problems.length > 0) {
    throw ApiError.badRequest(`Cannot save the plan: ${problems.join('; ')}`);
  }

  // 4. Empty terms are dropped; the others keep the order of the timeline.
  const terms = [];
  plannedTerms.forEach((planned, index) => {
    const courses = [...coursesByTerm[index]].sort((a, b) => a.code.localeCompare(b.code));
    if (courses.length === 0) return;
    terms.push({
      order: terms.length + 1,
      season: planned.season,
      semester: planned.semester,
      courseCodes: courses.map((course) => course.code),
      creditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
    });
  });

  return { terms, exitExamCourseCode: coveredByExitExam ? coveredByExitExam.code : null };
}
