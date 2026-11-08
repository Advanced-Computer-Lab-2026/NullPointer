// A small course catalogue (core, elective and humanities) so the catalogue screens have data to show.
// Codes follow the curriculum sheet format ("CSEN 102"). Every course has ONE recommended semester per selected major.
// Safe to run twice: courses are upserted by code, so nothing is duplicated (it also resets a seeded course to these values).
import Course from '../src/models/Course.js';
import { COURSE_TYPES, MAJORSCODE, SEASONS } from '../src/config/constants.js';
import { CODE_COLLATION, codeKey, findCoursesByCodes } from '../src/utils/courseCode.js';

const [A, B] = MAJORSCODE; // the two course majors
const ALL_SEASONS = [...SEASONS];
const WS = [SEASONS[0], SEASONS[1]];

// [code, name, creditHours, lecture, tutorial, lab, type, majors, recommendedSemesters (major -> semester), offeringSeasons, prerequisites]
const rows = [
  [
    'CSEN 102',
    'Introduction to Computer Science',
    6,
    2,
    1,
    3,
    'core',
    ['CSEN', 'DMET'],
    { CSEN: 1, DMET: 1 },
    WS,
    [],
  ],
  [
    'CSEN 202',
    'Introduction to Programming',
    6,
    2,
    1,
    3,
    'core',
    ['CSEN', 'DMET'],
    { CSEN: 2, DMET: 2 },
    WS,
    ['CSEN 102'],
  ],
  [
    'CSEN 301',
    'Data Structures and Algorithms',
    7,
    3,
    2,
    2,
    'core',
    ['CSEN', 'DMET'],
    { CSEN: 3, DMET: 3 },
    WS,
    ['CSEN 202'],
  ],
  [
    'CSEN 401',
    'Computer Programming Lab',
    4,
    1,
    0,
    3,
    'core',
    ['CSEN'],
    { CSEN: 4 },
    WS,
    ['CSEN 301'],
  ],
  ['CSEN 501', 'Operating Systems', 6, 3, 1, 2, 'core', ['CSEN'], { CSEN: 5 }, WS, ['CSEN 301']],
  [
    'CSEN 601',
    'Database Systems',
    6,
    3,
    1,
    2,
    'core',
    ['CSEN', 'DMET'],
    { CSEN: 6, DMET: 6 },
    ALL_SEASONS,
    ['CSEN 301'],
  ],
  ['CSEN 701', 'Software Engineering', 6, 3, 1, 2, 'core', ['CSEN'], { CSEN: 7 }, WS, ['CSEN 601']],
  ['DMET 101', 'Introduction to Digital Media', 5, 2, 1, 2, 'core', ['DMET'], { DMET: 1 }, WS, []],
  ['DMET 301', 'Computer Graphics', 6, 3, 1, 2, 'core', ['DMET'], { DMET: 3 }, WS, ['CSEN 202']],
  [
    'DMET 502',
    'Multimedia Systems',
    6,
    3,
    1,
    2,
    'core',
    ['DMET', 'CSEN'],
    { DMET: 5, CSEN: 7 },
    WS,
    ['DMET 301'],
  ],
  [
    'MATH 101',
    'Mathematics I',
    6,
    3,
    2,
    1,
    'core',
    ['CSEN', 'DMET'],
    { CSEN: 1, DMET: 1 },
    ALL_SEASONS,
    [],
  ],
  [
    'MATH 201',
    'Mathematics II',
    6,
    3,
    2,
    1,
    'core',
    ['CSEN', 'DMET'],
    { CSEN: 2, DMET: 2 },
    ALL_SEASONS,
    ['MATH 101'],
  ],
  [
    'CSEN 801',
    'Machine Learning',
    6,
    3,
    1,
    2,
    'elective',
    ['CSEN', 'DMET'],
    { CSEN: 8, DMET: 8 },
    ['Winter'],
    ['CSEN 301'],
  ],
  [
    'CSEN 802',
    'Computer Vision',
    6,
    3,
    1,
    2,
    'elective',
    ['CSEN', 'DMET'],
    { CSEN: 8, DMET: 8 },
    ['Spring'],
    ['CSEN 301'],
  ],
  [
    'HUMA 101',
    'Ethics in Technology',
    3,
    2,
    1,
    0,
    'huma',
    ['CSEN', 'DMET'],
    { CSEN: 1, DMET: 1 },
    ALL_SEASONS,
    [],
  ],
  [
    'HUMA 201',
    'Academic Writing',
    3,
    2,
    1,
    0,
    'huma',
    ['CSEN', 'DMET'],
    { CSEN: 2, DMET: 2 },
    ALL_SEASONS,
    [],
  ],
];

export const courses = rows.map(
  ([
    code,
    name,
    creditHours,
    lectureHours,
    tutorialHours,
    labHours,
    type,
    majors,
    semesters,
    offeringSeasons,
    prerequisites,
  ]) => ({
    code,
    name,
    creditHours,
    lectureHours,
    tutorialHours,
    labHours,
    type,
    majors,
    recommendedSemesters: majors
      .filter((major) => major in semesters)
      .map((major) => ({ major, semester: semesters[major] })),
    offeringSeasons,
    prerequisites,
  }),
);

// Throws an error that names the course code, so a bad row is easy to find. The routes file is not used on purpose.
export function validateSeedCourses(list) {
  const codes = new Set();
  for (const course of list) {
    const fail = (reason) => {
      throw new Error(`Seed course "${course.code}": ${reason}`);
    };
    if (codes.has(codeKey(course.code)))
      fail('the code appears twice in the seed list (codes ignore case)');
    codes.add(codeKey(course.code));
    if (!COURSE_TYPES.includes(course.type)) fail(`unknown type "${course.type}"`);
    if (!course.majors.length) fail('majors is empty');
    if (new Set(course.majors).size !== course.majors.length) fail('a major is repeated in majors');
    if (course.majors.some((m) => !MAJORSCODE.includes(m)))
      fail('majors contains an unknown major');
    if (!course.offeringSeasons.length) fail('offeringSeasons is empty');
    if (course.creditHours < 1) fail('creditHours must be at least 1');
    if ([course.lectureHours, course.tutorialHours, course.labHours].some((hours) => hours < 0)) {
      fail('lectureHours, tutorialHours and labHours must be non-negative');
    }
    if (course.lectureHours + course.tutorialHours + course.labHours !== course.creditHours) {
      fail('lectureHours + tutorialHours + labHours must equal creditHours');
    }
    if (course.offeringSeasons.some((s) => !SEASONS.includes(s)))
      fail('offeringSeasons contains an unknown season');
    if (!course.recommendedSemesters.length) fail('recommendedSemesters is empty');
    const entryMajors = course.recommendedSemesters.map((s) => s.major);
    if (new Set(entryMajors).size !== entryMajors.length)
      fail('a major is repeated in recommendedSemesters');
    if (entryMajors.some((m) => !course.majors.includes(m)))
      fail('a recommended semester uses a major that is not selected');
    if (course.majors.some((m) => !entryMajors.includes(m)))
      fail('a selected major has no recommended semester');
    if (
      course.recommendedSemesters.some(
        (s) => !Number.isInteger(s.semester) || s.semester < 1 || s.semester > 10,
      )
    ) {
      fail('a recommended semester is not a whole number from 1 to 10');
    }
    if (course.prerequisites.includes(course.code))
      fail('the course lists itself as a prerequisite');
  }
}

// A prerequisite must be in the seed list or already in the database (codes ignore case).
async function assertPrerequisitesKnown(list) {
  const known = new Set(list.map((c) => codeKey(c.code)));
  const outside = [...new Set(list.flatMap((c) => c.prerequisites))].filter(
    (code) => !known.has(codeKey(code)),
  );
  if (!outside.length) return;
  const found = new Set((await findCoursesByCodes(outside)).map((c) => codeKey(c.code)));
  for (const course of list) {
    const missing = course.prerequisites.filter(
      (code) => !known.has(codeKey(code)) && !found.has(codeKey(code)),
    );
    if (missing.length)
      throw new Error(
        `Seed course "${course.code}": prerequisite(s) not found: ${missing.join(', ')}`,
      );
  }
}

export default async function seed() {
  validateSeedCourses(courses);
  await assertPrerequisitesKnown(courses);

  let created = 0;
  for (const course of courses) {
    // Save a hydrated document so the cross-field hour validator sees the complete course,
    // including fields that are not individually changed by an update validator.
    const existing = await Course.findOne({ code: course.code }).collation(CODE_COLLATION);
    if (existing) {
      existing.set(course);
      await existing.save();
    } else {
      await new Course(course).save();
      created += 1;
    }
  }
  console.log(
    `  courses: ${created} created, ${courses.length - created} already existed (updated to the seed values)`,
  );
}
