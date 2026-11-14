import mongoose from 'mongoose';
import {
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_DECISION_VALUES,
  SETTLEMENT_STATUS_VALUES,
  SETTLEMENT_OPTION_VALUES,
  PAYMENT_METHOD_VALUES,
} from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// One course of the request, priced when the request is made (EXTRA_HOURS_RATES).
const courseSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true, trim: true },
    hours: { type: Number, required: true, min: 1 }, // the catalogue credit hours of the course
    isRepeat: { type: Boolean, required: true }, // the student attempted it before (AcademicRecord)
    rate: { type: Number, required: true, min: 0 }, // EGP per hour
    subtotal: { type: Number, required: true, min: 0 }, // hours x rate
  },
  { _id: false },
);

// Each REQ-083 rule as it was checked when the request was made.
const eligibilitySchema = new mongoose.Schema(
  {
    notOnProbation: { type: Boolean, required: true },
    graduatingWithinYear: { type: Boolean, required: true },
    allowance: { type: Number, default: null }, // allowedCreditHours(student); null when the semester has none
    scheduledHours: { type: Number, required: true }, // hours already in the advising draft for the term
    otherExtraHours: { type: Number, required: true }, // hours of the student's other open or approved requests
    projectedHours: { type: Number, required: true }, // scheduled + other requests + this request
    maximumHours: { type: Number, required: true }, // CREDIT_HOUR_LIMITS.maximumHours
    hoursAboveAllowance: { type: Number, required: true },
    hoursAboveAllowanceLimit: { type: Number, default: null }, // 3, or null when graduating within a year
    passed: { type: Boolean, required: true },
  },
  { _id: false },
);

// Written by the settlement flow (REQ-090 to 095). Empty until the request is approved (REQ-087).
const settlementSchema = new mongoose.Schema(
  {
    status: { type: String, enum: SETTLEMENT_STATUS_VALUES },
    option: { type: String, enum: SETTLEMENT_OPTION_VALUES },
    method: { type: String, enum: PAYMENT_METHOD_VALUES },
    financialRecord: { type: ObjectId, ref: 'FinancialRecord' },
  },
  { _id: false },
);

// Append-only (REQ-095): never edit or remove an entry. status is a decision or a settlement status.
const historySchema = new mongoose.Schema(
  {
    status: { type: String, enum: [...EXTRA_HOURS_DECISION_VALUES, ...SETTLEMENT_STATUS_VALUES], required: true },
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true },
  },
  { _id: false },
);

// REQ-083 to 088, 090 to 097: an Advisor's request for extra credit hours for an advising student in one term,
// then the Coordinator's decision, then the student's settlement. Contract: docs/schema.md ("ExtraHoursRequest").
const extraHoursRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    advisingSchedule: { type: ObjectId, ref: 'AdvisingSchedule' }, // the term's draft, when one exists
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    courses: {
      type: [courseSchema],
      validate: { validator: (list) => list.length > 0, message: 'At least one course is required' },
    },
    totalHours: { type: Number, required: true, min: 1 },
    totalCost: { type: Number, required: true, min: 0 },
    // REQ-060 bachelor-project mode: all course hours are extra hours, and the project's own credit hours count
    // towards the 34-hour maximum (checked again on approval).
    bachelorProject: { type: Boolean, default: false },
    projectHours: { type: Number, default: 0, min: 0 },
    eligibility: { type: eligibilitySchema, required: true },
    status: {
      type: String,
      enum: EXTRA_HOURS_DECISION_VALUES,
      default: EXTRA_HOURS_DECISION.PENDING,
      required: true,
    },
    // decision fields (REQ-087; REQ-096 sets decidedAt when an Advisor withdraws)
    decidedBy: { type: ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    responseNote: { type: String, trim: true, maxlength: 500 },
    settlement: { type: settlementSchema, default: undefined },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

extraHoursRequestSchema.index({ student: 1, term: 1, status: 1 });
extraHoursRequestSchema.index({ status: 1, createdAt: -1 });
extraHoursRequestSchema.index({ requestedBy: 1, createdAt: -1 });

export default mongoose.model('ExtraHoursRequest', extraHoursRequestSchema);
