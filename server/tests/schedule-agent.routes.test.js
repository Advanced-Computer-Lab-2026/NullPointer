import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import { signToken } from '../src/utils/jwt.js';
import * as service from '../src/services/scheduleAgent.service.js';

// Schedule agent (extra feature) endpoints: Advisor only, input validation, and the service calls. The service itself
// is tested in schedule-agent-service.test.js and the rules in schedule-agent-engine.test.js.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/services/scheduleAgent.service.js', () => ({
  openConversation: vi.fn(),
  clearConversation: vi.fn(),
  autoBuild: vi.fn(),
  sendMessage: vi.fn(),
  decideAction: vi.fn(),
}));

const ADVISOR_ID = '64b000000000000000000011';
const BASE = '/api/schedule-agent/students/64-10001';
const ACTION_ID = '0b9f7c4e-3f3a-4a8e-9d7e-2b1f5c6d7e8f';
const conversation = { id: 'c1', messages: [], pendingAction: null, agentAvailable: true };

const tokenFor = (role, _id = ADVISOR_ID) => {
  User.findById.mockResolvedValue({ _id, role, isActive: true });
  return `Bearer ${signToken({ _id, role })}`;
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(service)) fn.mockResolvedValue?.(conversation);
});

describe('schedule agent endpoints', () => {
  it('needs a signed-in user', async () => {
    const res = await request(app).get(`${BASE}/conversation`);
    expect(res.status).toBe(401);
  });

  it.each(['coordinator', 'administrator', 'advising_student', 'normal_student'])(
    'refuses a %s (Advisor only)',
    async (role) => {
      const res = await request(app)
        .get(`${BASE}/conversation`)
        .set('Authorization', tokenFor(role));
      expect(res.status).toBe(403);
      expect(service.openConversation).not.toHaveBeenCalled();
    },
  );

  it('opens the conversation for the advisor', async () => {
    const res = await request(app)
      .get(`${BASE}/conversation`)
      .set('Authorization', tokenFor('advisor'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: conversation });
    expect(service.openConversation).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'advisor' }),
      '64-10001',
    );
  });

  it('refuses a student ID that is not one', async () => {
    const res = await request(app)
      .get('/api/schedule-agent/students/abc/conversation')
      .set('Authorization', tokenFor('advisor'));
    expect(res.status).toBe(400);
  });

  it('builds a proposal automatically', async () => {
    const res = await request(app)
      .post(`${BASE}/auto-build`)
      .set('Authorization', tokenFor('advisor'));
    expect(res.status).toBe(200);
    expect(service.autoBuild).toHaveBeenCalledWith(expect.anything(), '64-10001');
  });

  it('sends a question, trimmed', async () => {
    const res = await request(app)
      .post(`${BASE}/messages`)
      .set('Authorization', tokenFor('advisor'))
      .send({ text: '  Can I swap CSEN 501 for CSEN 601?  ' });
    expect(res.status).toBe(200);
    expect(service.sendMessage).toHaveBeenCalledWith(
      expect.anything(),
      '64-10001',
      'Can I swap CSEN 501 for CSEN 601?',
    );
  });

  it('refuses an empty or too long question', async () => {
    const empty = await request(app)
      .post(`${BASE}/messages`)
      .set('Authorization', tokenFor('advisor'))
      .send({ text: '   ' });
    expect(empty.status).toBe(400);
    const long = await request(app)
      .post(`${BASE}/messages`)
      .set('Authorization', tokenFor('advisor'))
      .send({ text: 'x'.repeat(2001) });
    expect(long.status).toBe(400);
    expect(service.sendMessage).not.toHaveBeenCalled();
  });

  it('confirms or cancels a prepared change', async () => {
    const res = await request(app)
      .post(`${BASE}/actions/${ACTION_ID}`)
      .set('Authorization', tokenFor('advisor'))
      .send({ decision: 'confirm' });
    expect(res.status).toBe(200);
    expect(service.decideAction).toHaveBeenCalledWith(
      expect.anything(),
      '64-10001',
      ACTION_ID,
      'confirm',
    );
  });

  it('refuses an unknown decision or change id', async () => {
    const bad = await request(app)
      .post(`${BASE}/actions/${ACTION_ID}`)
      .set('Authorization', tokenFor('advisor'))
      .send({ decision: 'apply' });
    expect(bad.status).toBe(400);
    const badId = await request(app)
      .post(`${BASE}/actions/not-a-uuid`)
      .set('Authorization', tokenFor('advisor'))
      .send({ decision: 'confirm' });
    expect(badId.status).toBe(400);
  });

  it('clears the conversation', async () => {
    const res = await request(app)
      .delete(`${BASE}/conversation`)
      .set('Authorization', tokenFor('advisor'));
    expect(res.status).toBe(200);
    expect(service.clearConversation).toHaveBeenCalled();
  });

  it("passes the service errors on (for example another advisor's student)", async () => {
    const { ApiError } = await import('../src/utils/ApiError.js');
    service.openConversation.mockRejectedValue(
      ApiError.forbidden('You can only work on schedules of advising students assigned to you'),
    );
    const res = await request(app)
      .get(`${BASE}/conversation`)
      .set('Authorization', tokenFor('advisor'));
    expect(res.status).toBe(403);
    expect(res.body.message).toContain('assigned to you');
  });
});
