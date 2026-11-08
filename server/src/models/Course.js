import mongoose from 'mongoose';
import { COURSE_TYPES, SEASONS, MAJORSCODE, COURSE_CODE_REGEX } from '../config/constants.js';
import { courseHoursEqualCredits } from '../utils/courseHours.js';

const semesterSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORSCODE, required: true },
    semester: { type: Number, min: 1, max: 10, required: true },
  },
  { _id: false },
);

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, match: COURSE_CODE_REGEX }, // unique ignoring case: see the index below
    name: { type: String, required: true, trim: true },
    creditHours: { type: Number, required: true, min: 1 },
    lectureHours: { type: Number, required: true, min: 0 },
    tutorialHours: { type: Number, required: true, min: 0 },
    labHours: { type: Number, required: true, min: 0 },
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

courseSchema.path('labHours').validate({
  validator: function () {
    return courseHoursEqualCredits(this);
  },
  message: 'Lecture, tutorial and lab hours must add up to credit hours',
});

// "CSEN 100" and "csen 100" are the same course, so the unique index compares codes without regard to case.
// The collation is the same as CODE_COLLATION in utils/courseCode.js (not imported here: that file imports this model).
courseSchema.index(
  { code: 1 },
  { name: 'code_unique_ignore_case', unique: true, collation: { locale: 'en', strength: 2 } },
);

export default mongoose.model('Course', courseSchema);
