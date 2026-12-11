import mongoose from 'mongoose';
import {
  SWAP_ENTRY_ACTIVE_STATUSES,
  SWAP_ENTRY_EVENT_VALUES,
  SWAP_ENTRY_STATUS,
  SWAP_ENTRY_STATUS_VALUES,
  SWAP_MARKET,
} from '../config/constants.js';

// Sprint 3, Smart Swap Marketplace: a normal student's ranked list of groups they would move to in one term.
// Groups are identified by their published ScheduleTemplate (groupNumber alone is not unique across majors and
// semesters). The matching engine (services/swapMatching.service.js) pairs entries into SwapMatch documents.
// history[] is append-only.
const { ObjectId } = mongoose.Schema.Types;

const preferenceSchema = new mongoose.Schema(
  {
    template: { type: ObjectId, ref: 'ScheduleTemplate', required: true },
    groupNumber: { type: Number, min: 1, required: true },
    rank: { type: Number, min: 1, max: SWAP_MARKET.MAX_PREFERENCES, required: true }, // 1 = most wanted
    autoAccept: { type: Boolean, default: false }, // "if this group comes up, switch me without asking"
  },
  { _id: false },
);

const historySchema = new mongoose.Schema(
  {
    event: { type: String, enum: SWAP_ENTRY_EVENT_VALUES, required: true },
    at: { type: Date, required: true },
    match: { type: ObjectId, ref: 'SwapMatch', default: null },
    note: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

// 1 to MAX_PREFERENCES preferences, distinct groups and distinct ranks.
function validPreferences(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > SWAP_MARKET.MAX_PREFERENCES)
    return false;
  const templates = new Set(list.map((p) => String(p.template)));
  const ranks = new Set(list.map((p) => p.rank));
  return templates.size === list.length && ranks.size === list.length;
}

const swapEntrySchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'Student', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    // The student's group when the entry was made; matching closes the entry if the schedule moved meanwhile.
    fromTemplate: { type: ObjectId, ref: 'ScheduleTemplate', required: true },
    fromGroup: { type: Number, min: 1, required: true },
    preferences: {
      type: [preferenceSchema],
      validate: {
        validator: validPreferences,
        message: `Choose 1 to ${SWAP_MARKET.MAX_PREFERENCES} different groups with different ranks`,
      },
    },
    status: {
      type: String,
      enum: SWAP_ENTRY_STATUS_VALUES,
      default: SWAP_ENTRY_STATUS.SEARCHING,
      required: true,
    },
    currentMatch: { type: ObjectId, ref: 'SwapMatch', default: null }, // set while on hold
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

// One active (searching or on hold) entry per student and term.
swapEntrySchema.index(
  { student: 1, term: 1 },
  {
    name: 'one_active_entry_per_student_term',
    unique: true,
    partialFilterExpression: { status: { $in: [...SWAP_ENTRY_ACTIVE_STATUSES] } },
  },
);
// Matching reads the searching entries of a term.
swapEntrySchema.index({ term: 1, status: 1 });

export default mongoose.model('SwapEntry', swapEntrySchema);
