// REQ-073: the credit hours shown while an advisor builds a schedule. Pure functions, so the numbers update while
// the advisor picks slots, before anything is saved.

const keyOf = (code) => String(code).trim().toLowerCase();
const sum = (values) => [...values].reduce((total, value) => total + value, 0);

/**
 * Selected, allowed, extra and remaining hours.
 *  - allowedHours: what the server calculated for the student (REQ-059)
 *  - candidates: the mandatory candidates; the ones with `selected: true` count, even before they have slots
 *  - offerings and entries: the courses picked in the editor (an entry is one picked slot)
 * A course counts once, however many slots it has and whether it is mandatory or not.
 */
export function summarizeHours({ allowedHours = 0, candidates = [], offerings = [], entries = [] }) {
  const hoursByCourse = new Map();
  const mandatory = new Map();
  for (const course of candidates) {
    if (!course.selected) continue;
    const hours = course.creditHours ?? 0;
    mandatory.set(keyOf(course.courseCode), hours);
    hoursByCourse.set(keyOf(course.courseCode), hours);
  }
  const offeringsById = new Map(offerings.map((offering) => [offering.id, offering]));
  for (const entry of entries) {
    const offering = offeringsById.get(entry.offeringId);
    if (!offering) continue;
    const key = keyOf(offering.code);
    if (!hoursByCourse.has(key)) hoursByCourse.set(key, offering.creditHours ?? 0);
  }

  const selected = sum(hoursByCourse.values());
  const mandatoryHours = sum(mandatory.values());
  return {
    allowed: allowedHours,
    selected,
    mandatory: mandatoryHours,
    other: selected - mandatoryHours,
    extra: Math.max(0, selected - allowedHours),
    remaining: Math.max(0, allowedHours - selected),
    // REQ-063: when the mandatory courses use all the allowed hours, nothing else fits without approved extra hours
    mandatoryUsesAllHours: allowedHours > 0 && mandatoryHours >= allowedHours,
  };
}
