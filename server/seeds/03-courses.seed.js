// A small course catalogue (core, elective and humanities) so the catalogue screens have data to show.
// Codes follow the curriculum sheet format ("CSEN 102"). Safe to run twice: only missing courses are created.
import Course from '../src/models/Course.js';

const ALL_SEASONS = ['Winter', 'Spring', 'Summer'];
const WS = ['Winter', 'Spring'];

// [code, name, creditHours, lecture, tutorial, lab, type, majors, recommendedSemesters, offeringSeasons, prerequisites]
const rows = [
  ['CSEN 102', 'Introduction to Computer Science', 6, 2, 1, 2, 'core', ['CSEN', 'DMET'], { CSEN: 1, DMET: 1 }, WS, []],
  ['CSEN 202', 'Introduction to Programming', 6, 2, 1, 2, 'core', ['CSEN', 'DMET'], { CSEN: 2, DMET: 2 }, WS, ['CSEN 102']],
  ['CSEN 301', 'Data Structures and Algorithms', 7, 3, 1, 2, 'core', ['CSEN', 'DMET'], { CSEN: 3, DMET: 3 }, WS, ['CSEN 202']],
  ['CSEN 401', 'Computer Programming Lab', 4, 1, 0, 3, 'core', ['CSEN'], { CSEN: 4 }, WS, ['CSEN 301']],
  ['CSEN 501', 'Operating Systems', 6, 3, 1, 1, 'core', ['CSEN'], { CSEN: 5 }, WS, ['CSEN 301']],
  ['CSEN 601', 'Database Systems', 6, 3, 1, 1, 'core', ['CSEN', 'DMET'], { CSEN: 6, DMET: 6 }, ALL_SEASONS, ['CSEN 301']],
  ['CSEN 701', 'Software Engineering', 6, 3, 1, 1, 'core', ['CSEN'], { CSEN: 7 }, WS, ['CSEN 601']],
  ['DMET 101', 'Introduction to Digital Media', 5, 2, 1, 2, 'core', ['DMET'], { DMET: 1 }, WS, []],
  ['DMET 301', 'Computer Graphics', 6, 3, 1, 1, 'core', ['DMET'], { DMET: 3 }, WS, ['CSEN 202']],
  ['DMET 502', 'Multimedia Systems', 6, 3, 1, 1, 'core', ['DMET', 'CSEN'], { DMET: 5, CSEN: 7 }, WS, ['DMET 301']],
  ['MATH 101', 'Mathematics I', 6, 3, 2, 0, 'core', ['CSEN', 'DMET'], { CSEN: 1, DMET: 1 }, ALL_SEASONS, []],
  ['MATH 201', 'Mathematics II', 6, 3, 2, 0, 'core', ['CSEN', 'DMET'], { CSEN: 2, DMET: 2 }, ALL_SEASONS, ['MATH 101']],
  ['CSEN 801', 'Machine Learning', 6, 3, 1, 1, 'elective', ['CSEN', 'DMET'], { CSEN: 8, DMET: 8 }, ['Winter'], ['CSEN 301']],
  ['CSEN 802', 'Computer Vision', 6, 3, 1, 1, 'elective', ['CSEN', 'DMET'], { CSEN: 8, DMET: 8 }, ['Spring'], ['CSEN 301']],
  ['HUMA 101', 'Ethics in Technology', 3, 2, 1, 0, 'huma', ['CSEN', 'DMET'], { CSEN: 1, DMET: 1 }, ALL_SEASONS, []],
  ['HUMA 201', 'Academic Writing', 3, 2, 1, 0, 'huma', ['CSEN', 'DMET'], { CSEN: 2, DMET: 2 }, ALL_SEASONS, []],
];

export const courses = rows.map(
  ([code, name, creditHours, lectureHours, tutorialHours, labHours, type, majors, semesters, offeringSeasons, prerequisites]) => ({
    code,
    name,
    creditHours,
    lectureHours,
    tutorialHours,
    labHours,
    type,
    majors,
    recommendedSemesters: Object.entries(semesters).map(([major, semester]) => ({ major, semester })),
    offeringSeasons,
    prerequisites,
  }),
);

export default async function seed() {
  let created = 0;
  for (const course of courses) {
    if (await Course.exists({ code: course.code })) continue;
    await Course.create(course);
    created += 1;
  }
  console.log(`  courses: ${created} created, ${courses.length - created} already existed`);
}
