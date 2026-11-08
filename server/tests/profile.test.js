import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { buildProfile } from '../src/services/profile.service.js';
import { ROLES } from '../src/config/constants.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));

const makeUser = (overrides = {}) => ({
  _id: '64b000000000000000000001',
  email: 'advisor1@guc.edu.eg',
  fullName: 'Hana Adel',
  role: ROLES.ADVISOR,
  isActive: true,
  ...overrides,
});

const makeStudentDoc = (overrides = {}) => ({
  studentId: '64-12345',
  major: 'CS',
  currentSemester: 5,
  academicStanding: 'Good Academic Standing',
  workflowStatus: 'Schedule Assigned',
  advisor: { fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
  ...overrides,
});

// Student.findOne(...).populate(...).lean() resolves to `doc`.
const studentFindReturns = (doc) =>
  Student.findOne.mockReturnValue({
    populate: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(doc) }),
  });

const getProfile = (user) =>
  request(app)
    .get('/api/profile')
    .set('Authorization', `Bearer ${signToken(user)}`);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
});

describe('buildProfile (REQ-004)', () => {
  it('gives staff only name, email and role', () => {
    const user = makeUser({ role: ROLES.ADMINISTRATOR, email: 'admin@guc.edu.eg' });
    expect(buildProfile(user, null)).toEqual({
      fullName: 'Hana Adel',
      email: 'admin@guc.edu.eg',
      role: ROLES.ADMINISTRATOR,
      student: null,
    });
  });

  it('shows an advising student with advisor and schedule status', () => {
    const user = makeUser({ role: ROLES.ADVISING_STUDENT, email: 'a@student.guc.edu.eg' });
    const { student } = buildProfile(user, makeStudentDoc());
    expect(student.studentType).toBe('advising');
    expect(student.studentId).toBe('64-12345');
    expect(student.major).toBe('CS');
    expect(student.advisor).toEqual({ fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' });
    expect(student.scheduleStatus).toBe('Schedule Assigned');
  });

  it('never shows an advisor for a normal student', () => {
    const user = makeUser({ role: ROLES.NORMAL_STUDENT, email: 's@student.guc.edu.eg' });
    const { student } = buildProfile(user, makeStudentDoc());
    expect(student.studentType).toBe('normal');
    expect(student.advisor).toBeNull();
  });

  it('handles an advising student without advisor, major or workflow status', () => {
    const user = makeUser({ role: ROLES.ADVISING_STUDENT, email: 'o@student.guc.edu.eg' });
    const { student } = buildProfile(
      user,
      makeStudentDoc({ advisor: undefined, major: undefined, workflowStatus: undefined }),
    );
    expect(student.advisor).toBeNull();
    expect(student.major).toBeNull();
    expect(student.scheduleStatus).toBe('Not Started');
  });

  it('returns student null when a student user has no Student record', () => {
    const user = makeUser({ role: ROLES.NORMAL_STUDENT, email: 'x@student.guc.edu.eg' });
    expect(buildProfile(user, null).student).toBeNull();
  });
});

describe('GET /api/profile (REQ-004)', () => {
  it('rejects a request without a token with 401', async () => {
    const res = await request(app).get('/api/profile');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('returns only name, email and role for an advisor and does not query Student', async () => {
    const user = makeUser();
    User.findById.mockResolvedValue(user);
    const res = await getProfile(user);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg', role: 'advisor', student: null },
    });
    expect(Student.findOne).not.toHaveBeenCalled();
  });

  it('returns the student section for an advising student, looked up by the token user only', async () => {
    const user = makeUser({
      _id: '64b000000000000000000002',
      role: ROLES.ADVISING_STUDENT,
      email: 'ahmed@student.guc.edu.eg',
      fullName: 'Ahmed Hassan',
    });
    User.findById.mockResolvedValue(user);
    studentFindReturns(makeStudentDoc());
    const res = await getProfile(user);
    expect(res.status).toBe(200);
    expect(Student.findOne).toHaveBeenCalledWith({ user: '64b000000000000000000002' });
    expect(res.body.data.role).toBe('advising_student');
    expect(res.body.data.student.studentType).toBe('advising');
    expect(res.body.data.student.advisor.fullName).toBe('Hana Adel');
  });

  it('has no route that takes another user id', async () => {
    const user = makeUser();
    User.findById.mockResolvedValue(user);
    const res = await request(app)
      .get('/api/profile/64b0000000000000000000ff')
      .set('Authorization', `Bearer ${signToken(user)}`);
    expect(res.status).toBe(404);
  });
});
