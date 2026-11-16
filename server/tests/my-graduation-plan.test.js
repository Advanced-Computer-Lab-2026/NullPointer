import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-114: an advising student sees only their own ACCEPTED graduation plan.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({ default: { findOne: vi.fn() } }));

const URL = '/api/my-graduation-plan';
const id = (number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, '0'));
const VIEWER_ID = id(0x901);
const STUDENT_ID = id(0x501);
const PLAN_ID = id(0x701);

const chain = (value) => {
  const q = { select: () => q, sort: () => q, populate: () => q, lean: async () => value };
  return q;
};
const as = (role) => {
  const user = { _id: VIEWER_ID, role, isActive: true, email: `${role}@guc.edu.eg`, fullName: 'Test User' };
  User.findById.mockResolvedValue(user);
  RevokedToken.exists.mockResolvedValue(null);
  return `Bearer ${signToken(user)}`;
};

const accepted = {
  _id: PLAN_ID,
  status: GRADUATION_PLAN_STATUS.ACCEPTED,
  advisor: { fullName: 'Dr Omar' },
  decidedBy: { fullName: 'Karim Coordinator' },
  submittedAt: new Date('2026-11-09T12:00:00Z'),
  decidedAt: new Date('2026-11-10T12:00:00Z'),
  responseNote: 'Looks complete',
  exitExamRequest: { courseCode: 'CSEN 604' },
  terms: [
    { order: 2, season: 'Summer', semester: 10, courseCodes: ['CSEN 1003'], creditHours: 4 },
    { order: 1, season: 'Spring', semester: 10, courseCodes: ['CSEN 1001', 'CSEN 1002'], creditHours: 8 },
  ],
  history: [{ status: 'submitted', note: 'internal' }],
  student: STUDENT_ID,
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID }));
  GraduationPlan.findOne.mockReturnValue(chain(accepted));
});

describe('GET /api/my-graduation-plan', () => {
  it('answers 401 without a token', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])('answers 403 for %s', async (role) => {
    const res = await request(app).get(URL).set('Authorization', as(role));
    expect(res.status).toBe(403);
  });

  it('returns the student’s own accepted plan, terms in order', async () => {
    const res = await request(app).get(URL).set('Authorization', as(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    const { plan } = res.body.data;
    expect(plan.advisor).toBe('Dr Omar');
    expect(plan.acceptedBy).toBe('Karim Coordinator');
    expect(plan.note).toBe('Looks complete');
    expect(plan.exitExamCourse).toBe('CSEN 604');
    expect(plan.terms.map((term) => term.season)).toEqual(['Spring', 'Summer']);
  });

  it('asks only for the student’s own plan with the accepted status', async () => {
    await request(app).get(URL).set('Authorization', as(ROLES.ADVISING_STUDENT));
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({ student: STUDENT_ID, status: GRADUATION_PLAN_STATUS.ACCEPTED });
  });

  it('does not return the history or other internal fields', async () => {
    const res = await request(app).get(URL).set('Authorization', as(ROLES.ADVISING_STUDENT));
    expect(res.body.data.plan.history).toBeUndefined();
    expect(res.body.data.plan.decidedBy).toBeUndefined();
    expect(res.body.data.plan.student).toBeUndefined();
  });

  it('returns plan null while no plan is accepted (a draft or submitted plan stays hidden)', async () => {
    GraduationPlan.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(URL).set('Authorization', as(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toBeNull();
  });

  it('returns plan null for a user without a student profile', async () => {
    Student.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(URL).set('Authorization', as(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toBeNull();
    expect(GraduationPlan.findOne).not.toHaveBeenCalled();
  });
});
