import mongoose from 'mongoose';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_SCHEDULE_STATUS_VALUES,
  SLOT_TYPE_VALUES,
  ALTERNATING_WEEKS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_DECISION_VALUES,
  SETTLEMENT_STATUS_VALUES,
  SETTLEMENT_OPTION_VALUES,
  PAYMENT_METHOD_VALUES,
} from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

const entrySchema = new mongoose.Schema(
  {
    offering: { type: ObjectId, ref: 'Offering', required: true },
    courseCode: { type: String, required: true, trim: true },
    slotType: { type: String, enum: SLOT_TYPE_VALUES, required: true },
    slotId: { type: ObjectId, required: true },
    week: { type: String, enum: [...ALTERNATING_WEEKS, null], default: null },
  },
  { _id: false },
);

// REQ-083/084: one course inside an extra-credit request
const extraCreditCourseSchema = new mongoose.Schema(
  {
    courseId: { type: ObjectId, ref: 'Course', required: true },
    code: { type: String },
    hours: { type: Number, required: true },
    isRepeated: { type: Boolean, default: false },
  },
  { _id: false },
);

// REQ-084: the eligibility checks as they were when the request was made
const eligibilitySchema = new mongoose.Schema(
  {
    notOnProbation: { type: Boolean },
    isGraduatingWithinYear: { type: Boolean },
    extraHoursAfterRequest: { type: Number },
    extraHoursLimit: { type: Number, default: null },
    projectedTotalCredits: { type: Number },
    maxTotalCredits: { type: Number, default: 34 },
    passed: { type: Boolean },
  },
  { _id: false },
);

// REQ-084: the Coordinator's decision (set by later requirements; "pending" until then)
const decisionSchema = new mongoose.Schema(
  {
    status: { type: String, enum: EXTRA_HOURS_DECISION_VALUES, default: EXTRA_HOURS_DECISION.PENDING },
    decidedBy: { type: ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    note: { type: String },
  },
  { _id: false },
);

// REQ-086 (written by the settlement flow, REQ-090 to 095): how the student settles an approved request.
// Empty until the request is approved; REQ-086 filters on option and status.
const settlementSchema = new mongoose.Schema(
  {
    status: { type: String, enum: SETTLEMENT_STATUS_VALUES },
    option: { type: String, enum: SETTLEMENT_OPTION_VALUES },
    method: { type: String, enum: PAYMENT_METHOD_VALUES },
  },
  { _id: false },
);

// REQ-095: one step in a request's status and decision history. Append-only: never edit or remove an entry.
// status is a decision (EXTRA_HOURS_DECISION) or a settlement status (SETTLEMENT_STATUS).
const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: [...EXTRA_HOURS_DECISION_VALUES, ...SETTLEMENT_STATUS_VALUES], required: true },
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
    note: { type: String },
  },
  { _id: false },
);

const extraCreditRequestSchema = new mongoose.Schema(
  {
    requestedHours: { type: Number, required: true },
    courses: { type: [extraCreditCourseSchema], default: [] },
    totalCost: { type: Number, required: true },
    requestedAt: { type: Date, default: Date.now },
    requestedBy: { type: ObjectId, ref: 'User' },
    eligibility: { type: eligibilitySchema, default: undefined },
    decision: { type: decisionSchema, default: () => ({ status: EXTRA_HOURS_DECISION.PENDING }) },
    settlement: { type: settlementSchema, default: undefined },
    history: { type: [historyEntrySchema], default: [] },
  },
  { _id: true },
);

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
    extraCreditRequests: { type: [extraCreditRequestSchema], default: [] },

    // REQ-083 rule enforcement and cost accumulation
    totalCreditHours: { type: Number, default: 0 },
    extraCreditHoursTotal: { type: Number, default: 0 },
    isGraduatingWithinYear: { type: Boolean, default: false },
    totalCost: { type: Number, default: 0 },

    createdBy: { type: ObjectId, ref: 'User', required: true },
    updatedBy: { type: ObjectId, ref: 'User' },
    processedBy: { type: ObjectId, ref: 'User' },
    processedAt: { type: Date },
  },
  { timestamps: true },
);

advisingScheduleSchema.index({ student: 1, term: 1 }, { unique: true });
advisingScheduleSchema.index({ term: 1, status: 1 });

export default mongoose.model('AdvisingSchedule', advisingScheduleSchema);