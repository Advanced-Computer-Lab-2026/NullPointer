import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-18: an administrator adds a course to the catalogue. `data` is already validated by Joi in the routes file.
export async function createCourse(data) {
  if (await Course.exists({ code: data.code })) {
    throw ApiError.conflict(`A course with code ${data.code} already exists`);
  }

  // Every prerequisite must already be in the catalogue.
  if (data.prerequisites?.length) {
    const found = await Course.find({ code: { $in: data.prerequisites } }).select('code');
    const foundCodes = new Set(found.map((c) => c.code));
    const missing = data.prerequisites.filter((code) => !foundCodes.has(code));
    if (missing.length) {
      throw ApiError.badRequest(`Prerequisite course(s) not found: ${missing.join(', ')}`);
    }
  }

  return Course.create(data); // a concurrent duplicate code is caught by the unique index (errorHandler -> 409)
}
