import mongoose from 'mongoose';
import {
  EXAM_PERIOD_LIMITS,
  EXAM_ROOM_CAPACITY_MAX,
  EXAM_ROOM_NAME_MAX,
  EXAM_SCHEDULE_STATUS,
  EXAM_SCHEDULE_STATUS_VALUES,
  EXAM_TIME_REGEX,
  EXAM_WEEKDAYS,
} from '../config/examSchedule.js';

// Final exam timetable of one term (Sprint 3). Owner: Omar Elhousseiny. See docs/schema.md, "Implemented exam schedule
// contract". Dates are calendar days stored as UTC midnight; a period is an index into settings.periods.
const { ObjectId } = mongoose.Schema.Types;

const periodSchema = new mongoose.Schema(
  {
    startTime: { type: String, required: true, match: EXAM_TIME_REGEX },
    endTime: { type: String, required: true, match: EXAM_TIME_REGEX },
  },
  { _id: false },
);

// A room the Administrator or Coordinator lists for the exams, and the seats an exam uses in it.
const roomSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: EXAM_ROOM_NAME_MAX },
    capacity: { type: Number, required: true, min: 1, max: EXAM_ROOM_CAPACITY_MAX },
  },
  { _id: false },
);
const examRoomSchema = new mongoose.Schema(
  { name: { type: String, required: true, trim: true }, seats: { type: Number, required: true, min: 0 } },
  { _id: false },
);

const settingsSchema = new mongoose.Schema(
  {
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    excludedWeekdays: { type: [{ type: String, enum: EXAM_WEEKDAYS }], default: [] },
    excludedDates: { type: [Date], default: [] },
    periods: {
      type: [periodSchema],
      validate: {
        validator: (periods) => periods.length >= EXAM_PERIOD_LIMITS.min && periods.length <= EXAM_PERIOD_LIMITS.max,
        message: `An exam day has ${EXAM_PERIOD_LIMITS.min} to ${EXAM_PERIOD_LIMITS.max} periods`,
      },
    },
    seatsPerPeriod: { type: Number, min: 1, default: null }, // null = unlimited (ignored when rooms are set)
    rooms: { type: [roomSchema], default: [] },
  },
  { _id: false },
);

const examSchema = new mongoose.Schema({
  offering: { type: ObjectId, ref: 'Offering', required: true },
  course: { type: ObjectId, ref: 'Course', required: true },
  courseCode: { type: String, required: true, trim: true },
  courseName: { type: String, required: true, trim: true },
  date: { type: Date, required: true },
  period: { type: Number, required: true, min: 0 },
  studentCount: { type: Number, required: true, min: 0 },
  locked: { type: Boolean, default: false },
  rooms: { type: [examRoomSchema], default: [] }, // empty when the timetable has no rooms
  unseated: { type: Number, default: 0, min: 0 }, // students of this exam with no room seat
});

const summarySchema = new mongoose.Schema(
  {
    studentsCounted: { type: Number, default: 0 },
    normalStudents: { type: Number, default: 0 },
    advisingStudents: { type: Number, default: 0 },
    studentsWithoutSchedule: { type: Number, default: 0 },
    draftsSkipped: { type: Number, default: 0 },
    examCount: { type: Number, default: 0 },
    clashes: { type: Number, default: 0 },
    sameDay: { type: Number, default: 0 },
    backToBack: { type: Number, default: 0 },
    twoDaysApart: { type: Number, default: 0 },
    seatOverflow: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
    feasible: { type: Boolean, default: true },
    studentsAffected: {
      clashes: { type: Number, default: 0 },
      sameDay: { type: Number, default: 0 },
      backToBack: { type: Number, default: 0 },
      twoDaysApart: { type: Number, default: 0 },
    },
  },
  { _id: false },
);

const examScheduleSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: 'Term', required: true },
    status: {
      type: String,
      enum: EXAM_SCHEDULE_STATUS_VALUES,
      default: EXAM_SCHEDULE_STATUS.DRAFT,
      required: true,
    },
    settings: { type: settingsSchema, required: true },
    exams: { type: [examSchema], default: [] },
    summary: { type: summarySchema, default: () => ({}) },
    seed: { type: Number, required: true },
    version: { type: Number, default: 1, min: 1 }, // +1 at every generation
    enrolmentHash: { type: String }, // fingerprint of the counted enrolments at generation (stale check)
    generatedBy: { type: ObjectId, ref: 'User' },
    generatedAt: { type: Date },
    updatedBy: { type: ObjectId, ref: 'User' },
    publishedBy: { type: ObjectId, ref: 'User' },
    publishedAt: { type: Date },
  },
  { timestamps: true },
);

examScheduleSchema.index({ term: 1 }, { unique: true });

export default mongoose.model('ExamSchedule', examScheduleSchema);
