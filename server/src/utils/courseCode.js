import Course from '../models/Course.js';

// Course codes are compared without regard to case: "CSEN 100" and "csen 100" are the same course.
// The code is still stored exactly as it was typed the first time.

// MongoDB compares text with this collation case-insensitively (strength 2). The unique index on Course.code uses it too.
export const CODE_COLLATION = Object.freeze({ locale: 'en', strength: 2 });

// The same code written in any case gives the same key.
export const codeKey = (code) => String(code).trim().toLowerCase();

// The stored courses (only their code) whose code equals one of `codes`, ignoring case.
export const findCoursesByCodes = (codes) =>
  Course.find({ code: { $in: codes } }, null, { collation: CODE_COLLATION }).select('code');
