// REQ-088 (and later 090-094, 097, 102): approved extra-hours requests waiting for the student's payment choice, so the
// "Extra hours" pages have data. REQ-097: two settled requests with their financial records, so the payment history
// page has data. Safe to run twice: a request that already exists is skipped (with its records).
// Prices come from EXTRA_HOURS_RATES and every subtotal and total is calculated here, never typed by hand.
import {
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  FINANCIAL_RECORD_STATUS,
  PAYMENT_METHODS,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import FinancialRecord from '../src/models/FinancialRecord.js';

const TERM = { academicYear: '2026/2027', season: 'Winter' };
const ADVISOR_EMAIL = 'advisor1@guc.edu.eg';
const COORDINATOR_EMAIL = 'coordinator@guc.edu.eg';

// Non-probation students only: probation students cannot receive extra hours (REQ-083).
// The pending request shows that the student sees only approved ones (REQ-088).
// A request with `settled` is created already settled, with its FinancialRecords in order (REQ-097). The last record is
// the one that settled it. Every amount is the request's total cost.
const requests = [
  {
    email: 'ahmed.hassan@student.guc.edu.eg',
    status: EXTRA_HOURS_DECISION.APPROVED,
    courses: [
      { courseCode: 'CSEN 301', hours: 2, isRepeat: true },
      { courseCode: 'MATH 201', hours: 1, isRepeat: false },
    ],
    requestedAt: '2026-10-12T10:00:00Z',
    decidedAt: '2026-10-14T12:00:00Z',
    responseNote: 'Approved: within the allowed extra hours.',
  },
  {
    email: 'ahmed.hassan@student.guc.edu.eg',
    status: EXTRA_HOURS_DECISION.PENDING,
    courses: [{ courseCode: 'HUMA 201', hours: 1, isRepeat: false }],
    requestedAt: '2026-10-18T09:30:00Z',
  },
  {
    email: 'mostafa.adel@student.guc.edu.eg',
    status: EXTRA_HOURS_DECISION.APPROVED,
    courses: [{ courseCode: 'DMET 301', hours: 2, isRepeat: false }],
    requestedAt: '2026-10-13T11:00:00Z',
    decidedAt: '2026-10-15T08:45:00Z',
    responseNote: '',
  },
  {
    // REQ-097: a card payment that failed, then succeeded on retry: two records, the request is paid.
    email: 'tarek.wael@student.guc.edu.eg',
    status: EXTRA_HOURS_DECISION.APPROVED,
    courses: [{ courseCode: 'DMET 502', hours: 2, isRepeat: false }],
    requestedAt: '2026-10-11T09:00:00Z',
    decidedAt: '2026-10-13T10:30:00Z',
    responseNote: 'Approved.',
    settled: {
      status: SETTLEMENT_STATUS.PAID,
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.GATEWAY,
      records: [
        {
          status: FINANCIAL_RECORD_STATUS.FAILED,
          transactionRef: 'SANDBOX-SEED-0001',
          at: '2026-10-16T18:20:00Z',
        },
        {
          status: FINANCIAL_RECORD_STATUS.PAID,
          transactionRef: 'SANDBOX-SEED-0002',
          at: '2026-10-16T18:35:00Z',
        },
      ],
    },
  },
  {
    // REQ-097: added to the next university installment: one deferred record, the request is deferred.
    email: 'layla.magdy@student.guc.edu.eg',
    status: EXTRA_HOURS_DECISION.APPROVED,
    courses: [
      { courseCode: 'CSEN 301', hours: 1, isRepeat: true },
      { courseCode: 'CSEN 401', hours: 1, isRepeat: false },
    ],
    requestedAt: '2026-10-12T13:00:00Z',
    decidedAt: '2026-10-14T09:15:00Z',
    responseNote: 'Approved for this term only.',
    settled: {
      status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
      option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      method: null,
      records: [
        {
          status: FINANCIAL_RECORD_STATUS.DEFERRED,
          deferredChargeRef: 'DEF-SEED-0001',
          installment: { label: 'Spring 2027 installment', dueDate: '2027-02-01T00:00:00Z' },
          at: '2026-10-17T11:00:00Z',
        },
      ],
    },
  },
];

// Adds the rate and subtotal to each course and the totals to the request.
const price = (courses) => {
  const priced = courses.map((course) => {
    const rate = course.isRepeat
      ? EXTRA_HOURS_RATES.REPEATED_COURSE_PER_HOUR
      : EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;
    return { ...course, rate, subtotal: course.hours * rate };
  });
  return {
    courses: priced,
    totalHours: priced.reduce((sum, course) => sum + course.hours, 0),
    totalCost: priced.reduce((sum, course) => sum + course.subtotal, 0),
  };
};

export default async function seed() {
  const term = await Term.findOne(TERM).select('_id');
  const advisor = await User.findOne({ email: ADVISOR_EMAIL }).select('_id');
  const coordinator = await User.findOne({ email: COORDINATOR_EMAIL }).select('_id');
  if (!term || !advisor || !coordinator) {
    console.log('  skipped: run the users and terms seeds first');
    return;
  }

  let created = 0;
  for (const entry of requests) {
    const user = await User.findOne({ email: entry.email }).select('_id role');
    const student =
      user?.role === ROLES.ADVISING_STUDENT &&
      (await Student.findOne({ user: user._id }).select('_id'));
    if (!student) {
      console.log(`  skipped ${entry.email}: not an advising student with a profile`);
      continue;
    }

    const { courses, totalHours, totalCost } = price(entry.courses);
    const exists = await ExtraHoursRequest.exists({
      student: student._id,
      term: term._id,
      status: entry.status,
      totalCost,
    });
    if (exists) continue;

    const approved = entry.status === EXTRA_HOURS_DECISION.APPROVED;
    const history = [
      {
        status: EXTRA_HOURS_DECISION.PENDING,
        by: advisor._id,
        at: new Date(entry.requestedAt),
        note: '',
      },
    ];
    if (approved) {
      history.push({
        status: EXTRA_HOURS_DECISION.APPROVED,
        by: coordinator._id,
        at: new Date(entry.decidedAt),
        note: entry.responseNote,
      });
    }

    const settledStatus = entry.settled?.status ?? SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE;
    const request = await ExtraHoursRequest.create({
      student: student._id,
      term: term._id,
      requestedBy: advisor._id,
      courses,
      totalHours,
      totalCost,
      status: entry.status,
      decidedBy: approved ? coordinator._id : null,
      decidedAt: approved ? new Date(entry.decidedAt) : null,
      responseNote: approved ? entry.responseNote : '',
      settlement: approved
        ? {
            status: settledStatus,
            option: entry.settled?.option ?? null,
            method: entry.settled?.method ?? null,
            financialRecord: null, // set below, once the records exist
          }
        : { status: null, option: null, method: null, financialRecord: null },
      history,
      createdAt: new Date(entry.requestedAt),
    });
    created += 1;

    // REQ-097: the records of a settled request, oldest first. The last one settled it, so the request points to it.
    if (!entry.settled) continue;
    let lastRecord = null;
    for (const record of entry.settled.records) {
      const at = new Date(record.at);
      lastRecord = await FinancialRecord.create({
        student: student._id,
        request: request._id,
        option: entry.settled.option,
        method: entry.settled.method,
        amount: totalCost,
        status: record.status,
        transactionRef: record.transactionRef ?? null,
        deferredChargeRef: record.deferredChargeRef ?? null,
        installment: record.installment
          ? { label: record.installment.label, dueDate: new Date(record.installment.dueDate) }
          : { label: null, dueDate: null },
        paidAt: record.status === FINANCIAL_RECORD_STATUS.PAID ? at : null,
        createdAt: at,
      });
    }
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: { 'settlement.financialRecord': lastRecord._id },
        $push: {
          history: {
            status: settledStatus,
            by: user._id,
            at: lastRecord.createdAt,
            note: '',
          },
        },
      },
    );
  }

  console.log(
    `  ${created} extra-hours requests created (${requests.length - created} already existed or skipped)`,
  );
}
