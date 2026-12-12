import mongoose from 'mongoose';
import {
  ADVISOR_MEETING_RULES,
  ADVISOR_MEETING_STATUS,
  ADVISOR_MEETING_STATUS_VALUES,
} from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// One step in the life of a meeting. `from` is the old start time of a reschedule.
const historySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['booked', 'rescheduled', 'cancelled', 'attended', 'no_show', 'note'],
      required: true,
    },
    by: { type: ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
    from: { type: Date },
    note: { type: String, trim: true },
  },
  { _id: false },
);

// Advisor office hours: a 15-minute meeting an advising student booked with their advisor.
// `booked` -> `cancelled` (by the student, until 2 hours before) or, after the meeting, `attended` / `no_show`
// (set by the advisor together with `note`). A reschedule keeps the same meeting and moves `startAt`.
// `reminderSentAt` is set by the reminder job so a meeting is reminded once. Owner: Omar Ahmed (booking).
const advisorMeetingSchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: 'User', required: true }, // the student's advisor when booked
    student: { type: ObjectId, ref: 'Student', required: true },
    studentUser: { type: ObjectId, ref: 'User', required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ADVISOR_MEETING_STATUS_VALUES,
      default: ADVISOR_MEETING_STATUS.BOOKED,
      required: true,
    },
    cancelledBy: { type: ObjectId, ref: 'User' },
    cancelledAt: { type: Date },
    cancelReason: { type: String, trim: true, maxlength: ADVISOR_MEETING_RULES.noteMaxLength },
    // written by the advisor after the meeting
    note: { type: String, trim: true, maxlength: ADVISOR_MEETING_RULES.noteMaxLength },
    outcomeBy: { type: ObjectId, ref: 'User' },
    outcomeAt: { type: Date },
    reminderSentAt: { type: Date },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

// An advisor's time can be booked once: a second booking of the same start fails with a duplicate key (11000).
// A cancelled meeting leaves the index, so its time can be booked again.
advisorMeetingSchema.index(
  { advisor: 1, startAt: 1 },
  { unique: true, partialFilterExpression: { status: ADVISOR_MEETING_STATUS.BOOKED } },
);
advisorMeetingSchema.index({ student: 1, startAt: -1 });
advisorMeetingSchema.index({ status: 1, startAt: 1 });

export default mongoose.model('AdvisorMeeting', advisorMeetingSchema);
