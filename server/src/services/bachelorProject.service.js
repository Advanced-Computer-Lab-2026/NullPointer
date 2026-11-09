import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import { MAJOR_TO_CATALOGUE } from '../config/constants.js';

// The English courses of the curriculum sheet ("MET and DMET Curriculum"). All of them, RPW included, must be passed.
export const ENGLISH_COURSE_CODES = ['AS 102', 'SM 101', 'CPS 402', 'RPW 401'];

// REQ-059: all courses of semesters 1 to 6 must be completed, but one or two may be failed.
const LAST_REQUIRED_SEMESTER = 6;
const MAX_FAILED_COURSES = 2;
const MANDATORY_TYPES = ['core', 'huma']; // electives are a choice, so they are not required

const normalise = (code) => String(code).trim().toLowerCase();
const englishKeys = new Set(ENGLISH_COURSE_CODES.map(normalise));

// The rule itself, with no database: easy to test.
// requiredCodes: the codes of the courses of semesters 1 to 6. records: the student's passed and failed attempts.
export function evaluateBachelorProject({ requiredCodes, records }) {
  const passed = new Set();
  const failed = new Set();
  for (const record of records) {
    const key = normalise(record.courseCode);
    if (record.status === 'passed') passed.add(key);
    else if (record.status === 'failed') failed.add(key);
  }

  // A course failed in the regular sitting and passed in a makeup counts as passed
  const stateOf = (code) => {
    const key = normalise(code);
    if (passed.has(key)) return 'passed';
    if (failed.has(key)) return 'failed';
    return 'incomplete'; // never taken, in progress or unattended
  };

  const missingEnglishCourses = ENGLISH_COURSE_CODES.filter((code) => stateOf(code) !== 'passed');
  // English courses are checked on their own list, so they are never counted twice
  const required = requiredCodes.filter((code) => !englishKeys.has(normalise(code)));
  const failedCourses = required.filter((code) => stateOf(code) === 'failed');
  const incompleteCourses = required.filter((code) => stateOf(code) === 'incomplete');

  const reasons = [];
  if (missingEnglishCourses.length) {
    reasons.push(`English courses not passed: ${missingEnglishCourses.join(', ')}`);
  }
  if (incompleteCourses.length) {
    reasons.push(`Courses from semesters 1 to 6 not completed: ${incompleteCourses.join(', ')}`);
  }
  if (failedCourses.length > MAX_FAILED_COURSES) {
    reasons.push(
      `${failedCourses.length} failed courses from semesters 1 to 6 (at most ${MAX_FAILED_COURSES} allowed): ${failedCourses.join(', ')}`,
    );
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    failedCourses,
    incompleteCourses,
    missingEnglishCourses,
  };
}

// REQ-059: is this student eligible for the bachelor project?
export async function getBachelorProjectEligibility(student) {
  const catalogueMajor = MAJOR_TO_CATALOGUE[student.major];
  if (!catalogueMajor) {
    return {
      eligible: false,
      reasons: ['The student has no declared major'],
      failedCourses: [],
      incompleteCourses: [],
      missingEnglishCourses: [],
    };
  }

  const [records, catalogue] = await Promise.all([
    AcademicRecord.find({ student: student._id, status: { $in: ['passed', 'failed'] } })
      .select('courseCode status')
      .lean(),
    Course.find({
      type: { $in: MANDATORY_TYPES },
      recommendedSemesters: {
        $elemMatch: { major: catalogueMajor, semester: { $lte: LAST_REQUIRED_SEMESTER } },
      },
    })
      .select('code')
      .lean(),
  ]);

  return evaluateBachelorProject({ requiredCodes: catalogue.map((c) => c.code), records });
}