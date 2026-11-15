import mongoose from 'mongoose';
import {
  GRADUATION_PLAN_STATUS,
  GRADUATION_PLAN_STATUS_VALUES,
  SEASONS,
} from '../config/constants.js';

// REQ-103 to 107 and 110 to 114: an advisor's plan for the remaining courses of an advising student
// (docs/schema.md, "Sprint 2 design"). A draft is visible only to its advisor. A rejection returns the plan to
// draft and is kept in history[], which is append-only and is never rewritten.
const { ObjectId } = mongoose.Schema.Types;

// One planned term: its place in the plan, its season and semester (a Summer keeps the number of the Spring before
// it), the courses placed in it and their total credit hours.
const termSchema = new mongoose.Schema(
  {
    order: { type: Number, min: 1, required: true },
    season: { type: String, enum: SEASONS, required: true },
    semester: { type: Number, min: 1, required: true }, // no upper limit: a student may go past semester 10
    courseCodes: { type: [String], default: [] },
    creditHours: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: GRADUATION_PLAN_STATUS_VALUES, required: true },
    by: { type: ObjectId, ref: 'User', default: null },
    at: { type: Date, required: true },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

const graduationPlanSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    advisor: { type: ObjectId, ref: 'User', required: true }, // the creator
    status: {
      type: String,
      enum: GRADUATION_PLAN_STATUS_VALUES,
      default: GRADUATION_PLAN_STATUS.DRAFT,
      required: true,
    },
    terms: { type: [termSchema], default: [] },
    // The approved exit exam that covers the one course left out of the terms. Empty when there is none.
    exitExamRequest: { type: ObjectId, ref: 'ExitExamRequest', default: null },
    submittedAt: { type: Date, default: null },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    responseNote: { type: String, trim: true, default: '' },
    history: { type: [historyEntrySchema], default: [] },
  },
  { timestamps: true },
);

// One draft per advisor and student, enforced by the database: two "Create" requests at the same moment cannot both
// pass the check in the service, so the second insert fails with a duplicate-key error (the service answers 409).
graduationPlanSchema.index(
  { student: 1, advisor: 1 },
  { unique: true, partialFilterExpression: { status: GRADUATION_PLAN_STATUS.DRAFT } },
);

// One SUBMITTED plan per advisor and student (REQ-107), for the same reason: two "Submit" requests at the same moment
// cannot both create a submitted plan (the service answers 409). The key order differs from the draft index so the two
// partial indexes never share a key pattern. Accepted plans have their own index below.
graduationPlanSchema.index(
  { advisor: 1, student: 1 },
  {
    name: 'one_submitted_plan_per_advisor_and_student',
    unique: true,
    partialFilterExpression: { status: GRADUATION_PLAN_STATUS.SUBMITTED },
  },
);

// One ACCEPTED plan per student, whichever advisor made it (REQ-113): two Coordinators accepting two plans of the same
// student at the same moment cannot both succeed (the service answers 409).
graduationPlanSchema.index(
  { student: 1 },
  {
    name: 'one_accepted_plan_per_student',
    unique: true,
    partialFilterExpression: { status: GRADUATION_PLAN_STATUS.ACCEPTED },
  },
);

export default mongoose.model('GraduationPlan', graduationPlanSchema);
