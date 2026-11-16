// Demo data for REQ-110 (view submitted graduation plans): four students of its own, so no other demo is touched.
// Opt-in: `npm run seed` skips it. Password: SEED_PASSWORD.
//
// | studentId | Name        | Advisor                  | Plan                                      | Submitted    | Who sees it in Graduation plan reviews |
// | --------- | ----------- | ------------------------ | ----------------------------------------- | ------------ | -------------------------------------- |
// | 67-50001  | Laila Sami  | advisor1 (Hana Adel)     | submitted                                 | 3 days ago   | advisor1 and the coordinator           |
// | 67-50002  | Hossam Ezz  | advisor1 (Hana Adel)     | accepted by the coordinator, with a note  | 20 days ago  | advisor1 and the coordinator           |
// | 67-50003  | Nour Fathy  | advisor1 (Hana Adel)     | private draft                             | -            | nobody (only advisor1's plan page)     |
// | 67-50004  | Tarek Badr  | advisor2 (Omar Fathy)    | submitted                                 | 60 days ago  | advisor2 and the coordinator, not advisor1 |
//
// REQ-111 / 112 (Coordinator): the different submission dates let the date range show 1, 2 or 3 plans; the Advisor
// filter separates advisor1 from advisor2; the search finds "67-50004", "Omar" or "advisor2@guc".
//
// The students are in Winter semester 9, so their next 3 terms are Spring 10, Summer 10 and Winter 11. Each plan places
// catalogue courses without prerequisites, offered in the season of their term and within the term's hour limit, and is
// checked with checkPlanTerms (the same rules as REQ-103 and REQ-107) before it is saved.
//
// Safe to run twice: the accounts and students are updated, and the plans of these students are made again.
//
//   node seeds/20-graduationReview-demo.seed.js             runs ONLY this one (from the server folder)
//   node seeds/20-graduationReview-demo.seed.js --cleanup   removes ONLY what this seed made
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../src/config/constants.js';
import { SUMMER_MAX_HOURS } from '../src/services/graduationPlan.service.js';
import { checkPlanTerms, remainingTerms } from '../src/services/graduationPlanRules.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { staffAccounts } from './01-users.seed.js';
import { ensureAssignment, ensureStudent } from './17-graduation-plan-late-semesters.seed.js';

const { DRAFT, SUBMITTED, ACCEPTED } = GRADUATION_PLAN_STATUS;
const STUDENT_ID_PREFIX = /^67-5/;
const CURRENT_SEMESTER = 9;
const CURRENT_SEASON = 'Winter';
const TERM_LIMIT = 21; // hours of a Winter or Spring term in this demo; a Summer uses SUMMER_MAX_HOURS
const COURSES_PER_TERM = 2;

const ADVISOR1 = 'advisor1@guc.edu.eg';
const ADVISOR2 = 'advisor2@guc.edu.eg';

// submittedDaysAgo: when the plan was submitted, so the REQ-111 date range can tell the plans apart.
export const REVIEW_STUDENTS = [
  {
    studentId: '67-50001',
    fullName: 'Laila Sami',
    email: 'laila.sami@student.guc.edu.eg',
    advisor: ADVISOR1,
    status: SUBMITTED,
    submittedDaysAgo: 3,
  },
  {
    studentId: '67-50002',
    fullName: 'Hossam Ezz',
    email: 'hossam.ezz@student.guc.edu.eg',
    advisor: ADVISOR1,
    status: ACCEPTED,
    submittedDaysAgo: 20,
    responseNote: 'The plan completes every remaining course within one year.',
  },
  { studentId: '67-50003', fullName: 'Nour Fathy', email: 'nour.fathy@student.guc.edu.eg', advisor: ADVISOR1, status: DRAFT },
  {
    studentId: '67-50004',
    fullName: 'Tarek Badr',
    email: 'tarek.badr@student.guc.edu.eg',
    advisor: ADVISOR2,
    status: SUBMITTED,
    submittedDaysAgo: 60,
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;

// The plan terms: catalogue courses with no prerequisites, offered in each term's season, COURSES_PER_TERM per term and
// within its limit. Checked with the REQ-103/107 rules, so the demo never shows a plan the app would refuse.
export function buildPlanTerms(catalogue) {
  const planned = remainingTerms(CURRENT_SEMESTER, CURRENT_SEASON).map((term) => ({
    ...term,
    limit: term.season === 'Summer' ? SUMMER_MAX_HOURS : TERM_LIMIT,
  }));
  const free = catalogue
    .filter((course) => (course.prerequisites ?? []).length === 0)
    .sort((a, b) => a.code.localeCompare(b.code));
  const used = new Set();
  const placed = planned.map((term) => {
    const courses = [];
    let hours = 0;
    for (const course of free) {
      if (courses.length === COURSES_PER_TERM) break;
      if (used.has(course.code) || !(course.offeringSeasons ?? []).includes(term.season)) continue;
      if (hours + course.creditHours > term.limit) continue;
      used.add(course.code);
      courses.push(course);
      hours += course.creditHours;
    }
    return { season: term.season, semester: term.semester, courses };
  });
  if (placed.some((term) => term.courses.length === 0)) {
    throw new Error('Not enough catalogue courses to build a demo plan: run `npm run seed` first (03-courses).');
  }

  const remainingCourses = placed.flatMap((term) => term.courses);
  const requestedTerms = placed.map((term) => ({
    season: term.season,
    semester: term.semester,
    courseCodes: term.courses.map((course) => course.code),
  }));
  checkPlanTerms({ requestedTerms, remainingCourses, plannedTerms: planned, requireComplete: true });

  return placed.map((term, index) => ({
    order: index + 1,
    season: term.season,
    semester: term.semester,
    courseCodes: term.courses.map((course) => course.code),
    creditHours: term.courses.reduce((sum, course) => sum + course.creditHours, 0),
  }));
}

// The plan document for one demo student: the history follows the real flow (submitted, then the decision).
export function planFor(spec, studentId, advisorUser, coordinator, terms, now = Date.now()) {
  const plan = { student: studentId, advisor: advisorUser._id, status: spec.status, terms, history: [] };
  if (spec.status === DRAFT) return plan;

  const submittedAt = new Date(now - spec.submittedDaysAgo * DAY_MS);
  plan.submittedAt = submittedAt;
  plan.history.push({ status: SUBMITTED, by: advisorUser._id, at: submittedAt, note: '' });
  if (spec.status === ACCEPTED) {
    const decidedAt = new Date(submittedAt.getTime() + 2 * DAY_MS); // decided two days after it was submitted
    Object.assign(plan, { decidedBy: coordinator._id, decidedAt, responseNote: spec.responseNote });
    plan.history.push({ status: ACCEPTED, by: coordinator._id, at: decidedAt, note: spec.responseNote });
  }
  return plan;
}

// `npm run seed` (seeds/index.js) calls the default export: this seed is opt-in, so it only says how to run it.
export default async function seed() {
  console.log(
    '  skipped: the graduation plan reviews demo is opt-in. Run `node seeds/20-graduationReview-demo.seed.js` from the server folder.',
  );
}

export async function seedReviews() {
  const coordinatorEmail = staffAccounts.find(({ role }) => role === ROLES.COORDINATOR).email;
  const coordinator = await User.findOne({ email: coordinatorEmail });
  const advisors = new Map();
  for (const email of [ADVISOR1, ADVISOR2]) advisors.set(email, await User.findOne({ email }));
  if (!coordinator || [...advisors.values()].some((user) => !user)) {
    throw new Error('The coordinator and advisor accounts are missing: run `npm run seed` first.');
  }

  const catalogue = await Course.find({}, 'code creditHours offeringSeasons prerequisites').lean();
  const terms = buildPlanTerms(catalogue);

  for (const spec of REVIEW_STUDENTS) {
    const advisorUser = advisors.get(spec.advisor);
    const studentId = await ensureStudent(
      { ...spec, currentSemester: CURRENT_SEMESTER },
      { gpa: 2.8, academicStanding: 'Good Academic Standing' },
      advisorUser,
    );
    await ensureAssignment(studentId, advisorUser, coordinator);
    await GraduationPlan.deleteMany({ student: studentId });
    await GraduationPlan.create(planFor(spec, studentId, advisorUser, coordinator, terms));
  }

  console.log('  graduation plan reviews demo (REQ-110):');
  for (const spec of REVIEW_STUDENTS) {
    console.log(`    ${spec.studentId}  ${spec.fullName.padEnd(11)}  ${spec.advisor.padEnd(20)}  ${spec.status}`);
  }
  console.log('  Log in as coordinator@guc.edu.eg, advisor1@guc.edu.eg or advisor2@guc.edu.eg and open Graduation plan reviews.');
}

// Removes ONLY what this seed made: the 67-5xxxx students with their accounts, advisor assignments and plans.
export async function cleanup() {
  const students = await Student.find({ studentId: STUDENT_ID_PREFIX }).select('_id user').lean();
  const studentIds = students.map((student) => student._id);
  const userIds = students.map((student) => student.user);

  await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  await AdvisorAssignment.deleteMany({ student: { $in: studentIds } });
  const removed = await Student.deleteMany({ _id: { $in: studentIds } });
  await User.deleteMany({ _id: { $in: userIds }, role: ROLES.ADVISING_STUDENT });
  console.log(`  graduation plan reviews demo removed: ${removed.deletedCount} students`);
}

// Run on its own: `node seeds/20-graduationReview-demo.seed.js [--cleanup]`. When seeds/index.js imports this file,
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
    else await seedReviews();
  } finally {
    await disconnectDB();
  }
}
