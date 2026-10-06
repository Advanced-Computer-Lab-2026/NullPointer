import mongoose from 'mongoose';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';
import '../models/User.js'; // registers the User model used by populate('user')

// ALL database reads for REQ-031/032/033/049 live in this file.
// Term (REQ-016/017), Course (REQ-018), Offering (REQ-022) and ScheduleTemplate (REQ-028) are read through their models.
// The Schedule model (REQ-030) is not on dev yet, so its collection is read directly, using its owner's field names:
//   schedules: { student, term, kind, status, groupNumber, template, entries: [{ offering, courseCode, slotType, slotId, week }] }
//              standard schedules keep `entries` empty and point to their group's `template`
// TODO: when the Schedule model is merged into dev, read it through the model too. Nothing outside this file changes.

const col = (name) => mongoose.connection.collection(name);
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
 */
export async function findSchedules(studentProfileId, statuses, termId) {
  const filter = {
    student: new mongoose.Types.ObjectId(String(studentProfileId)),
    status: { $in: statuses },
  };
  if (termId) filter.term = new mongoose.Types.ObjectId(String(termId));
  const schedules = await col('schedules').find(filter).toArray();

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