import mongoose from 'mongoose';
import { COURSE_TYPES, SEASONS, MAJORSCODE, COURSE_CODE_REGEX } from '../config/constants.js';

const semesterSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORSCODE, required: true },
    semester: { type: Number, min: 1, max: 10, required: true },
  },
  { _id: false },
);

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, match: COURSE_CODE_REGEX },
    name: { type: String, required: true, trim: true },
    creditHours: { type: Number, required: true, min: 0 },
    lectureHours: { type: Number, default: 0, min: 0 },
    tutorialHours: { type: Number, default: 0, min: 0 },
    labHours: { type: Number, default: 0, min: 0 },
    type: { type: String, enum: COURSE_TYPES, required: true },
    majors: [{ type: String, enum: MAJORSCODE }], // majors the course belongs to
    // For example, DMET 502 may recommend DMET semester 5 and CSEN semester 7.
    recommendedSemesters: {
      type: [semesterSchema],
      validate: {
        // Keep the catalogue invariant for writers that bypass Joi.
        validator: (semesters) => semesters.length > 0,
        message: 'A course needs at least one recommended semester',
      },
    },
    offeringSeasons: [{ type: String, enum: SEASONS }],
    prerequisites: { type: [String], default: [] }, // course codes, checked in the service
  },
  { timestamps: true },
);

export default mongoose.model('Course', courseSchema);
