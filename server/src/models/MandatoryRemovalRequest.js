import mongoose from 'mongoose';
import {
  MANDATORY_REMOVAL_STATUS,
  MANDATORY_REMOVAL_STATUS_VALUES,
  MANDATORY_REMOVAL_REASON_VALUES,
} from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// One step in the life of a request: requested (REQ-064), then approved or rejected (REQ-069).
const historySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['requested', ...MANDATORY_REMOVAL_STATUS_VALUES.filter((s) => s !== 'pending')],
      required: true,
    },
    by: { type: ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true },
  },
  { _id: false },
);

// An advisor's request to remove one mandatory course from an advising student's schedule (REQ-064 to 069).
// The Coordinator approves or rejects it. An approved removal takes the course out of the student's mandatory courses
// for that term (REQ-069); a rejected one leaves it mandatory.
const mandatoryRemovalRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    courseCode: { type: String, required: true, trim: true },
    reason: { type: String, enum: MANDATORY_REMOVAL_REASON_VALUES, required: true },
    note: { type: String, required: true, trim: true, maxlength: 500 },
    requestedBy: { type: ObjectId, ref: 'User', required: true }, // the advisor
    status: {
      type: String,
      enum: MANDATORY_REMOVAL_STATUS_VALUES,
      default: MANDATORY_REMOVAL_STATUS.PENDING,
      required: true,
    },
    // REQ-069: the Coordinator's decision
    decidedBy: { type: ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    decisionNote: { type: String, trim: true, maxlength: 500 },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

// A student can have only one waiting request per course and term. A rejected request can be sent again.
mandatoryRemovalRequestSchema.index(
  { student: 1, term: 1, courseCode: 1 },
  { unique: true, partialFilterExpression: { status: MANDATORY_REMOVAL_STATUS.PENDING } },
);
// REQ-065 to 067: the Coordinator's list, newest first, filtered by status
mandatoryRemovalRequestSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('MandatoryRemovalRequest', mandatoryRemovalRequestSchema);
