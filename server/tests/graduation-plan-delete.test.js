import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import {
  ADVISOR_ID,
  OTHER_ADVISOR_ID,
  PLAN_ID,
  chain,
  draftPlan,
  id,
} from './helpers/graduationPlan.fixtures.js';

// REQ-105: an advisor deletes a graduation plan they created while it is still a draft. Like the other route tests,
// the models are mocked, so no database is needed; the route, validation, controller and service are the real ones.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findById: vi.fn(), findOneAndDelete: vi.fn() },
}));

const BASE = '/api/graduation-plan-deletes';

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const remove = (auth, planId = PLAN_ID) =>
  request(app).delete(`${BASE}/${planId}`).set('Authorization', auth);

// The plan store of the test: findOneAndDelete removes the plan only when the filter matches it, like MongoDB.
let stored;

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  stored = { ...draftPlan };
  GraduationPlan.findById.mockImplementation(() => chain(stored));
  GraduationPlan.findOneAndDelete.mockImplementation(async (filter) => {
    const matches =
      stored &&
      String(stored._id) === String(filter._id) &&
      String(stored.advisor) === String(filter.advisor) &&
      stored.status === filter.status;
    if (!matches) return null;
    const removed = stored;
    stored = null;
    return removed;
  });
});

describe('DELETE /api/graduation-plan-deletes/:id (REQ-105)', () => {
  it('deletes the draft and answers { success: true, data: { deleted: true } }', async () => {
    const res = await remove(login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { deleted: true } });
    // Only a draft of this advisor is deleted, and the plan is gone.
    expect(GraduationPlan.findOneAndDelete).toHaveBeenCalledWith({
      _id: PLAN_ID,
      advisor: ADVISOR_ID,
      status: 'draft',
    });
    expect(stored).toBeNull();
  });

  it('404 when another advisor tries it (a draft is private), and the plan is not deleted', async () => {
    const res = await remove(login(ROLES.ADVISOR, OTHER_ADVISOR_ID));

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Graduation plan not found');
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
    expect(stored).not.toBeNull();
  });

  it('404 for a plan that does not exist', async () => {
    stored = null;
    const res = await remove(login(ROLES.ADVISOR), id(0x999));

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Graduation plan not found');
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
  });

  it('400 for an id that is not an id, like updating does', async () => {
    const res = await remove(login(ROLES.ADVISOR), 'not-an-id');

    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'id',
      message: 'Graduation plan is not a valid id',
    });
    expect(GraduationPlan.findById).not.toHaveBeenCalled();
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
  });

  it('409 for a submitted plan, and the plan is not deleted', async () => {
    stored = { ...draftPlan, status: 'submitted' };
    const res = await remove(login(ROLES.ADVISOR));

    expect(res.status).toBe(409);
    expect(res.body.message).toBe('A submitted plan cannot be deleted');
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
    expect(stored).not.toBeNull();
  });

  it('409 when the plan was submitted a moment after it was read', async () => {
    GraduationPlan.findOneAndDelete.mockResolvedValue(null);
    const res = await remove(login(ROLES.ADVISOR));

    expect(res.status).toBe(409);
    expect(res.body.message).toBe('A submitted plan cannot be deleted');
  });

  it('401 without a login', async () => {
    const res = await request(app).delete(`${BASE}/${PLAN_ID}`);

    expect(res.status).toBe(401);
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
    '403 for a %s',
    async (role) => {
      const res = await remove(login(role));

      expect(res.status).toBe(403);
      expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
      expect(stored).not.toBeNull();
    },
  );
});
