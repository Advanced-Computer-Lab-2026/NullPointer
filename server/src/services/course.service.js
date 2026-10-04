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

// Invalid, zero or negative values fall back to the default instead of failing.
const toPositiveInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

// REQ-19: the course catalogue (electives included), sorted by code, one page at a time.
export async function listCourses(query = {}) {
  const page = toPositiveInt(query.page, 1);
  const limit = toPositiveInt(query.limit, 20);
  const [courses, total] = await Promise.all([
    Course.find()
      .sort({ code: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Course.countDocuments(),
  ]);
  return { courses, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}

// REQ-19: the details of one course. A malformed id is a CastError, which the errorHandler turns into 400.
export async function getCourseById(id) {
  const course = await Course.findById(id);
  if (!course) throw ApiError.notFound('Course not found');
  return course;
}
