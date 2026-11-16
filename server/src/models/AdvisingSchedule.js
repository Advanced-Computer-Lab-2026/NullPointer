import mongoose from 'mongoose';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_SCHEDULE_STATUS_VALUES,
  SLOT_TYPE_VALUES,
  ALTERNATING_WEEKS,
} from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// One assigned lecture, tutorial or lab: a slot inside Offering.slots.
// REQ-076/077/078 add, change and remove them.
const entrySchema = new mongoose.Schema(
  {
    offering: { type: ObjectId, ref: 'Offering', required: true },
    courseCode: { type: String, required: true, trim: true },
    slotType: { type: String, enum: SLOT_TYPE_VALUES, required: true },
    slotId: { type: ObjectId, required: true },
    // A or B = held every other week, null = every week
    week: { type: String, enum: [...ALTERNATING_WEEKS, null], default: null },
    // REQ-063: true when the course is one of the schedule's mandatory courses
    isMandatory: { type: Boolean, default: false },
  },
  { _id: false },
);

// An advising student's schedule for one term, built by an Advisor or Coordinator (REQ-062 on).
// Normal students' standard schedules live in the Schedule model (REQ-030) instead.
// Status: draft (062/074) -> ready_for_review (080) -> processed (081).
// Reopening a processed schedule returns it to draft (082).
// Students see it from ready_for_review on (REQ-031); advisors and coordinators also see drafts.
const advisingScheduleSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    status: {
      type: String,
      enum: ADVISING_SCHEDULE_STATUS_VALUES,
      default: ADVISING_SCHEDULE_STATUS.DRAFT,
      required: true,
    },
    entries: { type: [entrySchema], default: [] },
    // REQ-063: the codes of the mandatory courses chosen for this schedule (REQ-069 removes one when its removal is approved)
    mandatoryCourses: { type: [String], default: [] },
    // REQ-071/072: the codes of the other (non-mandatory) courses an advisor added to this schedule, before or after their
    // slots are picked. A course with slots in `entries` that is not listed here is still a course of the draft.
    addedCourses: { type: [String], default: [] },
    // the Advisor or Coordinator who created the draft
    createdBy: { type: ObjectId, ref: 'User', required: true },
    updatedBy: { type: ObjectId, ref: 'User' }, // the last staff member who changed it
    // REQ-081: who processed the schedule (made it final) and when
    processedBy: { type: ObjectId, ref: 'User' },
    processedAt: { type: Date },
    // REQ-082: 1 for a new schedule, +1 every time a processed schedule is reopened (docs/schema.md)
    version: { type: Number, default: 1, min: 1 },
    // REQ-076: true once every slot in `entries` holds its seat (Offering.slots.assignedCount). Missing on schedules
    // saved before REQ-076: their entries hold no seat, so nothing is given back for them (advisingSeats.js).
    // No default on purpose: a missing value must stay readable as "saved before REQ-076".
    seatsHeld: { type: Boolean },
    // REQ-082: the latest reopening (shown in the editor) and every reopening with its reason, oldest first
    reopenedBy: { type: ObjectId, ref: 'User' },
    reopenedAt: { type: Date },
    reopenReason: { type: String, trim: true, maxlength: 500 },
    reopenings: {
      type: [
        new mongoose.Schema(
          {
            reason: { type: String, required: true, trim: true, maxlength: 500 },
            by: { type: ObjectId, ref: 'User', required: true },
            at: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { timestamps: true },
);

// One advising schedule per student per term. This also stops two drafts being created at once.
advisingScheduleSchema.index({ student: 1, term: 1 }, { unique: true });
advisingScheduleSchema.index({ term: 1, status: 1 });

export default mongoose.model('AdvisingSchedule', advisingScheduleSchema);
