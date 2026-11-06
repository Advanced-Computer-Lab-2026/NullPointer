import mongoose from 'mongoose';
import { SWAP_REQUEST_STATUS, SWAP_REQUEST_STATUS_VALUES } from '../config/constants.js';

// REQ-035 to 039: a normal student's whole-schedule swap request for one term (docs/schema.md, "Sprint 2 design").
// The requester's group and course codes are copied from their processed schedule when the request is submitted,
// so the request keeps the exact set used for matching. history[] is append-only and is never rewritten.
const { ObjectId } = mongoose.Schema.Types;

// Checks that a list has at least one entry.
const notEmpty = (list) => Array.isArray(list) && list.length > 0;

const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: SWAP_REQUEST_STATUS_VALUES, required: true },
    by: { type: ObjectId, ref: 'User', default: null }, // null when the system changed it (expiry)
    at: { type: Date, required: true },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

const swapRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    schedule: { type: ObjectId, ref: 'Schedule', required: true }, // the requester's processed schedule
    fromGroup: { type: Number, min: 1, required: true },
    desiredGroups: {
      type: [{ type: Number, min: 1 }],
      validate: { validator: notEmpty, message: 'Choose at least one desired group' },
    },
    // Sorted course codes of the requester's group: the exact set a completing student must match (REQ-037).
    courseCodes: {
      type: [String],
      validate: {
        validator: notEmpty,
        message: 'A swap request needs the course codes of the group',
      },
    },
    status: {
      type: String,
      enum: SWAP_REQUEST_STATUS_VALUES,
      default: SWAP_REQUEST_STATUS.OPEN,
      required: true,
    },
    completedBy: { type: ObjectId, ref: 'Student', default: null },
    completedAt: { type: Date, default: null },
    history: { type: [historyEntrySchema], default: [] },
  },
  { timestamps: true },
);

// Workbook REQ-035: a student "may have only one active swap request". At most one open request per student (so also
// per student and term); completed, withdrawn and expired ones stay as history.
swapRequestSchema.index(
  { student: 1 },
  {
    name: 'one_open_request_per_student',
    unique: true,
    partialFilterExpression: { status: SWAP_REQUEST_STATUS.OPEN },
  },
);
// Open requests of a term (REQ-036 lists them; expiry looks them up).
swapRequestSchema.index({ term: 1, status: 1 });

export default mongoose.model('SwapRequest', swapRequestSchema);
