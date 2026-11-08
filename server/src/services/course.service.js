import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import AcademicRecord from '../models/AcademicRecord.js';
import { TERM_SEASONS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { CODE_COLLATION, codeKey, findCoursesByCodes } from '../utils/courseCode.js';
import { courseHoursEqualCredits } from '../utils/courseHours.js';

// The message for a code that is taken. If it is taken in another case ("csen 100" vs "CSEN 100") it says which.
const codeTakenMessage = (code, existingCode) =>
  existingCode === code
    ? `A course with code ${code} already exists`
    : `A course with code ${code} already exists (as ${existingCode})`;

// REQ-18: an administrator adds a course to the catalogue. `data` is already validated by Joi in the routes file.
// Codes are compared without regard to case, so "csen 100" is a duplicate of "CSEN 100".
export async function createCourse(data) {
  const [duplicate] = await findCoursesByCodes([data.code]);
  if (duplicate) throw ApiError.conflict(codeTakenMessage(data.code, duplicate.code));

  const prerequisites = await resolvePrerequisites(data.prerequisites);

  return Course.create({ ...data, prerequisites }); // a concurrent duplicate code is caught by the unique index (errorHandler -> 409)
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

// Checks that every prerequisite code is in the catalogue (shared by create and update), ignoring case.
// Returns the codes as they are stored ("csen 100" becomes "CSEN 100"), without repeats.
async function resolvePrerequisites(codes) {
  if (!codes?.length) return codes ?? [];
  const found = await findCoursesByCodes(codes);
  const stored = new Map(found.map((c) => [codeKey(c.code), c.code]));
  const missing = codes.filter((code) => !stored.has(codeKey(code)));
  if (missing.length) {
    throw ApiError.badRequest(`Prerequisite course(s) not found: ${missing.join(', ')}`);
  }
  return [...new Set(codes.map((code) => stored.get(codeKey(code))))];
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
    // Another course with this code, in any case. The course itself does not count: "csen 100" -> "CSEN 100" is allowed.
    const taken = (await findCoursesByCodes([newCode])).find(
      (other) => String(other._id) !== String(course._id),
    );
    if (taken) throw ApiError.conflict(codeTakenMessage(newCode, taken.code));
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
  if (course.prerequisites.some((prerequisite) => codeKey(prerequisite) === codeKey(course.code))) {
    throw ApiError.badRequest('A course cannot be its own prerequisite');
  }
  if (!courseHoursEqualCredits(course)) {
    throw ApiError.badRequest('Lecture, tutorial and lab hours must add up to credit hours');
  }
  if (changes.prerequisites)
    course.set({ prerequisites: await resolvePrerequisites(course.prerequisites) });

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

// Terms and records are listed by academic year, then by season in the order of the academic year.
const byTermOrder = (a, b) =>
  a.academicYear.localeCompare(b.academicYear) ||
  TERM_SEASONS.indexOf(a.season) - TERM_SEASONS.indexOf(b.season);

// Everything that still uses a course. A course that is used anywhere cannot be deleted.
// Teammates: when a new collection refers to a course, add your query HERE (and its reason in deleteCourse below).
export async function findCourseDependencies(course) {
  // 1. Other courses that list this course's code as a prerequisite.
  const prerequisiteOf = await Course.find({ prerequisites: course.code }, null, {
    collation: CODE_COLLATION,
  })
    .select('code name')
    .sort('code');

  // 2. Offerings of this course, each with the year and season of its term.
  const offerings = (
    await Offering.find({ course: course._id })
      .select('term')
      .populate('term', 'academicYear season')
  )
    .map((offering) => offering.term ?? { academicYear: 'unknown term', season: '' }) // still blocks the delete
    .sort(byTermOrder);

  // 3. Academic records (transcripts) of this course, only counted per term: the records themselves are not loaded.
  // A record stores the course code as text, so the codes are compared without regard to case ("csen 100" = "CSEN 100").
  const academicRecords = (
    await AcademicRecord.aggregate(
      [
        { $match: { courseCode: course.code } },
        {
          $group: { _id: { academicYear: '$academicYear', season: '$season' }, count: { $sum: 1 } },
        },
        { $sort: { '_id.academicYear': 1, '_id.season': 1 } },
      ],
      { collation: CODE_COLLATION },
    )
  )
    .map(({ _id, count }) => ({ academicYear: _id.academicYear, season: _id.season, count }))
    .sort(byTermOrder);

  return { prerequisiteOf, offerings, academicRecords };
}

// "Cannot delete CSEN 102 because a, b and c." (one reason: "because a."; two: "because a and b.")
export function cannotDeleteMessage(code, reasons) {
  const list =
    reasons.length > 1 ? `${reasons.slice(0, -1).join(', ')} and ${reasons.at(-1)}` : reasons[0];
  return `Cannot delete ${code} because ${list}.`;
}

// Every use of the course, one entry each, with no limit: [{ path, message }].
const dependencyDetails = ({ prerequisiteOf, offerings, academicRecords }) => [
  ...prerequisiteOf.map((other) => ({
    path: 'prerequisites',
    message: `${other.code} (${other.name})`,
  })),
  ...offerings.map((term) => ({
    path: 'offerings',
    message: `${term.academicYear} ${term.season}`.trim(),
  })),
  ...academicRecords.map(({ academicYear, season, count }) => ({
    path: 'academicRecords',
    message: `${academicYear} ${season}: ${count} record(s)`,
  })),
];

// REQ-21: an administrator deletes a course, unless it is in use (409 with the list of what uses it).
export async function deleteCourse(id) {
  const course = await Course.findById(id);
  if (!course) throw ApiError.notFound('Course not found');

  const dependencies = await findCourseDependencies(course);
  const reasons = [];
  if (dependencies.prerequisiteOf.length) reasons.push('it is a prerequisite of other courses');
  if (dependencies.offerings.length) reasons.push('it is used in course offerings');
  if (dependencies.academicRecords.length)
    reasons.push('it appears in academic records (transcripts)');
  // ApiError.conflict() takes no details, so the 409 is built with the constructor.
  if (reasons.length)
    throw new ApiError(
      409,
      cannotDeleteMessage(course.code, reasons),
      dependencyDetails(dependencies),
    );

  await Course.deleteOne({ _id: course._id });
  return { _id: course._id, code: course.code, name: course.name };
}
