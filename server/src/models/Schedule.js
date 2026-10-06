import mongoose from 'mongoose';
import {
  ALTERNATING_WEEKS,
  SCHEDULE_KIND_VALUES,
  SCHEDULE_STATUS_VALUES,
  SLOT_TYPE_VALUES,
} from '../config/constants.js';

// One slot of an ADVISING schedule (Sprint 2). Standard schedules leave entries empty: their sessions
// come from the referenced template's picks (getScheduleSessions in services/scheduleSessions.service.js).
// Times and rooms are not copied: offering + slotId point to Offering.slots.
const scheduleEntrySchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'Offering', required: true },
    courseCode: { type: String, required: true },
    slotType: { type: String, enum: SLOT_TYPE_VALUES, required: true },
    slotId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Week A or B for an every-other-week session, null means weekly.
    week: { type: String, enum: [...ALTERNATING_WEEKS, null], default: null },
  },
  { _id: false },
);

// A student's schedule for one term (shared collection: REQ-030 to 034, 049 and the advising workflow).
const scheduleSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    kind: { type: String, enum: SCHEDULE_KIND_VALUES, required: true },
    status: { type: String, enum: SCHEDULE_STATUS_VALUES, required: true },
    groupNumber: { type: Number, min: 1 }, // standard schedules: the assigned group
    template: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate' }, // standard schedules
    entries: { type: [scheduleEntrySchema], default: [] }, // advising schedules only; empty for standard
  },
  { timestamps: true },
);

scheduleSchema.index({ student: 1, term: 1 }, { unique: true });
// Group sizes per template and the REQ-029 edit lock look schedules up by template.
scheduleSchema.index({ template: 1 });

export default mongoose.model('Schedule', scheduleSchema);
