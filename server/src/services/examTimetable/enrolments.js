import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Schedule from '../../models/Schedule.js';
import ScheduleTemplate from '../../models/ScheduleTemplate.js';
import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import Offering from '../../models/Offering.js';
import Student from '../../models/Student.js';
import '../../models/Course.js'; // registers the Course model used by populate('course')
import '../../models/User.js'; // registers the User model used by populate('user')
import { ADVISING_SCHEDULE_STATUS, STUDENT_ROLES, TEMPLATE_STATUSES } from '../../config/constants.js';
import { COUNTED_ADVISING_STATUSES } from '../../config/examSchedule.js';
import { isProjectCourse } from '../bachelorTerm.js';

// Who sits which final exam in a term (Sprint 3 final exam schedule). All database reads of the feature's enrolments.
// Owner: Omar Elhousseiny. Rules (decided with the PO):
// - Normal students: their Schedule for the term -> its ScheduleTemplate (only a PUBLISHED one) -> courses[].offering.
// - Advising students: their AdvisingSchedule for the term, only when ready_for_review or processed; the distinct
//   offerings of entries[]. A draft is not counted (draftsSkipped).
// - As in scheduleLookup.findSchedules, a student with an AdvisingSchedule in the term (any status) is read from it
//   only: an old Schedule of that term is ignored.
// - Only students whose account is active are counted; studentsWithoutSchedule = active students with no counted
//   schedule.
// - A course has a final exam when its catalogue lectureHours + tutorialHours > 0 (a lab-only course has none) and it
//   is not the bachelor project (CSEN 6801, bachelorTerm.js). One exam per offering: all groups sit it together.

const toId = (value) => String(value?._id ?? value);
const objectIds = (values) => [...new Set(values.filter(Boolean).map(toId))].map((v) => new mongoose.Types.ObjectId(v));

// Does this catalogue course have a final exam?
export const hasFinalExam = (course) =>
  Boolean(course) &&
  Number(course.lectureHours ?? 0) + Number(course.tutorialHours ?? 0) > 0 &&
  !isProjectCourse(course.code ?? '');

const isActiveStudent = (student) => Boolean(student?.user?.isActive) && STUDENT_ROLES.includes(student.user.role);

// A short hash of who takes which exam, stored at generation: when it changes the timetable is "stale".
export function enrolmentFingerprint(students) {
  const lines = [...students.values()]
    .map((s) => `${s.id}:${[...s.offeringIds].sort().join(',')}`)
    .sort();
  return crypto.createHash('sha1').update(lines.join('\n')).digest('hex');
}

// Offerings of the term with their catalogue course, keyed by offering id; only those with a final exam.
async function loadExamOfferings(offeringIds, termId) {
  if (!offeringIds.length) return new Map();
  const offerings = await Offering.find({ _id: { $in: objectIds(offeringIds) }, term: termId })
    .select('course')
    .populate({ path: 'course', select: 'code name lectureHours tutorialHours' })
    .lean();
  return new Map(offerings.filter((o) => hasFinalExam(o.course)).map((o) => [toId(o._id), o]));
}

/**
 * Everything the generator, the conflicts list and the stale check need for one term.
 * @returns {Promise<{
 *   exams: { offeringId, courseId, courseCode, courseName, studentIds: string[] }[],   sorted by course code
 *   students: Map<string, { id, studentId, fullName, studentType, offeringIds: Set<string> }>,  counted students
 *   report: { studentsCounted, normalStudents, advisingStudents, studentsWithoutSchedule, draftsSkipped },
 *   fingerprint: string }>}
 */
export async function buildTermEnrolments(termId) {
  const term = new mongoose.Types.ObjectId(toId(termId));
  const [schedules, advising, allStudents] = await Promise.all([
    Schedule.find({ term }).select('student template').lean(),
    AdvisingSchedule.find({ term }).select('student status entries.offering').lean(),
    Student.find().select('studentId user').populate('user', 'fullName role isActive').lean(),
  ]);
  const studentsById = new Map(allStudents.filter(isActiveStudent).map((s) => [toId(s._id), s]));

  const advisingStudentIds = new Set(advising.map((a) => toId(a.student)));
  const normal = schedules.filter((s) => !advisingStudentIds.has(toId(s.student)) && studentsById.has(toId(s.student)));
  const templates = await ScheduleTemplate.find({
    _id: { $in: objectIds(normal.map((s) => s.template)) },
    status: TEMPLATE_STATUSES.PUBLISHED,
  })
    .select('courses.offering')
    .lean();
  const templatesById = new Map(templates.map((t) => [toId(t._id), t]));

  // studentId -> { kind, offeringIds }
  const counted = new Map();
  let draftsSkipped = 0;
  for (const schedule of normal) {
    const template = templatesById.get(toId(schedule.template));
    if (!template) continue; // an unpublished template is not counted
    counted.set(toId(schedule.student), {
      kind: 'normal',
      offeringIds: new Set((template.courses ?? []).map((c) => toId(c.offering))),
    });
  }
  for (const schedule of advising) {
    const id = toId(schedule.student);
    if (!studentsById.has(id)) continue;
    if (!COUNTED_ADVISING_STATUSES.includes(schedule.status)) {
      if (schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT) draftsSkipped += 1;
      continue;
    }
    counted.set(id, { kind: 'advising', offeringIds: new Set((schedule.entries ?? []).map((e) => toId(e.offering))) });
  }

  const allOfferingIds = [...counted.values()].flatMap((c) => [...c.offeringIds]);
  const examOfferings = await loadExamOfferings([...new Set(allOfferingIds)], term);

  const students = new Map();
  const takers = new Map(); // offeringId -> student ids
  let normalStudents = 0;
  let advisingStudents = 0;
  for (const [id, entry] of counted) {
    const student = studentsById.get(id);
    if (entry.kind === 'normal') normalStudents += 1;
    else advisingStudents += 1;
    const offeringIds = new Set([...entry.offeringIds].filter((o) => examOfferings.has(o)));
    students.set(id, {
      id,
      studentId: student.studentId,
      fullName: student.user?.fullName ?? null,
      studentType: student.user?.role ?? null,
      offeringIds,
    });
    for (const o of offeringIds) {
      if (!takers.has(o)) takers.set(o, []);
      takers.get(o).push(id);
    }
  }

  const exams = [...takers.entries()]
    .map(([offeringId, studentIds]) => {
      const course = examOfferings.get(offeringId).course;
      return { offeringId, courseId: toId(course._id), courseCode: course.code, courseName: course.name, studentIds };
    })
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.offeringId.localeCompare(b.offeringId));

  return {
    exams,
    students,
    report: {
      studentsCounted: counted.size,
      normalStudents,
      advisingStudents,
      studentsWithoutSchedule: studentsById.size - counted.size,
      draftsSkipped,
    },
    fingerprint: enrolmentFingerprint(students),
  };
}

/**
 * The offerings (ids) one student is counted for in a term, by the same rules (used by GET /api/my-exams).
 * Returns [] when the student has no counted schedule. Exam filtering is left to the caller (the timetable only
 * holds courses with a final exam).
 */
export async function countedOfferingIdsOf(studentId, termId) {
  const advising = await AdvisingSchedule.findOne({ student: studentId, term: termId })
    .select('status entries.offering')
    .lean();
  if (advising) {
    if (!COUNTED_ADVISING_STATUSES.includes(advising.status)) return [];
    return [...new Set((advising.entries ?? []).map((e) => toId(e.offering)))];
  }
  const schedule = await Schedule.findOne({ student: studentId, term: termId }).select('template').lean();
  if (!schedule?.template) return [];
  const template = await ScheduleTemplate.findOne({ _id: schedule.template, status: TEMPLATE_STATUSES.PUBLISHED })
    .select('courses.offering')
    .lean();
  return template ? [...new Set((template.courses ?? []).map((c) => toId(c.offering)))] : [];
}
