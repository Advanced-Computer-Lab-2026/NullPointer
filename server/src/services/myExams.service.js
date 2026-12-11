import ExamSchedule from '../models/ExamSchedule.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { EXAM_SCHEDULE_STATUS } from '../config/examSchedule.js';
import { resolveTerm } from './examSchedule.service.js';
import { findTermById } from './termLookup.js';
import { countedOfferingIdsOf } from './examTimetable/enrolments.js';
import { byTimetableOrder } from './examTimetable/present.js';

// GET /api/my-exams (Sprint 3): a student's own final exams, only once the term's timetable is published. The same
// list goes to Google Calendar with the REQ-116 sync (calendar.service.js). Without a term: the current term, or, when
// that term has no published timetable with the student's exams, the latest published timetable that has some.
// The courses follow the generator's rules (countedOfferingIdsOf). Owner: Omar Elhousseiny.

const shortTerm = (term) => ({ id: String(term._id), academicYear: term.academicYear, season: term.season });

/**
 * @param {object} user the logged-in normal or advising student (User)
 * @param {{ term?: string }} query
 * @returns {Promise<{ published: boolean, term: object, counted?: boolean, exams: object[] }>}
 * `counted` (published only) is false when the student's schedule is not counted yet (none, an advising draft, an
 * unpublished template), so the page can say why there are no exams.
 */
export async function getMyExams(user, { term: termId } = {}) {
  const student = await Student.findOne({ user: user._id }).select('_id').lean();
  if (!student) throw ApiError.notFound('Student profile not found');
  let term = await resolveTerm(termId);

  let schedule = await ExamSchedule.findOne({ term: term._id, status: EXAM_SCHEDULE_STATUS.PUBLISHED })
    .select('exams settings publishedAt')
    .lean();
  let counted = schedule ? await countedOfferingIdsOf(student._id, term._id) : null;
  let mine = new Set(counted ?? []);
  const hasMine = (doc, ids) => doc.exams.some((exam) => ids.has(String(exam.offering)));

  // No term asked for and nothing of the student's in the current term: fall back to the latest published timetable
  // (of another term) that has at least one of the student's exams.
  if (!termId && !(schedule && hasMine(schedule, mine))) {
    const others = await ExamSchedule.find({ status: EXAM_SCHEDULE_STATUS.PUBLISHED, term: { $ne: term._id } })
      .select('term exams settings publishedAt')
      .sort({ publishedAt: -1 })
      .limit(5)
      .lean();
    for (const other of others) {
      const otherCounted = await countedOfferingIdsOf(student._id, other.term);
      const ids = new Set(otherCounted ?? []);
      if (!hasMine(other, ids)) continue;
      const otherTerm = await findTermById(other.term);
      if (!otherTerm) continue;
      [term, schedule, mine, counted] = [otherTerm, other, ids, otherCounted];
      break;
    }
  }
  if (!schedule) return { published: false, term: shortTerm(term), exams: [] };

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
      rooms: (exam.rooms ?? []).map(({ name, seats }) => ({ name, seats })),
      offeringId: String(exam.offering),
    }));
  return {
    published: true,
    term: shortTerm(term),
    publishedAt: schedule.publishedAt ? new Date(schedule.publishedAt).toISOString() : null,
    counted: counted !== null,
    exams,
  };
}