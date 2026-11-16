import mongoose from 'mongoose';
import {
  PREFERENCE_NOTE_MAX,
  SLOT_CHANGE_STATUS,
  SLOT_CHANGE_STATUS_VALUES,
  SLOT_TYPE_VALUES,
} from '../config/constants.js';

// REQ-040 to 048: an advising student's request to change one slot of a Ready for Student Review advising schedule
// (docs/schema.md, "Sprint 2 design"). The student side (040-042) creates, lists and withdraws requests; the staff
// side (043-048) decides them and fills replacementSlotId and the decision fields. history[] is append-only.
const { ObjectId } = mongoose.Schema.Types;

const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: SLOT_CHANGE_STATUS_VALUES, required: true },
    by: { type: ObjectId, ref: 'User', default: null },
    at: { type: Date, required: true },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    advisingSchedule: { type: ObjectId, ref: 'AdvisingSchedule', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    // The slot to change, copied from the schedule entry: course, component type and current slot (workbook REQ-040).
    offering: { type: ObjectId, ref: 'Offering', required: true },
    courseCode: { type: String, required: true, trim: true },
    slotType: { type: String, enum: SLOT_TYPE_VALUES, required: true },
    currentSlotId: { type: ObjectId, required: true },
    // Optional; may mention a preferred group or day (workbook REQ-040).
    preferenceNote: { type: String, trim: true, maxlength: PREFERENCE_NOTE_MAX, default: '' },
    status: {
      type: String,
      enum: SLOT_CHANGE_STATUS_VALUES,
      default: SLOT_CHANGE_STATUS.PENDING,
      required: true,
    },
    // Staff side (REQ-048): the approved replacement slot and the decision.
    replacementSlotId: { type: ObjectId, default: null },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    responseNote: { type: String, trim: true, default: '' },
    history: { type: [historyEntrySchema], default: [] },
  },
  { timestamps: true },
);

// Staff lists by status, newest first (docs/schema.md).
slotChangeRequestSchema.index({ status: 1, createdAt: 1 });
// A student's own requests (REQ-041).
slotChangeRequestSchema.index({ student: 1, createdAt: -1 });
// Own rule: one pending request per slot of a schedule, so the same slot is not asked about twice at once.
slotChangeRequestSchema.index(
  { advisingSchedule: 1, currentSlotId: 1 },
  {
    name: 'one_pending_request_per_slot',
    unique: true,
    partialFilterExpression: { status: SLOT_CHANGE_STATUS.PENDING },
  },
);

export default mongoose.model('SlotChangeRequest', slotChangeRequestSchema);
