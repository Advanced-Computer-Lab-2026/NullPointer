import mongoose from 'mongoose';
import {
  MAJORS,
  ACADEMIC_STANDINGS,
  ADVISING_REASONS,
  STUDENT_ID_REGEX,
} from '../config/constants.js';

// Academic profile of a student: 1:1 with a User whose role is normal_student or advising_student.
// Other features may add fields here (say so in your PR and update docs/schema.md).
const studentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    studentId: { type: String, required: true, unique: true, match: STUDENT_ID_REGEX },
    faculty: { type: String, default: 'MET' },
    major: { type: String, enum: MAJORS }, // optional: some advising students have no declared major
    currentSemester: { type: Number, required: true, min: 1, max: 12 },
    gpa: { type: Number, min: 0 },
    completedHours: { type: Number, default: 0, min: 0 },
    academicStanding: { type: String, enum: ACADEMIC_STANDINGS, default: 'Good Academic Standing' },
    advisingReasons: [{ type: String, enum: ADVISING_REASONS }],
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // current advisor (a User with role advisor)
    groupNumber: { type: Number }, // normal students: standard schedule group
    workflowStatus: { type: String }, // current step of the student's scheduling workflow; set by services only
    blockingStep: { type: String, trim: true }, // what the workflow is waiting on (REQ-006); set by services only
    // REQ-118: semesters in a row the student ended on probation; back to 0 after a semester in good standing.
    // Set only by services/probationStanding.service.js, once per semester (lastStandingTerm).
    probationStreak: { type: Number, default: 0, min: 0 },
    lastStandingTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
    probationWarningSentAt: { type: Date, default: null }, // the warning email of the current streak; null when none
  },
  { timestamps: true },
);

studentSchema.index({ advisor: 1 });
studentSchema.index({ major: 1, currentSemester: 1 });

export default mongoose.model('Student', studentSchema);
