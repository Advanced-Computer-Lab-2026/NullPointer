import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import { isCalendarDate, startOfLocalDay, startOfNextLocalDay } from '../src/utils/localDay.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-065 (list), REQ-066 (search) and REQ-067 (filters) of the mandatory-course removal requests.
// The models are mocked, so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn() },
}));

const COORDINATOR_ID = '64b000000000000000000013';
const ADVISOR_ID = '64b000000000000000000011';
const STUDENT_ID = '64b0000000000000000000b1';
const REQUEST_ID = '64b0000000000000000000d1';
const URL = '/api/mandatory-removals';

// A query chain: populate/sort/skip/limit/select return the chain, lean() resolves to `value`.
const chain = (value) => {
  const query = {};
  for (const name of ['populate', 'sort', 'skip', 'limit', 'select']) query[name] = vi.fn(() => query);
  query.lean = vi.fn().mockResolvedValue(value);
  return query;
};
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const coordinator = () => tokenFor({ _id: COORDINATOR_ID, role: 'coordinator', isActive: true });
const advisor = () => tokenFor({ _id: ADVISOR_ID, role: 'advisor', isActive: true });
const advisingStudent = () => tokenFor({ _id: STUDENT_ID, role: 'advising_student', isActive: true });

const listed = (overrides = {}) => ({
  _id: REQUEST_ID,
  student: { studentId: '64-10001', user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' } },
  term: { _id: 't1', season: 'Winter', academicYear: '2026/2027' },
  requestedBy: { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
  courseCode: 'CSEN 301',
  reason: 'makeup_eligibility',
  note: 'Still has a first makeup',
  status: 'pending',
  createdAt: new Date('2026-11-09T10:00:00Z'),
  ...overrides,
});

let find;
const lastFilter = () => MandatoryRemovalRequest.find.mock.calls.at(-1)[0];

beforeEach(() => {
  vi.clearAllMocks();
  find = chain([listed()]);
  MandatoryRemovalRequest.find.mockReturnValue(find);
  MandatoryRemovalRequest.countDocuments.mockResolvedValue(1);
  Course.find.mockReturnValue(chain([{ code: 'CSEN 301', name: 'Operating Systems' }]));
  Student.find.mockReturnValue(chain([]));
  User.find.mockReturnValue(chain([]));
});

describe('REQ-065 the list of removal requests', () => {
  it('shows the requests, newest first, one page at a time', async () => {
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(res.body.data.items).toEqual([
      {
        id: REQUEST_ID,
        status: 'pending',
        reason: 'makeup_eligibility',
        note: 'Still has a first makeup',
        decisionNote: null,
        courseCode: 'CSEN 301',
        courseName: 'Operating Systems',
        student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
        advisor: { id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
        term: { id: 't1', label: 'Winter 2026/2027' },
        createdAt: '2026-11-09T10:00:00.000Z',
        decidedAt: null,
      },
    ]);
    expect(lastFilter()).toEqual({});
    expect(find.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(find.skip).toHaveBeenCalledWith(0);
    expect(find.limit).toHaveBeenCalledWith(20);
  });

  it('asks for the requested page', async () => {
    MandatoryRemovalRequest.countDocuments.mockResolvedValue(45);
    const res = await request(app).get(`${URL}?page=3&limit=10`).set('Authorization', coordinator());
    expect(find.skip).toHaveBeenCalledWith(20);
    expect(find.limit).toHaveBeenCalledWith(10);
    expect(res.body.data.meta).toEqual({ page: 3, limit: 10, total: 45, pages: 5 });
  });

  it('answers an empty page without looking up course names', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(chain([]));
    MandatoryRemovalRequest.countDocuments.mockResolvedValue(0);
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    expect(Course.find).not.toHaveBeenCalled();
  });

  it('still lists a request whose course is not in the catalogue', async () => {
    Course.find.mockReturnValue(chain([]));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.body.data.items[0]).toMatchObject({ courseCode: 'CSEN 301', courseName: null });
  });

  it('is for the Coordinator only', async () => {
    expect((await request(app).get(URL).set('Authorization', advisor())).status).toBe(403);
    expect((await request(app).get(URL).set('Authorization', advisingStudent())).status).toBe(403);
    expect((await request(app).get(URL)).status).toBe(401);
    expect(MandatoryRemovalRequest.find).not.toHaveBeenCalled();
  });
});

describe('REQ-066 search by student ID, course code, or advisor name or email', () => {
  it('searches the three places at once', async () => {
    Student.find.mockReturnValue(chain([{ _id: STUDENT_ID }]));
    User.find.mockReturnValue(chain([{ _id: ADVISOR_ID }]));
    const res = await request(app).get(`${URL}?q=hana`).set('Authorization', coordinator());
    expect(res.status).toBe(200);

    const [studentQuery] = Student.find.mock.calls[0];
    expect(studentQuery.studentId.test('64-10001')).toBe(false);
    const [advisorQuery] = User.find.mock.calls[0];
    expect(advisorQuery.role).toBe('advisor');
    expect(advisorQuery.$or[0].fullName.test('Hana Adel')).toBe(true);
    expect(advisorQuery.$or[1].email.test('hana.adel@guc.edu.eg')).toBe(true);

    const { $or } = lastFilter();
    expect($or).toHaveLength(3);
    expect($or[1]).toEqual({ student: { $in: [STUDENT_ID] } });
    expect($or[2]).toEqual({ requestedBy: { $in: [ADVISOR_ID] } });
  });

  it('finds part of a student ID', async () => {
    await request(app).get(`${URL}?q=64-100`).set('Authorization', coordinator());
    const [studentQuery] = Student.find.mock.calls[0];
    expect(studentQuery.studentId.test('64-10001')).toBe(true);
    expect(studentQuery.studentId.test('65-10001')).toBe(false);
  });

  it('finds a course code however it is typed', async () => {
    for (const typed of ['CSEN 301', 'csen 301', 'csen301', 'CSEN  301', 'sen 3']) {
      await request(app).get(`${URL}?q=${encodeURIComponent(typed)}`).set('Authorization', coordinator());
      const code = lastFilter().$or[0].courseCode;
      expect(code.test('CSEN 301'), typed).toBe(true);
      expect(code.test('MATH 201'), typed).toBe(false);
    }
  });

  it('matches text literally, so a typed symbol is not a pattern', async () => {
    await request(app).get(`${URL}?q=${encodeURIComponent('.*')}`).set('Authorization', coordinator());
    const code = lastFilter().$or[0].courseCode;
    expect(code.test('CSEN 301')).toBe(false);
    expect(code.test('a.*b')).toBe(true);
  });

  it('ignores a search of only spaces', async () => {
    await request(app).get(`${URL}?q=%20%20`).set('Authorization', coordinator());
    expect(lastFilter()).toEqual({});
    expect(Student.find).not.toHaveBeenCalled();
  });

  it('keeps an empty result for a search that matches nothing', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(chain([]));
    MandatoryRemovalRequest.countDocuments.mockResolvedValue(0);
    const res = await request(app).get(`${URL}?q=nobody`).set('Authorization', coordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(lastFilter().$or[1]).toEqual({ student: { $in: [] } });
  });
});

describe('REQ-067 filter by advisor, status and submission date', () => {
  it('filters by the advisor who sent the request', async () => {
    await request(app).get(`${URL}?advisorId=${ADVISOR_ID}`).set('Authorization', coordinator());
    expect(lastFilter()).toEqual({ requestedBy: ADVISOR_ID });
  });

  it('filters by status', async () => {
    for (const status of ['pending', 'approved', 'rejected']) {
      await request(app).get(`${URL}?status=${status}`).set('Authorization', coordinator());
      expect(lastFilter()).toEqual({ status });
    }
  });

  it('filters by submission date, counting the whole first and last day in Cairo time', async () => {
    await request(app).get(`${URL}?dateFrom=2026-11-01&dateTo=2026-11-03`).set('Authorization', coordinator());
    const { createdAt } = lastFilter();
    expect(createdAt.$gte.toISOString()).toBe('2026-10-31T22:00:00.000Z'); // 1 Nov 00:00 in Cairo (UTC+2)
    expect(createdAt.$lt.toISOString()).toBe('2026-11-03T22:00:00.000Z'); // 4 Nov 00:00: 3 Nov is included
  });

  it('accepts a start date alone, an end date alone, and the same day twice', async () => {
    await request(app).get(`${URL}?dateFrom=2026-11-01`).set('Authorization', coordinator());
    expect(Object.keys(lastFilter().createdAt)).toEqual(['$gte']);
    await request(app).get(`${URL}?dateTo=2026-11-03`).set('Authorization', coordinator());
    expect(Object.keys(lastFilter().createdAt)).toEqual(['$lt']);
    const res = await request(app).get(`${URL}?dateFrom=2026-11-03&dateTo=2026-11-03`).set('Authorization', coordinator());
    expect(res.status).toBe(200);
  });

  it('combines search and every filter', async () => {
    await request(app)
      .get(`${URL}?q=csen&advisorId=${ADVISOR_ID}&status=pending&dateFrom=2026-11-01`)
      .set('Authorization', coordinator());
    expect(lastFilter()).toMatchObject({ requestedBy: ADVISOR_ID, status: 'pending' });
    expect(lastFilter().createdAt.$gte).toBeInstanceOf(Date);
    expect(lastFilter().$or).toHaveLength(3);
  });

  it('refuses values that cannot be filters (400)', async () => {
    const bad = [
      'status=done',
      'advisorId=nope',
      'dateFrom=2026-02-30',
      'dateFrom=yesterday',
      'dateTo=03-11-2026',
      'dateFrom=2026-11-05&dateTo=2026-11-01',
      'page=0',
      'limit=500',
    ];
    for (const query of bad) {
      const res = await request(app).get(`${URL}?${query}`).set('Authorization', coordinator());
      expect(res.status, query).toBe(400);
    }
    expect(MandatoryRemovalRequest.find).not.toHaveBeenCalled();
  });

  it('says what is wrong with an end date before the start date', async () => {
    const res = await request(app).get(`${URL}?dateFrom=2026-11-05&dateTo=2026-11-01`).set('Authorization', coordinator());
    expect(res.body.details).toEqual([{ path: 'dateTo', message: 'The end date must not be before the start date' }]);
  });
});

describe('local days (Cairo)', () => {
  it('knows real calendar dates', () => {
    expect(isCalendarDate('2026-11-03')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('11/03/2026')).toBe(false);
  });

  it('starts a winter day two hours before midnight UTC', () => {
    expect(startOfLocalDay('2026-11-01').toISOString()).toBe('2026-10-31T22:00:00.000Z');
    expect(startOfNextLocalDay('2026-12-31').toISOString()).toBe('2026-12-31T22:00:00.000Z');
  });

  it('moves to the next month and year', () => {
    expect(startOfNextLocalDay('2026-11-30').toISOString()).toBe('2026-11-30T22:00:00.000Z');
    expect(startOfNextLocalDay('2026-12-31').toISOString()).toBe('2026-12-31T22:00:00.000Z');
  });
});
