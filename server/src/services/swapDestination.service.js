import Schedule from '../models/Schedule.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import { TEMPLATE_STATUSES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { findSlot, loadOfferings, templatePicks } from './scheduleSessions.service.js';

// REQ-034: a normal student views the groups they could swap their whole schedule into.
// Groups (published templates) are compared, not individual students.

// Finds the Student profile of a logged-in user, or throws 404.
async function findStudentForUser(userId) {
  const student = await Student.findOne({ user: userId }).select('_id').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  return student;
}

// Lists the terms in which the student has a standard schedule, newest termStart first.
export async function listMyScheduleTerms(userId) {
  const student = await findStudentForUser(userId);
  const schedules = await Schedule.find({ student: student._id }).select('term groupNumber').lean();
  const groupByTerm = new Map(
    schedules.map((schedule) => [String(schedule.term), schedule.groupNumber]),
  );
  const terms = await Term.find({ _id: { $in: [...groupByTerm.keys()] } })
    .select('academicYear season')
    .sort({ termStart: -1 })
    .lean();
  return terms.map((term) => ({
    _id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    groupNumber: groupByTerm.get(String(term._id)),
  }));
}

// PROVISIONAL rule, pending confirmation by the PO (see .claude/notes/context.md, REQ-034):
// (a) the student's own group is excluded; (b) a group of another major or semester counts when
// its course-code set is identical. Change only this predicate if the PO decides otherwise.
// Both arguments are { templateId, subjectKeys } with sorted, de-duplicated subjectKeys.
export function isEligibleDestination(own, candidate) {
  if (String(candidate.templateId) === String(own.templateId)) return false;
  if (candidate.subjectKeys.length !== own.subjectKeys.length) return false;
  return candidate.subjectKeys.every((key, index) => key === own.subjectKeys[index]);
}

// Marks a subject whose offering (or its course) no longer resolves, so it never matches another.
const MISSING_SUBJECT_PREFIX = 'missing:';

// Sorted, de-duplicated subject keys of a template: the course code of each offering, or a unique
// missing marker for an offering that no longer resolves. Read from the already loaded offerings.
function templateSubjectKeys(template, offeringsById) {
  // Maps one saved course to its code, or to a marker unique to that offering id.
  const keys = template.courses.map(
    (course) =>
      offeringsById.get(String(course.offering))?.course?.code ??
      `${MISSING_SUBJECT_PREFIX}${course.offering}`,
  );
  return [...new Set(keys)].sort();
}

// The comparison input for one template, used by isEligibleDestination.
function subjectsOf(template, offeringsById) {
  return { templateId: template._id, subjectKeys: templateSubjectKeys(template, offeringsById) };
}

// A template's sessions in the getScheduleSessions shape; a pick whose offering or slot is gone
// is left out.
function templateSessions(template, offeringsById) {
  // Turns one pick into a session, or into nothing when its offering or slot no longer exists.
  return templatePicks(template).flatMap((pick) => {
    const offering = offeringsById.get(String(pick.offering));
    const slot = findSlot(offering, pick.slotId);
    if (!slot) return [];
    return [
      {
        offering: offering._id,
        courseCode: offering.course?.code ?? null,
        slotType: slot.type,
        slotId: slot._id,
        week: pick.week,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
      },
    ];
  });
}

// The response view of one group: identity, course codes and complete weekly sessions. Missing
// markers are internal to the comparison and never shown to the student.
function groupView(template, subjectKeys, offeringsById) {
  return {
    templateId: template._id,
    major: template.major,
    semester: template.semester,
    groupNumber: template.groupNumber,
    courseCodes: subjectKeys.filter((key) => !key.startsWith(MISSING_SUBJECT_PREFIX)),
    sessions: templateSessions(template, offeringsById),
  };
}

// Orders destination groups by major, then semester, then group number.
function compareGroups(a, b) {
  return a.major.localeCompare(b.major) || a.semester - b.semester || a.groupNumber - b.groupNumber;
}

// The student's current group in a term and every published group with exactly the same subjects.
export async function getSwapDestinations(userId, termId) {
  const term = await Term.findById(termId).select('academicYear season').lean();
  if (!term) throw ApiError.notFound('Term not found');

  const student = await findStudentForUser(userId);
  const schedule = await Schedule.findOne({ student: student._id, term: term._id })
    .select('template')
    .lean();
  if (!schedule) throw ApiError.notFound('You do not have a standard schedule in this term');

  const ownTemplate = schedule.template
    ? await ScheduleTemplate.findById(schedule.template).lean()
    : null;
  if (!ownTemplate) throw ApiError.conflict("Your group's template no longer exists");

  // All published groups of the term, then all their offerings, each with one query.
  const publishedTemplates = await ScheduleTemplate.find({
    term: term._id,
    status: TEMPLATE_STATUSES.PUBLISHED,
  }).lean();
  const offeringIds = new Set(
    [ownTemplate, ...publishedTemplates].flatMap((template) =>
      template.courses.map((course) => String(course.offering)),
    ),
  );
  const offeringsById = await loadOfferings([...offeringIds]);

  const own = subjectsOf(ownTemplate, offeringsById);
  const currentGroup = groupView(ownTemplate, own.subjectKeys, offeringsById);
  const destinations = publishedTemplates
    .map((template) => ({ template, candidate: subjectsOf(template, offeringsById) }))
    .filter(({ candidate }) => isEligibleDestination(own, candidate))
    .map(({ template, candidate }) => groupView(template, candidate.subjectKeys, offeringsById))
    .sort(compareGroups);

  return {
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    currentGroup,
    destinations,
  };
}
