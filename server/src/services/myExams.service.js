import ExamSchedule from '../models/ExamSchedule.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { EXAM_SCHEDULE_STATUS } from '../config/examSchedule.js';
import { resolveTerm } from './examSchedule.service.js';
import { countedOfferingIdsOf } from './examTimetable/enrolments.js';
import { byTimetableOrder } from './examTimetable/present.js';

// GET /api/my-exams (Sprint 3): a student's own final exams, only once the term's timetable is published.
// The courses follow the generator's rules (countedOfferingIdsOf). Owner: Omar Elhousseiny.

const shortTerm = (term) => ({ id: String(term._id), academicYear: term.academicYear, season: term.season });

/**
 * @param {object} user the logged-in normal or advising student (User)
 * @param {{ term?: string }} query
 * @returns {Promise<{ published: boolean, term: object, exams: object[] }>}
 */
export async function getMyExams(user, { term: termId } = {}) {
  const student = await Student.findOne({ user: user._id }).select('_id').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  const term = await resolveTerm(termId);

  const schedule = await ExamSchedule.findOne({ term: term._id, status: EXAM_SCHEDULE_STATUS.PUBLISHED })
    .select('exams settings publishedAt')
    .lean();
  if (!schedule) return { published: false, term: shortTerm(term), exams: [] };

  const mine = new Set(await countedOfferingIdsOf(student._id, term._id));
  const periods = schedule.settings?.periods ?? [];
  const exams = schedule.exams
    .filter((exam) => mine.has(String(exam.offering)))
    .sort(byTimetableOrder)
    .map((exam) => ({
      courseCode: exam.courseCode,
      courseName: exam.courseName,
      date: new Date(exam.date).toISOString(),
      period: exam.period,
      startTime: periods[exam.period]?.startTime ?? null,
      endTime: periods[exam.period]?.endTime ?? null,
    }));
  return {
    published: true,
    term: shortTerm(term),
    publishedAt: schedule.publishedAt ? new Date(schedule.publishedAt).toISOString() : null,
    exams,
  };
}
