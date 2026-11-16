// Demo data for REQ-070 (eligible courses), made for the draft editor panel, which shows the term OPEN for advising
// (Spring 2026/2027). That term is only LOOKED UP, never created or changed: if it is missing, this seed logs a
// message and does nothing. Safe to run twice: demo courses are updated to the values below (by code, like seed 03);
// only missing offerings, accounts and records are created.
//
// Consistency rule: a course gets a Spring 2026/2027 offering ONLY if its catalogue offeringSeasons include
// 'Spring'. Winter-only courses (CSEN 941, 942, 957) stay in the catalogue but are NOT offered this term, so they
// show neither in the draft editor's "Courses this term" nor in the eligible-courses panel. The seed throws if an
// offering breaks this rule, and removes the Spring offerings of those three courses left by an earlier run.
//
// Every student sees the same Spring offerings, so each scenario has its own group of courses, locked by a KEY
// prerequisite that only that scenario's student has passed. Real students never pass a key, so no demo course is
// ever eligible for them. Keys are NOT offered in Spring 2026/2027. All demo courses are electives (seed 05 copies
// only core and huma courses, so they never leak into other students' history). All students are advising students
// (CS) assigned to advisor1@guc.edu.eg (Hana Adel); the password is SEED_PASSWORD. Times, rooms and dates are INVENTED.
//
// | studentId | Name            | Scenario                                    | Key      | Group courses                       | Records                                                          | Expected in Spring 2026/2027 |
// | --------- | --------------- | ------------------------------------------- | -------- | ----------------------------------- | ---------------------------------------------------------------- | ---------------------------- |
// | 64-14001  | Youssef Mahmoud | all offered courses already COMPLETED       | CSEN 921 | CSEN 931 Cloud Computing, 932 NLP   | passed 921, 931, 932                                             | none                         |
// | 64-14002  | Habiba Samir    | all offered courses have UNMET PREREQUISITE | CSEN 922 | CSEN 933 Info. Security, 934 Distr. | none (has not passed 922)                                        | none                         |
// | 64-14003  | Omar Khairy     | all offerings UNPUBLISHED                   | CSEN 923 | CSEN 935 Robotics, 936 Data Mining  | passed 923                                                       | none                         |
// | 64-14004  | Salma Tarek     | all offered courses MANDATORY (listed too)  | CSEN 924 | CSEN 937 Game Dev., 938 HCI         | passed 924; 937 failed (never repeated); 938 unattended          | CSEN 937 and CSEN 938        |
// | 64-14005  | Mostafa Nabil   | all offered courses CURRENT                 | CSEN 925 | CSEN 939 Mobile Apps, 940 Web Eng.  | passed 925; 939, 940 current (Winter 2026/2027)                  | none                         |
// | 64-14006  | Nada Hesham     | group courses NOT OFFERED THIS TERM         | CSEN 926 | CSEN 941 Blockchain, 942 IoT        | passed 926 (941, 942 are Winter-only: no Spring offering)        | none                         |
// | 64-14007  | Karim Fathy     | EVERY CASE at once, plus 2 eligible         | CSEN 927 | CSEN 951 to 959 (see below)         | passed 927, 951; 953 current; 954 failed; 955 unattended         | CSEN 954, 955, 958 and 959   |
//
// Group G (all need CSEN 927): 951 Machine Learning Applications completed; 952 Big Data Analytics ALSO needs
// CSEN 922 (unmet); 953 Applied Cryptography current; 954 Parallel Computing failed (mandatory, still eligible);
// 955 Compiler Construction unattended (mandatory, still eligible); 956 Network Security offering unpublished;
// 957 Quantum Computing Fundamentals is Winter-only, so it has NO Spring offering and shows nowhere this term; 958
// Software Testing and Quality Assurance and 959 Digital Image Processing ELIGIBLE. 64-14007 sees 8 group G offerings in
// "Courses this term" (951-956, 958, 959) and 954, 955, 958 and 959 in the eligible-courses panel (a course that passes
// the rules is listed even if it is a mandatory candidate: PM decision).
//
// REAL Spring 2026/2027 offerings (seed 02): MATH 203, PHYS 202, ENGD 301 and ELCT 201 are created first by the
// Winter cohort with offeringSeasons ['Winter'], so they are excluded by season for everybody. CSEN 202 is offered in
// Winter and Spring but needs CSEN 102, which no demo student passes. So no real offering is eligible for a demo
// student and no extra records are needed.
//
// Students 64-14001 to 64-14007 may already exist from an earlier version of this demo (ids kept, other names): the
// seed renames their accounts. Records for the old ELIG courses are left alone and do not affect anything here.
import { env } from '../src/config/env.js';
import { ROLES, SLOT_DAYS } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';
import { staffAccounts } from './01-users.seed.js';

// The term open for advising. Only looked up here.
export const SPRING_TERM = { academicYear: '2026/2027', season: 'Spring' };

// ---------- courses ----------

// Catalogue-valid electives: lecture 3 + tutorial 1 + lab 2 = 6 credit hours.
const toCourse = ({ code, name, prerequisites, offeringSeasons }) => ({
  code,
  name,
  creditHours: 6,
  lectureHours: 3,
  tutorialHours: 1,
  labHours: 2,
  type: 'elective',
  majors: ['CSEN'],
  recommendedSemesters: [{ major: 'CSEN', semester: 5 }],
  offeringSeasons,
  prerequisites,
});

const WINTER_SPRING = ['Winter', 'Spring'];

// KEY courses: one per scenario group, never offered in Spring 2026/2027.
export const KEYS = {
  A: 'CSEN 921',
  B: 'CSEN 922',
  C: 'CSEN 923',
  D: 'CSEN 924',
  E: 'CSEN 925',
  F: 'CSEN 926',
  G: 'CSEN 927',
};
const KEY_NAMES = {
  A: 'Advanced Programming Paradigms',
  B: 'Applied Mathematics for Computing',
  C: 'Computer Architecture Fundamentals',
  D: 'Operating Systems Concepts',
  E: 'Software Design Principles',
  F: 'Network Fundamentals',
  G: 'Advanced Data Structures',
};
export const KEY_COURSES = Object.keys(KEYS).map((group) =>
  toCourse({
    code: KEYS[group],
    name: KEY_NAMES[group],
    prerequisites: [],
    offeringSeasons: ['Winter'],
  }),
);

// The group courses. Each needs its group's KEY (`extra` adds more prerequisites). `seasons` says when the catalogue
// offers the course; `offered` false = no Spring 2026/2027 offering at all (used for the Winter-only courses);
// `published` false = the Spring offering exists but is unpublished.
const spec = (
  group,
  code,
  name,
  { extra = [], seasons = WINTER_SPRING, published = true, offered = true } = {},
) => ({
  group,
  code,
  name,
  extra,
  seasons,
  published,
  offered,
});
const WINTER_ONLY = { seasons: ['Winter'], offered: false };
export const GROUP_SPECS = [
  spec('A', 'CSEN 931', 'Cloud Computing'),
  spec('A', 'CSEN 932', 'Natural Language Processing'),
  spec('B', 'CSEN 933', 'Information Security'),
  spec('B', 'CSEN 934', 'Distributed Systems'),
  spec('C', 'CSEN 935', 'Robotics', { published: false }),
  spec('C', 'CSEN 936', 'Data Mining', { published: false }),
  spec('D', 'CSEN 937', 'Game Development'),
  spec('D', 'CSEN 938', 'Human-Computer Interaction'),
  spec('E', 'CSEN 939', 'Mobile Application Development'),
  spec('E', 'CSEN 940', 'Web Engineering'),
  spec('F', 'CSEN 941', 'Blockchain Technologies', WINTER_ONLY),
  spec('F', 'CSEN 942', 'Internet of Things', WINTER_ONLY),
  spec('G', 'CSEN 951', 'Machine Learning Applications'),
  spec('G', 'CSEN 952', 'Big Data Analytics', { extra: [KEYS.B] }),
  spec('G', 'CSEN 953', 'Applied Cryptography'),
  spec('G', 'CSEN 954', 'Parallel Computing'),
  spec('G', 'CSEN 955', 'Compiler Construction'),
  spec('G', 'CSEN 956', 'Network Security', { published: false }),
  spec('G', 'CSEN 957', 'Quantum Computing Fundamentals', WINTER_ONLY),
  spec('G', 'CSEN 958', 'Software Testing and Quality Assurance'),
  spec('G', 'CSEN 959', 'Digital Image Processing'),
];

export const GROUP_COURSES = GROUP_SPECS.map((s) =>
  toCourse({
    code: s.code,
    name: s.name,
    prerequisites: [KEYS[s.group], ...s.extra],
    offeringSeasons: s.seasons,
  }),
);

// Every course the seed creates (keys first).
export const DEMO_COURSES = [...KEY_COURSES, ...GROUP_COURSES];

// The Spring 2026/2027 offerings: every group course that is offered this term. Keys and Winter-only courses are not.
export const SPRING_OFFERINGS = GROUP_SPECS.filter((s) => s.offered).map(({ code, published }) => ({
  code,
  isPublished: published,
}));

// Group courses with no Spring offering. An earlier run of this seed offered them in Spring; the seed removes those.
export const NOT_OFFERED_IN_SPRING = GROUP_SPECS.filter((s) => !s.offered).map((s) => s.code);

// Throws when an offering's course does not allow the term's season, so the seed never creates contradictory data
// (an offering the draft editor shows while the catalogue says the course is not given in that season).
export function assertOfferingsAllowSeason(
  offerings = SPRING_OFFERINGS,
  courses = DEMO_COURSES,
  season = SPRING_TERM.season,
) {
  const wrong = offerings
    .filter(({ code }) => {
      const course = courses.find((c) => c.code === code);
      return !course || !course.offeringSeasons.includes(season);
    })
    .map(({ code }) => code);
  if (wrong.length) {
    throw new Error(
      `REQ-070 demo seed: ${wrong.join(', ')} would be offered in ${season} but the catalogue does not offer ${wrong.length > 1 ? 'them' : 'it'} in ${season}. Add '${season}' to offeringSeasons or do not offer the course.`,
    );
  }
}

const ELIGIBLE_GROUPS = [
  { major: 'CS', semester: 5 },
  { major: 'CS', semester: 6 },
];
const CAPACITY = { lecture: 100, tutorial: 25, lab: 20 };

// One lecture, one tutorial and one lab slot for group 1 (invented days, times and rooms).
export function demoSlots(index) {
  const day = SLOT_DAYS[index % SLOT_DAYS.length];
  const slot = (type, startTime, endTime, room) => ({
    type,
    groupNumber: 1,
    day,
    startTime,
    endTime,
    room,
    maxCapacity: CAPACITY[type],
  });
  return [
    slot('lecture', '08:30', '10:30', `H${index + 1}`),
    slot('tutorial', '10:45', '12:45', `C3.${index + 1}`),
    slot('lab', '13:00', '15:00', `C6.${index + 1}`),
  ];
}

// Pure: the Spring offerings as the service sees them (course populated), for tests.
export function springOfferings() {
  return SPRING_OFFERINGS.map((offering, index) => ({
    _id: `demo-offering-${offering.code}`,
    isPublished: offering.isPublished,
    instructors: ['Demo Instructor'],
    slots: demoSlots(index),
    course: GROUP_COURSES.find((course) => course.code === offering.code),
  }));
}

// ---------- students and their records ----------

// Record fields by status. Passed and failed need a grade; failed is grade F, grade point 5. Keys were passed
// earlier (2024/2025); everything else in 2025/2026; "current" is the term running now (Winter 2026/2027).
const EARLIER = { academicYear: '2024/2025', season: 'Winter' };
const RECORD_FIELDS = {
  passed: { academicYear: '2025/2026', season: 'Winter', grade: 'B', gradePoint: 2 },
  failed: { academicYear: '2025/2026', season: 'Winter', grade: 'F', gradePoint: 5 },
  unattended: { academicYear: '2025/2026', season: 'Spring' },
  current: { academicYear: '2026/2027', season: 'Winter' },
};

// [courseCode, status, optional year/season override]; every attempt is a regular sitting and never repeated.
const key = (group) => [KEYS[group], 'passed', EARLIER];
const passed = (...codes) => codes.map((code) => [code, 'passed']);
const current = (...codes) => codes.map((code) => [code, 'current']);
const failed = (...codes) => codes.map((code) => [code, 'failed']);
const unattended = (...codes) => codes.map((code) => [code, 'unattended']);

export const DEMO_STUDENTS = [
  {
    studentId: '64-14001',
    fullName: 'Youssef Mahmoud',
    email: 'youssef.mahmoud@student.guc.edu.eg',
    currentSemester: 5,
    scenario: 'all offered courses already COMPLETED',
    expected: [],
    records: [key('A'), ...passed('CSEN 931', 'CSEN 932')],
  },
  {
    studentId: '64-14002',
    fullName: 'Habiba Samir',
    email: 'habiba.samir@student.guc.edu.eg',
    currentSemester: 6,
    scenario: 'all offered courses have an UNMET PREREQUISITE',
    expected: [],
    records: [],
  },
  {
    studentId: '64-14003',
    fullName: 'Omar Khairy',
    email: 'omar.khairy@student.guc.edu.eg',
    currentSemester: 5,
    scenario: 'all offerings are UNPUBLISHED',
    expected: [],
    records: [key('C')],
  },
  {
    studentId: '64-14004',
    fullName: 'Salma Tarek',
    email: 'salma.tarek@student.guc.edu.eg',
    currentSemester: 6,
    scenario: 'all offered courses are MANDATORY (failed or unattended) and still eligible',
    expected: ['CSEN 937', 'CSEN 938'],
    records: [key('D'), ...failed('CSEN 937'), ...unattended('CSEN 938')],
  },
  {
    studentId: '64-14005',
    fullName: 'Mostafa Nabil',
    email: 'mostafa.nabil@student.guc.edu.eg',
    currentSemester: 5,
    scenario: 'all offered courses are being taken NOW',
    expected: [],
    records: [key('E'), ...current('CSEN 939', 'CSEN 940')],
  },
  {
    studentId: '64-14006',
    fullName: 'Nada Hesham',
    email: 'nada.hesham@student.guc.edu.eg',
    currentSemester: 6,
    scenario: 'group courses NOT OFFERED THIS TERM (Winter-only, no Spring offering)',
    expected: [],
    note: 'CSEN 941 and 942 are in the catalogue (Winter only) but not in "Courses this term"',
    records: [key('F')],
  },
  {
    studentId: '64-14007',
    fullName: 'Karim Fathy',
    email: 'karim.fathy@student.guc.edu.eg',
    currentSemester: 5,
    scenario: 'EVERY CASE at once, plus 2 eligible courses',
    expected: ['CSEN 954', 'CSEN 955', 'CSEN 958', 'CSEN 959'],
    note: 'CSEN 957 is Winter only and shows nowhere this term; 951-956, 958, 959 are in "Courses this term"',
    records: [
      key('G'),
      ...passed('CSEN 951'),
      ...current('CSEN 953'),
      ...failed('CSEN 954'),
      ...unattended('CSEN 955'),
    ],
  },
];

// Pure: the AcademicRecord rows of one demo student (without the student and course ids).
export function recordRows(student) {
  return student.records.map(([courseCode, status, when]) => {
    const course = DEMO_COURSES.find((c) => c.code === courseCode);
    return {
      courseCode,
      courseName: course.name,
      creditHours: course.creditHours,
      sitting: 'regular',
      status,
      ...RECORD_FIELDS[status],
      ...when,
    };
  });
}

// ---------- seeding ----------

// Creates the course, or updates an existing one (found by code, ignoring case) to these values, like seed 03.
// A hydrated document is saved so the cross-field hours validator sees the whole course.
async function ensureCourse(data) {
  const existing = await Course.findOne({ code: data.code }).collation(CODE_COLLATION);
  if (existing) {
    existing.set(data);
    return existing.save();
  }
  return new Course(data).save();
}

// Removes ONLY the Spring offerings of the courses that are no longer offered this term (left by an earlier run).
// An offering with assigned students is kept and reported, so no seat is lost.
async function removeStaleSpringOfferings(term) {
  const stale = await Course.find({ code: { $in: NOT_OFFERED_IN_SPRING } })
    .collation(CODE_COLLATION)
    .select('code')
    .lean();
  const removed = [];
  for (const course of stale) {
    const filter = { term: term._id, course: course._id };
    if (!(await Offering.exists(filter))) continue;
    const result = await Offering.deleteOne({
      ...filter,
      'slots.assignedCount': { $not: { $gt: 0 } },
    });
    if (result.deletedCount) removed.push(course.code);
    else console.log(`  kept the Spring offering of ${course.code}: students are assigned to it`);
  }
  console.log(
    `  cleanup: ${removed.length ? `removed the Spring ${SPRING_TERM.academicYear} offering of ${removed.join(', ')}` : 'no stale Spring offerings'}`,
  );
}

// Creates the offering of a course in a term unless it exists. Returns true when it was created.
async function ensureOffering(term, course, isPublished, index) {
  const filter = { course: course._id, term: term._id };
  if (await Offering.exists(filter)) return false;
  await Offering.create({
    ...filter,
    instructors: ['Demo Instructor'],
    eligibleGroups: ELIGIBLE_GROUPS,
    isPublished,
    slots: demoSlots(index),
  });
  return true;
}

// The student with this ID, created with the shared seed password. A student that already exists (from an earlier
// version of this demo) keeps its ID and is renamed to this scenario's name and e-mail.
async function ensureStudent({ studentId, fullName, email, currentSemester }) {
  const existing = await Student.findOne({ studentId });
  if (existing) {
    // updateOne, not save(): the password fields are select:false, so a loaded User would fail validation on save.
    await User.updateOne({ _id: existing.user }, { $set: { email, fullName } });
    await Student.updateOne({ _id: existing._id }, { $set: { major: 'CS', currentSemester } });
    return existing;
  }
  const user =
    (await User.findOne({ email })) ??
    (await User.create({
      email,
      fullName,
      role: ROLES.ADVISING_STUDENT,
      password: env.seedPassword,
    }));
  return Student.create({ user: user._id, studentId, major: 'CS', currentSemester, gpa: 2.5 });
}

// Every demo student belongs to the first seeded advisor (advisor1@guc.edu.eg, Hana Adel), so one login sees all of
// them (REQ-070 shows an advisor only their own students). A student that already had another advisor is moved:
// the old assignment is closed (history is append-only) and a new one is opened.
async function ensureAdvisor(student, coordinator) {
  const { email } = staffAccounts.find(({ role }) => role === ROLES.ADVISOR);
  const advisorUser = await User.findOne({ email });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  if (!advisor || !coordinator) return false; // run 01 and 02-advisors first
  if (String(student.advisor) !== String(advisorUser._id)) {
    student.advisor = advisorUser._id;
    await student.save();
  }
  await AdvisorAssignment.updateMany(
    { student: student._id, unassignedAt: null, advisor: { $ne: advisor._id } },
    { $set: { unassignedAt: new Date() } },
  );
  if (
    !(await AdvisorAssignment.exists({
      student: student._id,
      advisor: advisor._id,
      unassignedAt: null,
    }))
  ) {
    await AdvisorAssignment.create({
      student: student._id,
      advisor: advisor._id,
      assignedBy: coordinator._id,
    });
  }
  return true;
}

export default async function seed() {
  assertOfferingsAllowSeason(); // before anything is written
  const term = await Term.findOne(SPRING_TERM); // never created or changed here
  if (!term) {
    console.log(
      `  eligible-courses demo skipped: term ${SPRING_TERM.academicYear} ${SPRING_TERM.season} does not exist (run the term seeds first)`,
    );
    return;
  }

  const courses = {};
  for (const data of DEMO_COURSES) courses[data.code] = await ensureCourse(data);

  await removeStaleSpringOfferings(term);

  let offeringsCreated = 0;
  for (const [index, { code, isPublished }] of SPRING_OFFERINGS.entries()) {
    if (await ensureOffering(term, courses[code], isPublished, index)) offeringsCreated += 1;
  }

  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  let recordsCreated = 0;
  for (const account of DEMO_STUDENTS) {
    const student = await ensureStudent(account);
    const advised = await ensureAdvisor(student, coordinator);
    if (!advised)
      console.log(
        `  no advisor assigned to ${account.studentId}: run 01-users and 02-advisors first`,
      );

    const rows = recordRows(account);
    for (const row of rows) {
      // The filter holds the unique key (it is inserted with the document); $setOnInsert holds the rest.
      const { courseCode, academicYear, season, sitting, ...rest } = row;
      const result = await AcademicRecord.updateOne(
        { student: student._id, courseCode, academicYear, season, sitting },
        { $setOnInsert: { ...rest, course: courses[courseCode]._id } },
        { upsert: true },
      );
      if (result.upsertedCount) recordsCreated += 1;
    }
    const completedHours = rows
      .filter((row) => row.status === 'passed')
      .reduce((sum, row) => sum + row.creditHours, 0);
    await Student.updateOne({ _id: student._id }, { $set: { completedHours } });
  }

  console.log(
    `  eligible-courses demo: ${offeringsCreated} offerings and ${recordsCreated} records created in ${SPRING_TERM.academicYear} ${SPRING_TERM.season}`,
  );
  console.log(
    '  Open each student in the draft editor (log in as advisor1@guc.edu.eg), or use the URL path:',
  );
  for (const account of DEMO_STUDENTS) {
    console.log(`    ${account.studentId}  ${account.fullName}  -  ${account.scenario}`);
    console.log(
      `        expected: ${account.expected.length ? account.expected.join(', ') : 'none'}`,
    );
    if (account.note) console.log(`        note: ${account.note}`);
    console.log(`        /api/eligible-courses/students/${account.studentId}`);
  }
  console.log(
    `  Not offered in Spring (Winter-only, catalogue only): ${NOT_OFFERED_IN_SPRING.join(', ')}`,
  );
}
