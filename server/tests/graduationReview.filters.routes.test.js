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

// REQ-111 and 112: the filter, the search and the advisor list through the HTTP route.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), countDocuments: vi.fn(), distinct: vi.fn() },
}));

const BASE = '/api/graduation-reviews';
const id = (number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, '0'));
const VIEWER_ID = id(0x901);
const ADVISOR_ID = id(0x902);

const chain = (value) => {
  const q = { select: () => q, sort: () => q, skip: () => q, limit: () => q, populate: () => q, lean: async () => value };
  return q;
};
const as = (role) => {
  const user = { _id: VIEWER_ID, role, isActive: true, email: `${role}@guc.edu.eg`, fullName: 'Test User' };
  User.findById.mockResolvedValue(user);
  RevokedToken.exists.mockResolvedValue(null);
  return `Bearer ${signToken(user)}`;
};

beforeEach(() => {
  vi.clearAllMocks();
  GraduationPlan.find.mockReturnValue(chain([]));
  GraduationPlan.countDocuments.mockResolvedValue(0);
  GraduationPlan.distinct.mockResolvedValue([ADVISOR_ID]);
  Student.find.mockReturnValue(chain([]));
  User.find.mockReturnValue(chain([{ _id: ADVISOR_ID, fullName: 'Dr Omar', email: 'omar@guc.edu.eg' }]));
});

describe('GET /api/graduation-reviews filters and search', () => {
  it('passes the advisor and date filters to the query', async () => {
    const res = await request(app)
      .get(`${BASE}?advisor=${ADVISOR_ID}&submittedFrom=2026-10-01T00:00:00.000Z&status=submitted`)
      .set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    const filter = GraduationPlan.find.mock.calls[0][0];
    expect(String(filter.advisor)).toBe(String(ADVISOR_ID));
    expect(filter.status).toBe(GRADUATION_PLAN_STATUS.SUBMITTED);
    expect(filter.submittedAt.$gte).toEqual(new Date('2026-10-01T00:00:00.000Z'));
  });

  it('searches by text', async () => {
    const res = await request(app).get(`${BASE}?q=omar`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(Student.find).toHaveBeenCalled();
    expect(GraduationPlan.find.mock.calls[0][0].$or).toHaveLength(2);
  });

  it('answers 400 for a bad advisor id', async () => {
    const res = await request(app).get(`${BASE}?advisor=nope`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });

  it('answers 400 for a bad date', async () => {
    const res = await request(app).get(`${BASE}?submittedFrom=yesterday`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });

  it('answers 400 when the end date is before the start date', async () => {
    const res = await request(app)
      .get(`${BASE}?submittedFrom=2026-10-31T00:00:00.000Z&submittedTo=2026-10-01T00:00:00.000Z`)
      .set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/end date is before the start date/);
  });

  it('ignores the search and the dates for an advisor', async () => {
    const res = await request(app)
      .get(`${BASE}?q=omar&submittedFrom=2026-10-01T00:00:00.000Z`)
      .set('Authorization', as(ROLES.ADVISOR));
    expect(res.status).toBe(200);
    expect(Student.find).not.toHaveBeenCalled();
    expect(GraduationPlan.find.mock.calls[0][0]).toEqual({ status: { $ne: GRADUATION_PLAN_STATUS.DRAFT }, advisor: VIEWER_ID });
  });

  it('answers 400 for a search text over 100 characters', async () => {
    const res = await request(app).get(`${BASE}?q=${'a'.repeat(101)}`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/graduation-reviews/advisors', () => {
  it('lists the advisors for the coordinator', async () => {
    const res = await request(app).get(`${BASE}/advisors`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(res.body.data.items[0].fullName).toBe('Dr Omar');
  });

  it('answers 403 for an advisor', async () => {
    const res = await request(app).get(`${BASE}/advisors`).set('Authorization', as(ROLES.ADVISOR));
    expect(res.status).toBe(403);
  });

  it('answers 401 without a token', async () => {
    const res = await request(app).get(`${BASE}/advisors`);
    expect(res.status).toBe(401);
  });
});