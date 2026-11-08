import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import { MAJOR_TO_CATALOGUE } from '../config/constants.js';

// The English courses of the curriculum sheet. Every one of them, RPW included, must be passed (REQ-059).
export const ENGLISH_COURSE_CODES = ['AS 102', 'SM 101', 'CPS 402', 'RPW 401'];

// REQ-059: all courses of semesters 1 to 6 must be completed, but one or two may still be missing.
const LAST_REQUIRED_SEMESTER = 6;
const MAX_MISSING_COURSES = 2;
const MANDATORY_TYPES = ['core', 'huma'];

const normalise = (code) => String(code).trim().toLowerCase();
const englishKeys = new Set(ENGLISH_COURSE_CODES.map(normalise));

// REQ-059: is this student eligible for the bachelor project?
export async function getBachelorProjectEligibility(student) {
  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];
  if (!catalogueMajor) {
    return {
      eligible: false,
      reasons: ['The student has no declared major'],
      missingCourses: [],
      missingEnglishCourses: [],
    };
  }

  const [passedRecords, catalogue] = await Promise.all([
    AcademicRecord.find({ student: student._id, status: 'passed' }).select('courseCode').lean(),
    Course.find({
      type: { $in: MANDATORY_TYPES },
      recommendedSemesters: {
        $elemMatch: { major: catalogueMajor, semester: { $lte: LAST_REQUIRED_SEMESTER } },
      },
    })
      .select('code')
      .lean(),
  ]);

  const passed = new Set(passedRecords.map((r) => normalise(r.courseCode)));

  // English courses are checked on their own list, so they are never counted twice
  const missingCourses = catalogue
    .map((c) => c.code)
    .filter((code) => !englishKeys.has(normalise(code)) && !passed.has(normalise(code)));
  const missingEnglishCourses = ENGLISH_COURSE_CODES.filter((code) => !passed.has(normalise(code)));

  const reasons = [];
  if (missingEnglishCourses.length) {
    reasons.push(`English courses not passed: ${missingEnglishCourses.join(', ')}`);
  }
  if (missingCourses.length > MAX_MISSING_COURSES) {
    reasons.push(
      `${missingCourses.length} courses from semesters 1 to 6 are not passed (at most ${MAX_MISSING_COURSES} allowed): ${missingCourses.join(', ')}`,
    );
  }

  return { eligible: reasons.length === 0, reasons, missingCourses, missingEnglishCourses };
}