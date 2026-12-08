import mongoose from 'mongoose';
import { ADVISOR_MEETING_RULES, SLOT_DAYS, SLOT_TIME_REGEX } from '../config/constants.js';

const { ObjectId } = mongoose.Schema.Types;

// Compares zero-padded "HH:mm" values on the same day.
function endsAfterStart(endTime) {
  return endTime > this.startTime;
}

// One weekly window, for example Sunday 10:00 to 12:00. Students book 15-minute meetings inside it.
const windowSchema = new mongoose.Schema(
  {
    day: { type: String, enum: SLOT_DAYS, required: true },
    startTime: { type: String, match: SLOT_TIME_REGEX, required: true },
    endTime: {
      type: String,
      match: SLOT_TIME_REGEX,
      required: true,
      validate: { validator: endsAfterStart, message: 'endTime must be after startTime' },
    },
  },
  { _id: false },
);

// Advisor office hours: the weekly availability one Advisor publishes. Saving replaces every window at once; meetings
// already booked stay booked even if their time is no longer inside a window. Owner: Omar Ahmed.
const advisorAvailabilitySchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: 'User', required: true, unique: true },
    windows: {
      type: [windowSchema],
      default: [],
      validate: {
        validator: (windows) => windows.length <= ADVISOR_MEETING_RULES.maxWindowsPerAdvisor,
        message: `At most ${ADVISOR_MEETING_RULES.maxWindowsPerAdvisor} windows`,
      },
    },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export default mongoose.model('AdvisorAvailability', advisorAvailabilitySchema);
