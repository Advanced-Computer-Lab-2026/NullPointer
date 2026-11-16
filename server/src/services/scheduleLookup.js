import mongoose from 'mongoose';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';
import Schedule from '../models/Schedule.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import '../models/User.js'; // registers the User model used by populate('user')

// ALL database reads for REQ-031/032/033/049 live in this file, all through the teammates' models:
// Term (REQ-016/017), Course (REQ-018), Offering (REQ-022), ScheduleTemplate (REQ-028), Schedule (REQ-030)
// and AdvisingSchedule (REQ-062 on).
// A standard schedule points to its group's `template`, which holds the picked slots.
// An advising schedule lists its picked slots in `entries`.

const byId = (docs) => new Map(docs.map((d) => [String(d._id), d]));
const ids = (values) =>
  [...new Set(values.filter(Boolean).map(String))].map((v) => new mongoose.Types.ObjectId(v));

// Student profile (+ name and role from the User) of a logged-in user.
export const findStudentByUserId = (userId) =>
  Student.findOne({ user: userId }).populate('user', 'fullName email role').lean();

// Student profile (+ name and role from the User) by student ID, e.g. "64-10001".
export const findStudentByStudentId = (studentId) =>
  Student.findOne({ studentId }).populate('user', 'fullName email role').lean();

/**
 * The student's schedules with one of the given statuses (optionally for one term), with everything needed
 * to display them: { schedules, termsById, templatesById, offeringsById, coursesById }.
 *
 * In a term where the student has an AdvisingSchedule (in ANY status), that advising schedule is the only source:
 * every Schedule record of that term is ignored, for students and staff alike. So an old Schedule can never show
 * up while the advising schedule is a draft (for example, after it was reopened, REQ-082).
 */
export async function findSchedules(studentProfileId, statuses, termId) {
  const student = new mongoose.Types.ObjectId(String(studentProfileId));
  const filter = { student, status: { $in: statuses } };
  if (termId) filter.term = new mongoose.Types.ObjectId(String(termId));
  const { status: _anyStatus, ...anyStatus } = filter;
  const [standard, advising, advisingTerms] = await Promise.all([
    Schedule.find(filter).lean(),
    AdvisingSchedule.find(filter).lean(),
    AdvisingSchedule.distinct('term', anyStatus),
  ]);
  const covered = new Set(advisingTerms.map(String));
  const schedules = [
    ...standard
      .filter((s) => !covered.has(String(s.term)))
      .map((s) => ({ ...s, kind: 'standard' })),
    ...advising.map((s) => ({ ...s, kind: 'advising' })),
  ];

  const [terms, templates] = await Promise.all([
    Term.find({ _id: { $in: ids(schedules.map((s) => s.term)) } }).lean(),
    ScheduleTemplate.find({ _id: { $in: ids(schedules.map((s) => s.template)) } }).lean(),
  ]);
  const offeringIds = [
    ...schedules.flatMap((s) => (s.entries ?? []).map((e) => e.offering)),
    ...templates.flatMap((t) => (t.courses ?? []).map((c) => c.offering)),
  ];
  const offerings = await Offering.find({ _id: { $in: ids(offeringIds) } }).lean();
  const courses = await Course.find({ _id: { $in: ids(offerings.map((o) => o.course)) } }).lean();

  return {
    schedules,
    termsById: byId(terms),
    templatesById: byId(templates),
    offeringsById: byId(offerings),
    coursesById: byId(courses),
  };
}
