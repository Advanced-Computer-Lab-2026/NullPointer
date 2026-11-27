import mongoose from 'mongoose';
import {
  CANCELLATION_REQUEST_STATUS,
  CANCELLATION_REQUEST_STATUS_VALUES,
} from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// One step in the life of a cancellation request: requested by the student, then approved, rejected or withdrawn.
const historySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: [
        'requested',
        ...CANCELLATION_REQUEST_STATUS_VALUES.filter(
          (s) => s !== CANCELLATION_REQUEST_STATUS.PENDING,
        ),
      ],
      required: true,
    },
    by: { type: ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true },
  },
  { _id: false },
);

// REQ-102 (option two, chosen by the PM): an advising student asks to cancel an approved extra-hours request that is
// paid (refund to the wallet) or deferred (remove the charge from the next installment). The Coordinator or
// Administrator approves it, which reverses the settlement (settlementReversal.service.js), or rejects it with a note.
// The student may withdraw it while it is pending, and may ask again after a rejection or a withdrawal.
// Owner: Omar Ahmed. Contract: docs/schema.md ("CancellationRequest").
const cancellationRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    request: { type: ObjectId, ref: 'ExtraHoursRequest', required: true },
    // the payment or deferred charge that settled the request when the student asked
    financialRecord: { type: ObjectId, ref: 'FinancialRecord', required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 }, // the student's
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: CANCELLATION_REQUEST_STATUS_VALUES,
      default: CANCELLATION_REQUEST_STATUS.PENDING,
      required: true,
    },
    // the Coordinator's or Administrator's decision (a withdrawal sets only decidedAt)
    decidedBy: { type: ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    decisionNote: { type: String, trim: true, maxlength: 500 },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

// Only one waiting request per extra-hours request; after a decision or a withdrawal the student may ask again.
cancellationRequestSchema.index(
  { request: 1 },
  { unique: true, partialFilterExpression: { status: CANCELLATION_REQUEST_STATUS.PENDING } },
);
// The staff list, newest first, filtered by status; the student's own requests.
cancellationRequestSchema.index({ status: 1, createdAt: -1 });
cancellationRequestSchema.index({ student: 1, createdAt: -1 });

export default mongoose.model('CancellationRequest', cancellationRequestSchema);
