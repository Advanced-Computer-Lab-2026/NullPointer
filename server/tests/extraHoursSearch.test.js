import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-085: the Coordinator searches extra-hours requests by student ID.
// Models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn() } }));

const URL = '/api/advising-schedules/extra-credit-requests';
const STUDENT_A = '64b0000000000000000000b1';
const STUDENT_B = '64b0000000000000000000b2';

const tokenFor = (role) => {
  const user = { _id: '64b000000000000000000013', role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};

// Student.find(...).select(...).lean()
const studentsFound = (list) => {
  const chain = { select: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(list) };
  Student.find.mockReturnValue(chain);
};
// AdvisingSchedule.find(...).populate(...)x3.lean()
const schedulesFound = (list) => {
  const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(list) };
  AdvisingSchedule.find.mockReturnValue(chain);
};

const scheduleFor = (studentProfileId, studentId, fullName) => ({
  _id: `64b0000000000000000000c${studentProfileId.slice(-1)}`,
  student: { _id: studentProfileId, studentId, user: { fullName, email: 'x@student.guc.edu.eg' } },
  term: { _id: '64b0000000000000000000a1', season: 'Winter', academicYear: '2026/2027' },
  extraCreditRequests: [
    {
      _id: `64b0000000000000000000d${studentProfileId.slice(-1)}`,
      requestedHours: 3,
      courses: [{ courseId: '64b0000000000000000000e1', code: 'CSEN 601', hours: 3, isRepeated: false }],
      requestedAt: new Date('2026-11-01T10:00:00Z'),
      decision: { status: 'pending' },
    },
  ],
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/advising-schedules/extra-credit-requests?studentId= (REQ-085)', () => {
  it('returns only the requests of the students whose ID matches', async () => {
    studentsFound([{ _id: STUDENT_A }]);
    schedulesFound([scheduleFor(STUDENT_A, '64-10001', 'Ahmed Hassan')]);

    const res = await request(app)
      .get(URL)
      .query({ studentId: '64-10001' })
      .set('Authorization', tokenFor('coordinator'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].student.studentId).toBe('64-10001');

    const studentFilter = Student.find.mock.calls[0][0];
    expect(studentFilter.studentId).toBeInstanceOf(RegExp);
    expect(studentFilter.studentId.test('64-10001')).toBe(true);
    expect(AdvisingSchedule.find).toHaveBeenCalledWith(
      expect.objectContaining({ student: { $in: [STUDENT_A] } }),
    );
  });

  it('matches part of a student ID', async () => {
    studentsFound([{ _id: STUDENT_A }, { _id: STUDENT_B }]);
    schedulesFound([
      scheduleFor(STUDENT_A, '64-10001', 'Ahmed Hassan'),
      scheduleFor(STUDENT_B, '64-10002', 'Mona Adel'),
    ]);

    const res = await request(app)
      .get(URL)
      .query({ studentId: '64-100' })
      .set('Authorization', tokenFor('coordinator'));

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    const regex = Student.find.mock.calls[0][0].studentId;
    expect(regex.test('64-10002')).toBe(true);
    expect(regex.test('55-12345')).toBe(false);
  });

  it('returns an empty list when no student has that ID', async () => {
    studentsFound([]);

    const res = await request(app)
      .get(URL)
      .query({ studentId: '99-99999' })
      .set('Authorization', tokenFor('coordinator'));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(AdvisingSchedule.find).not.toHaveBeenCalled();
  });

  it('lists every request when the search is empty', async () => {
    schedulesFound([scheduleFor(STUDENT_A, '64-10001', 'Ahmed Hassan')]);

    const res = await request(app)
      .get(URL)
      .query({ studentId: '' })
      .set('Authorization', tokenFor('coordinator'));

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(Student.find).not.toHaveBeenCalled();
    expect(AdvisingSchedule.find.mock.calls[0][0].student).toBeUndefined();
  });

  it('rejects a student ID with letters or symbols', async () => {
    const res = await request(app)
      .get(URL)
      .query({ studentId: '64-1.*' })
      .set('Authorization', tokenFor('coordinator'));

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(Student.find).not.toHaveBeenCalled();
  });

  // REQ-095 opened the list to Advisors and advising students; other roles are still refused
  it('is refused to normal students', async () => {
    const res = await request(app)
      .get(URL)
      .query({ studentId: '64-10001' })
      .set('Authorization', tokenFor('normal_student'));

    expect(res.status).toBe(403);
    expect(Student.find).not.toHaveBeenCalled();
  });

  it('needs a signed-in user', async () => {
    const res = await request(app).get(URL).query({ studentId: '64-10001' });
    expect(res.status).toBe(401);
  });
});
