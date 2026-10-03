import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';

// #TODO REQ-018: replace stub upsert with lookup/validation of an existing catalogue Course ID.
// This temporary adapter stores only supplied code/name and never invents curriculum metadata.
export async function resolveCatalogueCourseStub(courseData) {
  let course;
  try {
    course = await Course.findOneAndUpdate(
      { code: courseData.code },
      { $setOnInsert: { code: courseData.code, name: courseData.name } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    // A concurrent stub insertion can win the unique-code race; reuse its course identity.
    course = await Course.findOne({ code: courseData.code });
    if (!course) throw error;
  }
  if (course.name !== courseData.name) {
    throw ApiError.conflict('Course code already exists with a different name');
  }
  return course;
}
