import mongoose from 'mongoose';

const advisorAssignmentSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'Advisor', required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, required: true, default: Date.now },
    unassignedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

advisorAssignmentSchema.index({ student: 1, unassignedAt: 1 });
advisorAssignmentSchema.index({ advisor: 1, unassignedAt: 1 });

export default mongoose.model('AdvisorAssignment', advisorAssignmentSchema);
