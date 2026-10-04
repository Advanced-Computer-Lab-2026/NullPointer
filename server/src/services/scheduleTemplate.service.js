import ScheduleTemplate from '../models/ScheduleTemplate.js';
import Offering from '../models/Offering.js';
import Course from '../models/Course.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { TEMPLATE_STATUSES } from '../config/constants.js';
import { getCourseHours, sessionPlan, validateTemplate } from './scheduleTemplateRules.js';
import { findTemplatesInUse } from './templateUsage.js';

const COURSE_FIELDS = 'code name lectureHours tutorialHours labHours';
const IN_USE_MESSAGE = 'This template is already assigned to students and can no longer be edited';
const CHANGED_MEANWHILE_MESSAGE =
  'This template was changed by someone else meanwhile. Reload and try again';

// Only published offerings of the term that list this major + semester can be scheduled (REQ-022, REQ-027).
function findCohortOfferings({ term, major, semester }) {
  return Offering.find({
    term,
    isPublished: true,
    eligibleGroups: { $elemMatch: { major, semester } },
  })
    .populate({ path: 'course', select: COURSE_FIELDS, model: Course })
    .lean();
}

async function ensureTermExists(term) {
  if (!(await Term.exists({ _id: term }))) throw ApiError.notFound('Term not found');
}

const duplicateMessage = ({ major, semester, groupNumber }) =>
  `A template for ${major} semester ${semester} group ${groupNumber} already exists in this term`;

// Checks the picks against the cohort's published offerings and throws a 400 listing every problem.
// Shared by create (REQ-028) and update (REQ-029) so both apply exactly the same rules.
// Every picked slot must also belong to the template's own study group.
function assertValidPicks({ courses, offerings, publish, groupNumber }) {
  const issues = validateTemplate({
    courses,
    offerings,
    requireComplete: publish,
    groupNumber,
  });
  if (issues.length > 0) {
    throw ApiError.badRequest(
      publish ? 'The template cannot be published yet' : 'The template has problems',
      issues.map((message) => ({ path: 'courses', message })),
    );
  }
}

const statusFor = (publish) => (publish ? TEMPLATE_STATUSES.PUBLISHED : TEMPLATE_STATUSES.DRAFT);

// Throws 409 when any student schedule already uses the template (REQ-029 decision 2).
async function ensureTemplateNotInUse(templateId) {
  const usedIds = await findTemplatesInUse([templateId]);
  if (usedIds.length > 0) throw ApiError.conflict(IN_USE_MESSAGE);
}

export const listTerms = () =>
  Term.find().select('academicYear season').sort({ termStart: -1 }).lean();

// Courses of the cohort, their required sessions and every slot the Coordinator can pick.
export async function getTemplateOptions({ term, major, semester }) {
  await ensureTermExists(term);
  const offerings = await findCohortOfferings({ term, major, semester });
  return offerings
    .map((o) => {
      const hours = getCourseHours(o.course);
      return {
        offeringId: o._id,
        courseCode: o.course?.code,
        courseName: o.course?.name,
        hours,
        plan: sessionPlan(hours),
        slots: o.slots.map((s) => ({
          _id: s._id,
          type: s.type,
          groupNumber: s.groupNumber,
          day: s.day,
          startTime: s.startTime,
          endTime: s.endTime,
          room: s.room,
          maxCapacity: s.maxCapacity,
          assignedCount: s.assignedCount,
          remainingCapacity: s.maxCapacity - s.assignedCount,
        })),
      };
    })
    .sort((a, b) => (a.courseCode ?? '').localeCompare(b.courseCode ?? ''));
}

export async function listTemplates({ term }) {
  const templates = await ScheduleTemplate.find(term ? { term } : {})
    .populate({ path: 'term', select: 'academicYear season', model: Term })
    .populate({ path: 'createdBy', select: 'fullName', model: User })
    .sort({ major: 1, semester: 1, groupNumber: 1 })
    .lean();
  // One lookup for the whole list, so the page knows which templates are locked (REQ-029).
  const inUseIds = new Set(await findTemplatesInUse(templates.map((t) => t._id)));
  // Summarises one template for the list view.
  return templates.map((t) => ({
    _id: t._id,
    term: t.term,
    major: t.major,
    semester: t.semester,
    groupNumber: t.groupNumber,
    status: t.status,
    courseCount: t.courses.length,
    createdBy: t.createdBy?.fullName ?? null,
    updatedAt: t.updatedAt,
    inUse: inUseIds.has(String(t._id)),
  }));
}

// Course code of each offering, published or not, in one query; a deleted offering is simply absent.
async function findCourseCodes(offeringIds) {
  if (offeringIds.length === 0) return new Map();
  const found = await Offering.find({ _id: { $in: offeringIds } }, 'course')
    .populate({ path: 'course', select: 'code', model: Course })
    .lean();
  // Pairs each offering id with its course code.
  return new Map(found.map((o) => [String(o._id), o.course?.code ?? null]));
}

// One template with its picks, for the edit page (REQ-029).
export async function getTemplate(templateId) {
  const template = await ScheduleTemplate.findById(templateId)
    .populate({ path: 'term', select: 'academicYear season', model: Term })
    .populate({ path: 'createdBy', select: 'fullName', model: User })
    .lean();
  if (!template) throw ApiError.notFound('Template not found');
  const [usedIds, codesByOffering] = await Promise.all([
    findTemplatesInUse([template._id]),
    findCourseCodes(template.courses.map((course) => course.offering)),
  ]);
  return {
    _id: template._id,
    term: template.term,
    major: template.major,
    semester: template.semester,
    groupNumber: template.groupNumber,
    status: template.status,
    // Rebuilds each course entry so older documents also return week null and synced slotIds.
    courses: template.courses.map((course) => ({
      offering: course.offering,
      courseCode: codesByOffering.get(String(course.offering)) ?? null,
      // Normalises one pick; a missing week means weekly.
      slots: course.slots.map((pick) => ({ slotId: pick.slotId, week: pick.week ?? null })),
      // Mirrors slots, as the model's pre('validate') hook does on save.
      slotIds: course.slots.map((pick) => pick.slotId),
    })),
    createdBy: template.createdBy?.fullName ?? null,
    updatedAt: template.updatedAt,
    inUse: usedIds.length > 0,
  };
}

// Replaces the picks and sets draft/published status of a template no student uses yet (REQ-029).
// Term, major, semester and group number never change.
export async function updateTemplate(templateId, { courses, publish }) {
  const template = await ScheduleTemplate.findById(templateId);
  if (!template) throw ApiError.notFound('Template not found');

  // Only offerings still published for the template's own cohort may be used (REQ-027).
  const offerings = await findCohortOfferings({
    term: template.term,
    major: template.major,
    semester: template.semester,
  });
  // Checked as late as possible (only synchronous work follows before save) to keep the race small,
  // and still before the picks are validated so a locked template always answers 409.
  await ensureTemplateNotInUse(template._id);
  assertValidPicks({ courses, offerings, publish, groupNumber: template.groupNumber });

  // Assigning on the document and calling save() runs the pre('validate') hook that syncs slotIds.
  template.courses = courses;
  template.status = statusFor(publish);
  try {
    await template.save();
  } catch (err) {
    // Replacing the courses array makes Mongoose version-check the save, so a save based on a
    // copy another Coordinator has changed meanwhile fails instead of overwriting their work.
    if (err?.name === 'VersionError') throw ApiError.conflict(CHANGED_MEANWHILE_MESSAGE);
    throw err;
  }
  return getTemplate(template._id);
}

export async function createTemplate(data, userId) {
  const { term, major, semester, groupNumber, publish, courses } = data;
  await ensureTermExists(term);
  if (await ScheduleTemplate.exists({ term, major, semester, groupNumber })) {
    throw ApiError.conflict(duplicateMessage(data));
  }

  const offerings = await findCohortOfferings({ term, major, semester });
  assertValidPicks({ courses, offerings, publish, groupNumber });

  try {
    const template = await ScheduleTemplate.create({
      term,
      major,
      semester,
      groupNumber,
      status: statusFor(publish),
      courses,
      createdBy: userId,
    });
    return template.toObject();
  } catch (err) {
    // Two Coordinators saving the same group at once: the unique index decides.
    if (err?.code === 11000) throw ApiError.conflict(duplicateMessage(data));
    throw err;
  }
}
