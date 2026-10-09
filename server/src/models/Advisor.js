import mongoose from 'mongoose';

const advisorSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    status: { type: String, enum: ['active', 'removed'], required: true, default: 'active' },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    addedAt: { type: Date, required: true, default: Date.now },
    removedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

advisorSchema.index({ status: 1 });

export default mongoose.model('Advisor', advisorSchema);
