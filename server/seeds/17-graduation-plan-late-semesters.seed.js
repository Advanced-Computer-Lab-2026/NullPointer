// Demo data for the graduation plan after semester 10 (REQ-103 to 106): a plan covers only the next 3 terms after the
// one the student is in now, and there is no last semester, so a student may plan semesters 11, 12, 13 and more.
// Log in as advisor1@guc.edu.eg (Hana Adel); the three students belong to her. Password: SEED_PASSWORD.
//
// | studentId | Name        | Now        | Next 3 terms (when the latest academic term has this season) |
// | --------- | ----------- | ---------- | ------------------------------------------------------------ |
// | 67-20001  | Sara Lotfy  | Winter 11  | Spring 12, Summer 12, Winter 13   (--season=Winter)          |
// | 67-20002  | Adel Fahmy  | Spring 10  | Summer 10, Winter 11, Spring 12   (--season=Spring)          |
// | 67-20003  | Nada Shawky | Summer 10  | Winter 11, Spring 12, Summer 12   (--season=Summer)          |
// | 67-20004  | Mostafa Kamal | Spring 10 | Summer 10, Winter 11, Spring 12, with an APPROVED exit exam (--season=Spring) |
// | 67-20005  | Hana Sobhy    | Spring 10 | the same terms, with a course and its prerequisite both left (--season=Spring)  |
// | 67-20006  | Ramy Atef     | Spring 10 | the same terms, with APPROVED extra hours on the first term (--season=Spring)  |
//
// The plan takes the season of "now" from the LATEST academic term, not from the student, so only one of the three
// students matches at a time. `--season` sets the latest term: Spring removes this seed's demo terms (the database
// ends with Spring 2026/2027), Summer adds Summer 2026/2027, Winter adds Summer 2026/2027 and Winter 2027/2028.
// Without `--season` (for example inside `npm run seed`) the academic terms are not touched.
//
// Every student passed the whole catalogue except three courses: one failed and two not taken yet, picked from the
// catalogue in the database (courses that no other course needs, the latest semesters first), so there is always
// something left to plan. The history is built by recordRows() of seed 14 (same rules: grades, prerequisites passed
// in an earlier term, seasons the course is offered in).
//
// Safe to run twice: accounts, students, records and the advisor assignment are updated to the values here.
//
//   node seeds/17-graduation-plan-late-semesters.seed.js --season=Spring   the Spring 10 student (67-20002)
//   node seeds/17-graduation-plan-late-semesters.seed.js --season=Summer   the Summer 10 student (67-20003)
//   node seeds/17-graduation-plan-late-semesters.seed.js --season=Winter   the semester 11 student (67-20001)
//   node seeds/17-graduation-plan-late-semesters.seed.js --cleanup         removes ONLY what this seed made
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import {
  CREDIT_HOUR_LIMITS,
  EXIT_EXAM_STATUS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  ROLES,
} from '../src/config/constants.js';
import { allowedCreditHours } from '../src/services/creditRules.service.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import Offering from '../src/models/Offering.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { staffAccounts } from './01-users.seed.js';
import { recordRows, studentFacts } from './14-graduation-plan-demo.seed.js';

const STUDENT_ID_PREFIX = /^67-2/;

// `currentSeason` is the season the history is built for (Winter when it is missing, like seed 14).
export const LATE_SEMESTER_STUDENTS = [
  {
    studentId: '67-20001',
    fullName: 'Sara Lotfy',
    email: 'sara.lotfy@student.guc.edu.eg',
    currentSemester: 11,
    grades: 'good',
    scenario: 'Winter of semester 11: the plan offers Spring 12, Summer 12 and Winter 13 (run with --season=Winter)',
  },
  {
    studentId: '67-20002',
    fullName: 'Adel Fahmy',
    email: 'adel.fahmy@student.guc.edu.eg',
    currentSemester: 10,
    currentSeason: 'Spring',
    grades: 'good',
    scenario: 'Spring of semester 10: the plan offers Summer 10, Winter 11 and Spring 12 (run with --season=Spring)',
  },
  {
    studentId: '67-20003',
    fullName: 'Nada Shawky',
    email: 'nada.shawky@student.guc.edu.eg',
    currentSemester: 10,
    currentSeason: 'Summer',
    grades: 'good',
    scenario: 'Summer of semester 10: the plan offers Winter 11, Spring 12 and Summer 12 (run with --season=Summer)',
  },
  // Three special cases, all in Spring of semester 10 (the season the database has without demo terms):
  // the plan offers Summer 10, Winter 11 and Spring 12 (run with --season=Spring, or after removing the demo terms).
  {
    studentId: '67-20004',
    fullName: 'Mostafa Kamal',
    email: 'mostafa.kamal@student.guc.edu.eg',
    currentSemester: 10,
    currentSeason: 'Spring',
    grades: 'good',
    kind: 'exitExam',
    scenario:
      'Spring of semester 10 with an APPROVED exit exam for the failed course: it may be marked "Covered by exit exam"',
  },
  {
    studentId: '67-20005',
    fullName: 'Hana Sobhy',
    email: 'hana.sobhy@student.guc.edu.eg',
    currentSemester: 10,
    currentSeason: 'Spring',
    grades: 'good',
    kind: 'prerequisite',
    scenario:
      'Spring of semester 10 with a course AND its prerequisite both left: the prerequisite must be in an earlier term',
  },
  {
    studentId: '67-20006',
    fullName: 'Ramy Atef',
    email: 'ramy.atef@student.guc.edu.eg',
    currentSemester: 10,
    currentSeason: 'Spring',
    grades: 'good',
    kind: 'extraHours',
    scenario:
      'Spring of semester 10 with APPROVED extra hours: the first term (Summer 10) holds 12 hours plus the extra hours',
  },
];

// The academic terms `--season` may add. Summer 2026/2027 follows the database's last term (Spring 2026/2027), and
// Winter 2027/2028 follows that Summer. An existing term is never changed.
const SUMMER_TERM = {
  academicYear: '2026/2027',
  season: 'Summer',
  termStart: new Date('2027-06-19T09:00:00+03:00'),
  termEnd: new Date('2027-08-28T17:00:00+03:00'),
  teachingStart: new Date('2027-06-22T09:00:00+03:00'),
  teachingEnd: new Date('2027-08-20T17:00:00+03:00'),
  advisingDeadline: new Date('2027-06-12T17:00:00+03:00'),
  swapDeadline: new Date('2027-07-05T17:00:00+03:00'),
};
const WINTER_TERM = {
  academicYear: '2027/2028',
  season: 'Winter',
  termStart: new Date('2027-09-26T09:00:00+03:00'),
  termEnd: new Date('2028-01-30T17:00:00+03:00'),
  teachingStart: new Date('2027-09-29T09:00:00+03:00'),
  teachingEnd: new Date('2028-01-20T17:00:00+03:00'),
  advisingDeadline: new Date('2027-09-20T17:00:00+03:00'),
  swapDeadline: new Date('2027-10-15T17:00:00+03:00'),
};
const DEMO_TERMS = [SUMMER_TERM, WINTER_TERM];
const TERMS_FOR_SEASON = { Spring: [], Summer: [SUMMER_TERM], Winter: [SUMMER_TERM, WINTER_TERM] };

// The courses a CS student's remaining list is made from: the same filter as getAcademicHistory.
const inCatalogue = (course) =>
  course.majors.includes('CSEN') && ['core', 'huma'].includes(course.type);
const semesterOf = (course) =>
  (course.recommendedSemesters.find((s) => s.major === 'CSEN') ?? course.recommendedSemesters[0])
    .semester;

// The three courses left to every student: one failed, two not taken. Only courses that no other catalogue course
// needs (otherwise that course could not be passed), latest semesters first. The failed one is given in Winter and
// Spring, so its attempt is never moved to an earlier term next to its prerequisites.
export function pickLeftCourses(courses) {
  const catalogue = courses.filter(inCatalogue);
  const needed = new Set(catalogue.flatMap((course) => course.prerequisites));
  const candidates = catalogue
    .filter((course) => !needed.has(course.code) && semesterOf(course) <= 9)
    .sort((a, b) => semesterOf(b) - semesterOf(a) || a.code.localeCompare(b.code));
  const failed = candidates.find(
    (course) =>
      course.offeringSeasons.includes('Winter') && course.offeringSeasons.includes('Spring'),
  );
  const notTaken = candidates.filter((course) => course !== failed).slice(0, 2);
  if (!failed || notTaken.length < 2) {
    throw new Error('Late semesters demo: the catalogue has too few courses to leave three to plan');
  }
  return {
    [failed.code]: 'failed',
    [notTaken[0].code]: 'remaining',
    [notTaken[1].code]: 'remaining',
  };
}

// The prerequisite case: a course C that no other course needs, and one prerequisite P of it that only C needs. Both
// are left (not taken), so the advisor must put P in a term before C. Latest semesters first.
export function pickPrerequisitePair(courses) {
  const catalogue = courses.filter(inCatalogue);
  const codes = new Set(catalogue.map((course) => course.code));
  const neededBy = new Map();
  for (const course of catalogue) {
    for (const code of course.prerequisites) {
      neededBy.set(code, [...(neededBy.get(code) ?? []), course.code]);
    }
  }
  const ordered = [...catalogue].sort(
    (a, b) => semesterOf(b) - semesterOf(a) || a.code.localeCompare(b.code),
  );
  for (const course of ordered) {
    if (neededBy.has(course.code)) continue;
    const prerequisite = course.prerequisites.find(
      (code) => codes.has(code) && neededBy.get(code).length === 1,
    );
    if (prerequisite) return { course: course.code, prerequisite };
  }
  throw new Error('Late semesters demo: no course in the catalogue has a prerequisite only it needs');
}

// The approved exit exam request of one student: asked by the advisor, approved by the Coordinator (like REQ-108/109).
async function ensureExitExam(studentId, advisorUser, coordinator, courseCode) {
  const asked = new Date('2026-10-12T10:00:00+03:00');
  const decided = new Date('2026-10-14T12:00:00+03:00');
  const reason = 'Failed the course once; the exit exam is the last step to graduate.';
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
          { status: EXIT_EXAM_STATUS.APPROVED, by: coordinator._id, at: decided, note: responseNote },
        ],
      },
    },
    { upsert: true },
  );
}

// The approved extra-hours request of one student (REQ-083 to 087) for one catalogue course, in the latest term, with
// no settlement yet. The plan adds its hours to the first term (graduating within a year, so it counts).
async function ensureExtraHours(studentId, student, advisorUser, coordinator, course) {
  const term = await Term.findOne().sort({ termStart: -1 }).lean();
  if (!term) throw new Error('Late semesters demo: an academic term is needed for the extra-hours request');
  const hours = course.creditHours;
  const rate = EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
  const asked = new Date('2026-10-12T10:00:00+03:00');
  const decided = new Date('2026-10-14T12:00:00+03:00');
  const responseNote = 'Approved: the student graduates within a year.';
  await ExtraHoursRequest.deleteMany({ student: studentId, term: { $ne: term._id } });
  await ExtraHoursRequest.updateOne(
    { student: studentId, term: term._id, status: EXTRA_HOURS_DECISION.APPROVED },
    {
      $set: {
        requestedBy: advisorUser._id,
        courses: [
          { course: course._id, courseCode: course.code, hours, isRepeat: false, rate, subtotal: hours * rate },
        ],
        totalHours: hours,
        totalCost: hours * rate,
        eligibility: {
          notOnProbation: true,
          graduatingWithinYear: true,
          allowance: allowedCreditHours(student),
          scheduledHours: 0,
          otherExtraHours: 0,
          projectedHours: hours,
          maximumHours: CREDIT_HOUR_LIMITS.maximumHours,
          hoursAboveAllowance: hours,
          hoursAboveAllowanceLimit: null,
          passed: true,
        },
        decidedBy: coordinator._id,
        decidedAt: decided,
        responseNote,
        history: [
          { status: EXTRA_HOURS_DECISION.PENDING, by: advisorUser._id, at: asked, note: 'Extra hours' },
          { status: EXTRA_HOURS_DECISION.APPROVED, by: coordinator._id, at: decided, note: responseNote },
        ],
      },
    },
    { upsert: true },
  );
  return hours;
}

// Sets the latest academic term to the season asked for: adds the demo terms it needs, removes the others (unless an
// offering uses one). Returns a short description of what changed.
async function applySeason(season) {
  const wanted = TERMS_FOR_SEASON[season];
  const changes = [];
  for (const term of DEMO_TERMS) {
    const { academicYear, season: termSeason } = term;
    const existing = await Term.findOne({ academicYear, season: termSeason }).lean();
    if (wanted.includes(term) && !existing) {
      await Term.create(term);
      changes.push(`added ${termSeason} ${academicYear}`);
    } else if (!wanted.includes(term) && existing && !(await Offering.exists({ term: existing._id }))) {
      await Term.deleteOne({ _id: existing._id });
      changes.push(`removed ${termSeason} ${academicYear}`);
    }
  }
  return changes;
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
// longer in the list.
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
      { upsert: true },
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

// `season` (Winter, Spring or Summer) sets the latest academic term; without it the terms are left alone.
export default async function seed({ season = null } = {}) {
  const advisorEmail = staffAccounts.find(({ role }) => role === ROLES.ADVISOR).email;
  const advisorUser = await User.findOne({ email: advisorEmail });
  const advisor = advisorUser && (await Advisor.findOne({ user: advisorUser._id }));
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!advisor || !coordinator) {
    throw new Error(
      'Late semesters demo: run seeds 01-users and 02-advisors first (npm run seed runs them in order)',
    );
  }

  if (season) {
    const changes = await applySeason(season);
    console.log(`  academic terms: ${changes.length ? changes.join(', ') : 'already set'}`);
  }
  const latestTerm = await Term.findOne().sort({ termStart: -1 }).lean();
  console.log(
    `  latest term (the season the plan uses): ${latestTerm ? `${latestTerm.season} ${latestTerm.academicYear}` : 'none'}`,
  );

  const courses = await Course.find().lean();
  const courseIds = new Map(courses.map((course) => [course.code, course._id]));
  const overrides = pickLeftCourses(courses);
  const [failedCode, firstNotTaken] = Object.keys(overrides);
  const pair = pickPrerequisitePair(courses);
  console.log(`  left to plan: ${Object.keys(overrides).join(', ')} (${failedCode} failed)`);
  console.log(`  prerequisite case (67-20005): ${pair.course} needs ${pair.prerequisite}, both left`);

  for (const base of LATE_SEMESTER_STUDENTS) {
    const spec = {
      ...base,
      overrides:
        base.kind === 'prerequisite'
          ? { [pair.course]: 'remaining', [pair.prerequisite]: 'remaining' }
          : overrides,
    };
    const facts = studentFacts(spec, courses);
    const studentId = await ensureStudent(spec, facts, advisorUser);
    await ensureAssignment(studentId, advisor, coordinator);
    await ensureRecords(studentId, recordRows(spec, courses), courseIds);
    if (base.kind === 'exitExam') {
      await ensureExitExam(studentId, advisorUser, coordinator, failedCode);
      console.log(`  exit exam (67-20004): approved for ${failedCode}`);
    }
    if (base.kind === 'extraHours') {
      const course = courses.find((c) => c.code === firstNotTaken);
      const student = { currentSemester: spec.currentSemester, gpa: facts.gpa };
      const hours = await ensureExtraHours(studentId, student, advisorUser, coordinator, course);
      console.log(`  extra hours (67-20006): ${hours} approved hours for ${course.code}`);
    }
  }

  console.log(`  Log in as ${advisorEmail} (password: SEED_PASSWORD) and open the graduation plan for:`);
  for (const spec of LATE_SEMESTER_STUDENTS) {
    console.log(`    ${spec.studentId}  ${spec.fullName}  ${spec.scenario}`);
  }
}

// Removes ONLY what this seed made: the 67-2xxxx students with their accounts, records, advisor assignments and
// graduation plans, then the demo terms (unless an offering uses one).
export async function cleanup() {
  const students = await Student.find({ studentId: STUDENT_ID_PREFIX }).select('_id user').lean();
  const studentIds = students.map((student) => student._id);
  const userIds = students.map((student) => student.user);

  await GraduationPlan.deleteMany({ student: { $in: studentIds } });
  await ExitExamRequest.deleteMany({ student: { $in: studentIds } });
  await ExtraHoursRequest.deleteMany({ student: { $in: studentIds } });
  await AcademicRecord.deleteMany({ student: { $in: studentIds } });
  await AdvisorAssignment.deleteMany({ student: { $in: studentIds } });
  const removed = await Student.deleteMany({ _id: { $in: studentIds } });
  await User.deleteMany({ _id: { $in: userIds }, role: ROLES.ADVISING_STUDENT });
  const terms = await applySeason('Spring');

  console.log(
    `  late semesters demo removed: ${removed.deletedCount} students${terms.length ? `; ${terms.join(', ')}` : ''}`,
  );
}

// Run on its own: `node seeds/17-graduation-plan-late-semesters.seed.js [--season=Winter|Spring|Summer] [--cleanup]`.
// When seeds/index.js imports this file, nothing runs here.
const isMain =
  process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isMain) {
  if (env.nodeEnv === 'production') {
    console.error('Refusing to seed in production.');
    process.exit(1);
  }
  const seasonArg = process.argv.find((arg) => arg.startsWith('--season='))?.split('=')[1];
  const season = seasonArg
    ? seasonArg.charAt(0).toUpperCase() + seasonArg.slice(1).toLowerCase()
    : null;
  if (season && !TERMS_FOR_SEASON[season]) {
    console.error('Use --season=Winter, --season=Spring or --season=Summer');
    process.exit(1);
  }
  await connectDB();
  try {
    if (process.argv.includes('--cleanup')) await cleanup();
    else await seed({ season });
  } finally {
    await disconnectDB();
  }
}
