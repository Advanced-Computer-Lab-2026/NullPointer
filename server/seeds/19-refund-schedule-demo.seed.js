import { ADVISING_SCHEDULE_STATUS, SLOT_DAYS } from '../src/config/constants.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';

// REQ-102 test data: advising schedules for the settled extra-hours demos (seeds 11 and 15), so a refund or a cancelled
// deferred charge can be seen removing the request's courses from an unprocessed schedule and leaving a processed one
// alone. Owner: Omar Ahmed. Safe to run twice: an offering or a schedule that already exists is left as it is.
//
// | Student      | Request (seed 11)         | Schedule (Winter 2026/2027) | After the reversal                     |
// |--------------|---------------------------|-----------------------------|----------------------------------------|
// | Ziad Emad    | HUMA 101, paid (wallet)   | draft: HUMA 101, HUMA 201   | Refund: HUMA 101 removed, HUMA 201 kept |
// | Kareem Tamer | HUMA 201, deferred        | draft: HUMA 201, HUMA 101   | Cancel: HUMA 201 removed, HUMA 101 kept |
// | Tarek Wael   | HUMA 201, approved        | processed: HUMA 201, HUMA 101 | Left as it is (already processed)     |
// | Mariam Khaled| HUMA 201, once settled    | draft: HUMA 201, HUMA 101   | HUMA 201 removed, HUMA 101 kept         |
// Tarek's and Mariam's requests must be paid or deferred first (on the settlement page) before they can be reversed.
// Reverse a request only AFTER this seed ran: a request reversed earlier finds no schedule to clean, so its courses
// stay in the schedule this seed creates.

const TERM = { academicYear: '2026/2027', season: 'Winter' }; // 04-terms.seed.js
const COURSES = ['HUMA 101', 'HUMA 201'];
const ELIGIBLE_GROUPS = [
  { major: 'CS', semester: 5 },
  { major: 'DMET', semester: 5 },
  { major: 'DMET', semester: 6 },
  { major: 'DMET', semester: 7 },
];

export const demos = [
  {
    email: 'ziad.emad@student.guc.edu.eg',
    status: ADVISING_SCHEDULE_STATUS.DRAFT,
    codes: ['HUMA 101', 'HUMA 201'],
  },
  {
    email: 'kareem.tamer@student.guc.edu.eg',
    status: ADVISING_SCHEDULE_STATUS.DRAFT,
    codes: ['HUMA 201', 'HUMA 101'],
  },
  {
    email: 'tarek.wael@student.guc.edu.eg',
    status: ADVISING_SCHEDULE_STATUS.PROCESSED,
    codes: ['HUMA 201', 'HUMA 101'],
  },
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    status: ADVISING_SCHEDULE_STATUS.DRAFT,
    codes: ['HUMA 201', 'HUMA 101'],
  },
];

// One lecture slot per course, at different times so the courses never clash (invented day, time and room).
const lectureSlot = (index) => ({
  type: 'lecture',
  groupNumber: 1,
  day: SLOT_DAYS[1],
  startTime: index === 0 ? '08:30' : '10:45',
  endTime: index === 0 ? '10:15' : '12:30',
  room: `H${60 + index}`,
  maxCapacity: 100,
});

// The term's offering of the course: the existing one, or a new published one with a lecture slot.
async function ensureOffering(term, course, index) {
  const existing = await Offering.findOne({ course: course._id, term: term._id }).lean();
  if (existing) return existing;
  const created = await Offering.create({
    course: course._id,
    term: term._id,
    instructors: ['Demo Instructor'],
    eligibleGroups: ELIGIBLE_GROUPS,
    isPublished: true,
    slots: [lectureSlot(index)],
  });
  return created.toObject();
}

export default async function seed() {
  const term = await Term.findOne(TERM).lean();
  const staff = await User.findOne({ email: 'coordinator@guc.edu.eg' }, '_id').lean();
  if (!term || !staff) {
    console.log('  skipped: run 04-terms.seed.js and 01-users.seed.js first');
    return;
  }

  const offerings = new Map();
  for (const [index, code] of COURSES.entries()) {
    const course = await Course.findOne({ code }).collation(CODE_COLLATION).lean();
    if (!course) {
      console.log(`  skipped: course ${code} is missing (run 03-courses.seed.js first)`);
      return;
    }
    offerings.set(code, await ensureOffering(term, course, index));
  }

  for (const demo of demos) {
    const user = await User.findOne({ email: demo.email }, '_id').lean();
    const student = user ? await Student.findOne({ user: user._id }, '_id').lean() : null;
    if (!student) {
      console.log(`  skipped ${demo.email}: no student profile`);
      continue;
    }
    if (await AdvisingSchedule.exists({ student: student._id, term: term._id })) {
      console.log(`  kept the existing Winter 2026/2027 advising schedule of ${demo.email}`);
      continue;
    }

    const entries = demo.codes.map((code) => {
      const offering = offerings.get(code);
      const slot = offering.slots.find((s) => s.type === 'lecture') ?? offering.slots[0];
      return {
        offering: offering._id,
        courseCode: code,
        slotType: slot.type,
        slotId: slot._id,
        week: null,
        isMandatory: false,
      };
    });
    const processed = demo.status === ADVISING_SCHEDULE_STATUS.PROCESSED;
    await AdvisingSchedule.create({
      student: student._id,
      term: term._id,
      status: demo.status,
      entries,
      createdBy: staff._id,
      updatedBy: staff._id,
      ...(processed ? { processedBy: staff._id, processedAt: new Date() } : {}),
    });
    console.log(`  ${demo.email}: ${demo.status} schedule with ${demo.codes.join(', ')}`);
  }
}
