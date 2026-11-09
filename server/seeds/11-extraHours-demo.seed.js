// Extra-hours requests (REQ-083 to 087, 095, 096) in every state the evaluator must see (docs/schema.md, decision 21):
// pending, approved and awaiting the payment choice, rejected, withdrawn, paid, and deferred to the next installment.
// Owner: Eslam (seed number 11). Safe to run twice: a request for the same student, term and course is skipped.
// Paid and deferred are normally written by the settlement flow (REQ-090 to 095); they are seeded so the list, the
// filters and the history (REQ-086, 095) can be shown before that flow exists.
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import {
  CREDIT_HOUR_LIMITS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  PAYMENT_METHODS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../src/config/constants.js';
import { allowedCreditHours } from '../src/services/creditRules.service.js';
import { isGraduatingWithinYear } from '../src/services/extraHours.service.js';

const { PENDING, APPROVED, REJECTED, WITHDRAWN } = EXTRA_HOURS_DECISION;
const TERM = { academicYear: '2026/2027', season: 'Winter' }; // 04-terms.seed.js

// Only students who can really receive extra hours: not on probation, and with an allowance below the 34-hour maximum
// (semesters 3 and 4 already have 34, so they can never go above it). A student may hold at most 3 active extra hours
// (not graduating within one year), so Mariam and Tarek each have one active request plus one that no longer counts.
const demos = [
  { email: 'mariam.khaled@student.guc.edu.eg', course: 'HUMA 201', day: 1, steps: [] },
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    course: 'HUMA 101',
    day: 2,
    steps: [{ status: REJECTED, note: 'Rejected: take this course next term within the normal allowance.' }],
  },
  {
    email: 'tarek.wael@student.guc.edu.eg',
    course: 'HUMA 201',
    day: 3,
    steps: [{ status: APPROVED, note: 'Approved: the student is on track to graduate on time.' }],
  },
  { email: 'tarek.wael@student.guc.edu.eg', course: 'HUMA 101', day: 4, steps: [{ status: WITHDRAWN }] },
  {
    email: 'ziad.emad@student.guc.edu.eg',
    course: 'HUMA 101',
    isRepeat: true,
    day: 5,
    steps: [
      { status: APPROVED, note: 'Approved for the repeated course.' },
      { settlement: SETTLEMENT_STATUS.PAID, option: SETTLEMENT_OPTIONS.PAY_NOW, method: PAYMENT_METHODS.WALLET },
    ],
  },
  {
    email: 'kareem.tamer@student.guc.edu.eg',
    course: 'HUMA 201',
    day: 6,
    steps: [
      { status: APPROVED, note: 'Approved: graduating this year.' },
      { settlement: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT, option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT },
    ],
  },
];

const at = (day, hour) => new Date(Date.UTC(2026, 9, day, hour, 0, 0)); // October 2026

export default async function seed() {
  const term = await Term.findOne(TERM);
  const coordinator = await User.findOne({ email: 'coordinator@guc.edu.eg' });
  if (!term || !coordinator) {
    console.log('  skipped: the Winter 2026/2027 term and the coordinator are needed first');
    return;
  }

  let created = 0;
  for (const demo of demos) {
    const user = await User.findOne({ email: demo.email });
    const student = user && (await Student.findOne({ user: user._id }).lean());
    const course = await Course.findOne({ code: demo.course }).lean();
    if (!student?.advisor || !course) {
      console.log(`  skipped ${demo.email}: needs an advising student with an advisor, and ${demo.course}`);
      continue;
    }
    if (await ExtraHoursRequest.exists({ student: student._id, term: term._id, 'courses.course': course._id })) continue;

    const isRepeat = Boolean(demo.isRepeat);
    const rate = isRepeat ? EXTRA_HOURS_RATES.REPEATED_COURSE_PER_HOUR : EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
    const hours = course.creditHours;
    const allowance = allowedCreditHours(student);
    const graduating = isGraduatingWithinYear(student);
    // the demo draft is full at the allowance, so this request is exactly its hours above it
    const scheduledHours = allowance ?? 0;

    const requested = at(demo.day, 9);
    const history = [{ status: PENDING, by: student.advisor, at: requested }];
    const doc = {
      student: student._id,
      term: term._id,
      requestedBy: student.advisor,
      courses: [{ course: course._id, courseCode: course.code, hours, isRepeat, rate, subtotal: hours * rate }],
      totalHours: hours,
      totalCost: hours * rate,
      eligibility: {
        notOnProbation: true,
        graduatingWithinYear: graduating,
        allowance,
        scheduledHours,
        otherExtraHours: 0,
        projectedHours: scheduledHours + hours,
        maximumHours: CREDIT_HOUR_LIMITS.maximumHours,
        hoursAboveAllowance: hours,
        hoursAboveAllowanceLimit: graduating ? null : CREDIT_HOUR_LIMITS.extraHoursMaxNotGraduatingWithinYear,
        passed: true,
      },
      status: PENDING,
      history,
      createdAt: requested,
    };

    demo.steps.forEach((step, i) => {
      const when = at(demo.day, 11 + i * 2);
      if (step.status === WITHDRAWN) {
        Object.assign(doc, { status: WITHDRAWN, decidedAt: when }); // by the Advisor (REQ-096)
        history.push({ status: WITHDRAWN, by: student.advisor, at: when });
      } else if (step.status) {
        Object.assign(doc, { status: step.status, decidedBy: coordinator._id, decidedAt: when, responseNote: step.note });
        history.push({ status: step.status, by: coordinator._id, at: when, note: step.note });
        if (step.status === APPROVED) {
          doc.settlement = { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE };
          history.push({ status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, at: when });
        }
      } else if (step.settlement) {
        doc.settlement = { status: step.settlement, option: step.option, method: step.method };
        history.push({ status: step.settlement, by: user._id, at: when });
      }
    });

    await ExtraHoursRequest.create(doc);
    created += 1;
  }
  console.log(`  ${created} extra-hours requests created`);
}
