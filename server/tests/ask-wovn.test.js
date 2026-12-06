import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import { signToken } from '../src/utils/jwt.js';
import { getMyWeeklySchedule } from '../src/services/schedule.service.js';
import { filterAdvisingStudents } from '../src/services/advisingStudents.service.js';

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/services/schedule.service.js', () => ({ getMyWeeklySchedule: vi.fn() }));
vi.mock('../src/services/advisingStudents.service.js', () => ({ filterAdvisingStudents: vi.fn() }));
vi.mock('../src/services/dashboard.service.js', () => ({
  REQUEST_TYPE_KEYS: [],
  UNASSIGNED_ADVISOR: 'none',
  getPendingWorkSummary: vi.fn(),
  listPendingWorkStudents: vi.fn(),
}));
vi.mock('../src/services/financialRecord.service.js', () => ({ listFinancialRecords: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({
  listMyNotifications: vi.fn(),
  notifyEvent: vi.fn(),
}));

const user = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role: 'normal_student', isActive: true };
const token = () => `Bearer ${signToken(user)}`;

beforeEach(() => {
  vi.clearAllMocks();
  User.findById.mockResolvedValue(user);
});

describe('Ask Wovn route', () => {
  it('requires an authenticated account and a question', async () => {
    expect((await request(app).post('/api/ask-wovn').send({ question: 'Next lab?' })).status).toBe(
      401,
    );
    expect(
      (
        await request(app)
          .post('/api/ask-wovn')
          .set('Authorization', token())
          .send({ question: '' })
      ).status,
    ).toBe(400);
  });

  it('executes a permitted read service and returns its page link', async () => {
    getMyWeeklySchedule.mockResolvedValue({ days: [] });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'tool', name: 'my_schedule', id: 'call_1' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'answer', content: 'Your lab is on Sunday.' }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Next lab?' });
    expect(response.status).toBe(200);
    expect(getMyWeeklySchedule).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'normal_student' }),
    );
    expect(response.body.data.sources).toEqual(['/my-schedule']);
    expect(response.body.data.answer).toContain('(/my-schedule)');
    fetchMock.mockRestore();
  });

  it('rejects a tool outside the logged-in role', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ type: 'tool', name: 'financial_records', id: 'call_2' }),
    });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Show finances' });
    expect(response.status).toBe(503);
    expect(getMyWeeklySchedule).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });

  it('scopes advisor payment results to the current advisor', async () => {
    user.role = 'advisor';
    filterAdvisingStudents.mockResolvedValue([]);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'tool', name: 'my_students_payment', id: 'call_3' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'answer', content: 'None.' }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Who is waiting on payment?' });
    expect(response.status).toBe(200);
    expect(filterAdvisingStudents).toHaveBeenCalledTimes(2);
    for (const [filters] of filterAdvisingStudents.mock.calls) {
      expect(filters.advisor).toBe(String(user._id));
    }
    fetchMock.mockRestore();
    user.role = 'normal_student';
  });
});
