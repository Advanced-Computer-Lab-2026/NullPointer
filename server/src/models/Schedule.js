import mongoose from 'mongoose';
import { SCHEDULE_STATUS_VALUES } from '../config/constants.js';

// A normal student's standard schedule for one term (REQ-030): the group the student is assigned to
// and that group's published template. Its sessions are not stored here; they come from the
// referenced template's picks (getScheduleSessions in services/scheduleSessions.service.js).
// Read by REQ-031 to 034 and 049, and by the REQ-029 template edit lock (schedules.template).
const scheduleSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    status: { type: String, enum: SCHEDULE_STATUS_VALUES, required: true },
    groupNumber: { type: Number, min: 1, required: true },
    template: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate', required: true },
  },
  { timestamps: true },
);

scheduleSchema.index({ student: 1, term: 1 }, { unique: true });
// Group sizes per template and the REQ-029 edit lock look schedules up by template.
scheduleSchema.index({ template: 1 });

export default mongoose.model('Schedule', scheduleSchema);
