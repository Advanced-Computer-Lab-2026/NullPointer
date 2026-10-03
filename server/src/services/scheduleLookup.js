import mongoose from 'mongoose';
import Student from '../models/Student.js';
import '../models/User.js'; // registers the User model used by populate('user')

// ALL database reads for REQ-031/032/033/049 live in this file.
// The Course, Offering and Schedule models belong to teammates (REQ-018, REQ-022, REQ-030) and are not on dev yet,
// so this reads their collections directly, using the field names agreed in docs/schema.md:
//   schedules: { student, term, kind, status, groupNumber, entries: [{ offering, courseCode, slotType, slotId }] }
//   offerings: { course, term, instructors[], slots: [{ _id, type, groupNumber, day, startTime, endTime, room }] }
//   courses:   { code, name, creditHours, type }
// TODO: when those models are merged into dev, replace the collection reads below with the models.
// Nothing outside this file needs to change.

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
 * to display them: { schedules, termsById, offeringsById, coursesById }.
 */
export async function findSchedules(studentProfileId, statuses, termId) {
  const filter = {
    student: new mongoose.Types.ObjectId(String(studentProfileId)),
    status: { $in: statuses },
  };
  if (termId) filter.term = new mongoose.Types.ObjectId(String(termId));
  const schedules = await col('schedules').find(filter).toArray();

  const [terms, offerings] = await Promise.all([
    col('terms')
      .find({ _id: { $in: ids(schedules.map((s) => s.term)) } })
      .toArray(),
    col('offerings')
      .find({
        _id: { $in: ids(schedules.flatMap((s) => (s.entries ?? []).map((e) => e.offering))) },
      })
      .toArray(),
  ]);
  const courses = await col('courses')
    .find({ _id: { $in: ids(offerings.map((o) => o.course)) } })
    .toArray();

  return {
    schedules,
    termsById: byId(terms),
    offeringsById: byId(offerings),
    coursesById: byId(courses),
  };
}