import mongoose from 'mongoose';

// REQ-089: one wallet per student. The balance changes only together with a WalletTransaction row
const walletSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, unique: true },
    balance: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true },
);

export default mongoose.model('Wallet', walletSchema);
