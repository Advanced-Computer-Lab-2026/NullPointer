import mongoose from 'mongoose';
import {
  SWAP_MARKET,
  SWAP_MATCH_STATUS,
  SWAP_MATCH_STATUS_VALUES,
  SWAP_MATCH_TYPE_VALUES,
} from '../config/constants.js';

// Sprint 3, Smart Swap Marketplace: a set of marketplace entries whose students can all move at once. A direct swap
// has two members (A to B's group, B to A's), a cycle3 has three (A to B's, B to C's, C to A's). Every member must
// confirm (or have auto-accept for the group they get); then everyone moves in one transaction. Group sizes never
// change, because each member's move out is matched by another member's move in.
const { ObjectId } = mongoose.Schema.Types;

const memberSchema = new mongoose.Schema(
  {
    entry: { type: ObjectId, ref: 'SwapEntry', required: true },
    student: { type: ObjectId, ref: 'Student', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    fromTemplate: { type: ObjectId, ref: 'ScheduleTemplate', required: true },
    fromGroup: { type: Number, min: 1, required: true },
    toTemplate: { type: ObjectId, ref: 'ScheduleTemplate', required: true },
    toGroup: { type: Number, min: 1, required: true },
    rank: { type: Number, min: 1, max: SWAP_MARKET.MAX_PREFERENCES, required: true }, // rank of toGroup for them
    confirmed: { type: Boolean, default: false },
    autoAccepted: { type: Boolean, default: false },
    confirmedAt: { type: Date, default: null },
  },
  { _id: false },
);

const swapMatchSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: 'Term', required: true },
    type: { type: String, enum: SWAP_MATCH_TYPE_VALUES, required: true },
    members: {
      type: [memberSchema],
      validate: {
        validator: (list) => Array.isArray(list) && list.length >= 2 && list.length <= 3,
        message: 'A match has two or three members',
      },
    },
    // Sorted student ids joined with "-": the same set of students is never matched twice in a term after a
    // cancelled or expired match.
    memberKey: { type: String, required: true },
    status: {
      type: String,
      enum: SWAP_MATCH_STATUS_VALUES,
      default: SWAP_MATCH_STATUS.PENDING,
      required: true,
    },
    expiresAt: { type: Date, required: true },
    cancelReason: { type: String, trim: true, default: '' },
    cancelledBy: { type: ObjectId, ref: 'Student', default: null }, // the member who declined or withdrew
    completedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null }, // completed, cancelled or expired
  },
  { timestamps: true },
);

swapMatchSchema.index({ status: 1, expiresAt: 1 }); // the sweep expires overdue pending matches
swapMatchSchema.index({ term: 1, status: 1, createdAt: -1 }); // the coordinator list
swapMatchSchema.index({ term: 1, memberKey: 1 });

export default mongoose.model('SwapMatch', swapMatchSchema);
