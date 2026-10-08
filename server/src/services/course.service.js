import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-18: an administrator adds a course to the catalogue. `data` is already validated by Joi in the routes file.
export async function createCourse(data) {
  if (await Course.exists({ code: data.code })) {
    throw ApiError.conflict(`A course with code ${data.code} already exists`);
  }

  await assertPrerequisitesExist(data.prerequisites);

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

// Checks that every prerequisite code is in the catalogue (shared by create and update).
async function assertPrerequisitesExist(codes) {
  if (!codes?.length) return;
  const found = await Course.find({ code: { $in: codes } }).select('code');
  const foundCodes = new Set(found.map((c) => c.code));
  const missing = codes.filter((code) => !foundCodes.has(code));
  if (missing.length) {
    throw ApiError.badRequest(`Prerequisite course(s) not found: ${missing.join(', ')}`);
  }
}

// Every collection that stores a course code as text must be updated here when a code changes.
// Owners of AcademicRecord, Schedule and any other collection that stores courseCode: add your updateMany here.
async function updateCourseCodeReferences(oldCode, newCode, renamedCourseId, session) {
  await Course.updateMany(
    { prerequisites: oldCode, _id: { $ne: renamedCourseId } },
    { $set: { 'prerequisites.$': newCode } },
    { session },
  );
}

// REQ-20: an administrator edits a course. `data` holds only the fields to change, already validated by Joi.
// The code may change: the course is renamed and the old code is replaced in other courses' prerequisites (one transaction).
export async function updateCourse(id, data) {
  const course = await Course.findById(id);
  if (!course) throw ApiError.notFound('Course not found');

  const oldCode = course.code;
  const { code: newCode, ...changes } = data;
  const isRename = Boolean(newCode) && newCode !== oldCode; // the same code again is "no rename"
  if (isRename) {
    if (await Course.exists({ code: newCode, _id: { $ne: course._id } })) {
      throw ApiError.conflict(`A course with code ${newCode} already exists`);
    }
    changes.code = newCode;
  }

  course.set(changes);
 if (!course.majors.length) {
  throw ApiError.badRequest('A course needs at least one major');
}
if (!course.offeringSeasons.length) {
  throw ApiError.badRequest('A course needs at least one offering season');
}
  // The rules that depend on several fields are checked on the final result, not only on what was sent.
  if (!course.recommendedSemesters.length) {
    throw ApiError.badRequest('A course needs at least one recommended semester');
  }
  if (course.recommendedSemesters.some((s) => !course.majors.includes(s.major))) {
    throw ApiError.badRequest('Each recommended semester must use one of the selected majors');
  }
  // One recommended semester per selected major: a major without an entry is not allowed.
  if (course.majors.some((m) => !course.recommendedSemesters.some((s) => s.major === m))) {
    throw ApiError.badRequest('Every selected major needs a recommended semester');
  }
  if (course.prerequisites.includes(course.code)) {
    throw ApiError.badRequest('A course cannot be its own prerequisite');
  }
  if (changes.prerequisites) await assertPrerequisitesExist(course.prerequisites);

  if (!isRename) return course.save(); // the schema validates enums and minimums again (errorHandler -> 400)

  // A rename changes this course and the prerequisites of other courses: all of it, or none of it.
  const session = await Course.startSession();
  try {
    await session.withTransaction(async () => {
      await course.save({ session });
      await updateCourseCodeReferences(oldCode, newCode, course._id, session);
    });
  } finally {
    await session.endSession();
  }
  return course;
}

export async function deleteCourse(id) {
  const course = await Course.findById(id);
  if (!course) throw ApiError.notFound('Course not found');


  let removed = 0;
  const session = await Course.startSession();
  try {
    await session.withTransaction(async () => {
      await Course.deleteOne({ _id: course._id }, { session });
      const result = await Course.updateMany(
        { prerequisites: course.code },
        { $pull: { prerequisites: course.code } },
        { session },
      );
      removed = result.modifiedCount ?? 0;
    });
  } finally {
    await session.endSession();
  }
  return { _id: course._id, code: course.code, name: course.name, removedFromPrerequisites: removed };
}
