import mongoose from 'mongoose';
import {
  PREFERENCE_TYPE_VALUES,
  WEEK_DAYS,
  SLOT_TYPE_VALUES,
  TIME_REGEX,
  PREFERENCE_NOTE_MAX,
} from '../config/constants.js';

// REQ-057: one ranked scheduling preference. Which fields are filled depends on `type`:
//   preferredDay / avoidedDay / desiredDayOff  -> day
//   preferredTimeRange / avoidedTimeRange      -> startTime, endTime (+ optional day)
//   preferredGroup                              -> groupNumber (+ optional courseCode, slotType)
const preferenceItemSchema = new mongoose.Schema(
  {
    priority: { type: Number, required: true, min: 1 }, // 1 = most important
    type: { type: String, enum: PREFERENCE_TYPE_VALUES, required: true },
    day: { type: String, enum: WEEK_DAYS },
    startTime: { type: String, match: TIME_REGEX },
    endTime: { type: String, match: TIME_REGEX },
    groupNumber: { type: Number, min: 1 },
    courseCode: { type: String, trim: true },
    slotType: { type: String, enum: SLOT_TYPE_VALUES }, // lecture / tutorial / lab
  },
  { _id: false },
);

// A student's scheduling preferences for one term (REQ-057). Read by the advisor/coordinator in REQ-058.
// Submitting again updates the same document.
const preferenceSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    items: [preferenceItemSchema], // sorted by priority
    note: { type: String, trim: true, maxlength: PREFERENCE_NOTE_MAX, default: '' },
    submittedAt: { type: Date }, // first submission; updatedAt (timestamps) is the last change
    revision: { type: Number, min: 1 }, // 1 on first submission, +1 on every update
  },
  { timestamps: true },
);

preferenceSchema.index({ student: 1, term: 1 }, { unique: true });

export default mongoose.model('Preference', preferenceSchema);
