import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import FinancialRecord from '../src/models/FinancialRecord.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import {
  RELEVANT_DATE,
  buildFinancialRecordPipeline,
  buildSearchFilter,
  requestCode,
} from '../src/services/financialRecord.service.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-098/099/100: the extra-hours financial records list. No database: models are mocked.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/FinancialRecord.js', () => ({ default: { aggregate: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const IDS = {
  student: 'aaaaaaaaaaaaaaaaaaaaaaa1',
  studentUser: 'aaaaaaaaaaaaaaaaaaaaaaa2',
  request: '65f1c2d3e4f5a6b7c8d9e0f1',
  record: 'eeeeeeeeeeeeeeeeeeeeeee1',
  coordinator: 'ddddddddddddddddddddddd2',
};
const LIST = '/api/financial-records';

const chain = (value) => {
  const query = {};
  for (const method of ['select', 'populate', 'sort', 'skip', 'limit']) query[method] = vi.fn(() => query);
  query.lean = vi.fn(async () => value);
  query.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return query;
};

const tokenFor = (role, _id = IDS.coordinator) => {
  const user = { _id, role, fullName: 'Karim Coordinator', email: 'karim@guc.edu.eg', isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};

const profile = { _id: IDS.student, studentId: '64-10001', user: { _id: IDS.studentUser, fullName: 'Ahmed Hassan' } };
const row = {
  _id: IDS.record,
  student: IDS.student,
  request: IDS.request,
  option: 'pay_now',
  method: 'wallet',
  amount: 3000,
  status: 'paid',
  transactionRef: 'WAL-123',
  deferredChargeRef: null,
  paidAt: '2026-11-02T10:00:00.000Z',
  relevantDate: '2026-11-02T10:00:00.000Z',
  createdAt: '2026-11-01T10:00:00.000Z',
};
const facet = (items, total = items.length) => [{ items, total: total ? [{ count: total }] : [] }];
const pipeline = () => FinancialRecord.aggregate.mock.calls.at(-1)[0];
const firstMatch = () => pipeline()[0].$match;
const studentLookup = () => Student.find.mock.calls.find(([filter]) => filter.studentId)?.[0];

beforeEach(() => {
  vi.clearAllMocks();
  FinancialRecord.aggregate.mockResolvedValue(facet([row]));
  Student.find.mockImplementation((filter) => chain(filter.studentId ? [] : [profile]));
  ExtraHoursRequest.find.mockImplementation(() => chain([{ _id: IDS.request, totalHours: 3 }]));
});
afterEach(() => vi.restoreAllMocks());

const get = (query = {}, role = 'coordinator') => request(app).get(LIST).query(query).set('Authorization', tokenFor(role));

describe('GET /api/financial-records: access', () => {
  it('requires a login (401)', async () => {
    expect((await request(app).get(LIST)).status).toBe(401);
  });

  it.each(['advisor', 'normal_student', 'advising_student'])('forbids the %s role (403)', async (role) => {
    expect((await get({}, role)).status).toBe(403);
    expect(FinancialRecord.aggregate).not.toHaveBeenCalled();
  });

  it.each(['coordinator', 'administrator'])('lets the %s list the records (REQ-098)', async (role) => {
    const res = await get({}, role);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        items: [
          {
            id: IDS.record,
            student: { id: IDS.student, studentId: '64-10001', fullName: 'Ahmed Hassan' },
            request: { id: IDS.request, code: 'C8D9E0F1', totalHours: 3 },
            amount: 3000,
            option: 'pay_now',
            method: 'wallet',
            status: 'paid',
            reference: 'WAL-123',
            referenceType: 'transaction',
            transactionRef: 'WAL-123',
            deferredChargeRef: null,
            relevantDate: '2026-11-02T10:00:00.000Z',
            createdAt: '2026-11-01T10:00:00.000Z',
          },
        ],
        meta: { page: 1, limit: 20, total: 1, pages: 1 },
      },
    });
  });
});

describe('GET /api/financial-records: validation', () => {
  it.each([
    { option: 'cash' },
    { status: 'pending' },
    { from: 'yesterday' },
    { to: 'not-a-date' },
    { q: 'x'.repeat(101) },
    { unknownKey: '1' },
    { limit: 101 },
    { page: 0 },
  ])('rejects bad query %o (400)', async (query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(FinancialRecord.aggregate).not.toHaveBeenCalled();
  });

  it('rejects an end date before the start date (400 on "to")', async () => {
    const res = await get({ from: '2026-10-31', to: '2026-10-01' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: 'to', message: 'End date must be on or after the start date' }]);
  });

  it('accepts an empty search and the same start and end date', async () => {
    const res = await get({ q: '   ', from: '2026-10-01', to: '2026-10-01' });
    expect(res.status).toBe(200);
    expect(Student.find).not.toHaveBeenCalledWith(expect.objectContaining({ studentId: expect.anything() }));
    expect(firstMatch()).toEqual({});
  });
});

describe('GET /api/financial-records: search (REQ-099)', () => {
  it('looks up students by an escaped GUC ID fragment and matches both references', async () => {
    Student.find.mockImplementation((filter) => chain(filter.studentId ? [{ _id: IDS.student }] : [profile]));
    const res = await get({ q: '64-1' });
    expect(res.status).toBe(200);
    expect(studentLookup()).toEqual({ studentId: { $regex: '64-1', $options: 'i' } });
    expect(firstMatch()).toEqual({
      $or: [
        { student: { $in: [IDS.student] } },
        { transactionRef: { $regex: '64-1', $options: 'i' } },
        { deferredChargeRef: { $regex: '64-1', $options: 'i' } },
      ],
    });
  });

  it('escapes regex special characters', async () => {
    await get({ q: 'a.b*(c)' });
    expect(studentLookup().studentId.$regex).toBe('a\\.b\\*\\(c\\)');
    expect(firstMatch().$or).toEqual([
      { transactionRef: { $regex: 'a\\.b\\*\\(c\\)', $options: 'i' } },
      { deferredChargeRef: { $regex: 'a\\.b\\*\\(c\\)', $options: 'i' } },
    ]);
  });

  it('matches a hex fragment at the end of the request id (case-insensitive)', async () => {
    await get({ q: 'C8D9E0F1' });
    expect(firstMatch().$or).toContainEqual({
      $expr: { $regexMatch: { input: { $toString: '$request' }, regex: 'C8D9E0F1$', options: 'i' } },
    });
  });

  it('matches a full 24-hex request id exactly', async () => {
    await get({ q: IDS.request });
    const clause = firstMatch().$or.find((c) => c.request);
    expect(clause.request).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(String(clause.request)).toBe(IDS.request);
    expect(firstMatch().$or.some((c) => c.$expr)).toBe(false);
  });

  it('does not try the request id for text that is not hex or is under 4 characters', async () => {
    for (const q of ['WAL-12', 'abc', 'zzzz']) {
      expect(buildSearchFilter(q).$or.some((c) => c.$expr || c.request)).toBe(false);
    }
    expect(buildSearchFilter('')).toBeNull();
    expect(buildSearchFilter('beef').$or).toHaveLength(3);
  });
});

describe('GET /api/financial-records: search edge cases (review)', () => {
  it('escapes a backslash and a dollar sign, and trims spaces before searching', async () => {
    await get({ q: '  a\\b$  ' });
    expect(studentLookup().studentId.$regex).toBe('a\\\\b\\$');
    expect(firstMatch().$or).toContainEqual({ transactionRef: { $regex: 'a\\\\b\\$', $options: 'i' } });
  });

  it('searches Arabic text as plain text (no request id clause)', async () => {
    const res = await get({ q: 'أحمد' });
    expect(res.status).toBe(200);
    expect(firstMatch().$or).toEqual([
      { transactionRef: { $regex: 'أحمد', $options: 'i' } },
      { deferredChargeRef: { $regex: 'أحمد', $options: 'i' } },
    ]);
  });

  it('ORs a matching student, the request id suffix and both references for one hex-like text', async () => {
    Student.find.mockImplementation((filter) => chain(filter.studentId ? [{ _id: IDS.student }] : [profile]));
    await get({ q: 'e0f1' });
    const or = firstMatch().$or;
    expect(or).toHaveLength(4);
    expect(or[0]).toEqual({ student: { $in: [IDS.student] } });
    expect(or[1].$expr.$regexMatch.regex).toBe('e0f1$');
  });

  it('returns an empty page with the real total for a page beyond the range', async () => {
    FinancialRecord.aggregate.mockResolvedValue([{ items: [], total: [{ count: 3 }] }]);
    const res = await get({ page: 9, limit: 20 });
    expect(res.body.data).toEqual({ items: [], meta: { page: 9, limit: 20, total: 3, pages: 1 } });
    expect(pipeline().at(-1).$facet.items).toEqual([{ $skip: 160 }, { $limit: 20 }]);
  });
});

describe('GET /api/financial-records: filters (REQ-100) and relevant date', () => {
  it('combines search, option, status and the date range on relevantDate', async () => {
    const res = await get({ q: 'BEEF', option: 'next_installment', status: 'deferred', from: '2026-10-01T00:00:00Z', to: '2026-10-31T23:59:59Z' });
    expect(res.status).toBe(200);
    const stages = pipeline();
    expect(stages[0].$match).toMatchObject({ option: 'next_installment', status: 'deferred' });
    expect(stages[0].$match.$or).toHaveLength(3);
    expect(stages[1]).toEqual({ $addFields: { relevantDate: RELEVANT_DATE } });
    expect(stages[2]).toEqual({
      $match: { relevantDate: { $gte: new Date('2026-10-01T00:00:00Z'), $lte: new Date('2026-10-31T23:59:59Z') } },
    });
    expect(stages[3]).toEqual({ $sort: { relevantDate: -1, _id: -1 } });
  });

  it('accepts only one end of the date range', async () => {
    await get({ to: '2026-10-31' });
    expect(pipeline()[2]).toEqual({ $match: { relevantDate: { $lte: new Date('2026-10-31') } } });
  });

  it('defines relevantDate: reversal.at for refunded/cancelled, paidAt for paid, else createdAt', () => {
    expect(RELEVANT_DATE).toEqual({
      $cond: [
        { $in: ['$status', ['refunded', 'cancelled']] },
        { $ifNull: ['$reversal.at', '$createdAt'] },
        { $cond: [{ $eq: ['$status', 'paid'] }, { $ifNull: ['$paidAt', '$createdAt'] }, '$createdAt'] },
      ],
    });
  });

  it('pages inside a $facet and builds meta with buildMeta', async () => {
    FinancialRecord.aggregate.mockResolvedValue(facet([row], 45));
    const res = await get({ page: 3, limit: 20 });
    expect(res.body.data.meta).toEqual({ page: 3, limit: 20, total: 45, pages: 3 });
    expect(pipeline().at(-1)).toEqual({
      $facet: { items: [{ $skip: 40 }, { $limit: 20 }], total: [{ $count: 'count' }] },
    });
    expect(buildFinancialRecordPipeline({}, { page: 1, limit: 5 })).toHaveLength(4);
  });
});

describe('GET /api/financial-records: items', () => {
  it('loads students and requests in one batched query each', async () => {
    FinancialRecord.aggregate.mockResolvedValue(facet([row, { ...row, _id: 'eeeeeeeeeeeeeeeeeeeeeee2' }]));
    await get();
    expect(Student.find).toHaveBeenCalledTimes(1);
    expect(Student.find).toHaveBeenCalledWith({ _id: { $in: [IDS.student] } });
    expect(ExtraHoursRequest.find).toHaveBeenCalledTimes(1);
    expect(ExtraHoursRequest.find).toHaveBeenCalledWith({ _id: { $in: [IDS.request] } });
    expect(ExtraHoursRequest.find.mock.results[0].value.select).toHaveBeenCalledWith('totalHours');
  });

  it('labels a deferred charge reference', async () => {
    FinancialRecord.aggregate.mockResolvedValue(
      facet([{ ...row, option: 'next_installment', method: undefined, status: 'deferred', transactionRef: null, deferredChargeRef: 'DEF-9' }]),
    );
    const res = await get();
    expect(res.body.data.items[0]).toMatchObject({
      method: null,
      reference: 'DEF-9',
      referenceType: 'deferred_charge',
      transactionRef: null,
      deferredChargeRef: 'DEF-9',
    });
  });

  it('gives a null reference when there is none', async () => {
    FinancialRecord.aggregate.mockResolvedValue(facet([{ ...row, status: 'failed', transactionRef: undefined }]));
    const res = await get();
    expect(res.body.data.items[0]).toMatchObject({ reference: null, referenceType: null, transactionRef: null });
  });

  it('falls back to nulls when the student, its user or the request is missing', async () => {
    Student.find.mockImplementation(() => chain([]));
    ExtraHoursRequest.find.mockImplementation(() => chain([]));
    let res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data.items[0]).toMatchObject({
      student: { id: IDS.student, studentId: null, fullName: null },
      request: { id: IDS.request, code: 'C8D9E0F1', totalHours: null },
    });

    Student.find.mockImplementation(() => chain([{ _id: IDS.student, studentId: '64-10001', user: null }]));
    res = await get();
    expect(res.body.data.items[0].student).toEqual({ id: IDS.student, studentId: '64-10001', fullName: null });

    FinancialRecord.aggregate.mockResolvedValue(facet([{ ...row, student: null, request: null }]));
    res = await get();
    expect(res.body.data.items[0]).toMatchObject({ student: null, request: null });
  });

  it('returns an empty page without loading students or requests', async () => {
    FinancialRecord.aggregate.mockResolvedValue(facet([]));
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    expect(Student.find).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.find).not.toHaveBeenCalled();

    FinancialRecord.aggregate.mockResolvedValue([]);
    expect((await get()).body.data.items).toEqual([]);
  });

  it('builds the short request code from the last 8 hex characters, upper case', () => {
    expect(requestCode(IDS.request)).toBe('C8D9E0F1');
    expect(requestCode(null)).toBeNull();
  });
});
