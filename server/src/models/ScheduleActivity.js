import mongoose from 'mongoose';
import { SCHEDULE_ACTIVITY_ACTIONS, SCHEDULE_ACTIVITY_ACTION_VALUES } from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// REQ-081/082/123-126: append-only log of processing and reopening an advising schedule.
// Contract: docs/schema.md ("Sprint 2 design", ScheduleActivity). Written only through recordScheduleActivity();
// rows are never edited or deleted. The staff fields are a snapshot taken when the action happened.
const scheduleActivitySchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    studentId: { type: String, required: true, trim: true }, // snapshot of the GUC student ID, for display and search
    term: { type: ObjectId, ref: 'Term' },
    schedule: { type: ObjectId, ref: 'AdvisingSchedule', required: true },
    action: { type: String, enum: SCHEDULE_ACTIVITY_ACTION_VALUES, required: true },
    version: { type: Number, min: 1, required: true },
    performedBy: { type: ObjectId, ref: 'User', required: true },
    staffName: { type: String, required: true, trim: true },
    staffEmail: { type: String, required: true, trim: true },
    staffRole: { type: String, required: true, trim: true },
    reason: {
      type: String,
      trim: true,
      required: [
        function reasonRequired() {
          return this.action === SCHEDULE_ACTIVITY_ACTIONS.REOPENED;
        },
        'A reason is required to reopen a schedule',
      ],
    },
  },
  { timestamps: true },
);

scheduleActivitySchema.index({ student: 1, createdAt: -1 });
scheduleActivitySchema.index({ action: 1, createdAt: -1 });
scheduleActivitySchema.index({ createdAt: -1 });

export default mongoose.model('ScheduleActivity', scheduleActivitySchema);
