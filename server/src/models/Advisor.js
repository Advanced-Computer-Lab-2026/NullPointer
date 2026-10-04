import mongoose from 'mongoose';

const advisorSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', unique: true, required: true },
  status: { type: String, enum: ['active', 'removed'], default: 'active' },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  addedAt: { type: Date, default: Date.now },
  removedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('Advisor', advisorSchema);