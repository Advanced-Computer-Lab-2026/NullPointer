import mongoose from 'mongoose';
import {
  ACADEMIC_YEAR_REGEX,
  COURSE_CODE_REGEX,
  RECORD_STATUSES,
  SITTINGS,
  TERM_SEASONS,
} from '../config/constants.js';

// REQ-054/055/056: one row per course attempt (history, transcript, failed courses).
// Failed then passed in the first makeup = two rows with the same year and season.
const academicRecordSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    // The catalogue course this attempt belongs to. courseCode/courseName stay as a snapshot and as a
    // fallback for records created before this field existed; readers prefer the live Course data.
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
    courseCode: { type: String, required: true, trim: true, match: COURSE_CODE_REGEX },
    courseName: { type: String, required: true, trim: true },
    creditHours: { type: Number, required: true, min: 0 },
    academicYear: { type: String, required: true, match: ACADEMIC_YEAR_REGEX },
    season: { type: String, enum: TERM_SEASONS, required: true },
    sitting: { type: String, enum: SITTINGS, default: 'regular', required: true },
    status: { type: String, enum: RECORD_STATUSES, required: true },
    // Passed and failed attempts always have a result; current and unattended ones do not.
    grade: {
      type: String,
      trim: true,
      required() {
        return ['passed', 'failed'].includes(this.status);
      },
    },
    gradePoint: { type: Number, min: 0, max: 5 },
  },
  { timestamps: true },
);

academicRecordSchema.index({ student: 1, academicYear: 1, season: 1 });
academicRecordSchema.index(
  { student: 1, courseCode: 1, academicYear: 1, season: 1, sitting: 1 },
  { unique: true },
);

export default mongoose.model('AcademicRecord', academicRecordSchema);
