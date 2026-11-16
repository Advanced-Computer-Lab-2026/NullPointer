// REQ-073: the credit hours shown while an advisor builds a schedule. Pure functions, so the numbers update while
// the advisor picks slots, before anything is saved.

const keyOf = (code) => String(code).trim().toLowerCase();
const sum = (values) => [...values].reduce((total, value) => total + value, 0);

/**
 * Selected, allowed, extra and remaining hours.
 *  - allowedHours: what the server calculated for the student (REQ-059); null when there is none (semesters 1 and 2,
 *    or not loaded), then `allowed`, `extra` and `remaining` are null too
 *  - candidates: the mandatory candidates; the ones with `selected: true` count, even before they have slots
 *  - offerings and entries: the courses picked in the editor (an entry is one picked slot)
 *  - bachelorProject: the server's bachelor term (REQ-060), null in a normal term. In the bachelor term the project's
 *    hours are selected too, and every other course hour is an extra hour (all of them, docs/schema.md "Bachelor term")
 * A course counts once, however many slots it has and whether it is mandatory or not.
 */
export function summarizeHours({
  allowedHours = null,
  candidates = [],
  offerings = [],
  entries = [],
  bachelorProject = null,
  extraCourses = [],
}) {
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

  // REQ-071: a course added to the draft counts from the moment it is added, before its slots are picked
  for (const course of extraCourses) {
    const key = keyOf(course.courseCode);
    if (!hoursByCourse.has(key)) hoursByCourse.set(key, course.creditHours ?? 0);
  }

  const courseHours = sum(hoursByCourse.values());
  const mandatoryHours = sum(mandatory.values());
  const known = typeof allowedHours === 'number';

  if (bachelorProject) {
    const projectHours = bachelorProject.projectHours ?? 0;
    return {
      allowed: known ? allowedHours : null,
      selected: projectHours + courseHours,
      mandatory: mandatoryHours,
      other: courseHours - mandatoryHours,
      project: projectHours,
      extra: courseHours, // every course taken with the project is an extra hour
      remaining: known ? 0 : null, // the term holds only the project and its courses
      mandatoryUsesAllHours: false,
    };
  }

  const selected = courseHours;
  return {
    allowed: known ? allowedHours : null,
    selected,
    mandatory: mandatoryHours,
    other: selected - mandatoryHours,
    project: null,
    extra: known ? Math.max(0, selected - allowedHours) : null,
    remaining: known ? Math.max(0, allowedHours - selected) : null,
    // REQ-063: when the mandatory courses use all the allowed hours, nothing else fits without approved extra hours
    mandatoryUsesAllHours: known && allowedHours > 0 && mandatoryHours >= allowedHours,
  };
}
