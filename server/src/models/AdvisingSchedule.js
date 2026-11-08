import mongoose from 'mongoose';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_SCHEDULE_STATUS_VALUES,
  SLOT_TYPE_VALUES,
  ALTERNATING_WEEKS,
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

const extraCreditRequestSchema = new mongoose.Schema(
  {
    requestedHours: { type: Number, required: true },
    courses: { type: Array, default: [] },
    totalCost: { type: Number, required: true },
    requestedAt: { type: Date, default: Date.now },
  },
  { _id: false },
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
    
    // Persistent tracking fields for REQ-083 rule enforcement & cost accumulation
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