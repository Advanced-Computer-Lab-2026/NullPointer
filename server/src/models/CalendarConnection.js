import mongoose from 'mongoose';
import { CALENDAR_PROVIDER_VALUES } from '../config/constants.js';

// REQ-116: a student's OAuth link to a calendar provider (docs/schema.md, "Sprint 2 design").
// The platform never asks for or stores the calendar password: only the OAuth tokens the provider gives back,
// encrypted with utils/tokenCrypto.js and hidden from queries by default (select: false).
const { ObjectId } = mongoose.Schema.Types;

const tokensSchema = new mongoose.Schema(
  {
    access: { type: String, default: null }, // encrypted
    refresh: { type: String, default: null }, // encrypted
    expiresAt: { type: Date, default: null }, // when the access token stops working
    scope: { type: String, default: '' },
  },
  { _id: false },
);

// One event this app created in the calendar. `key` names the schedule session it stands for
// (term:offering:slot:week), so a new sync updates the same event instead of adding a copy.
const eventSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    externalId: { type: String, required: true },
  },
  { _id: false },
);

const calendarConnectionSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: CALENDAR_PROVIDER_VALUES, required: true },
    accountEmail: { type: String, trim: true, lowercase: true, default: '' }, // the linked calendar account
    tokens: { type: tokensSchema, select: false, default: () => ({}) },
    calendarId: { type: String, default: 'primary' },
    connectedAt: { type: Date, required: true },
    lastSyncedAt: { type: Date, default: null },
    // Set when the provider refuses our tokens (expired or access removed): the student must connect again.
    needsReconnect: { type: Boolean, default: false },
    // While a sync runs, so a second sync at the same time cannot create copies of the events.
    syncingUntil: { type: Date, default: null },
    events: { type: [eventSchema], default: [] },
  },
  { timestamps: true },
);

calendarConnectionSchema.index({ user: 1, provider: 1 }, { unique: true });

export default mongoose.models.CalendarConnection ||
  mongoose.model('CalendarConnection', calendarConnectionSchema);
