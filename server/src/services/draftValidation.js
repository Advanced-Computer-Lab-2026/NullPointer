import { codeKey } from '../utils/courseCode.js';
import { RECORD_STATUSES } from '../config/constants.js';
import { isForMajor } from './eligibleCourses.service.js';

// REQ-079: the checks of a draft that are not covered elsewhere. Pure (no database). Every issue is { code, message }.
// validateDraft() of advisingSchedule.service.js also checks the required slots, unpublished offerings and clashes,
// and the mandatory courses (REQ-063, advisingCourses.service.js). The credit hours above the allowance (REQ-059/063)
// and open requests are processing blockers there.
// The course checks repeat the eligibility rules of REQ-070 (eligibleCourses.service.js) for every course in the draft,
// so a course that was assigned before it stopped being eligible (or before REQ-071 existed) is still reported.

const idOf = (value) => String(value?._id ?? value ?? '');
const [PASSED, , CURRENT] = RECORD_STATUSES; // 'passed', 'failed', 'current', 'unattended'

/**
 * Prerequisites, courses already passed, the student's major, the term's season, and capacity of the picked courses.
 * `records` = the student's AcademicRecord rows (null = not loaded: the record checks are skipped);
 * `term` = the draft's term (without it the season is not checked);
 * `student` = the student (without it the major is not checked);
 * `offeringsById`/`coursesById` = the term's offerings and their courses.
 */
export function academicIssues({
  schedule,
  term = null,
  student = null,
  records = null,
  offeringsById,
  coursesById,
}) {
  const issues = [];
  const entries = schedule.entries ?? [];

  // Each course of the draft once, with its catalogue entry.
  const courses = [];
  const seen = new Set();
  for (const entry of entries) {
    const offeringId = idOf(entry.offering);
    if (seen.has(offeringId)) continue;
    seen.add(offeringId);
    const offering = offeringsById.get(offeringId);
    const course = offering ? coursesById.get(idOf(offering.course)) : null;
    courses.push({ code: course?.code ?? entry.courseCode, course });
  }

  if (records) {
    const keysWith = (status) =>
      new Set(
        records
          .filter((r) => r.status === status)
          .map((r) => codeKey(r.course?.code ?? r.courseCode)),
      );
    const passed = keysWith(PASSED);
    const current = keysWith(CURRENT);
    // Prerequisites: each one must be passed or being taken now (its result is not out yet).
    const done = new Set([...passed, ...current]);
    for (const { code, course } of courses) {
      // REQ-070: a completed course is not taken again. A course with a `current` record is not reported: the
      // records mark the courses of the term being advised as current (seeds/eval/records.js), so it is not a repeat.
      if (passed.has(codeKey(code))) {
        issues.push({
          code: 'ALREADY_PASSED',
          message: `${code} was already passed by the student: remove it`,
        });
        continue;
      }
      const missing = (course?.prerequisites ?? []).filter((p) => !done.has(codeKey(p)));
      if (missing.length) {
        issues.push({
          code: 'PREREQUISITE',
          message: `${code} needs ${missing.join(', ')}, which the student has not passed`,
        });
      }
    }
  }

  // REQ-070: only courses of the student's major
  if (student) {
    for (const { code, course } of courses) {
      if (course && !isForMajor(course, student)) {
        issues.push({
          code: 'NOT_FOR_MAJOR',
          message: `${code} is not a course of the student's major (${student.major}): remove it`,
        });
      }
    }
  }

  // REQ-070: only courses offered in the term's season
  if (term?.season) {
    for (const { code, course } of courses) {
      const seasons = course?.offeringSeasons ?? [];
      if (seasons.length && !seasons.includes(term.season)) {
        issues.push({
          code: 'NOT_IN_SEASON',
          message: `${code} is not offered in ${term.season} (only ${seasons.join(', ')}): remove it`,
        });
      }
    }
  }

  // Capacity: a slot can never hold more students than its capacity.
  for (const entry of entries) {
    const offering = offeringsById.get(idOf(entry.offering));
    const slot = offering?.slots?.find((s) => idOf(s) === idOf(entry.slotId));
    if (slot && (slot.assignedCount ?? 0) > slot.maxCapacity) {
      issues.push({
        code: 'CAPACITY',
        message: `${entry.courseCode} ${slot.type} ${slot.groupNumber} is over capacity (${slot.assignedCount} of ${slot.maxCapacity})`,
      });
    }
  }
  return issues;
}
