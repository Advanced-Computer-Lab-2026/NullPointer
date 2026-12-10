import crypto from 'node:crypto';
import ExamSchedule from '../models/ExamSchedule.js';
import Term from '../models/Term.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { buildMeta } from '../utils/pagination.js';
import { toCsv } from '../utils/csvExport.js';
import { EXAM_CONFLICT_TYPES, EXAM_SCHEDULE_STATUS, EXAM_WEEKDAYS } from '../config/examSchedule.js';
import { TERM_SEASONS } from '../config/constants.js';
import { findLatestTerm, findOpenAdvisingTerm, findTermById } from './termLookup.js';
import { buildTermEnrolments } from './examTimetable/enrolments.js';
import { evaluate, pairKind, solve } from './examTimetable/solver.js';
import { buildSlots, dateKey, daysBetween, defaultSettings, toDateOnly, usableDays, weekdayName } from './examTimetable/examWindow.js';
import {
  CONFLICT_EXPORT_COLUMNS,
  EXPORT_COLUMNS,
  byTimetableOrder,
  conflictsFileName,
  examView,
  exportFileName,
  scheduleView,
  termView,
} from './examTimetable/present.js';
import { assignRooms, seatsOf } from './examTimetable/rooms.js';
import { notifyEvent } from './notification.service.js';

// Final exam schedule (Sprint 3): one timetable per term, generated from the counted enrolments, moved by hand,
// published to students. The Administrator and the Coordinator set the exam period and rooms and generate; the
// Coordinator moves, publishes and unpublishes. Owner: Omar Elhousseiny.
// Publishing notifies every counted student (examSchedule.published); students add their exams to Google Calendar
// with the REQ-116 sync (calendar.service.js). No workflow state (exams are not a step of the student workflow).

const { DRAFT, PUBLISHED } = EXAM_SCHEDULE_STATUS;
const toId = (value) => String(value?._id ?? value);
const PEOPLE = [
  { path: 'generatedBy', select: 'fullName email' },
  { path: 'publishedBy', select: 'fullName email' },
];
const PUBLISHED_MESSAGE = 'This exam timetable is published. Unpublish it first.';
const CHANGED_MESSAGE = 'The exam timetable changed meanwhile. Reload it and try again.';
// Optimistic check for a draft write: the draft must still be the one that was read. `version` only changes when
// generating, so `updatedAt` (bumped by every write) also guards against a concurrent move being overwritten.
const unchangedDraft = (doc) => ({
  _id: doc._id,
  status: DRAFT,
  version: doc.version ?? 1,
  ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
});

/**
 * The term asked for, or (none given) the term other features pick by default: the term being advised, else the
 * latest one (termLookup.js). 404 when there is none.
 */
export async function resolveTerm(termId) {
  const term = termId ? await findTermById(termId) : (await findOpenAdvisingTerm()) || (await findLatestTerm());
  if (!term) throw ApiError.notFound(termId ? 'Term not found' : 'No term found. Create a term first.');
  return term;
}

const loadSchedule = async (id) => {
  const doc = await ExamSchedule.findById(id).populate(PEOPLE).lean();
  if (!doc) throw ApiError.notFound('Exam timetable not found');
  return doc;
};

// Settings from the validated body, stored form: date-only Dates, weekday names in week order, sorted unique dates.
export function normaliseSettings(body) {
  const weekdays = new Set((body.excludedWeekdays ?? []).map(weekdayName).filter(Boolean));
  const dates = [...new Set((body.excludedDates ?? []).map(dateKey))].sort();
  return {
    startDate: toDateOnly(body.startDate),
    endDate: toDateOnly(body.endDate),
    excludedWeekdays: EXAM_WEEKDAYS.filter((day) => weekdays.has(day)),
    excludedDates: dates.map((key) => toDateOnly(key)),
    periods: body.periods.map(({ startTime, endTime }) => ({ startTime, endTime })),
    seatsPerPeriod: body.seatsPerPeriod ?? null,
    rooms: (body.rooms ?? []).map(({ name, capacity }) => ({ name: String(name).trim(), capacity })),
  };
}

const feasibleOf = (metrics) => metrics.clashes === 0 && metrics.seatOverflow === 0;
const metricFields = (metrics) => ({
  clashes: metrics.clashes,
  sameDay: metrics.sameDay,
  backToBack: metrics.backToBack,
  twoDaysApart: metrics.twoDaysApart,
  seatOverflow: metrics.seatOverflow,
  score: metrics.score,
  studentsAffected: metrics.studentsAffected,
  feasible: feasibleOf(metrics),
});
const enrolmentLists = (enrolments) => [...enrolments.students.values()].map((s) => [...s.offeringIds]);

// Scores stored exams against the current enrolments (after a move).
export function scoreExams(exams, settings, enrolments) {
  const assignment = {};
  for (const exam of exams) {
    assignment[toId(exam.offering)] = { dayIndex: daysBetween(settings.startDate, exam.date), period: exam.period };
  }
  return evaluate({
    exams: exams.map((exam) => ({ id: toId(exam.offering), size: exam.studentCount })),
    enrolments: enrolmentLists(enrolments),
    assignment,
    seatsPerPeriod: seatsOf(settings),
  });
}

// GET /api/exam-schedules?term=
export async function getExamScheduleView({ term: termId } = {}) {
  const term = await resolveTerm(termId);
  // Read together (one round trip instead of two); the enrolments only matter when a timetable exists (stale check).
  const [doc, enrolments] = await Promise.all([
    ExamSchedule.findOne({ term: term._id }).populate(PEOPLE).lean(),
    buildTermEnrolments(term._id),
  ]);
  const fingerprint = doc ? enrolments.fingerprint : undefined;
  const defaults = defaultSettings(term);
  return {
    term: termView(term),
    defaults: {
      startDate: defaults.startDate ? defaults.startDate.toISOString() : null,
      endDate: defaults.endDate ? defaults.endDate.toISOString() : null,
      excludedWeekdays: defaults.excludedWeekdays,
      excludedDates: [],
      periods: defaults.periods,
      seatsPerPeriod: null,
      rooms: [],
    },
    schedule: doc ? scheduleView(doc, fingerprint) : null,
  };
}

/**
 * POST /api/exam-schedules/generate: builds the term's timetable and creates or replaces its draft.
 * Locked exams keep their slot when it is still in the new window; otherwise they are unlocked.
 */
export async function generateExamSchedule(body, user) {
  const term = await findTermById(body.term);
  if (!term) throw ApiError.notFound('Term not found');

  const settings = normaliseSettings(body);
  const days = usableDays(settings);
  if (!days.length) {
    const message = 'No exam days are left in this window. Remove a day off or pick a longer window.';
    throw ApiError.badRequest(message, [{ path: 'endDate', message }]);
  }

  const existing = await ExamSchedule.findOne({ term: term._id }).lean();
  if (existing?.status === PUBLISHED) throw ApiError.conflict(PUBLISHED_MESSAGE);

  const enrolments = await buildTermEnrolments(term._id);
  if (!enrolments.exams.length) throw ApiError.badRequest('No courses with a final exam have students in this term yet');

  // Locks of the previous draft that still fit the new window.
  const dayByKey = new Map(days.map((day) => [day.key, day]));
  const previous = new Map((existing?.exams ?? []).map((exam) => [toId(exam.offering), exam]));
  const locks = new Map();
  for (const [offeringId, exam] of previous) {
    const day = exam.locked ? dayByKey.get(dateKey(exam.date)) : null;
    if (day && exam.period < settings.periods.length) locks.set(offeringId, { day: day.dayIndex, period: exam.period });
  }

  const seed = Number.isInteger(body.seed) ? body.seed : crypto.randomInt(0, 2 ** 31 - 1);
  const { assignment, metrics } = solve({
    exams: enrolments.exams.map((exam) => ({
      id: exam.offeringId,
      size: exam.studentIds.length,
      ...(locks.has(exam.offeringId) ? { locked: locks.get(exam.offeringId) } : {}),
    })),
    enrolments: enrolmentLists(enrolments),
    slots: buildSlots(days, settings.periods),
    seatsPerPeriod: seatsOf(settings),
    seed,
  });

  const dateOfDay = new Map(days.map((day) => [day.dayIndex, day.date]));
  const placed = enrolments.exams.map((exam) => {
    const slot = assignment[exam.offeringId];
    const old = previous.get(exam.offeringId);
    return {
      ...(old ? { _id: old._id } : {}),
      offering: exam.offeringId,
      course: exam.courseId,
      courseCode: exam.courseCode,
      courseName: exam.courseName,
      date: dateOfDay.get(slot.dayIndex),
      period: slot.period,
      studentCount: exam.studentIds.length,
      locked: locks.has(exam.offeringId),
    };
  });
  const exams = assignRooms(placed, settings.rooms);

  const now = new Date();
  const fields = {
    settings,
    exams,
    summary: { ...enrolments.report, examCount: exams.length, ...metricFields(metrics) },
    seed,
    enrolmentHash: enrolments.fingerprint,
    generatedBy: user._id,
    generatedAt: now,
    updatedBy: user._id,
  };

  let saved;
  if (existing) {
    saved = await ExamSchedule.findOneAndUpdate(
      unchangedDraft(existing),
      { $set: fields, $inc: { version: 1 } },
      { new: true, runValidators: true },
    )
      .populate(PEOPLE)
      .lean();
    if (!saved) throw ApiError.conflict(CHANGED_MESSAGE);
  } else {
    try {
      const created = await ExamSchedule.create({ term: term._id, status: DRAFT, version: 1, ...fields });
      saved = await loadSchedule(created._id);
    } catch (error) {
      if (error?.code === 11000) throw ApiError.conflict(CHANGED_MESSAGE);
      throw error;
    }
  }
  return scheduleView(saved, enrolments.fingerprint);
}

// PATCH /api/exam-schedules/:id/exams/:examId { date, period, locked? }: moves one exam of a draft.
export async function moveExam(id, examId, body, user) {
  const doc = await loadSchedule(id);
  if (doc.status === PUBLISHED) throw ApiError.conflict(PUBLISHED_MESSAGE);
  const target = doc.exams.find((exam) => toId(exam._id) === String(examId));
  if (!target) throw ApiError.notFound('Exam not found in this timetable');

  const key = dateKey(body.date);
  if (!usableDays(doc.settings).some((day) => day.key === key)) {
    const message = 'Pick an exam day inside the window that is not a day off';
    throw ApiError.badRequest('Validation failed', [{ path: 'date', message }]);
  }
  if (body.period >= doc.settings.periods.length) {
    const message = `Pick a period from 1 to ${doc.settings.periods.length}`;
    throw ApiError.badRequest('Validation failed', [{ path: 'period', message }]);
  }

  const exams = assignRooms(
    doc.exams.map((exam) =>
      exam === target
        ? { ...exam, date: toDateOnly(key), period: body.period, locked: body.locked ?? Boolean(exam.locked) }
        : exam,
    ),
    doc.settings.rooms ?? [],
  );
  const enrolments = await buildTermEnrolments(doc.term);
  const metrics = scoreExams(exams, doc.settings, enrolments);
  const summary = { ...doc.summary, ...metricFields(metrics) };

  const saved = await ExamSchedule.findOneAndUpdate(
    unchangedDraft(doc),
    { $set: { exams, summary, updatedBy: user._id } },
    { new: true, runValidators: true },
  )
    .populate(PEOPLE)
    .lean();
  if (!saved) throw ApiError.conflict(CHANGED_MESSAGE);
  return scheduleView(saved, enrolments.fingerprint);
}

// POST /api/exam-schedules/:id/publish { acceptClashes? }
export async function publishExamSchedule(id, { acceptClashes = false } = {}, user) {
  const doc = await loadSchedule(id);
  if (doc.status === PUBLISHED) throw ApiError.conflict('This exam timetable is already published');
  const clashes = doc.summary?.clashes ?? 0;
  if (clashes > 0 && !acceptClashes) {
    throw ApiError.conflict(
      `This timetable has ${clashes} ${clashes === 1 ? 'clash' : 'clashes'}. Fix them or confirm publishing anyway.`,
    );
  }
  const now = new Date();
  const [saved, enrolments] = await Promise.all([
    ExamSchedule.findOneAndUpdate(
      unchangedDraft(doc),
      { $set: { status: PUBLISHED, publishedBy: user._id, publishedAt: now, updatedBy: user._id } },
      { new: true },
    )
      .populate(PEOPLE)
      .lean(),
    buildTermEnrolments(doc.term),
  ]);
  if (!saved) throw ApiError.conflict(CHANGED_MESSAGE);
  await notifyPublished(saved, enrolments);
  return scheduleView(saved, enrolments.fingerprint);
}

// After publishing (saved, outside any transaction): every counted student with at least one exam hears about it.
async function notifyPublished(doc, enrolments) {
  const withExam = new Set(doc.exams.map((exam) => toId(exam.offering)));
  const students = [...enrolments.students.values()].filter((s) => [...s.offeringIds].some((o) => withExam.has(o)));
  if (!students.length) return;
  const ids = new Set(students.map((s) => String(s.id)));
  const studentDocs = await Student.find({ _id: { $in: [...ids] } }).select('user').lean();
  const users = studentDocs
    .filter((s) => ids.has(String(s._id)))
    .map((s) => s.user?._id ?? s.user)
    .filter(Boolean);
  const term = await findTermById(doc.term);
  await notifyEvent('examSchedule.published', {
    users,
    actor: doc.publishedBy?._id ?? doc.publishedBy,
    requestId: doc._id,
    termLabel: term ? `${term.season} ${term.academicYear}` : '',
  });
}

// POST /api/exam-schedules/:id/unpublish: back to a draft (students no longer see it).
export async function unpublishExamSchedule(id, user) {
  const doc = await loadSchedule(id);
  if (doc.status !== PUBLISHED) throw ApiError.conflict('This exam timetable is not published');
  const [saved, enrolments] = await Promise.all([
    ExamSchedule.findOneAndUpdate(
      { _id: doc._id, status: PUBLISHED },
      { $set: { status: DRAFT, updatedBy: user._id }, $unset: { publishedBy: 1, publishedAt: 1 } },
      { new: true },
    )
      .populate(PEOPLE)
      .lean(),
    buildTermEnrolments(doc.term),
  ]);
  if (!saved) throw ApiError.conflict(CHANGED_MESSAGE);
  return scheduleView(saved, enrolments.fingerprint);
}

const KIND_OF_TYPE = {
  [EXAM_CONFLICT_TYPES.CLASH]: 'clash',
  [EXAM_CONFLICT_TYPES.SAME_DAY]: 'sameDay',
  [EXAM_CONFLICT_TYPES.BACK_TO_BACK]: 'backToBack',
};

/**
 * GET /api/exam-schedules/:id/conflicts?type=: the students with at least one pair of exams of that type, by student
 * ID, each with the exams of those pairs in timetable order.
 */
/**
 * The students with at least one pair of exams of one conflict type, by student ID, each with the exams of those pairs
 * in timetable order. Shared by the conflicts list and its CSV export, so both always agree.
 * @returns {{ type, studentId, studentDbId, fullName, studentType, exams: { courseCode, date, period, startTime }[] }[]}
 */
function conflictRows(doc, enrolments, type) {
  const kind = KIND_OF_TYPE[type];
  const periods = doc.settings.periods;
  const byOffering = new Map(
    doc.exams.map((exam) => [
      toId(exam.offering),
      { exam, slot: { dayIndex: daysBetween(doc.settings.startDate, exam.date), period: exam.period } },
    ]),
  );

  const affected = [];
  for (const student of enrolments.students.values()) {
    const mine = [...student.offeringIds].map((o) => byOffering.get(o)).filter(Boolean);
    const involved = new Set();
    for (let i = 0; i < mine.length; i += 1) {
      for (let j = i + 1; j < mine.length; j += 1) {
        if (pairKind(mine[i].slot, mine[j].slot) !== kind) continue;
        involved.add(mine[i].exam);
        involved.add(mine[j].exam);
      }
    }
    if (involved.size) affected.push({ student, exams: [...involved].sort(byTimetableOrder) });
  }
  affected.sort((a, b) => String(a.student.studentId).localeCompare(String(b.student.studentId)));

  return affected.map(({ student, exams }) => ({
    type,
    studentId: student.studentId,
    studentDbId: student.id,
    fullName: student.fullName,
    studentType: student.studentType,
    exams: exams.map((exam) => ({
      courseCode: exam.courseCode,
      date: new Date(exam.date).toISOString(),
      period: exam.period,
      startTime: periods[exam.period]?.startTime ?? null,
    })),
  }));
}

/**
 * GET /api/exam-schedules/:id/conflicts?type=: the students with at least one pair of exams of that type, by student
 * ID, each with the exams of those pairs in timetable order.
 */
export async function listExamConflicts(id, { type = EXAM_CONFLICT_TYPES.CLASH } = {}, { page, limit }) {
  const doc = await loadSchedule(id);
  const enrolments = await buildTermEnrolments(doc.term);
  const rows = conflictRows(doc, enrolments, type);
  const items = rows.slice((page - 1) * limit, page * limit).map(({ type: _type, ...item }) => item);
  return { items, meta: buildMeta({ page, limit, total: rows.length }) };
}

/**
 * GET /api/exam-schedules/:id/conflicts/export?type=: the conflict report as CSV, for the Coordinator to share or
 * follow up on. Without a type it holds every kind (clashes, then same day, then back to back); one row per student
 * and kind, with the exams involved.
 */
export async function exportExamConflicts(id, { type } = {}) {
  const doc = await loadSchedule(id);
  const [enrolments, term] = await Promise.all([buildTermEnrolments(doc.term), findTermById(doc.term)]);
  const types = type ? [type] : Object.values(EXAM_CONFLICT_TYPES);
  const rows = types.flatMap((t) => conflictRows(doc, enrolments, t));
  return { fileName: conflictsFileName(term, type), csv: toCsv(CONFLICT_EXPORT_COLUMNS, rows) };
}

// GET /api/exam-schedules/:id/export: the timetable as CSV, in timetable order.
export async function exportExamSchedule(id) {
  const doc = await loadSchedule(id);
  const term = await findTermById(doc.term);
  const rows = [...doc.exams].sort(byTimetableOrder).map((exam) => examView(exam, doc.settings.periods));
  return { fileName: exportFileName(term), csv: toCsv(EXPORT_COLUMNS, rows) };
}

/**
 * GET /api/exam-schedules/terms: every term, newest first, with its exam timetable status (null before the first
 * generation), for the term picker of the Administrator and the Coordinator.
 */
export async function listExamTerms() {
  const [terms, schedules] = await Promise.all([
    Term.find().select('academicYear season teachingEnd termEnd').lean(),
    ExamSchedule.find().select('term status').lean(),
  ]);
  const statusOf = new Map(schedules.map((s) => [toId(s.term), s.status]));
  return terms
    .sort(
      (a, b) =>
        String(b.academicYear).localeCompare(String(a.academicYear)) ||
        TERM_SEASONS.indexOf(b.season) - TERM_SEASONS.indexOf(a.season),
    )
    .map((term) => ({ ...termView(term), examStatus: statusOf.get(toId(term._id)) ?? null }));
}