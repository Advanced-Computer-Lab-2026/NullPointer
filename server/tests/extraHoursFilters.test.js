import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-086: the Coordinator filters extra-hours requests by requesting Advisor, decision,
// settlement option and settlement status. Models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn() } }));

const URL = '/api/advising-schedules/extra-credit-requests';
const ADVISOR_ONE = '64b000000000000000000011';
const ADVISOR_TWO = '64b000000000000000000012';

const tokenFor = (role) => {
  const user = { _id: '64b000000000000000000013', role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};

const advisorOne = { _id: ADVISOR_ONE, fullName: 'Dr. Advisor One', email: 'a1@guc.edu.eg' };
const advisorTwo = { _id: ADVISOR_TWO, fullName: 'Dr. Advisor Two', email: 'a2@guc.edu.eg' };

const req = (id, requestedBy, decision, settlement) => ({
  _id: `64b0000000000000000000d${id}`,
  requestedHours: 2,
  courses: [{ courseId: '64b0000000000000000000e1', code: 'CSEN 601', hours: 2, isRepeated: false }],
  requestedAt: new Date(`2026-11-0${id}T10:00:00Z`),
  requestedBy,
  decision: { status: decision },
  settlement,
});

// four requests that differ in advisor, decision and settlement
const schedules = [
  {
    _id: '64b0000000000000000000c1',
    student: { _id: 's1', studentId: '64-10001', user: { fullName: 'Ahmed Hassan' }, advisor: advisorOne },
    term: { _id: 't1', season: 'Winter', academicYear: '2026/2027' },
    extraCreditRequests: [
      req(1, advisorOne, 'pending', undefined),
      req(2, advisorOne, 'approved', { status: 'paid', option: 'pay_now', method: 'wallet' }),
    ],
  },
  {
    _id: '64b0000000000000000000c2',
    student: { _id: 's2', studentId: '64-10002', user: { fullName: 'Mona Adel' }, advisor: advisorTwo },
    term: { _id: 't1', season: 'Winter', academicYear: '2026/2027' },
    extraCreditRequests: [
      req(3, advisorTwo, 'approved', { status: 'deferred_to_next_installment', option: 'next_installment' }),
      req(4, advisorTwo, 'rejected', undefined),
    ],
  },
];

const list = (query) =>
  request(app).get(URL).query(query).set('Authorization', tokenFor('coordinator'));
const ids = (res) => res.body.data.map((r) => r.id.slice(-1)).sort();

beforeEach(() => {
  vi.clearAllMocks();
  const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(schedules) };
  AdvisingSchedule.find.mockReturnValue(chain);
});

describe('GET /api/advising-schedules/extra-credit-requests filters (REQ-086)', () => {
  it('lists every request with its advisor and settlement when no filter is set', async () => {
    const res = await list({});
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(['1', '2', '3', '4']);
    const paid = res.body.data.find((r) => r.id.endsWith('2'));
    expect(paid.advisor).toEqual({ id: ADVISOR_ONE, fullName: 'Dr. Advisor One', email: 'a1@guc.edu.eg' });
    expect(paid.settlement).toEqual({ status: 'paid', option: 'pay_now', method: 'wallet' });
    const pending = res.body.data.find((r) => r.id.endsWith('1'));
    expect(pending.settlement).toEqual({ status: null, option: null, method: null });
  });

  it('filters by requesting advisor', async () => {
    const res = await list({ advisorId: ADVISOR_TWO });
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(['3', '4']);
  });

  it('filters by coordinator decision', async () => {
    const res = await list({ decision: 'approved' });
    expect(ids(res)).toEqual(['2', '3']);
  });

  it('filters by settlement option', async () => {
    const res = await list({ settlementOption: 'next_installment' });
    expect(ids(res)).toEqual(['3']);
  });

  it('filters by settlement status', async () => {
    const res = await list({ settlementStatus: 'paid' });
    expect(ids(res)).toEqual(['2']);
  });

  it('finds requests whose settlement has not started', async () => {
    const res = await list({ settlementStatus: 'not_started' });
    expect(ids(res)).toEqual(['1', '4']);
  });

  it('combines filters (all must match)', async () => {
    const res = await list({ advisorId: ADVISOR_ONE, decision: 'approved', settlementOption: 'pay_now' });
    expect(ids(res)).toEqual(['2']);

    const none = await list({ advisorId: ADVISOR_ONE, settlementOption: 'next_installment' });
    expect(none.body.data).toEqual([]);
  });

  it('falls back to the student advisor for an older request without requestedBy', async () => {
    const old = {
      ...schedules[0],
      extraCreditRequests: [{ ...req(5, undefined, 'pending', undefined), requestedBy: undefined }],
    };
    const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue([old]) };
    AdvisingSchedule.find.mockReturnValue(chain);

    const res = await list({ advisorId: ADVISOR_ONE });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].advisor.fullName).toBe('Dr. Advisor One');
  });

  it.each([
    [{ advisorId: 'not-an-id' }],
    [{ decision: 'maybe' }],
    [{ settlementOption: 'cash' }],
    [{ settlementStatus: 'settled' }],
  ])('rejects an unknown filter value %o', async (query) => {
    const res = await list(query);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(AdvisingSchedule.find).not.toHaveBeenCalled();
  });

  // REQ-095 opened the list to Advisors and advising students; other roles are still refused
  it('is refused to administrators', async () => {
    const res = await request(app)
      .get(URL)
      .query({ decision: 'approved' })
      .set('Authorization', tokenFor('administrator'));
    expect(res.status).toBe(403);
  });
});
