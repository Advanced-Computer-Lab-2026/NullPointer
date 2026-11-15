import mongoose from 'mongoose';

// Shared test data for the graduation plan route tests (REQ-103 to 106). No mocks live here: every test file mocks the
// models itself and imports this plain data.

export const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
export const ADVISOR_ID = id(0x901);
export const OTHER_ADVISOR_ID = id(0x902);
export const STUDENT_ID = id(0x501);
export const PLAN_ID = id(0x701);
export const EXIT_EXAM_ID = id(0x801);
export const STUDENT_NUMBER = '64-10001';

// A query chain whose populate(), select() and sort() return itself and whose lean() resolves to `value`.
export const chain = (value) => {
  const query = {
    populate: () => query,
    select: () => query,
    sort: () => query,
    lean: async () => value,
  };
  return query;
};

// An advising CS student in semester 8, assigned to ADVISOR_ID, not on probation. With Spring as the latest academic
// term, the next 3 terms are Summer 8 (10 hours), Winter 9 (24) and Spring 10 (24).
export const student = {
  _id: STUDENT_ID,
  studentId: STUDENT_NUMBER,
  major: 'CS',
  currentSemester: 8,
  gpa: 2,
  completedHours: 100,
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
};

export const ALL_SEASONS = ['Winter', 'Spring', 'Summer'];

export const catalogueCourse = (code, creditHours, offeringSeasons, prerequisites = []) => ({
  code,
  name: `${code} name`,
  type: 'core',
  majors: ['CSEN'],
  creditHours,
  recommendedSemesters: [{ major: 'CSEN', semester: 8 }],
  prerequisites,
  offeringSeasons,
});

// CSEN 301 is passed. Left to plan: 801 (6 h), 802 (6 h, needs 801, not given in Winter), 803 (4 h, failed), 804 (5 h).
export const catalogue = [
  catalogueCourse('CSEN 301', 6, ['Winter', 'Spring']),
  catalogueCourse('CSEN 801', 6, ['Winter', 'Spring']),
  catalogueCourse('CSEN 802', 6, ['Spring', 'Summer'], ['CSEN 801']),
  catalogueCourse('CSEN 803', 4, ['Winter', 'Spring']),
  catalogueCourse('CSEN 804', 5, ALL_SEASONS),
];

export const record = (courseCode, status, creditHours = 6) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours,
  academicYear: '2025/2026',
  season: 'Winter',
  sitting: 'regular',
  status,
  ...(status === 'passed' ? { grade: 'B', gradePoint: 2 } : {}),
  ...(status === 'failed' ? { grade: 'F', gradePoint: 5 } : {}),
});
export const records = [record('CSEN 301', 'passed'), record('CSEN 803', 'failed', 4)];

// One term as the advisor chooses it: the season, the semester and the courses.
export const term = (season, semester, ...courseCodes) => ({ season, semester, courseCodes });

// The latest academic term decides whether this year's Summer is still ahead: Spring means it is.
export const SPRING_TERM = { season: 'Spring', academicYear: '2026/2027' };
export const WINTER_TERM = { season: 'Winter', academicYear: '2026/2027' };

// The Term documents of the three plan terms of the student above (latest term: Spring 2026/2027). The plan names them
// by walking forward from the latest term: Summer 8 is Summer 2026/2027, Winter 9 is Winter 2027/2028 and Spring 10 is
// Spring 2027/2028.
export const TERM_DOCS = {
  summer8: { _id: id(0xa01), season: 'Summer', academicYear: '2026/2027' },
  winter9: { _id: id(0xa02), season: 'Winter', academicYear: '2027/2028' },
  spring10: { _id: id(0xa03), season: 'Spring', academicYear: '2027/2028' },
};

// A stand-in for Term.findOne: without a filter it answers the latest term (findLatestTerm), with a filter the Term
// document of that academic year and season, or null when there is none.
export const termLookup =
  ({ latest = SPRING_TERM, docs = Object.values(TERM_DOCS) } = {}) =>
  (filter) =>
    chain(
      filter
        ? (docs.find((doc) => doc.academicYear === filter.academicYear && doc.season === filter.season) ??
            null)
        : latest,
    );

// An extra-hours request of STUDENT_ID for a Term document. `settlementStatus` null means no settlement yet.
export const extraHoursRequest = ({
  term,
  hoursAboveAllowance,
  status = 'approved',
  settlementStatus = 'paid',
}) => ({
  student: STUDENT_ID,
  term: term._id,
  status,
  ...(settlementStatus ? { settlement: { status: settlementStatus } } : {}),
  eligibility: { hoursAboveAllowance },
});

// A stand-in for ExtraHoursRequest.find: it applies the filter the service sends (the student, the term, the status and
// the list of settlement statuses), like MongoDB, so a test shows WHICH requests count.
export const extraHoursStore = (requests) => (filter) =>
  chain(
    requests
      .filter(
        (request) =>
          String(request.student) === String(filter.student) &&
          String(request.term) === String(filter.term) &&
          request.status === filter.status &&
          filter['settlement.status'].$in.includes(request.settlement?.status),
      )
      .map((request) => ({ eligibility: request.eligibility })),
  );

// A complete, valid choice for the fixtures above.
export const validTerms = [
  term('Summer', 8, 'CSEN 804'),
  term('Winter', 9, 'CSEN 801', 'CSEN 803'),
  term('Spring', 10, 'CSEN 802'),
];

// The same choice as the server saves it (order and credit hours worked out).
export const savedTerms = [
  { order: 1, season: 'Summer', semester: 8, courseCodes: ['CSEN 804'], creditHours: 5 },
  {
    order: 2,
    season: 'Winter',
    semester: 9,
    courseCodes: ['CSEN 801', 'CSEN 803'],
    creditHours: 10,
  },
  { order: 3, season: 'Spring', semester: 10, courseCodes: ['CSEN 802'], creditHours: 6 },
];

// A plan saved by ADVISOR_ID that is still a draft.
export const draftPlan = {
  _id: PLAN_ID,
  student: STUDENT_ID,
  advisor: ADVISOR_ID,
  status: 'draft',
  terms: savedTerms,
  exitExamRequest: null,
  history: [],
};
