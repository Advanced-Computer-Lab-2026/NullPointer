import mongoose from 'mongoose';
import { ACADEMIC_YEAR_REGEX, TERM_SEASONS } from '../config/constants.js';

// Checks that an academic year contains two consecutive four-digit years.
function isConsecutiveAcademicYear(academicYear) {
  if (!ACADEMIC_YEAR_REGEX.test(academicYear)) return false;
  const [startYear, endYear] = academicYear.split('/');
  return Number(endYear) === Number(startYear) + 1;
}

const termSchema = new mongoose.Schema(
  {
    academicYear: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: isConsecutiveAcademicYear,
        message: 'Academic year must contain consecutive years in YYYY/YYYY format',
      },
    },
    season: { type: String, enum: TERM_SEASONS, required: true },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true },
  },
  { timestamps: true },
);

termSchema.index({ academicYear: 1, season: 1 }, { unique: true });

export default mongoose.model('Term', termSchema);
