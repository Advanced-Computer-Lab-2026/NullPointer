import { CREDIT_HOUR_LIMITS } from '../config/constants.js';
import { codeKey } from '../utils/courseCode.js';
import { buildMandatoryCandidates } from './academicHistory.service.js';

// REQ-079: the checks of a draft that need the student's academic record. Pure (no database).
// The checks of the schedule itself (required slots, unpublished offerings, clashes) stay in
// validateDraft() of advisingSchedule.service.js; this file adds mandatory courses, prerequisites,
// capacity and credit hours. Every issue is { code, message }.

const idOf = (value) => String(value?._id ?? value ?? '');

/**
 * The credit hours this student may register (CREDIT_HOUR_LIMITS, decision 19). null = no limit is known
 * for the student's semester (the workbook has no value below semester 3).
 * Temporary: REQ-059 (Abdulrahman Mohamed) owns the shared allowedCreditHours(student). Switch to it once it is in dev.
 */
export function allowedCreditHours(student) {
  const semester = student?.currentSemester;
  const band = CREDIT_HOUR_LIMITS.allowanceBySemester.find(
    (b) => semester >= b.fromSemester && (b.toSemester === null || semester <= b.toSemester),
  );
  if (!band) return null;
  let hours = Math.min(band.hours, CREDIT_HOUR_LIMITS.maximumHours);
  const { gpaThreshold, reductionPercent } = CREDIT_HOUR_LIMITS.probation;
  if (typeof student.gpa === 'number' && student.gpa >= gpaThreshold) {
    hours -= Math.ceil((hours * reductionPercent) / 100); // 25% fewer hours, rounded up
  }
  return hours;
}

/**
 * Issues that need the academic record.
 * `records` = the student's AcademicRecord rows; `offeringsById`/`coursesById` = the term's offerings and their courses.
 */
export function academicIssues({
  student,
  schedule,
  term,
  records = [],
  offeringsById,
  coursesById,
}) {
  const issues = [];
  const entries = schedule.entries ?? [];

  // The picked courses (one per offering), with their catalogue course.
  const picked = new Map();
  for (const entry of entries) {
    const offering = offeringsById.get(idOf(entry.offering));
    const course = offering ? coursesById.get(idOf(offering.course)) : null;
    picked.set(idOf(entry.offering), { offering, course, code: course?.code ?? entry.courseCode });
  }
  const pickedCodes = new Set([...picked.values()].map((p) => codeKey(p.code)));

  // Missing mandatory courses: failed or unattended (REQ-061), offered and published this term, but not picked.
  const offeredCodes = new Set(
    [...offeringsById.values()]
      .filter((o) => o.isPublished && idOf(o.term) === idOf(term))
      .map((o) => coursesById.get(idOf(o.course))?.code)
      .filter(Boolean)
      .map(codeKey),
  );
  for (const c of buildMandatoryCandidates(student, records).courses) {
    const key = codeKey(c.courseCode);
    if (offeredCodes.has(key) && !pickedCodes.has(key)) {
      issues.push({
        code: 'MANDATORY_MISSING',
        message: `${c.courseCode} is mandatory (${c.reason}) and offered this term, but it is not in the schedule`,
      });
    }
  }

  // Prerequisites: each one must be passed or being taken now (its result is not out yet).
  const done = new Set(
    records
      .filter((r) => ['passed', 'current'].includes(r.status))
      .map((r) => codeKey(r.courseCode)),
  );
  for (const { course, code } of picked.values()) {
    const missing = (course?.prerequisites ?? []).filter((p) => !done.has(codeKey(p)));
    if (missing.length) {
      issues.push({
        code: 'PREREQUISITE',
        message: `${code} needs ${missing.join(', ')}, which the student has not passed`,
      });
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

  // Credit hours. Approved extra hours (REQ-083) are added here once that feature exists.
  const total = [...picked.values()].reduce((sum, p) => sum + (p.course?.creditHours ?? 0), 0);
  const allowed = allowedCreditHours(student);
  if (allowed !== null && total > allowed) {
    issues.push({
      code: 'CREDIT_HOURS',
      message: `${total} credit hours picked, but this student may register at most ${allowed}`,
    });
  }
  return issues;
}
