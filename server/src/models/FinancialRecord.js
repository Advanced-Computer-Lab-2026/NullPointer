import mongoose from 'mongoose';
import {
  FINANCIAL_RECORD_STATUS_VALUES,
  PAYMENT_METHOD_VALUES,
  SETTLEMENT_OPTION_VALUES,
} from '../config/constants.js';

// REQ-091 to 102, 127: one payment attempt, deferred charge or reversal of an extra-hours request (docs/schema.md,
// "Sprint 2 design"). Owner: Omar Ahmed. Read by Omar Elhousseiny's financial records list (REQ-098 to 101, 127).
// Never store card numbers, CVVs or gateway passwords: only the gateway's reference and the result.
const { ObjectId } = mongoose.Schema.Types;

// REQ-102: filled when a paid charge is refunded or a deferred charge is cancelled. The record itself is kept.
const reversalSchema = new mongoose.Schema(
  {
    by: { type: ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
    reason: { type: String, trim: true, default: '' },
    walletTransaction: { type: ObjectId, ref: 'WalletTransaction', default: null }, // the refund credit, if any
  },
  { _id: false },
);

const financialRecordSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    request: { type: ObjectId, ref: 'ExtraHoursRequest', required: true },
    option: { type: String, enum: SETTLEMENT_OPTION_VALUES, required: true },
    method: { type: String, enum: [...PAYMENT_METHOD_VALUES, null], default: null }, // null for a deferral
    amount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: FINANCIAL_RECORD_STATUS_VALUES, required: true },
    transactionRef: { type: String, trim: true, default: null }, // wallet or gateway reference
    deferredChargeRef: { type: String, trim: true, default: null },
    installment: {
      label: { type: String, trim: true, default: null },
      dueDate: { type: Date, default: null },
    },
    paidAt: { type: Date, default: null },
    // REQ-093: why a card payment did not go through (the gateway's message), for a failed attempt only
    failureReason: { type: String, trim: true, maxlength: 300, default: null },
    reversal: { type: reversalSchema, default: null },
  },
  { timestamps: true },
);

// The history page lists one student's records, newest first.
financialRecordSchema.index({ student: 1, createdAt: -1 });
// One request can have several records (a failed payment, then a successful retry).
financialRecordSchema.index({ request: 1 });
// "Unique when set": two records may both have no reference, but never the same one.
financialRecordSchema.index(
  { transactionRef: 1 },
  { unique: true, partialFilterExpression: { transactionRef: { $type: 'string' } } },
);
financialRecordSchema.index(
  { deferredChargeRef: 1 },
  { unique: true, partialFilterExpression: { deferredChargeRef: { $type: 'string' } } },
);

export default mongoose.model('FinancialRecord', financialRecordSchema);
