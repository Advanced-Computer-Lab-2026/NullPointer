// Demo data for REQ-060 (bachelor project) and its "bachelor term" rule (docs/schema.md, "Bachelor term"), in the
// term OPEN for advising (Spring 2026/2027). That term is only LOOKED UP, never created or changed: if it is missing,
// this seed logs a message and does nothing. Safe to run twice: demo courses are updated to the values below (by
// code, like seed 03); only missing offerings, accounts, records, requests and projects are created.
// Owner: Abdulrahman Mohamed. Needs seeds 01, 02-advisors and 03 (CSEN 6801 Bachelor Project, 20 hours).
//
// Every student is CS, semester 8, GPA 2.5 (not probation, graduating within one year), assigned to
// advisor1@guc.edu.eg (Hana Adel). Log in as that advisor (or coordinator@guc.edu.eg) with SEED_PASSWORD and open
// Students > Bachelor project. Each student passed every core and humanities course of semesters 1 to 7 and every
// other course offered this Spring, so only the demo courses below can be picked.
//
// | studentId | Name          | State on the Bachelor project page                       | In the draft editor (Spring 2026/2027)            |
// | --------- | ------------- | -------------------------------------------------------- | ------------------------------------------------- |
// | 68-10001  | Hazem Mansour | eligible, no project: pick up to 2 core + 2 humanities  | normal term                                       |
// | 68-10002  | Rania Fawzy   | project with CSEN 961 + HUMA 1001, request PENDING       | bachelor term: no course can be added yet         |
// | 68-10003  | Yassin Adly   | project with CSEN 962 + CSEN 1004, request APPROVED      | bachelor term: only CSEN 962 and CSEN 1004        |
// |           |               | (awaiting the payment choice)                            | (processing waits for the payment choice)         |
// | 68-10004  | Dina Lotfy    | released: its request was WITHDRAWN, so no project shows | normal term; the project can be added again       |
// | 68-10005  | Sherif Galal  | NOT eligible: RPW 401 not passed                         | normal term                                       |
//
// Demo courses (offered and published in Spring 2026/2027; codes and values of the evaluation curriculum where it has
// them). With the 20-hour project, 2 core + 2 humanities = 20 + 4 + 4 + 2 + 4 = 34 hours, exactly the maximum.
//   CSEN 961 Advanced Software Engineering  core, 4 h       CSEN 1004 Seminar             core (humanities by name), 2 h
//   CSEN 962 Distributed Algorithms         core, 4 h       HUMA 1001 Project Management  huma, 4 h
//   CSEN 963 Formal Methods                 core, 4 h (a third core course, to show the 2-core limit)
// They are semester 9 and 10 courses, so seed 05 never gives them to the seeded students (all below semester 9).
import { env } from '../src/config/env.js';
import {
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  ROLES,
  SETTLEMENT_STATUS,
  SLOT_DAYS,
} from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import BachelorProject from '../src/models/BachelorProject.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';
import { checkEligibility, hoursPicture } from '../src/services/extraHours.service.js';
import { courseGroup } from '../src/services/bachelorProject.service.js';
import { BACHELOR_PROJECT_COURSE_CODE } from '../src/services/bachelorTerm.js';
import { staffAccounts } from './01-users.seed.js';
import { termBack } from './05-academic-records.seed.js';

const { PENDING, APPROVED, WITHDRAWN } = EXTRA_HOURS_DECISION;

// The term open for advising. Only looked up here.
export const DEMO_TERM = { academicYear: '2026/2027', season: 'Spring' };
const SEMESTER = 8;

// ---------- courses ----------

const course = (code, name, type, [lecture, tutorial, lab], semester, offeringSeasons) => ({
  code,
  name,
  creditHours: lecture + tutorial + lab,
  lectureHours: lecture,
  tutorialHours: tutorial,
  labHours: lab,
  type,
  majors: ['CSEN', 'DMET'],
  recommendedSemesters: [
    { major: 'CSEN', semester },
    { major: 'DMET', semester },
  ],
  offeringSeasons,
  prerequisites: [],
});

export const DEMO_COURSES = [
  course('CSEN 961', 'Advanced Software Engineering', 'core', [2, 2, 0], 9, ['Winter', 'Spring']),
  course('CSEN 962', 'Distributed Algorithms', 'core', [2, 2, 0], 9, ['Winter', 'Spring']),
  course('CSEN 963', 'Formal Methods', 'core', [2, 2, 0], 9, ['Winter', 'Spring']),
  course('CSEN 1004', 'Seminar', 'core', [2, 0, 0], 10, ['Spring']), // humanities by name (REQ-060)
  course('HUMA 1001', 'Project Management', 'huma', [2, 2, 0], 10, ['Spring']),
];

// The English courses (all must be passed for the project), with the evaluation curriculum's names
const ENGLISH = [
  ['AS 102', 'English for Academic Purposes', 1],
  ['SM 101', 'Scientific Methods', 2],
  ['RPW 401', 'Research Paper Writing', 3],
  ['CPS 402', 'Communication and Presentation Skills', 4],
];

// ---------- students ----------

// project: the demo project, with its request's story (decision and, after approval, the settlement status)
export const DEMO_STUDENTS = [
  {
    studentId: '68-10001',
    // Not "Hady Mansour": that account is a normal student from 05-normal-students-demo.seed.js.
    fullName: 'Hazem Mansour',
    email: 'hazem.mansour@student.guc.edu.eg',
    scenario: 'eligible, no project yet: add it with up to 2 core and 2 humanities courses',
  },
  {
    studentId: '68-10002',
    fullName: 'Rania Fawzy',
    email: 'rania.fawzy@student.guc.edu.eg',
    scenario: 'project with CSEN 961 and HUMA 1001; the extra-hours request waits for the Coordinator',
    project: { courses: ['CSEN 961', 'HUMA 1001'], status: PENDING },
  },
  {
    studentId: '68-10003',
    fullName: 'Yassin Adly',
    email: 'yassin.adly@student.guc.edu.eg',
    scenario: 'project with CSEN 962 and CSEN 1004, approved: only those two can be added to the Spring draft',
    project: { courses: ['CSEN 962', 'CSEN 1004'], status: APPROVED },
  },
  {
    studentId: '68-10004',
    fullName: 'Dina Lotfy',
    email: 'dina.lotfy@student.guc.edu.eg',
    scenario: 'released: the request was withdrawn, so the project can be added again',
    project: { courses: ['CSEN 963'], status: WITHDRAWN },
  },
  {
    studentId: '68-10005',
    fullName: 'Sherif Galal',
    email: 'sherif.galal@student.guc.edu.eg',
    scenario: 'not eligible: RPW 401 is not passed',
    missingEnglish: ['RPW 401'],
  },
];

// ---------- helpers ----------

// Creates the course, or updates an existing one (found by code, ignoring case) to these values, like seed 03.
async function ensureCourse(data) {
  const existing = await Course.findOne({ code: data.code }).collation(CODE_COLLATION);
  if (existing) {
    existing.set(data);
    return existing.save();
  }
  return new Course(data).save();
}

// Lecture and tutorial slots of 2 hours each (a 2-hour course has only the lecture). Invented days, times and rooms;
// each course gets its own day, so the demo courses never clash.
function demoSlots(data, index) {
  const day = SLOT_DAYS[index % SLOT_DAYS.length];
  const slot = (type, startTime, endTime, room, maxCapacity) => ({
    type,
    groupNumber: 1,
    day,
    startTime,
    endTime,
    room,
    maxCapacity,
  });
  const slots = [slot('lecture', '08:30', '10:30', `H${index + 20}`, 100)];
  if (data.tutorialHours) slots.push(slot('tutorial', '10:45', '12:45', `C3.${index + 20}`, 25));
  return slots;
}

async function ensureOffering(term, courseDoc, data, index) {
  const filter = { course: courseDoc._id, term: term._id };
  if (await Offering.exists(filter)) return false;
  await Offering.create({
    ...filter,
    instructors: ['Demo Instructor'],
    eligibleGroups: [
      { major: 'CS', semester: SEMESTER },
      { major: 'DMET', semester: SEMESTER },
    ],
    isPublished: true,
    slots: demoSlots(data, index),
  });
  return true;
}

// The student with this ID, created with the shared seed password (CS, semester 8, GPA 2.5).
async function ensureStudent({ studentId, fullName }) {
  const existing = await Student.findOne({ studentId });
  if (existing) return existing;
  const email = `${studentId}@student.guc.edu.eg`; // one account per student ID, so it never collides
  const user =
    (await User.findOne({ email })) ??
    (await User.create({ email, fullName, role: ROLES.ADVISING_STUDENT, password: env.seedPassword }));
  // Another seed may already own this email: never reuse a normal student or a second profile.
  const other = await Student.findOne({ user: user._id }, 'studentId').lean();
  if (user.role !== ROLES.ADVISING_STUDENT || other) {
    throw new Error(
      `${email} already belongs to ${other ? `student ${other.studentId}` : `a ${user.role}`}; ` +
        `give ${studentId} another email in DEMO_STUDENTS`,
    );
  }
  return Student.create({
    user: user._id,
    studentId,
    major: 'CS',
    currentSemester: SEMESTER,
    gpa: 2.5,
    academicStanding: 'Good Academic Standing',
  });
}
// Assigns the student to advisor1@guc.edu.eg (Hana Adel); returns that advisor's user, or null (run 01 and 02 first).
async function ensureAdvisor(student, coordinator) {
  const { email } = staffAccounts.find(({ role }) => role === ROLES.ADVISOR);
  const advisorUser = await User.findOne({ email });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  if (!advisor || !coordinator) return null;
  if (String(student.advisor) !== String(advisorUser._id)) {
    student.advisor = advisorUser._id;
    await student.save();
  }
  if (!(await AdvisorAssignment.exists({ student: student._id, advisor: advisor._id, unassignedAt: null }))) {
    await AdvisorAssignment.create({ student: student._id, advisor: advisor._id, assignedBy: coordinator._id });
  }
  return advisorUser;
}

// Passed records: every core and humanities course of semesters 1 to 7 of CSEN, every other course published this
// Spring (so only the demo courses can be picked), and the English courses except `missingEnglish`.
async function passedCourses(term, missingEnglish = []) {
  const demoCodes = new Set(DEMO_COURSES.map((c) => c.code));
  const curriculum = await Course.find({
    type: { $in: ['core', 'huma'] },
    recommendedSemesters: { $elemMatch: { major: 'CSEN', semester: { $lt: SEMESTER } } },
  }).lean();
  const offered = (await Offering.find({ term: term._id, isPublished: true }).populate('course').lean())
    .map((o) => o.course)
    .filter((c) => c && ['core', 'huma'].includes(c.type));
  const byCode = new Map();
  for (const c of [...curriculum, ...offered]) {
    if (demoCodes.has(c.code) || c.code === BACHELOR_PROJECT_COURSE_CODE) continue;
    if (missingEnglish.includes(c.code)) continue; // the evaluation catalogue has the English courses too
    const semester = c.recommendedSemesters?.find((s) => s.major === 'CSEN')?.semester ?? 1;
    byCode.set(c.code, { course: c._id, courseCode: c.code, courseName: c.name, creditHours: c.creditHours, semester });
  }
  for (const [courseCode, courseName, semester] of ENGLISH) {
    if (missingEnglish.includes(courseCode) || byCode.has(courseCode)) continue;
    byCode.set(courseCode, { courseCode, courseName, creditHours: 2, semester });
  }
  return [...byCode.values()];
}

async function ensureRecords(student, rows) {
  let created = 0;
  for (const [i, { semester, ...row }] of rows.entries()) {
    const when = termBack(Math.max(1, SEMESTER - Math.min(semester, SEMESTER - 1)));
    const result = await AcademicRecord.updateOne(
      { student: student._id, courseCode: row.courseCode, ...when, sitting: 'regular' },
      { $setOnInsert: { ...row, status: 'passed', grade: i % 2 ? 'B' : 'B+', gradePoint: i % 2 ? 2 : 1.7 } },
      { upsert: true },
    );
    if (result.upsertedCount) created += 1;
  }
  const completedHours = rows.reduce((sum, row) => sum + row.creditHours, 0);
  await Student.updateOne({ _id: student._id }, { $set: { completedHours } });
  return created;
}

const at = (day, hour) => new Date(Date.UTC(2026, 10, day, hour, 0, 0)); // November 2026

// The project and its extra-hours request in bachelor-project mode (all course hours are extra, option A).
async function ensureProject(spec, student, advisorUser, coordinator, term, courses, projectHours, day) {
  if (await BachelorProject.exists({ student: student._id })) return false;
  const picked = spec.project.courses.map((code) => courses[code]);
  const items = picked.map((c) => ({
    course: c._id,
    courseCode: c.code,
    hours: c.creditHours,
    isRepeat: false,
    rate: EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR,
    subtotal: c.creditHours * EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR,
  }));
  const totalHours = items.reduce((sum, c) => sum + c.hours, 0);
  const picture = await hoursPicture(student, term);
  const { eligibility } = checkEligibility(student, picture, totalHours, {
    onRequest: false,
    bachelorProject: true,
    projectHours,
  });

  const requested = at(day, 9);
  const decided = at(day, 13);
  const doc = {
    student: student._id,
    term: term._id,
    requestedBy: advisorUser._id,
    courses: items,
    totalHours,
    totalCost: items.reduce((sum, c) => sum + c.subtotal, 0),
    bachelorProject: true,
    projectHours,
    eligibility,
    status: PENDING,
    history: [{ status: PENDING, by: advisorUser._id, at: requested }],
    createdAt: requested,
  };
  if (spec.project.status === APPROVED) {
    const note = 'Approved: courses taken with the bachelor project.';
    Object.assign(doc, {
      status: APPROVED,
      decidedBy: coordinator._id,
      decidedAt: decided,
      responseNote: note,
      settlement: { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE },
    });
    doc.history.push(
      { status: APPROVED, by: coordinator._id, at: decided, note },
      { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, at: decided },
    );
  } else if (spec.project.status === WITHDRAWN) {
    Object.assign(doc, { status: WITHDRAWN, decidedAt: decided });
    doc.history.push({ status: WITHDRAWN, by: advisorUser._id, at: decided });
  }
  const request = await ExtraHoursRequest.create(doc);

  await BachelorProject.create({
    student: student._id,
    term: term._id,
    season: term.season,
    courses: picked.map((c) => ({ course: c._id, courseCode: c.code, group: courseGroup(c) })),
    extraHoursRequest: request._id,
    createdBy: advisorUser._id,
  });
  return true;
}

// ---------- seeding ----------

export default async function seed() {
  const term = await Term.findOne(DEMO_TERM); // never created or changed here
  const project = await Course.findOne({ code: BACHELOR_PROJECT_COURSE_CODE }).collation(CODE_COLLATION).lean();
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!term || !project || !coordinator) {
    console.log(
      `  bachelor project demo skipped: needs the ${DEMO_TERM.season} ${DEMO_TERM.academicYear} term, ` +
        `${BACHELOR_PROJECT_COURSE_CODE} (seed 03) and the coordinator (seed 01)`,
    );
    return;
  }

  const courses = {};
  let offeringsCreated = 0;
  for (const [index, data] of DEMO_COURSES.entries()) {
    courses[data.code] = await ensureCourse(data);
    if (await ensureOffering(term, courses[data.code], data, index)) offeringsCreated += 1;
  }

  let recordsCreated = 0;
  let projectsCreated = 0;
  for (const [index, spec] of DEMO_STUDENTS.entries()) {
    const student = await ensureStudent(spec);
    const advisorUser = await ensureAdvisor(student, coordinator);
    if (!advisorUser) {
      console.log(`  no advisor assigned to ${spec.studentId}: run 01-users and 02-advisors first`);
      continue;
    }
    recordsCreated += await ensureRecords(student, await passedCourses(term, spec.missingEnglish));
    if (spec.project) {
      const fresh = await Student.findById(student._id).populate('user', 'fullName').lean();
      if (await ensureProject(spec, fresh, advisorUser, coordinator, term, courses, project.creditHours, index + 1)) {
        projectsCreated += 1;
      }
    }
  }

  console.log(
    `  bachelor project demo: ${offeringsCreated} offerings, ${recordsCreated} records and ${projectsCreated} projects ` +
      `created in ${DEMO_TERM.season} ${DEMO_TERM.academicYear}`,
  );
  console.log('  Log in as advisor1@guc.edu.eg and open Students > Bachelor project with:');
  for (const spec of DEMO_STUDENTS) console.log(`    ${spec.studentId}  ${spec.fullName}  -  ${spec.scenario}`);
}
