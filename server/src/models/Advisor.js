import mongoose from 'mongoose';

const advisorSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  status: {
    type: String,
    enum: ['active', 'removed'],
    default: 'active'
  },
  removedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

export const Advisor = mongoose.model('Advisor', advisorSchema);