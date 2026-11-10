// Demo data for REQ-103 (create a graduation plan): one good case and two ways a plan can fail.
// Log in as advisor1@guc.edu.eg (Hana Adel); all three students belong to her. Password: SEED_PASSWORD.
//
// The advisor assigns every remaining course to Winter, Spring or Summer by hand; the server only checks the choice
// (server/src/services/graduationPlan.service.js and graduationPlanRules.js):
//   - the plan has up to three terms, Winter then Spring then Summer, whatever semester the student is in;
//   - every term is limited to the semester 9 allowance of allowedCreditHours: 24 hours, or 18 on probation (GPA 3.7+);
//   - a course may only be placed in a season it is offered in, and after its prerequisites (passed, or placed in an
//     EARLIER term); every remaining course must be placed;
//   - an APPROVED exit exam lets the one FAILED course it names stay unplaced; it is ignored for any other course.
//
// The data is built from the catalogue that is IN THE DATABASE (the evaluation curriculum from `npm run seed:eval`, or the
// small catalogue of seed 03): each student is in semester 9, has passed every CSEN core and humanities course of the
// earlier semesters, is taking those of semester 9 now, and has NOT yet taken those of semester 10. On top of that:
//
// | studentId | Name          | Sem | Left to plan (besides semester 10)         | What to try on the create-plan page                                                      |
// | --------- | ------------- | --- | ------------------------------------------ | ---------------------------------------------------------------------------------------- |
// | 67-10001  | Laila Mansour | 9   | CSEN 6711 to 6714 (Winter-only, 7 h each)   | OK: 6711, 6712, 6713 in Winter, the semester 10 courses in Spring; the exit exam covers 6714 |
// | 67-10002  | Reem Shaker   | 9   | CSEN 6801 Bachelor Project (20 hours)       | 400 in every season: "... has 20 credit hours, above the limit of 18"                    |
// | 67-10003  | Hossam Ragab  | 9   | CSEN 6711 to 6714 (Winter-only), all failed | 400: all four in Winter is 28 hours (limit 24), and no other season offers them          |
//
// Why each one behaves that way:
//   67-10001  Four Winter-only courses are 28 hours and Winter holds 24. CSEN 6714 is failed and has an APPROVED exit exam,
//             so it may stay unassigned and only 21 hours need a place. The same student without the exit exam is 67-10003.
//   67-10002  On probation (every course passed with D grades, GPA 3.7 or more) every term holds 18 hours, and the
//             20-hour project is above that in every term. A normal student (24) could take it.
//   67-10003  The four Winter-only courses are all failed, with no exit exam: Winter fits three, and the fourth is not
//             offered in Spring or Summer, so it cannot be placed. Leaving it unassigned is refused too.
// The semester 10 courses of the evaluation curriculum (18 hours, all Spring) belong in Spring and fit there.
//
// server/tests/graduation-plan-seed.test.js checks these outcomes on both catalogues with the real service rules.
//
// Scenario courses added (all core and CSEN, prerequisite CSEN 301; no existing course is changed):
//   CSEN 6711 Software Quality Assurance        Winter only   7 h   recommended semester 5
//   CSEN 6712 Computer Graphics Basics          Winter only   7 h   recommended semester 5
//   CSEN 6713 Advanced Computer Networks        Winter only   7 h   recommended semester 7
//   CSEN 6714 Information Security Fundamentals Winter only   7 h   recommended semester 7
//   CSEN 6801 Bachelor Project                  every season  20 h  recommended semester 8
// NOTE: a core catalogue course is part of the remaining courses of EVERY CS student, so other CS students see CSEN 6801
// (and the Winter-only ones) as remaining until the cleanup removes them. The semesters where they are recommended are
// already near their credit-hour limit in the evaluation curriculum, so those semesters now recommend more than the limit.
//
// Consistency rules the seed follows (checked by the test):
//   - GPA is computed from the grades (credit-weighted grade points, GUC scale: lower is better, F = 5); the standing is
//     Probation when it is 3.7 or higher, like seed 01. completedHours is the sum of the passed courses' hours.
//   - a course is passed, failed or current only after its prerequisites were passed in an EARLIER term (a prerequisite
//     outside the CSEN catalogue, such as DMET 301 in the small catalogue, gets a passed record of its own);
//   - a record's season is always one the course is offered in; courses that are "current" are in Winter 2026/2027.
//
// Safe to run twice: courses, accounts, records and the exit exam request are updated to the values here (upsert by
// code, e-mail, student ID, the record's unique key and student + course). Nothing is dropped. Only the three 67-
// students and the five scenario courses are touched.
//
//   npm run seed                                            runs every seed, this one included
//   node seeds/14-graduation-plan-demo.seed.js              runs ONLY this one (from the server folder)
//   node seeds/14-graduation-plan-demo.seed.js --cleanup    removes ONLY what this seed made
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { ADVISING_REASONS, EXIT_EXAM_STATUS, ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';
import { staffAccounts } from './01-users.seed.js';
import { termBack } from './05-academic-records.seed.js';

// ---------- courses ----------

const EVERY_SEASON = ['Winter', 'Spring', 'Summer'];
const WINTER_ONLY = ['Winter'];

// A scenario course: core, CSEN, prerequisite CSEN 301 (it exists in the evaluation curriculum and in seed 03).
const scenarioCourse = ({ code, name, offeringSeasons, semester, lecture, tutorial, lab }) => ({
  code,
  name,
  creditHours: lecture + tutorial + lab,
  lectureHours: lecture,
  tutorialHours: tutorial,
  labHours: lab,
  type: 'core',
  majors: ['CSEN'],
  recommendedSemesters: [{ major: 'CSEN', semester }],
  offeringSeasons,
  prerequisites: ['CSEN 301'],
});

// Four Winter-only courses of 7 hours (3 + 2 + 2, like CSEN 301). They are sorted by recommended semester, then code,
// so CSEN 6714 is the last one the planner tries: it is the one left out when Winter is full.
const winterOnly = (code, name, semester) =>
  scenarioCourse({
    code,
    name,
    offeringSeasons: WINTER_ONLY,
    semester,
    lecture: 3,
    tutorial: 2,
    lab: 2,
  });

export const SCENARIO_COURSES = [
  winterOnly('CSEN 6711', 'Software Quality Assurance', 5),
  winterOnly('CSEN 6712', 'Computer Graphics Basics', 5),
  winterOnly('CSEN 6713', 'Advanced Computer Networks', 7),
  winterOnly('CSEN 6714', 'Information Security Fundamentals', 7),
  // 20 hours: more than a probation term (18), less than a normal one (24).
  scenarioCourse({
    code: 'CSEN 6801',
    name: 'Bachelor Project',
    offeringSeasons: EVERY_SEASON,
    semester: 8,
    lecture: 2,
    tutorial: 0,
    lab: 18,
  }),
];

// ---------- students ----------

// `overrides` change one course of the natural history (earlier semesters passed, this semester current, later ones not
// taken): 'failed', 'unattended' or 'remaining' (not taken although its semester is past). `grades` picks the grade set
// of the passed courses (weak grades make the probation GPA of 67-10002).
export const GRADUATION_PLAN_STUDENTS = [
  {
    studentId: '67-10001',
    fullName: 'Laila Mansour',
    email: 'laila.mansour@student.guc.edu.eg',
    currentSemester: 9,
    grades: 'good',
    scenario:
      'GOOD, with an exit exam: Winter-only courses (28 hours) and the exit exam covers the failed one',
    // CSEN 6711, 6712 and 6713 were registered and never attended; CSEN 6714 was failed.
    overrides: {
      'CSEN 6711': 'unattended',
      'CSEN 6712': 'unattended',
      'CSEN 6713': 'unattended',
      'CSEN 6714': 'failed',
    },
    // The approved request that makes the plan possible: it covers exactly the one failed remaining course.
    exitExam: {
      courseCode: 'CSEN 6714',
      reason: 'Failed the course once; the exit exam is the last step to graduate.',
    },
  },
  {
    studentId: '67-10002',
    fullName: 'Reem Shaker',
    email: 'reem.shaker@student.guc.edu.eg',
    currentSemester: 9,
    grades: 'weak',
    scenario:
      'REFUSED, hours: probation (18 hours a term), and the 20-hour Bachelor Project is above it',
    overrides: { 'CSEN 6801': 'remaining' },
  },
  {
    studentId: '67-10003',
    fullName: 'Hossam Ragab',
    email: 'hossam.ragab@student.guc.edu.eg',
    currentSemester: 9,
    grades: 'good',
    scenario:
      'REFUSED, season: four failed Winter-only courses (28 hours), Winter holds 24, no exit exam',
    overrides: {
      'CSEN 6711': 'failed',
      'CSEN 6712': 'failed',
      'CSEN 6713': 'failed',
      'CSEN 6714': 'failed',
    },
  },
];

// ---------- records ----------

const GRADE_SETS = {
  // GUC scale: lower grade points are better.
  good: [
    ['A-', 1.3],
    ['B+', 1.7],
    ['B', 2.0],
    ['B-', 2.3],
    ['C+', 2.7],
  ],
  weak: [
    ['D+', 3.7],
    ['D', 4.0],
  ],
};
const FAILED_GRADE = ['F', 5];
const GOOD_STANDING = 'Good Academic Standing';

// The courses a CS student's remaining list is made from: the same filter as getAcademicHistory.
const inCatalogue = (course) =>
  course.majors.includes('CSEN') && ['core', 'huma'].includes(course.type);

// The semester a course is recommended in (CSEN's, or the first one for a course of another major).
const semesterOf = (course) =>
  (course.recommendedSemesters.find((s) => s.major === 'CSEN') ?? course.recommendedSemesters[0])
    .semester;

// The term a course was taken in, `back` terms before Winter 2026/2027 (terms alternate Winter and Spring, like seed
// 05). If that season is not one the course is offered in, the attempt is moved one term earlier.
function termOf(course, back) {
  const term = termBack(back);
  if (course.offeringSeasons.includes(term.season)) return term;
  const earlier = termBack(back + 1);
  if (!course.offeringSeasons.includes(earlier.season)) {
    throw new Error(
      `${course.code} is offered in ${course.offeringSeasons.join(', ')} but not in ${term.season} or ${earlier.season}`,
    );
  }
  return earlier;
}

const termKey = (row) =>
  `${row.academicYear}|${['Winter', 'Spring', 'Summer'].indexOf(row.season)}`;

// Pure: the AcademicRecord rows of one student (without the student and course ids), from the catalogue `courses`
// (every course, as the database holds it). Throws when the catalogue cannot give a consistent history.
export function recordRows(student, courses) {
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const status = new Map(); // course code -> passed | failed | unattended | current

  // 1. The natural history of the catalogue, then the scenario's changes.
  for (const course of courses.filter(inCatalogue)) {
    const forced = student.overrides?.[course.code];
    const semester = semesterOf(course);
    let value = null;
    if (forced) value = forced === 'remaining' ? null : forced;
    else if (semester < student.currentSemester) value = 'passed';
    else if (semester === student.currentSemester) value = 'current';
    if (value) status.set(course.code, value);
  }

  // 2. A course is taken only after its prerequisites are passed. A prerequisite outside the CSEN catalogue (another
  // major's course) gets a passed record of its own; one inside it must already be passed.
  const queue = [...status.keys()];
  for (const code of queue) {
    for (const prerequisite of byCode.get(code).prerequisites) {
      const found = byCode.get(prerequisite);
      if (!found) throw new Error(`${code}: prerequisite ${prerequisite} is not in the catalogue`);
      if (!status.has(prerequisite) && !inCatalogue(found)) {
        status.set(prerequisite, 'passed');
        queue.push(prerequisite);
      } else if (status.get(prerequisite) !== 'passed') {
        throw new Error(
          `${student.fullName}: ${code} cannot be ${status.get(code)} because ${prerequisite} is not passed`,
        );
      }
    }
  }

  // 3. The rows, in curriculum order, with grades.
  const grades = GRADE_SETS[student.grades];
  const ordered = [...status.entries()]
    .map(([code, value]) => [byCode.get(code), value])
    .sort(([a], [b]) => semesterOf(a) - semesterOf(b) || a.code.localeCompare(b.code));

  let passedIndex = 0;
  const rows = ordered.map(([course, value]) => {
    const back =
      value === 'current' ? 0 : Math.max(1, student.currentSemester - semesterOf(course));
    const row = {
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      ...termOf(course, back),
      sitting: 'regular',
      status: value,
    };
    if (value === 'passed') {
      const [grade, gradePoint] = grades[passedIndex++ % grades.length];
      return { ...row, grade, gradePoint };
    }
    if (value === 'failed') return { ...row, grade: FAILED_GRADE[0], gradePoint: FAILED_GRADE[1] };
    return row;
  });

  // 4. Every prerequisite was passed in an EARLIER term.
  const passed = new Map(
    rows.filter((row) => row.status === 'passed').map((row) => [row.courseCode, row]),
  );
  for (const row of rows) {
    for (const prerequisite of byCode.get(row.courseCode).prerequisites) {
      if (termKey(passed.get(prerequisite)) >= termKey(row)) {
        throw new Error(
          `${student.fullName}: ${prerequisite} is not passed before ${row.courseCode}`,
        );
      }
    }
  }
  return rows;
}

// Pure: what the student document holds, from the records (so it always agrees with them).
export function studentFacts(student, courses) {
  const rows = recordRows(student, courses);
  const graded = rows.filter((row) => row.gradePoint !== undefined);
  const points = graded.reduce((sum, row) => sum + row.gradePoint * row.creditHours, 0);
  const hours = graded.reduce((sum, row) => sum + row.creditHours, 0);
  const gpa = Math.round((points / hours) * 100) / 100;
  const completedHours = rows
    .filter((row) => row.status === 'passed')
    .reduce((sum, row) => sum + row.creditHours, 0);
  // Same threshold as seed 01: GPA 3.7 or higher counts as probation.
  const academicStanding = gpa >= 3.7 ? 'Probation' : GOOD_STANDING;

  // The same rules as seed 05-advising-reasons, so the advising-student filter shows these students correctly.
  const [PROBATION, FAILED, UNATTENDED, , TRANSFER] = ADVISING_REASONS;
  const advisingReasons = [];
  if (academicStanding === 'Probation') advisingReasons.push(PROBATION);
  if (rows.some((row) => row.status === 'unattended')) advisingReasons.push(UNATTENDED);
  if (rows.some((row) => row.status === 'failed')) advisingReasons.push(FAILED);
  if (advisingReasons.length === 0) advisingReasons.push(TRANSFER);

  return { gpa, completedHours, academicStanding, advisingReasons };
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

// The student with this ID. A student that already exists keeps its ID and is updated to the values here.
async function ensureStudent(spec, facts, advisorUser) {
  const fields = {
    major: 'CS',
    currentSemester: spec.currentSemester,
    advisor: advisorUser._id,
    ...facts,
  };

  const existing = await Student.findOne({ studentId: spec.studentId });
  if (existing) {
    // updateOne, not save(): the password fields are select:false, so a loaded User would fail validation on save.
    await User.updateOne(
      { _id: existing.user },
      { $set: { email: spec.email, fullName: spec.fullName } },
    );
    await Student.updateOne({ _id: existing._id }, { $set: fields });
    return existing._id;
  }

  const user =
    (await User.findOne({ email: spec.email })) ??
    (await User.create({
      email: spec.email,
      fullName: spec.fullName,
      role: ROLES.ADVISING_STUDENT,
      password: env.seedPassword,
    }));
  const student = await Student.create({ user: user._id, studentId: spec.studentId, ...fields });
  return student._id;
}

// Opens the advisor assignment (history is append-only: another open one is closed, never deleted).
async function ensureAssignment(studentId, advisor, coordinator) {
  await AdvisorAssignment.updateMany(
    { student: studentId, unassignedAt: null, advisor: { $ne: advisor._id } },
    { $set: { unassignedAt: new Date() } },
  );
  const open = await AdvisorAssignment.exists({
    student: studentId,
    advisor: advisor._id,
    unassignedAt: null,
  });
  if (!open) {
    await AdvisorAssignment.create({
      student: studentId,
      advisor: advisor._id,
      assignedBy: coordinator._id,
    });
  }
}

// Writes the records of one student, updating the ones that exist, and removes records of this student that are no
// longer in the list (an earlier version of this seed).
async function ensureRecords(studentId, rows, courseIds) {
  for (const row of rows) {
    const { courseCode, academicYear, season, sitting, grade, gradePoint, ...rest } = row;
    const update = { $set: { ...rest, course: courseIds.get(courseCode) } };
    if (grade === undefined) {
      update.$unset = { grade: '', gradePoint: '' };
    } else {
      update.$set.grade = grade;
      update.$set.gradePoint = gradePoint;
    }
    await AcademicRecord.updateOne(
      { student: studentId, courseCode, academicYear, season, sitting },
      update,
      {
        upsert: true,
      },
    );
  }
  await AcademicRecord.deleteMany({
    student: studentId,
    $nor: rows.map(({ courseCode, academicYear, season, sitting }) => ({
      courseCode,
      academicYear,
      season,
      sitting,
    })),
  });
}

// The approved exit exam request of one student: asked by the advisor, approved by the Coordinator (like REQ-108/109).
async function ensureExitExam(studentId, advisorUser, coordinator, { courseCode, reason }) {
  const asked = new Date('2026-10-12T10:00:00+03:00');
  const decided = new Date('2026-10-14T12:00:00+03:00');
  const responseNote = 'Approved: this is the only failed course left.';
  await ExitExamRequest.updateOne(
    { student: studentId, courseCode },
    {
      $set: {
        advisor: advisorUser._id,
        reason,
        status: EXIT_EXAM_STATUS.APPROVED,
        decidedBy: coordinator._id,
        decidedAt: decided,
        responseNote,
        history: [
          { status: EXIT_EXAM_STATUS.PENDING, by: advisorUser._id, at: asked, note: reason },
          {
            status: EXIT_EXAM_STATUS.APPROVED,
            by: coordinator._id,
            at: decided,
            note: responseNote,
          },
        ],
      },
    },
    { upsert: true },
  );
}

export default async function seed() {
  // 1. What this seed needs from the earlier seeds (01 accounts, 02 advisors) and from the catalogue.
  const advisorEmail = staffAccounts.find(({ role }) => role === ROLES.ADVISOR).email;
  const advisorUser = await User.findOne({ email: advisorEmail });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!advisor || !coordinator) {
    throw new Error(
      'Graduation plan demo: run seeds 01-users and 02-advisors first (npm run seed runs them in order)',
    );
  }
  if (!(await Course.exists({ code: 'CSEN 301' }).collation(CODE_COLLATION))) {
    throw new Error(
      'Graduation plan demo: the catalogue has no CSEN 301 (run seed 03-courses or seed:eval first)',
    );
  }

  // 2. The five scenario courses, then the whole catalogue as the database holds it.
  for (const data of SCENARIO_COURSES) await ensureCourse(data);
  const courses = await Course.find().lean();
  const courseIds = new Map(courses.map((course) => [course.code, course._id]));
  console.log(
    `  catalogue: ${courses.filter(inCatalogue).length} CSEN core and humanities courses (scenario courses included)`,
  );

  // 3. The students, their advisor, their academic history and the exit exam request.
  for (const spec of GRADUATION_PLAN_STUDENTS) {
    const facts = studentFacts(spec, courses);
    const studentId = await ensureStudent(spec, facts, advisorUser);
    await ensureAssignment(studentId, advisor, coordinator);
    await ensureRecords(studentId, recordRows(spec, courses), courseIds);
    if (spec.exitExam) await ensureExitExam(studentId, advisorUser, coordinator, spec.exitExam);
  }

  // 4. What to try, as in the table at the top of this file.
  console.log(
    `  graduation plan demo: ${SCENARIO_COURSES.length} courses and ${GRADUATION_PLAN_STUDENTS.length} students ensured`,
  );
  console.log(`  Log in as ${advisorEmail} (password: SEED_PASSWORD) and create a plan for:`);
  for (const spec of GRADUATION_PLAN_STUDENTS) {
    const { gpa, academicStanding } = studentFacts(spec, courses);
    console.log(
      `    ${spec.studentId}  ${spec.fullName}  semester ${spec.currentSemester}, GPA ${gpa} (${academicStanding})`,
    );
    console.log(`        ${spec.scenario}`);
  }
}

// Removes ONLY what this seed made: the 67- students with their accounts, records, advisor assignments, exit exam
// requests and graduation plans, then the scenario courses (a course that another record still uses is kept).
export async function cleanup() {
  const students = await Student.find({ studentId: /^67-/ }).select('_id user').lean();
  const studentIds = students.map((student) => student._id);
  const userIds = students.map((student) => student.user);

  const plans = await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  const exams = await ExitExamRequest.deleteMany({ student: { $in: studentIds } });
  const records = await AcademicRecord.deleteMany({ student: { $in: studentIds } });
  const assignments = await AdvisorAssignment.deleteMany({ student: { $in: studentIds } });
  const removedStudents = await Student.deleteMany({ _id: { $in: studentIds } });
  const users = await User.deleteMany({ _id: { $in: userIds }, role: ROLES.ADVISING_STUDENT });

  let coursesRemoved = 0;
  for (const { code } of SCENARIO_COURSES) {
    if (await AcademicRecord.exists({ courseCode: code })) {
      console.log(`  kept ${code}: another student has a record for it`);
      continue;
    }
    const result = await Course.deleteOne({ code }).collation(CODE_COLLATION);
    coursesRemoved += result.deletedCount;
  }

  console.log(
    `  graduation plan demo removed: ${removedStudents.deletedCount} students, ${users.deletedCount} accounts, ` +
      `${records.deletedCount} records, ${assignments.deletedCount} assignments, ${plans.deletedCount} plans, ` +
      `${exams.deletedCount} exit exam requests, ${coursesRemoved} courses`,
  );
}

// Run on its own: `node seeds/14-graduation-plan-demo.seed.js [--cleanup]`. When seeds/index.js imports this file,
// nothing runs here.
const isMain =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isMain) {
  if (env.nodeEnv === 'production') {
    console.error('Refusing to seed in production.');
    process.exit(1);
  }
  await connectDB();
  try {
    if (process.argv.includes('--cleanup')) await cleanup();
    else await seed();
  } finally {
    await disconnectDB();
  }
}
