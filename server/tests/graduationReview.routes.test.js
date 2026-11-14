import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-110: a Coordinator lists every submitted/accepted plan, an Advisor only their own; drafts are never shown.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), countDocuments: vi.fn() },
}));

const BASE = '/api/graduation-reviews';
const id = (number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, '0'));
const VIEWER_ID = id(0x901);
const OTHER_ADVISOR_ID = id(0x902);
const PLAN_ID = id(0x701);

// A lightweight Mongoose query mock with the methods the service uses.
const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    populate: () => query,
    lean: async () => value,
  };
  return query;
};

// Logs in as a user of that role: the token is real, the user lookup is mocked.
const as = (role) => {
  const user = { _id: VIEWER_ID, role, isActive: true, email: `${role}@guc.edu.eg`, fullName: 'Test User' };
  User.findById.mockResolvedValue(user);
  RevokedToken.exists.mockResolvedValue(null);
  return `Bearer ${signToken(user)}`;
};

const plan = (overrides = {}) => ({
  _id: PLAN_ID,
  status: GRADUATION_PLAN_STATUS.SUBMITTED,
  advisor: { _id: VIEWER_ID, fullName: 'Dr Omar' },
  student: { studentId: '67-10001', user: { fullName: 'Sara Ali' } },
  terms: [],
  history: [],
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  GraduationPlan.find.mockReturnValue(chain([plan()]));
  GraduationPlan.countDocuments.mockResolvedValue(1);
  GraduationPlan.findById.mockReturnValue(chain(plan()));
});

describe('GET /api/graduation-reviews', () => {
  it('answers 401 without a token', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
  });

  it.each([ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT, ROLES.ADMINISTRATOR])('answers 403 for %s', async (role) => {
    const res = await request(app).get(BASE).set('Authorization', as(role));
    expect(res.status).toBe(403);
  });

  it('lists the submitted plans for the coordinator, never drafts', async () => {
    const res = await request(app).get(BASE).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.meta.total).toBe(1);
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: { $ne: GRADUATION_PLAN_STATUS.DRAFT } });
  });

  it('lists only the advisor’s own plans', async () => {
    const res = await request(app).get(BASE).set('Authorization', as(ROLES.ADVISOR));
    expect(res.status).toBe(200);
    const filter = GraduationPlan.find.mock.calls[0][0];
    expect(String(filter.advisor)).toBe(String(VIEWER_ID));
    expect(filter.status).toEqual({ $ne: GRADUATION_PLAN_STATUS.DRAFT });
  });

  it('applies the status filter', async () => {
    const res = await request(app).get(`${BASE}?status=accepted`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: GRADUATION_PLAN_STATUS.ACCEPTED });
  });

  it('returns an empty list for status=draft without querying', async () => {
    const res = await request(app).get(`${BASE}?status=draft`).set('Authorization', as(ROLES.ADVISOR));
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(GraduationPlan.find).not.toHaveBeenCalled();
  });

  it('answers 400 for an unknown status', async () => {
    const res = await request(app).get(`${BASE}?status=bogus`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/graduation-reviews/:id', () => {
  it('answers 401 without a token', async () => {
    const res = await request(app).get(`${BASE}/${PLAN_ID}`);
    expect(res.status).toBe(401);
  });

  it('answers 403 for a student', async () => {
    const res = await request(app).get(`${BASE}/${PLAN_ID}`).set('Authorization', as(ROLES.ADVISING_STUDENT));
    expect(res.status).toBe(403);
  });

  it('returns the plan to the coordinator', async () => {
    const res = await request(app).get(`${BASE}/${PLAN_ID}`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(200);
    expect(res.body.data.plan.status).toBe(GRADUATION_PLAN_STATUS.SUBMITTED);
  });

  it('returns an advisor their own plan', async () => {
    const res = await request(app).get(`${BASE}/${PLAN_ID}`).set('Authorization', as(ROLES.ADVISOR));
    expect(res.status).toBe(200);
  });

  it('answers 404 for another advisor’s plan', async () => {
    GraduationPlan.findById.mockReturnValue(chain(plan({ advisor: { _id: OTHER_ADVISOR_ID } })));
    const res = await request(app).get(`${BASE}/${PLAN_ID}`).set('Authorization', as(ROLES.ADVISOR));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Graduation plan not found');
  });

  it('answers 404 for a draft, even for the coordinator', async () => {
    GraduationPlan.findById.mockReturnValue(chain(plan({ status: GRADUATION_PLAN_STATUS.DRAFT })));
    const res = await request(app).get(`${BASE}/${PLAN_ID}`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(404);
  });

  it('answers 404 when the plan does not exist', async () => {
    GraduationPlan.findById.mockReturnValue(chain(null));
    const res = await request(app).get(`${BASE}/${PLAN_ID}`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(404);
  });

  it('answers 400 for an invalid id', async () => {
    const res = await request(app).get(`${BASE}/not-an-id`).set('Authorization', as(ROLES.COORDINATOR));
    expect(res.status).toBe(400);
  });
});