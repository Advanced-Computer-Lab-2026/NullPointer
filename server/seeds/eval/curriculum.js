// Evaluation DB: "All CS and DMET courses" + "10 existing electives" (workbook, Evaluation DB sheet).
// Every row below is copied from the workbook's MET and DMET Curriculum sheet (code, title, lecture / tutorial /
// lab hours, prerequisites, semester and which major takes it). Credit hours = the sheet's Total Hours.
//
// Values the sheet does NOT give, so they are evaluation choices (documented here so they are easy to change):
//   - offering season: odd semesters in Winter, even semesters in Spring (electives: listed per elective);
//     Project Management and Seminar are offered in both (see EVERY_SEMESTER)
//   - the 10 electives: the sheet only has "CSEN/DMET xxxx Elective I/II" rows (2 lecture + 2 tutorial hours)
//   - Seminar: the sheet gives no code ("CSEN/DMET xxxx"), so it is CSEN 1004 here
//   - English and German courses: type huma, the sheet's hours as lecture hours, one semester each from 1-4
//   - typos fixed: "DMET603" -> "DMET 603", "CSEN " -> "CSEN", DMET 502 semester-5 row total 0 -> 6
import { validateSeedCourses } from '../03-courses.seed.js';

// [code, name, lecture, tutorial, lab, type, { major: semester }, prerequisites]
const rows = [
  // 1st semester (both majors)
  ['CSEN 102', 'Introduction to Computer Science', 2, 2, 2, 'core', { CSEN: 1, DMET: 1 }, []],
  ['MATH 103', 'Maths', 4, 4, 0, 'core', { CSEN: 1, DMET: 1 }, []],
  ['CHEMp 102', 'Chemistry', 0, 0, 2, 'core', { CSEN: 1, DMET: 1 }, []],
  ['CHEMt 102', 'Chemistry', 2, 2, 0, 'core', { CSEN: 1, DMET: 1 }, []],
  ['PHYS 101', 'Physics', 3, 2, 0, 'core', { CSEN: 1, DMET: 1 }, []],
  ['EDPT 201', 'Production Technology', 1, 2, 0, 'core', { CSEN: 1, DMET: 1 }, []],
  // 2nd semester (both majors)
  ['MATH 203', 'Mathematics I', 4, 4, 0, 'core', { CSEN: 2, DMET: 2 }, ['MATH 103']],
  ['PHYS 202', 'Physics II', 3, 2, 0, 'core', { CSEN: 2, DMET: 2 }, ['PHYS 101']],
  [
    'CSEN 202',
    'Introduction to Computer Programming',
    2,
    2,
    2,
    'core',
    { CSEN: 2, DMET: 2 },
    ['CSEN 102'],
  ],
  ['ENGD 301', 'Engineering Drawing & Design', 1, 2, 0, 'core', { CSEN: 2, DMET: 2 }, []],
  ['ELCT 201', 'Digital Logic Design', 2, 2, 0, 'core', { CSEN: 2, DMET: 2 }, []],
  // 3rd semester (both majors)
  ['MATH 301', 'Mathematics III', 4, 4, 0, 'core', { CSEN: 3, DMET: 3 }, ['MATH 103', 'MATH 203']],
  ['PHYSp 301', 'Physics III (p)', 0, 0, 2, 'core', { CSEN: 3, DMET: 3 }, []],
  ['PHYSt 301', 'Physics III (t)', 3, 2, 0, 'core', { CSEN: 3, DMET: 3 }, ['PHYS 101', 'PHYS 202']],
  ['ELCT 301', 'Electric Circuits I', 2, 2, 2, 'core', { CSEN: 3, DMET: 3 }, []],
  [
    'CSEN 301',
    'Data Structures and Algorithms',
    2,
    2,
    2,
    'core',
    { CSEN: 3, DMET: 3 },
    ['CSEN 102', 'CSEN 202'],
  ],
  // 4th semester (both majors)
  [
    'MATH 401',
    'Mathematics IV Probability and Statistics',
    2,
    2,
    0,
    'core',
    { CSEN: 4, DMET: 4 },
    ['MATH 103', 'MATH 203', 'MATH 301'],
  ],
  [
    'CSEN 403',
    'Concepts of Programming Languages',
    2,
    2,
    0,
    'core',
    { CSEN: 4, DMET: 4 },
    ['CSEN 202'],
  ],
  [
    'CSIS 402',
    'Computer Organization and System Programming',
    2,
    2,
    0,
    'core',
    { CSEN: 4, DMET: 4 },
    ['ELCT 201'],
  ],
  [
    'CSEN 401',
    'Computer Programming Lab',
    2,
    0,
    2,
    'core',
    { CSEN: 4, DMET: 4 },
    ['CSEN 202', 'CSEN 301'],
  ],
  ['ELCT 401', 'Electric Circuits II', 2, 2, 2, 'core', { CSEN: 4, DMET: 4 }, ['ELCT 301']],
  ['COMM 401', 'Signal and System Theory', 2, 2, 2, 'core', { CSEN: 4, DMET: 4 }, ['MATH 103']],
  // 5th semester: both majors, then CSEN only, then DMET only (DMET 502 is also CSEN semester 7)
  ['MATH 501', 'Mathematics V (Discrete Math)', 2, 2, 0, 'core', { CSEN: 5, DMET: 5 }, []],
  [
    'DMET 501',
    'Introduction to Media Engineering',
    2,
    2,
    0,
    'core',
    { CSEN: 5, DMET: 5 },
    ['CSEN 202'],
  ],
  ['CSEN 501', 'Data Base I', 2, 2, 2, 'core', { CSEN: 5, DMET: 5 }, []],
  [
    'CSEN 503',
    'Introduction to Communication Networks',
    2,
    2,
    0,
    'core',
    { CSEN: 5, DMET: 5 },
    ['CSEN 301'],
  ],
  ['CSEN 605', 'Digital System Design', 2, 2, 0, 'core', { CSEN: 5, DMET: 5 }, []],
  ['CSEN 502', 'Theory of Computation', 4, 2, 0, 'core', { CSEN: 5 }, ['CSEN 202']],
  [
    'DMET 502',
    'Computer Graphics',
    2,
    2,
    2,
    'core',
    { DMET: 5, CSEN: 7 },
    ['CSEN 202', 'CSEN 301'],
  ],
  // 6th semester
  [
    'CSEN 601',
    'Computer System Architecture',
    2,
    2,
    2,
    'core',
    { CSEN: 6, DMET: 6 },
    ['ELCT 201', 'CSIS 402'],
  ],
  ['CSEN 602', 'Operating Systems', 2, 2, 0, 'core', { CSEN: 6, DMET: 6 }, ['CSEN 301']],
  ['MNGT 601', 'Introduction to Management', 2, 0, 0, 'core', { CSEN: 6, DMET: 6 }, []],
  ['DMET 602', 'Network and Media Lab', 2, 0, 2, 'core', { CSEN: 6, DMET: 6 }, ['CSEN 503']],
  ['CSEN 603', 'Software Engineering', 2, 0, 2, 'core', { CSEN: 6 }, []],
  ['CSEN 604', 'Data Bases II', 2, 0, 2, 'core', { CSEN: 6 }, ['CSEN 501']],
  ['DMET 601', 'Web Technologies and Usability', 2, 0, 2, 'core', { DMET: 6 }, ['CSEN 202']],
  ['DMET 603', 'Digital Signal Processing', 2, 2, 0, 'core', { DMET: 6 }, ['COMM 401']],
  // 7th semester
  ['CSEN 701', 'Embedded System Architecture', 3, 2, 0, 'core', { CSEN: 7, DMET: 7 }, []],
  ['CSEN 703', 'Analysis and Design of Algorithms', 2, 2, 0, 'core', { CSEN: 7 }, []],
  ['CSEN 702', 'Microprocessors', 3, 2, 0, 'core', { CSEN: 7 }, ['CSEN 601']],
  ['CSEN 704', 'Advanced Computer Lab', 0, 0, 4, 'core', { CSEN: 7 }, []],
  [
    'DMET 702',
    'Visualization and Animation',
    3,
    2,
    2,
    'core',
    { DMET: 7 },
    ['CSEN 202', 'CSEN 301', 'DMET 502'],
  ],
  ['DMET 703', 'Video and Audio Technology', 2, 2, 0, 'core', { DMET: 7 }, ['DMET 603']],
  ['DMET 704', 'Multimedia & Networking', 2, 2, 0, 'core', { DMET: 7 }, ['CSEN 503']],
  ['DMET 706', 'Advanced Media Lab', 0, 0, 4, 'core', { DMET: 7 }, []],
  // 9th semester (the 8th is the bachelor project)
  ['DMET 901', 'Computer Vision', 2, 2, 0, 'core', { CSEN: 9, DMET: 9 }, ['DMET 502']],
  ['CSEN 901', 'Artificial Intelligence', 2, 2, 0, 'core', { CSEN: 9 }, ['CSEN 301']],
  ['CSEN 903', 'Advanced Computer Lab', 0, 0, 4, 'core', { CSEN: 9 }, []],
  ['DMET 902', 'Advanced Video Processing', 2, 2, 0, 'core', { DMET: 9 }, ['DMET 603', 'DMET 703']],
  ['DMET 904', 'Advanced Media Lab', 0, 0, 4, 'core', { DMET: 9 }, []],
  // 10th semester
  ['HUMA 1001', 'Project Management', 2, 2, 0, 'huma', { CSEN: 10, DMET: 10 }, []],
  ['CSEN 1004', 'Seminar', 2, 0, 0, 'core', { CSEN: 10, DMET: 10 }, []],
  ['CSEN 1001', 'Computer and Network Security', 2, 2, 0, 'core', { CSEN: 10 }, []],
  ['CSEN 1002', 'Advanced Computer Lab', 0, 0, 4, 'core', { CSEN: 10 }, []],
  ['CSEN 1003', 'Compiler', 2, 2, 0, 'core', { CSEN: 10 }, ['CSEN 502']],
  ['DMET 1001', 'Image Processing', 2, 2, 0, 'core', { DMET: 10 }, ['DMET 603']],
  ['DMET 1002', 'Advanced Media Lab', 0, 0, 4, 'core', { DMET: 10 }, []],
  ['DMET 1003', 'Audio and Acoustics', 2, 2, 0, 'core', { DMET: 10 }, ['DMET 603', 'COMM 401']],
  // English and German courses ("usually assigned from semesters 1-4")
  ['AS 102', 'English for Academic Purposes', 2, 0, 0, 'huma', { CSEN: 1, DMET: 1 }, []],
  ['SM 101', 'Scientific Methods', 2, 0, 0, 'huma', { CSEN: 2, DMET: 2 }, []],
  ['RPW 401', 'Research Paper Writing', 2, 0, 0, 'huma', { CSEN: 3, DMET: 3 }, []],
  ['CPS 402', 'Communication and Presentation Skills', 2, 0, 0, 'huma', { CSEN: 4, DMET: 4 }, []],
  ['DE 101', 'German 1', 4, 0, 0, 'huma', { CSEN: 1, DMET: 1 }, []],
  ['DE 202', 'German 2', 4, 0, 0, 'huma', { CSEN: 2, DMET: 2 }, ['DE 101']],
  ['DE 303', 'German 3', 4, 0, 0, 'huma', { CSEN: 3, DMET: 3 }, ['DE 202']],
  ['DE 404', 'German 4', 4, 0, 0, 'huma', { CSEN: 4, DMET: 4 }, ['DE 303']],
];

// Exactly 10 electives, the sheet's "Elective I/II" shape (2 lecture + 2 tutorial hours), semesters 9 and 10.
// [code, name, { major: semester }, seasons, prerequisites]
const electiveRows = [
  ['CSEN 911', 'Machine Learning', { CSEN: 9, DMET: 9 }, ['Winter'], ['CSEN 301', 'MATH 401']],
  ['CSEN 912', 'Cloud Computing', { CSEN: 9 }, ['Winter'], ['CSEN 602']],
  ['CSEN 913', 'Natural Language Processing', { CSEN: 9, DMET: 9 }, ['Winter'], ['CSEN 901']],
  ['CSEN 914', 'Mobile Application Development', { CSEN: 9, DMET: 9 }, ['Winter'], ['CSEN 202']],
  ['CSEN 915', 'Distributed Systems', { CSEN: 9 }, ['Winter'], ['CSEN 602']],
  ['DMET 911', 'Game Design and Development', { DMET: 9, CSEN: 9 }, ['Winter'], ['DMET 502']],
  ['DMET 912', 'Human-Computer Interaction', { DMET: 9, CSEN: 9 }, ['Winter'], ['DMET 601']],
  ['CSEN 1011', 'Blockchain Technologies', { CSEN: 10 }, ['Spring'], ['CSEN 1001']],
  ['CSEN 1012', 'Information Retrieval', { CSEN: 10, DMET: 10 }, ['Spring'], ['CSEN 604']],
  ['DMET 1011', 'Augmented and Virtual Reality', { DMET: 10, CSEN: 10 }, ['Spring'], ['DMET 702']],
];

// Offered in both semesters, whatever their recommended semester: the two semester-10 humanities a bachelor student
// may take with the project (REQ-060: "Seminar ... and Project Management"). A bachelor project is taken in Winter or
// Spring, so both must be available in both; otherwise a Winter project could never have a humanities course.
const EVERY_SEMESTER = ['HUMA 1001', 'CSEN 1004'];

const seasonFor = (semesters, code) => {
  if (EVERY_SEMESTER.includes(code)) return ['Winter', 'Spring'];
  const odd = Object.values(semesters).map((s) => s % 2 === 1);
  if (odd.every(Boolean)) return ['Winter'];
  if (odd.every((o) => !o)) return ['Spring'];
  return ['Winter', 'Spring'];
};

const toCourse = ({
  code,
  name,
  lecture,
  tutorial,
  lab,
  type,
  semesters,
  seasons,
  prerequisites,
}) => ({
  code,
  name,
  creditHours: lecture + tutorial + lab,
  lectureHours: lecture,
  tutorialHours: tutorial,
  labHours: lab,
  type,
  majors: Object.keys(semesters),
  recommendedSemesters: Object.entries(semesters).map(([major, semester]) => ({ major, semester })),
  offeringSeasons: seasons,
  prerequisites,
});

export const curriculumCourses = rows.map(
  ([code, name, lecture, tutorial, lab, type, semesters, prerequisites]) =>
    toCourse({
      code,
      name,
      lecture,
      tutorial,
      lab,
      type,
      semesters,
      seasons: seasonFor(semesters, code),
      prerequisites,
    }),
);

export const electiveCourses = electiveRows.map(([code, name, semesters, seasons, prerequisites]) =>
  toCourse({
    code,
    name,
    lecture: 2,
    tutorial: 2,
    lab: 0,
    type: 'elective',
    semesters,
    seasons,
    prerequisites,
  }),
);

// REQ-060: the bachelor project (the sheet's whole semester 8) as a catalogue course, the same values as seed 03.
// It is kept out of curriculumCourses, so the cohort records and timetable (records.js, timetable.js) never give it to
// a student: it is added to a schedule only through the bachelor project page.
export const projectCourses = [
  toCourse({
    code: 'CSEN 6801',
    name: 'Bachelor Project',
    lecture: 2,
    tutorial: 0,
    lab: 18,
    type: 'core',
    semesters: { CSEN: 8, DMET: 8 },
    seasons: ['Winter', 'Spring'],
    prerequisites: ['CSEN 301'],
  }),
];

export const evalCourses = [...curriculumCourses, ...electiveCourses, ...projectCourses];

// Same checks as the normal catalogue seed, plus: every prerequisite is in this list.
export function validateEvalCourses(list = evalCourses) {
  validateSeedCourses(list);
  const codes = new Set(list.map((c) => c.code));
  for (const course of list) {
    const missing = course.prerequisites.filter((p) => !codes.has(p));
    if (missing.length)
      throw new Error(
        `Eval course "${course.code}": unknown prerequisite(s) ${missing.join(', ')}`,
      );
  }
}

// The courses one cohort (major + semester) takes, electives excluded. `major` is CS or DMET.
export function cohortCourses(major, semester, list = curriculumCourses) {
  const catalogueMajor = major === 'CS' ? 'CSEN' : 'DMET';
  return list.filter((c) =>
    c.recommendedSemesters.some((s) => s.major === catalogueMajor && s.semester === semester),
  );
}
