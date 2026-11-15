import { codeKey } from '../utils/courseCode.js';

// REQ-079: the checks of a draft that are not covered elsewhere. Pure (no database). Every issue is { code, message }.
// validateDraft() of advisingSchedule.service.js also checks the required slots, unpublished offerings and clashes,
// and the mandatory courses (REQ-063, advisingCourses.service.js). The credit hours above the allowance (REQ-059/063)
// and open requests are processing blockers there.

const idOf = (value) => String(value?._id ?? value ?? '');

/**
 * Prerequisites and capacity of the picked courses.
 * `records` = the student's AcademicRecord rows (null = not loaded: the prerequisites are not checked);
 * `offeringsById`/`coursesById` = the term's offerings and their courses.
 */
export function academicIssues({ schedule, records = null, offeringsById, coursesById }) {
  const issues = [];
  const entries = schedule.entries ?? [];

  // Prerequisites: each one must be passed or being taken now (its result is not out yet).
  if (records) {
    const done = new Set(
      records
        .filter((r) => ['passed', 'current'].includes(r.status))
        .map((r) => codeKey(r.course?.code ?? r.courseCode)),
    );
    const checked = new Set();
    for (const entry of entries) {
      const offeringId = idOf(entry.offering);
      if (checked.has(offeringId)) continue;
      checked.add(offeringId);
      const offering = offeringsById.get(offeringId);
      const course = offering ? coursesById.get(idOf(offering.course)) : null;
      const missing = (course?.prerequisites ?? []).filter((p) => !done.has(codeKey(p)));
      if (missing.length) {
        issues.push({
          code: 'PREREQUISITE',
          message: `${course?.code ?? entry.courseCode} needs ${missing.join(', ')}, which the student has not passed`,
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
