import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';

// REQ-103 and REQ-104: checks the terms an advisor sends and returns them ready to save. Nothing is placed here:
// the advisor chooses the term of every course, this function only says whether the choice is allowed.
//
// requestedTerms: [{ season, courseCodes: [...] }]. Order and credit hours are always worked out here, never trusted.
// requireComplete: every remaining course must be placed (REQ-103 and REQ-107). Without it the plan may be unfinished.
// exitExamCourseCode: the course of an approved exit exam. It may stay unplaced only if it is the failed course.
// Returns { terms, exitExamCourseCode }; the second value is the course the exit exam really replaced, or null.
export function checkPlanTerms({
  requestedTerms,
  remainingCourses,
  seasons,
  limitFor,
  requireComplete = false,
  exitExamCourseCode = null,
}) {
  const problems = [];
  const byKey = new Map(remainingCourses.map((course) => [codeKey(course.code), course]));
  const placedIn = new Map(); // course key -> index of the season it is placed in
  const coursesBySeason = seasons.map(() => []);

  const seenSeasons = new Set();
  for (const term of requestedTerms) {
    if (!seasons.includes(term.season)) {
      problems.push(`${term.season} is not one of the planned terms (${seasons.join(', ')})`);
    } else if (seenSeasons.has(term.season)) {
      problems.push(`${term.season} appears more than once`);
    }
    seenSeasons.add(term.season);
  }

  // 1. Every code must be a remaining course of this student, placed only once.
  seasons.forEach((season, index) => {
    const requested = requestedTerms.filter((term) => term.season === season);
    for (const code of requested.flatMap((term) => term.courseCodes ?? [])) {
      const course = byKey.get(codeKey(code));
      if (!course) {
        problems.push(`${code} is not a remaining course of this student`);
      } else if (placedIn.has(codeKey(course.code))) {
        problems.push(`${course.code} is placed more than once`);
      } else {
        placedIn.set(codeKey(course.code), index);
        coursesBySeason[index].push(course);
      }
    }
  });

  // 2. Hours, offering season and prerequisite order of every placed course.
  seasons.forEach((season, index) => {
    const placed = coursesBySeason[index];
    const hours = placed.reduce((sum, course) => sum + course.creditHours, 0);
    const limit = limitFor(index + 1, season);
    if (hours > limit) problems.push(`${season} has ${hours} credit hours, above the limit of ${limit}`);

    for (const course of placed) {
      if (!(course.offeringSeasons ?? []).includes(season)) {
        problems.push(`${course.code} is not offered in ${season}`);
      }
      for (const prerequisite of course.prerequisites ?? []) {
        const key = codeKey(prerequisite);
        if (!byKey.has(key)) continue; // already passed or being taken now
        const at = placedIn.get(key);
        if (at === undefined) {
          problems.push(`${course.code} needs ${prerequisite}, which is not placed in an earlier term`);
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
      if (exitKey && codeKey(course.code) === exitKey && course.status === 'failed') {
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

  // 4. Empty terms are dropped.
  const terms = [];
  seasons.forEach((season, index) => {
    const courses = [...coursesBySeason[index]].sort((a, b) => a.code.localeCompare(b.code));
    if (courses.length === 0) return;
    terms.push({
      order: terms.length + 1,
      season,
      courseCodes: courses.map((course) => course.code),
      creditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
    });
  });

  return { terms, exitExamCourseCode: coveredByExitExam ? coveredByExitExam.code : null };
}