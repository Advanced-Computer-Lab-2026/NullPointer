import mongoose from 'mongoose';
import { REMINDER_KIND_VALUES } from '../config/constants.js';

// Records one sent reminder so repeated job runs do not notify the same recipient twice.
const reminderLogSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: REMINDER_KIND_VALUES, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    key: { type: String, required: true, unique: true, trim: true },
    sentAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true },
);

reminderLogSchema.index({ kind: 1, user: 1, term: 1 });

export default mongoose.model('ReminderLog', reminderLogSchema);
