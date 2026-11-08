import mongoose from 'mongoose';
import { WALLET_TRANSACTION_TYPE_VALUES } from '../config/constants.js';

// REQ-089: one credit (refund) or debit (payment) on a student's wallet. Rows are never edited or deleted.
// balanceAfter is the wallet balance right after this transaction (the "resulting balance").
const walletTransactionSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    type: { type: String, enum: WALLET_TRANSACTION_TYPE_VALUES, required: true },
    amount: { type: Number, required: true, min: 1 },
    balanceAfter: { type: Number, required: true, min: 0 },
    description: { type: String, required: true, trim: true, maxlength: 200 },
    // Optional pointer to the related request or payment, for example { kind: 'ExtraHoursRequest', id: ... }.
    related: {
      kind: { type: String, trim: true },
      id: { type: mongoose.Schema.Types.ObjectId },
    },
  },
  { timestamps: true },
);

// The history page lists one student's transactions, newest first.
walletTransactionSchema.index({ student: 1, createdAt: -1 });

export default mongoose.model('WalletTransaction', walletTransactionSchema);
