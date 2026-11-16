import { codeKey } from '../utils/courseCode.js';

// REQ-071/079: the validation issues of the courses an advisor added to a draft (REQ-071). Pure, no database, so the
// draft's validation (validateDraft) can use it without importing the add/remove service.
//   ADDED_NO_SLOTS    the course is in the schedule but none of its slots is picked yet (REQ-075/076)
//   ADDED_NOT_OFFERED the course is no longer a published offering of the term: it must be removed
// `catalogue` is { offeringsById, coursesById }, as in validateDraft.

const idOf = (value) => String(value?._id ?? value ?? '');

export function addedCourseIssues(schedule, term, { offeringsById, coursesById }) {
  const added = schedule.addedCourses ?? [];
  if (!added.length) return [];

  const offered = new Set();
  for (const offering of offeringsById.values()) {
    if (!offering.isPublished || idOf(offering.term) !== idOf(term)) continue;
    const code = coursesById.get(idOf(offering.course))?.code;
    if (code) offered.add(codeKey(code));
  }
  const picked = new Set((schedule.entries ?? []).map((entry) => codeKey(entry.courseCode)));

  const issues = [];
  for (const code of added) {
    const key = codeKey(code);
    if (!offered.has(key)) {
      issues.push({
        code: 'ADDED_NOT_OFFERED',
        message: `${code} was added to the schedule but is not a published offering in this term: remove it`,
      });
    } else if (!picked.has(key)) {
      issues.push({ code: 'ADDED_NO_SLOTS', message: `${code} was added to the schedule: pick its slots` });
    }
  }
  return issues;
}
