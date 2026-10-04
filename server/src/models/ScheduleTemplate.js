import mongoose from 'mongoose';
import { ALTERNATING_WEEKS, MAJORS, TEMPLATE_STATUS_VALUES } from '../config/constants.js';

// Standard weekly schedule of one normal-student group (term + major + semester + group). REQ-028.
// Times and rooms are not copied: every pick points to a slot inside Offering.slots.
const pickedSlotSchema = new mongoose.Schema(
  {
    slotId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Set only for a session held every other week (odd hours); null or missing means weekly.
    week: { type: String, enum: [...ALTERNATING_WEEKS, null], default: null },
  },
  { _id: false },
);

const templateCourseSchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'Offering', required: true },
    slots: { type: [pickedSlotSchema], default: [] },
    // The earlier planned shape, kept in sync with slots so code and data using it still work.
    slotIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  },
  { _id: false },
);

// Accepts the older slotIds-only shape (all weekly) and always mirrors slots back into slotIds.
templateCourseSchema.pre('validate', function syncSlotIds() {
  if (this.slots.length === 0 && this.slotIds.length > 0) {
    this.slots = this.slotIds.map((slotId) => ({ slotId, week: null }));
  }
  this.slotIds = this.slots.map((slot) => slot.slotId);
});

const scheduleTemplateSchema = new mongoose.Schema(
  {
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    major: { type: String, enum: MAJORS, required: true },
    semester: { type: Number, required: true, min: 1, max: 12 },
    groupNumber: { type: Number, required: true, min: 1 },
    status: { type: String, enum: TEMPLATE_STATUS_VALUES, required: true },
    courses: { type: [templateCourseSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

scheduleTemplateSchema.index({ term: 1, major: 1, semester: 1, groupNumber: 1 }, { unique: true });

export default mongoose.model('ScheduleTemplate', scheduleTemplateSchema);
