// Demo data for the graduation plan: five students in semester 9 with exactly ONE remaining course each, so a complete
// plan takes a single choice. Log in as advisor1@guc.edu.eg (Hana Adel); the students belong to her. Password:
// SEED_PASSWORD. Open the plan from the student's page (Go to graduation plan).
//
// | studentId | Name          | Sem | The one remaining course                         |
// | --------- | ------------- | --- | ------------------------------------------------ |
// | 67-40001  | Salma Gamal   | 9   | CSEN 6721 (7 h)                                  |
// | 67-40002  | Tamer Wahba   | 9   | CSEN 6722 (7 h)                                  |
// | 67-40003  | Farah Lotfy   | 9   | CSEN 6733 (4 h, its prerequisites are passed)    |
// | 67-40004  | Yousef Fathy  | 9   | CSEN 6752 (4 h, its prerequisite is passed)      |
// | 67-40005  | Nour Amin     | 9   | CSEN 6801 (20 h, the Bachelor Project)           |
//
// Every other course of the CS catalogue is passed or in progress, so the "remaining courses" list of each student has
// that one course. The students have no extra hours, no exit exam and no graduation plan. The course is the same
// scenario course seed 14 adds to the catalogue, so run seed 14 first if the catalogue does not have it.
//
// Safe to run twice: accounts, students, records and the advisor assignment are updated to the values here.
//
//   node seeds/19-graduation-plan-one-course.seed.js             runs ONLY this one (from the server folder)
//   node seeds/19-graduation-plan-one-course.seed.js --cleanup   removes ONLY what this seed made
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { staffAccounts } from './01-users.seed.js';
import { recordRows, studentFacts } from './14-graduation-plan-demo.seed.js';
import {
  ensureAssignment,
  ensureRecords,
  ensureStudent,
} from './17-graduation-plan-late-semesters.seed.js';

const STUDENT_ID_PREFIX = /^67-4/;

// `remainingCourse` is the one course left: its record is left out, every other course of the catalogue is passed or in
// progress for a student in semester 9.
export const ONE_COURSE_STUDENTS = [
  ['67-40001', 'Salma Gamal', 'salma.gamal', 'CSEN 6721'],
  ['67-40002', 'Tamer Wahba', 'tamer.wahba', 'CSEN 6722'],
  ['67-40003', 'Farah Lotfy', 'farah.lotfy', 'CSEN 6733'],
  ['67-40004', 'Yousef Fathy', 'yousef.fathy', 'CSEN 6752'],
  ['67-40005', 'Nour Amin', 'nour.amin', 'CSEN 6801'],
].map(([studentId, fullName, mail, remainingCourse]) => ({
  studentId,
  fullName,
  email: `${mail}@student.guc.edu.eg`,
  currentSemester: 9,
  grades: 'good',
  scenario: `Semester 9 with ONE remaining course: ${remainingCourse}`,
  overrides: { [remainingCourse]: 'remaining' },
  remainingCourse,
}));

export async function seedOneCourse() {
  const advisorEmail = staffAccounts.find(({ role }) => role === ROLES.ADVISOR).email;
  const advisorUser = await User.findOne({ email: advisorEmail });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!advisor || !coordinator) {
    throw new Error(
      'One-course demo: run seeds 01-users and 02-advisors first (npm run seed runs them in order)',
    );
  }

  const courses = await Course.find().lean();
  const courseIds = new Map(courses.map((course) => [course.code, course._id]));
  for (const spec of ONE_COURSE_STUDENTS) {
    if (!courseIds.has(spec.remainingCourse)) {
      throw new Error(
        `One-course demo: ${spec.remainingCourse} is not in the catalogue (run seed 14 first, it adds the scenario courses)`,
      );
    }
  }

  for (const spec of ONE_COURSE_STUDENTS) {
    const facts = studentFacts(spec, courses);
    const studentId = await ensureStudent(spec, facts, advisorUser);
    await ensureAssignment(studentId, advisor, coordinator);
    await ensureRecords(studentId, recordRows(spec, courses), courseIds);
    console.log(
      `  ${spec.studentId}  ${spec.fullName}  semester 9  remaining: ${spec.remainingCourse}`,
    );
  }
  console.log(
    `  Log in as ${advisorEmail} (password: SEED_PASSWORD) and open the graduation plan for these students.`,
  );
}

// `npm run seed` (seeds/index.js) calls the default export: this seed is opt-in, so it only says how to run it.
export default async function seed() {
  console.log(
    '  skipped: the one-course demo is opt-in. Run `node seeds/19-graduation-plan-one-course.seed.js` from the server folder.',
  );
}

// Removes ONLY what this seed made: the 67-4xxxx students with their accounts, records, advisor assignments, graduation
// plans and exit exam requests.
export async function cleanup() {
  const students = await Student.find({ studentId: STUDENT_ID_PREFIX }).select('_id user').lean();
  const studentIds = students.map((student) => student._id);
  const userIds = students.map((student) => student.user);

  await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  await ExitExamRequest.deleteMany({ student: { $in: studentIds } });
  await AcademicRecord.deleteMany({ student: { $in: studentIds } });
  await AdvisorAssignment.deleteMany({ student: { $in: studentIds } });
  const removed = await Student.deleteMany({ _id: { $in: studentIds } });
  await User.deleteMany({ _id: { $in: userIds }, role: ROLES.ADVISING_STUDENT });

  console.log(`  one-course demo removed: ${removed.deletedCount} students`);
}

// Run on its own: `node seeds/19-graduation-plan-one-course.seed.js [--cleanup]`. When seeds/index.js imports this file,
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
    else await seedOneCourse();
  } finally {
    await disconnectDB();
  }
}
