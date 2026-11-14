// Demo data for the extra hours of each graduation plan term: four students with extra-hours requests.
// Log in as advisor1@guc.edu.eg (Hana Adel); the three students belong to her. Password: SEED_PASSWORD.
//
// The plan adds to the limit of a term the LARGEST hoursAboveAllowance among the student's APPROVED extra-hours requests
// for that term whose settlement is PAID or DEFERRED to the next installment. A request that is pending, rejected, or
// still awaiting the payment choice adds nothing. Each plan term is named by walking forward from the latest academic
// term (graduationPlan.service.js, academicTermsOf), and its extra hours count only when a Term document exists for it:
// planExtraHours.js makes stand-in Term documents for these plan terms.
//
// | studentId | Name        | Sem | Requests (the plan term they are for)                                              |
// | --------- | ----------- | --- | ---------------------------------------------------------------------------------- |
// | 67-30001  | Karim Zaki  | 7   | 1st term: approved and PAID, 3 h; approved and DEFERRED, 5 h  -> the larger, 5, counts |
// | 67-30002  | Dalia Hosny | 7   | 1st term: approved and PAID, 2 h counts; 9 h awaiting payment and 6 h pending do not   |
// | 67-30003  | Yara Selim  | 5   | 1st term: approved and PAID, 4 h; 3rd term: approved and DEFERRED, 6 h                 |
// | 67-30004  | Omar Nabil  | 7   | all three terms: 1st PAID 2 h, 2nd DEFERRED 3 h, 3rd PAID 4 h                          |
//
// The students are in semesters 7 and 5, which are Winter semesters: the demo expects a Winter as the latest academic
// term (for example after `node seeds/14-graduation-plan-demo.seed.js`, or seed 17 with --season=Winter). Whatever the
// latest term is, the seed works out the plan terms from it and prints them with the extra hours they get.
//
// Safe to run twice: accounts, students, records and the advisor assignment are updated to the values here, and the
// extra-hours requests of these students are made again.
//
//   node seeds/18-graduation-plan-extra-hours.seed.js             runs ONLY this one (from the server folder)
//   node seeds/18-graduation-plan-extra-hours.seed.js --cleanup   removes ONLY what this seed made
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { EXTRA_HOURS_DECISION, ROLES, SETTLEMENT_STATUS } from '../src/config/constants.js';
import { allowedCreditHours } from '../src/services/creditRules.service.js';
import { academicTermsOf } from '../src/services/graduationPlan.service.js';
import { remainingTerms, termLabel } from '../src/services/graduationPlanRules.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { staffAccounts } from './01-users.seed.js';
import { recordRows, studentFacts } from './14-graduation-plan-demo.seed.js';
import { ensureAssignment, ensureRecords, ensureStudent } from './17-graduation-plan-late-semesters.seed.js';
import { createExtraHoursRequest, ensurePlanTermDoc, removePlanTermDocs } from './planExtraHours.js';

const { PAID, DEFERRED_TO_NEXT_INSTALLMENT, AWAITING_PAYMENT_CHOICE } = SETTLEMENT_STATUS;
const STUDENT_ID_PREFIX = /^67-3/;

// `termIndex` is the position of the plan term the request is for (0 = the first term ahead). `status` is the
// Coordinator's decision (approved when missing); `settlement` the settlement status, or null for none.
export const EXTRA_HOURS_STUDENTS = [
  {
    studentId: '67-30001',
    fullName: 'Karim Zaki',
    email: 'karim.zaki@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'good',
    scenario:
      'Semester 7, two requests for the first term: approved and paid (3 h) and approved and deferred (5 h): the larger, 5, is added',
    requests: [
      { termIndex: 0, hours: 3, settlement: PAID },
      { termIndex: 0, hours: 5, settlement: DEFERRED_TO_NEXT_INSTALLMENT },
    ],
  },
  {
    studentId: '67-30002',
    fullName: 'Dalia Hosny',
    email: 'dalia.hosny@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'good',
    scenario:
      'Semester 7, one counted request for the first term, Spring 8 (paid, 2 h); a 9 h request awaiting the payment choice and a 6 h pending request add nothing',
    requests: [
      { termIndex: 0, hours: 2, settlement: PAID },
      { termIndex: 0, hours: 9, settlement: AWAITING_PAYMENT_CHOICE },
      { termIndex: 0, hours: 6, status: EXTRA_HOURS_DECISION.PENDING, settlement: null },
    ],
  },
  {
    studentId: '67-30003',
    fullName: 'Yara Selim',
    email: 'yara.selim@student.guc.edu.eg',
    currentSemester: 5,
    grades: 'good',
    scenario:
      'Semester 5 in Winter, two requests for different terms: the first term (paid, 4 h) and the third term (deferred, 6 h)',
    requests: [
      { termIndex: 0, hours: 4, settlement: PAID },
      { termIndex: 2, hours: 6, settlement: DEFERRED_TO_NEXT_INSTALLMENT },
    ],
  },
  {
    studentId: '67-30004',
    fullName: 'Omar Nabil',
    email: 'omar.nabil@student.guc.edu.eg',
    currentSemester: 7,
    grades: 'good',
    scenario:
      'Semester 7 with extra hours in all three plan terms: Spring 8 (paid, 2 h), Summer 8 (deferred, 3 h) and Winter 9 (paid, 4 h)',
    requests: [
      { termIndex: 0, hours: 2, settlement: PAID },
      { termIndex: 1, hours: 3, settlement: DEFERRED_TO_NEXT_INSTALLMENT },
      { termIndex: 2, hours: 4, settlement: PAID },
    ],
  },
];

// The courses a CS student's remaining list is made from: the same filter as getAcademicHistory.
const inCatalogue = (course) =>
  course.majors.includes('CSEN') && ['core', 'huma'].includes(course.type);

// What the plan will add to each term: the largest hours of the approved requests that are paid or deferred.
const COUNTED = [PAID, DEFERRED_TO_NEXT_INSTALLMENT];
const extraHoursPerTerm = (requests, termCount) =>
  Array.from({ length: termCount }, (_, index) =>
    Math.max(
      0,
      ...requests
        .filter(
          (request) =>
            request.termIndex === index &&
            (request.status ?? EXTRA_HOURS_DECISION.APPROVED) === EXTRA_HOURS_DECISION.APPROVED &&
            COUNTED.includes(request.settlement),
        )
        .map((request) => request.hours),
    ),
  );

export async function seedExtraHours() {
  const advisorEmail = staffAccounts.find(({ role }) => role === ROLES.ADVISOR).email;
  const advisorUser = await User.findOne({ email: advisorEmail });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!advisor || !coordinator) {
    throw new Error(
      'Extra hours demo: run seeds 01-users and 02-advisors first (npm run seed runs them in order)',
    );
  }
  const latest = await Term.findOne().sort({ termStart: -1 }).lean();
  if (!latest) throw new Error('Extra hours demo: an academic term is needed (run the term seed first)');
  console.log(`  latest term (the season the plan uses): ${latest.season} ${latest.academicYear}`);

  const courses = await Course.find().lean();
  const courseIds = new Map(courses.map((course) => [course.code, course._id]));
  const course = courses.find(inCatalogue);
  if (!course) throw new Error('Extra hours demo: the catalogue has no CSEN core course');

  for (const spec of EXTRA_HOURS_STUDENTS) {
    const facts = studentFacts(spec, courses);
    const studentId = await ensureStudent(spec, facts, advisorUser);
    await ensureAssignment(studentId, advisor, coordinator);
    await ensureRecords(studentId, recordRows(spec, courses), courseIds);

    // The plan terms of this student and the academic term of each (walking forward from the latest term).
    const planTerms = remainingTerms(spec.currentSemester, latest.season);
    const academicTerms = academicTermsOf(planTerms, latest);

    await ExtraHoursRequest.deleteMany({ student: studentId });
    for (const request of spec.requests) {
      const term = await ensurePlanTermDoc(academicTerms[request.termIndex]);
      await createExtraHoursRequest({
        studentId,
        allowance: allowedCreditHours({ currentSemester: spec.currentSemester, gpa: facts.gpa }),
        term,
        course,
        advisorUser,
        coordinator,
        hoursAboveAllowance: request.hours,
        status: request.status,
        settlementStatus: request.settlement,
      });
    }

    const added = extraHoursPerTerm(spec.requests, planTerms.length);
    console.log(`  ${spec.studentId}  ${spec.fullName}  semester ${spec.currentSemester}`);
    console.log(`      ${spec.scenario}`);
    console.log(
      `      plan terms: ${planTerms.map((term, i) => `${termLabel(term)} (+${added[i]} h)`).join(', ')}`,
    );
  }
  console.log(`  Log in as ${advisorEmail} (password: SEED_PASSWORD) and open the graduation plan for these students.`);
}

// `npm run seed` (seeds/index.js) calls the default export: this seed is opt-in, so it only says how to run it.
export default async function seed() {
  console.log(
    '  skipped: the extra hours demo is opt-in. Run `node seeds/18-graduation-plan-extra-hours.seed.js` from the server folder.',
  );
}

// Removes ONLY what this seed made: the 67-3xxxx students with their accounts, records, advisor assignments,
// extra-hours requests and graduation plans, then the stand-in Term documents made for the plan terms.
export async function cleanup() {
  const students = await Student.find({ studentId: STUDENT_ID_PREFIX }).select('_id user').lean();
  const studentIds = students.map((student) => student._id);
  const userIds = students.map((student) => student.user);

  await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  await ExtraHoursRequest.deleteMany({ student: { $in: studentIds } });
  await AcademicRecord.deleteMany({ student: { $in: studentIds } });
  await AdvisorAssignment.deleteMany({ student: { $in: studentIds } });
  const removed = await Student.deleteMany({ _id: { $in: studentIds } });
  await User.deleteMany({ _id: { $in: userIds }, role: ROLES.ADVISING_STUDENT });
  const standIns = await removePlanTermDocs();

  console.log(
    `  extra hours demo removed: ${removed.deletedCount} students; ${standIns} stand-in Term documents`,
  );
}

// Run on its own: `node seeds/18-graduation-plan-extra-hours.seed.js [--cleanup]`. When seeds/index.js imports this
// file, nothing runs here.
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
    else await seedExtraHours();
  } finally {
    await disconnectDB();
  }
}
