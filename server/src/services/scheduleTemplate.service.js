import ScheduleTemplate from '../models/ScheduleTemplate.js';
import Offering from '../models/Offering.js';
import Course from '../models/Course.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { TEMPLATE_STATUSES } from '../config/constants.js';
import { getCourseHours, sessionPlan, validateTemplate } from './scheduleTemplateRules.js';

const COURSE_FIELDS = 'code name lectureHours tutorialHours labHours';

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
  }));
}

export async function createTemplate(data, userId) {
  const { term, major, semester, groupNumber, publish, courses } = data;
  await ensureTermExists(term);
  if (await ScheduleTemplate.exists({ term, major, semester, groupNumber })) {
    throw ApiError.conflict(duplicateMessage(data));
  }

  const offerings = await findCohortOfferings({ term, major, semester });
  const issues = validateTemplate({ courses, offerings, requireComplete: publish });
  if (issues.length > 0) {
    throw ApiError.badRequest(
      publish ? 'The template cannot be published yet' : 'The template has problems',
      issues.map((message) => ({ path: 'courses', message })),
    );
  }

  try {
    const template = await ScheduleTemplate.create({
      term,
      major,
      semester,
      groupNumber,
      status: publish ? TEMPLATE_STATUSES.PUBLISHED : TEMPLATE_STATUSES.DRAFT,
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
