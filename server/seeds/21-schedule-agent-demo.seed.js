// Demo data for trying the schedule agent (extra feature) on the Spring 2026/2027 draft editor. Log in as
// advisor1@guc.edu.eg (Hana Adel); every student below belongs to her. Password: SEED_PASSWORD.
//
// Opt-in: it changes records, one GPA and one slot's seats of the demo students, so `npm run seed` only says how to run
// it. Run `node seeds/21-schedule-agent-demo.seed.js` from the server folder (safe to run twice), and
// `node seeds/21-schedule-agent-demo.seed.js --cleanup` to undo it. Needs the other seeds first (04, 05, 14, 18).
// It goes through the app's own functions where one exists (preferences, removal request and decision); the extra-hours
// request is built like seeds/11-extraHours-demo.seed.js builds one.
//
// | Student (ID)                | What the agent meets                                                                      |
// |-----------------------------|-------------------------------------------------------------------------------------------|
// | Omar Khairy (64-14003)      | 2 mandatory courses that fit, eligible courses to add, ranked preferences and a note       |
// | Mostafa Nabil (64-14005)    | 1 mandatory course, an APPROVED extra-hours request whose payment choice is still pending |
// | Nada Hesham (64-14006)      | 2 failed courses, but the removal of one was APPROVED: only the other is mandatory         |
// | Hazem Mansour (68-10001)    | mandatory hours (28) above the allowance (24): extra hours are possible (REQ-083)          |
// | Sherif Galal (68-10005)     | mandatory hours (22) above the allowance on PROBATION (18): no extra hours, a removal      |
// | Hana Sobhy (67-20005)       | a mandatory course whose only slot is FULL: no legal schedule (capacity)                   |
// Already in the demo data: Karim Fathy (64-14007) and Salma Tarek (64-14004) have mandatory courses whose offering
// has too few slots for their hours (no legal schedule: offering), Tarek Wael (64-10006) has a ready schedule.
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import {
  ADVISING_SCHEDULE_STATUS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  MANDATORY_REMOVAL_REASONS,
  SETTLEMENT_STATUS,
} from '../src/config/constants.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Course from '../src/models/Course.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import Offering from '../src/models/Offering.js';
import Preference from '../src/models/Preference.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';
import { saveMyPreferences } from '../src/services/preference.service.js';
import { createRemovalRequest } from '../src/services/mandatoryRemoval.service.js';
import { decideRemovalRequest } from '../src/services/mandatoryRemovalReview.service.js';
import { checkEligibility, hoursPicture } from '../src/services/extraHours.service.js';

const TERM = { academicYear: '2026/2027', season: 'Spring' };
const FAILED_IN = { academicYear: '2025/2026', season: 'Winter', sitting: 'regular' }; // the attempt that was failed
const FULL_SLOT_COURSE = 'CSEN 1004'; // single lecture slot, capacity 100 (seed 18)
const ORIGINAL_GPA = 2.5;
// 6-hour demo courses (seed 14) have 1 lecture slot but need 2: they get a second lecture so Hazem's and Sherif's cases
// are about hours, not about missing slots. The added slots are recognised by their room in the cleanup.
const EXTRA_LECTURES = [
  { code: 'CSEN 931', room: 'H-AGENT-1', day: 'Wednesday', startTime: '13:00', endTime: '15:00' },
  { code: 'CSEN 934', room: 'H-AGENT-2', day: 'Thursday', startTime: '13:00', endTime: '15:00' },
];

// failed: courses the student failed (mandatory); unattended: registered but not attended (mandatory too)
const CASES = [
  { id: '64-14003', failed: ['CSEN 961'], unattended: ['HUMA 1001'] },
  { id: '64-14005', failed: ['CSEN 961'] },
  { id: '64-14006', failed: ['CSEN 962', 'CSEN 963'] },
  { id: '68-10001', failed: ['CSEN 961', 'CSEN 962', 'CSEN 963', 'HUMA 1001', 'CSEN 931', 'CSEN 934'] },
  { id: '68-10005', failed: ['CSEN 961', 'CSEN 962', 'CSEN 963', 'HUMA 1001', 'CSEN 931'], gpa: 3.8 },
  { id: '67-20005', failed: [FULL_SLOT_COURSE] },
];
const ALL_FAILED = [...new Set(CASES.flatMap((c) => [...(c.failed ?? []), ...(c.unattended ?? [])]))];

const courseByCode = (code) => Course.findOne({ code }).collation(CODE_COLLATION).lean();

// One failed or unattended attempt (safe to run twice: the same attempt is kept).
async function ensureRecord(student, code, status) {
  const course = await courseByCode(code);
  if (!course) {
    console.log(`  skipped ${code}: it is not in the catalogue`);
    return false;
  }
  const filter = { student: student._id, courseCode: course.code, ...FAILED_IN };
  if (await AcademicRecord.exists(filter)) return false;
  await AcademicRecord.create({
    ...filter,
    course: course._id,
    courseName: course.name,
    creditHours: course.creditHours,
    status,
    ...(status === 'failed' ? { grade: 'F', gradePoint: 5 } : {}),
  });
  return true;
}

// The student as the services expect a signed-in user.
const asUser = (user) => ({ _id: user._id, role: user.role });

async function seedDemo() {
  const term = await Term.findOne(TERM).lean();
  const advisorUser = await User.findOne({ email: 'advisor1@guc.edu.eg' }).lean();
  const coordinator = await User.findOne({ email: 'coordinator@guc.edu.eg' }).lean();
  if (!term || !advisorUser || !coordinator) {
    console.log('  skipped: the Spring 2026/2027 term, advisor1 and the coordinator are needed first (04, 01, 02 seeds)');
    return;
  }
  const termId = String(term._id);
  const students = new Map();
  for (const c of CASES) {
    const student = await Student.findOne({ studentId: c.id }).populate('user').lean();
    if (!student) {
      console.log(`  skipped ${c.id}: student not found (run the earlier seeds first)`);
      continue;
    }
    students.set(c.id, student);
    let records = 0;
    for (const code of c.failed ?? []) records += (await ensureRecord(student, code, 'failed')) ? 1 : 0;
    for (const code of c.unattended ?? []) records += (await ensureRecord(student, code, 'unattended')) ? 1 : 0;
    if (c.gpa && student.gpa !== c.gpa) await Student.updateOne({ _id: student._id }, { $set: { gpa: c.gpa } });
    console.log(`  ${c.id}: ${records} failed or unattended record(s) added${c.gpa ? `, GPA ${c.gpa} (probation)` : ''}`);
  }

  // 1. Omar: ranked preferences and a note, through the student's own function (REQ-057)
  const omar = students.get('64-14003');
  if (omar && !(await Preference.exists({ student: omar._id, term: term._id }))) {
    await saveMyPreferences(asUser(omar.user), {
      termId,
      items: [
        { type: 'desiredDayOff', day: 'Thursday' },
        { type: 'avoidedTimeRange', day: 'Saturday', startTime: '08:00', endTime: '11:00' },
        { type: 'preferredGroup', groupNumber: 1, courseCode: 'CSEN 963', slotType: 'lecture' },
      ],
      note: 'I work on Tuesday afternoons, so I cannot attend classes after 13:00 on Tuesdays.',
    });
    console.log('  64-14003: 3 ranked preferences and a note submitted');
  }

  // 2. Mostafa: an approved extra-hours request for CSEN 963 whose payment choice is still pending (REQ-083 to 090)
  const mostafa = students.get('64-14005');
  const courseForExtra = await courseByCode('CSEN 963');
  if (mostafa && courseForExtra && !(await ExtraHoursRequest.exists({ student: mostafa._id, term: term._id, 'courses.course': courseForExtra._id }))) {
    const hours = courseForExtra.creditHours;
    const rate = EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
    const picture = await hoursPicture(mostafa, term);
    const { eligibility } = checkEligibility(mostafa, picture, hours, { onRequest: false });
    const asked = new Date(Date.now() - 6 * 24 * 3600 * 1000);
    const decided = new Date(Date.now() - 4 * 24 * 3600 * 1000);
    await ExtraHoursRequest.create({
      student: mostafa._id,
      term: term._id,
      requestedBy: advisorUser._id,
      courses: [{ course: courseForExtra._id, courseCode: courseForExtra.code, hours, isRepeat: false, rate, subtotal: hours * rate }],
      totalHours: hours,
      totalCost: hours * rate,
      eligibility,
      status: EXTRA_HOURS_DECISION.APPROVED,
      decidedBy: coordinator._id,
      decidedAt: decided,
      responseNote: 'Approved: the student graduates soon and needs this course.',
      settlement: { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE },
      history: [
        { status: EXTRA_HOURS_DECISION.PENDING, by: advisorUser._id, at: asked },
        { status: EXTRA_HOURS_DECISION.APPROVED, by: coordinator._id, at: decided, note: 'Approved: the student graduates soon and needs this course.' },
        { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, at: decided },
      ],
      createdAt: asked,
    });
    console.log('  64-14005: approved extra-hours request for CSEN 963, payment choice pending');
  }

  // 3. Nada: a removal request for CSEN 963, requested by the advisor and approved by the Coordinator (REQ-064, 069)
  const nada = students.get('64-14006');
  if (nada && !(await MandatoryRemovalRequest.exists({ student: nada._id, term: term._id, courseCode: 'CSEN 963' }))) {
    await createRemovalRequest(asUser(advisorUser), {
      studentId: '64-14006',
      termId,
      courseCode: 'CSEN 963',
      reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
      note: 'First makeup applies: the course was marked mandatory by mistake.',
    });
    const request = await MandatoryRemovalRequest.findOne({ student: nada._id, term: term._id, courseCode: 'CSEN 963' }).lean();
    await decideRemovalRequest(asUser(coordinator), String(request._id), { decision: 'approved', note: 'Approved.' });
    console.log('  64-14006: removal of CSEN 963 requested and approved');
  }

  // 4. a second lecture for the 6-hour courses of the two over-the-limit cases
  for (const extra of EXTRA_LECTURES) {
    const course = await courseByCode(extra.code);
    const offering = course && (await Offering.findOne({ course: course._id, term: term._id }));
    if (!offering || offering.slots.some((s) => s.room === extra.room)) continue;
    offering.slots.push({
      type: 'lecture',
      groupNumber: 1,
      day: extra.day,
      startTime: extra.startTime,
      endTime: extra.endTime,
      room: extra.room,
      maxCapacity: 60,
      assignedCount: 0,
    });
    await offering.save();
    console.log(`  ${extra.code}: a second lecture slot added (${extra.day} ${extra.startTime})`);
  }

  // 5. Hana: the only slot of the mandatory course is full
  const fullCourse = await courseByCode(FULL_SLOT_COURSE);
  const fullOffering = fullCourse && (await Offering.findOne({ course: fullCourse._id, term: term._id }));
  if (fullOffering) {
    const lecture = fullOffering.slots.find((s) => s.type === 'lecture');
    if (lecture && lecture.assignedCount < lecture.maxCapacity) {
      lecture.assignedCount = lecture.maxCapacity;
      await fullOffering.save();
      console.log(`  ${FULL_SLOT_COURSE}: its lecture slot is now full (${lecture.maxCapacity} of ${lecture.maxCapacity} seats)`);
    }
  }
  console.log('Schedule agent demo ready. Log in as advisor1@guc.edu.eg and open each student\'s draft.');
}

// Undoes the seed: records, the extra-hours request, the removal, the preferences, the GPA and the full slot.
async function cleanup() {
  const term = await Term.findOne(TERM).lean();
  for (const c of CASES) {
    const student = await Student.findOne({ studentId: c.id }).lean();
    if (!student) continue;
    const codes = [...(c.failed ?? []), ...(c.unattended ?? [])];
    await AcademicRecord.deleteMany({ student: student._id, courseCode: { $in: codes }, ...FAILED_IN });
    if (c.gpa) await Student.updateOne({ _id: student._id }, { $set: { gpa: ORIGINAL_GPA } });
    if (term && c.id === '64-14003') await Preference.deleteOne({ student: student._id, term: term._id });
    if (term && c.id === '64-14005') await ExtraHoursRequest.deleteMany({ student: student._id, term: term._id, status: EXTRA_HOURS_DECISION.APPROVED, 'courses.courseCode': 'CSEN 963' });
    if (term && c.id === '64-14006') await MandatoryRemovalRequest.deleteMany({ student: student._id, term: term._id, courseCode: 'CSEN 963' });
  }
  for (const extra of EXTRA_LECTURES) {
    const course = await courseByCode(extra.code);
    if (course && term) {
      await Offering.updateOne({ course: course._id, term: term._id }, { $pull: { slots: { room: extra.room } } });
    }
  }
  const fullCourse = await courseByCode(FULL_SLOT_COURSE);
  const fullOffering = fullCourse && term && (await Offering.findOne({ course: fullCourse._id, term: term._id }));
  if (fullOffering) {
    const lecture = fullOffering.slots.find((s) => s.type === 'lecture');
    if (lecture) {
      // the seats the drafts really hold
      const held = await AdvisingSchedule.countDocuments({
        term: term._id,
        seatsHeld: true,
        status: { $in: [ADVISING_SCHEDULE_STATUS.DRAFT, ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW, ADVISING_SCHEDULE_STATUS.PROCESSED] },
        'entries.slotId': lecture._id,
      });
      lecture.assignedCount = held;
      await fullOffering.save();
    }
  }
  console.log('Schedule agent demo removed.');
}

// `npm run seed` (seeds/index.js) calls the default export: this seed is opt-in, so it only says how to run it.
export default async function seed() {
  console.log(
    '  skipped: the schedule agent demo is opt-in. Run `node seeds/21-schedule-agent-demo.seed.js` from the server folder.',
  );
}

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
    else await seedDemo();
  } finally {
    await disconnectDB();
  }
}
