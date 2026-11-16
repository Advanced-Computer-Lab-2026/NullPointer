import mongoose from 'mongoose';
import { EXIT_EXAM_STATUS, EXIT_EXAM_STATUS_VALUES } from '../config/constants.js';

// REQ-108, 109 and 115: an advisor's request to cover the one remaining failed course with an exit exam, then the
// Coordinator's decision (docs/schema.md, "Sprint 2 design"). history[] is append-only and is never rewritten.
const { ObjectId } = mongoose.Schema.Types;

const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: EXIT_EXAM_STATUS_VALUES, required: true },
    by: { type: ObjectId, ref: 'User', default: null },
    at: { type: Date, required: true },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

const exitExamRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    advisor: { type: ObjectId, ref: 'User', required: true },
    courseCode: { type: String, trim: true, required: true },
    reason: { type: String, trim: true, required: true },
    status: {
      type: String,
      enum: EXIT_EXAM_STATUS_VALUES,
      default: EXIT_EXAM_STATUS.PENDING,
      required: true,
    },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    responseNote: { type: String, trim: true, default: '' },
    history: { type: [historyEntrySchema], default: [] },
  },
  { timestamps: true },
);

// One APPROVED exit exam per student, whichever advisor asked (REQ-109): a plan may leave out only one failed course, so
// two Coordinators approving two requests of the same student at the same moment cannot both succeed (the service
// answers 409).
exitExamRequestSchema.index(
  { student: 1 },
  {
    name: 'one_approved_exit_exam_per_student',
    unique: true,
    partialFilterExpression: { status: EXIT_EXAM_STATUS.APPROVED },
  },
);

export default mongoose.model('ExitExamRequest', exitExamRequestSchema);
