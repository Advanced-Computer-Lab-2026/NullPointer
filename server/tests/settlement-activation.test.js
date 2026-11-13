import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { extraHoursProcessingBlockers } from '../src/services/extraHours.service.js';
import { creditHourBlockers } from '../src/services/advisingCourses.service.js';
import { EXTRA_HOURS_DECISION, SETTLEMENT_STATUS } from '../src/config/constants.js';

// REQ-092: "Confirmation ... immediately activates the approved hours and courses." No field is stored for this: a
// deferred request simply stops blocking the term's schedule from being processed (REQ-081) and its hours count in the
// credit-hour limit (REQ-063). This runs the real blocker functions against a small in-memory set of requests, so the
// queries themselves are checked, not only what is passed to them.

vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/services/creditRules.service.js', () => ({
  allowedCreditHours: vi.fn(() => 20),
  isOnProbation: vi.fn(() => false),
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const STUDENT_ID = id(0x501);
const TERM_ID = id(0x101);

// A tiny matcher for the operators these two queries use: equality (dotted paths too), $or, $in and $nin.
const valueAt = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);
const same = (a, b) => String(a) === String(b);
const matches = (doc, filter) =>
  Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return expected.some((branch) => matches(doc, branch));
    const actual = valueAt(doc, key);
    if (expected && typeof expected === 'object' && !(expected instanceof mongoose.Types.ObjectId)) {
      if ('$in' in expected) return expected.$in.some((v) => same(v, actual));
      if ('$nin' in expected) return !expected.$nin.some((v) => same(v, actual));
    }
    return same(actual, expected);
  });

let requests = [];
const approved = (settlementStatus, totalHours = 4) => ({
  _id: id(0x700 + requests.length),
  student: STUDENT_ID,
  term: TERM_ID,
  status: EXTRA_HOURS_DECISION.APPROVED,
  totalHours,
  settlement: { status: settlementStatus },
});

// Six 4-hour courses: 24 hours against an allowance of 20.
const COURSES = ['CSEN 601', 'CSEN 602', 'CSEN 603', 'CSEN 604', 'CSEN 605', 'CSEN 606'];
const catalogue = {
  offeringsById: new Map(COURSES.map((code, i) => [`o${i}`, { course: `c${i}` }])),
  coursesById: new Map(COURSES.map((code, i) => [`c${i}`, { code, creditHours: 4 }])),
};
const schedule = {
  student: STUDENT_ID,
  term: TERM_ID,
  entries: COURSES.map((code, i) => ({ offering: `o${i}`, courseCode: code })),
};
const student = { _id: STUDENT_ID };

beforeEach(() => {
  vi.clearAllMocks();
  requests = [];
  ExtraHoursRequest.find.mockImplementation((filter) => ({
    lean: async () => requests.filter((doc) => matches(doc, filter)),
  }));
});

describe('REQ-092: a deferral activates the approved hours at once', () => {
  it('an approved request awaiting the choice still blocks processing', async () => {
    requests = [approved(SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE)];
    const blockers = await extraHoursProcessingBlockers(STUDENT_ID, TERM_ID);
    expect(blockers.map((b) => b.code)).toEqual(['EXTRA_HOURS_PAYMENT']);
  });

  it('a request deferred to the next installment no longer blocks processing', async () => {
    requests = [approved(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT)];
    expect(await extraHoursProcessingBlockers(STUDENT_ID, TERM_ID)).toEqual([]);
  });

  it('without the extra hours, 24 hours are over the allowance of 20', async () => {
    expect((await creditHourBlockers(student, schedule, catalogue)).map((b) => b.code)).toEqual([
      'CREDIT_HOURS_OVER',
    ]);
  });

  it('the deferred hours count in the credit-hour limit, so the schedule can be processed', async () => {
    requests = [approved(SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT, 4)];
    expect(await creditHourBlockers(student, schedule, catalogue)).toEqual([]);
    expect(await extraHoursProcessingBlockers(STUDENT_ID, TERM_ID)).toEqual([]);
  });
});
