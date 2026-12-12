import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { getMyWeeklySchedule } from '../src/services/schedule.service.js';
import { filterAdvisingStudents } from '../src/services/advisingStudents.service.js';
import { listTerms } from '../src/services/term.service.js';
import { listOfferings } from '../src/services/offering.service.js';
import { listUsers, setAccountStatus } from '../src/services/users.service.js';
import { countMyUnread, markAllAsRead } from '../src/services/notification.service.js';
import { getSwapDestinations } from '../src/services/swapDestination.service.js';
import { createSwapRequest } from '../src/services/swapRequest.service.js';
import {
  getSlotChangeOptions,
  createSlotChangeRequest,
} from '../src/services/slotChangeRequest.service.js';
import { getDraft, markReadyForReview } from '../src/services/advisingSchedule.service.js';
import {
  getRequest as getExtraHoursRequest,
  decideRequest as decideExtraHoursRequest,
} from '../src/services/extraHours.service.js';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env.js';

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({
  default: { exists: vi.fn(async () => null), create: vi.fn(async () => ({})) },
}));
vi.mock('../src/services/schedule.service.js', () => ({ getMyWeeklySchedule: vi.fn() }));
vi.mock('../src/services/advisingStudents.service.js', () => ({ filterAdvisingStudents: vi.fn() }));
vi.mock('../src/services/dashboard.service.js', () => ({
  REQUEST_TYPE_KEYS: [],
  UNASSIGNED_ADVISOR: 'none',
  getPendingWorkSummary: vi.fn(),
  listPendingWorkStudents: vi.fn(),
}));
vi.mock('../src/services/financialRecord.service.js', () => ({ listFinancialRecords: vi.fn() }));
vi.mock('../src/services/term.service.js', () => ({ listTerms: vi.fn() }));
vi.mock('../src/services/offering.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  listOfferings: vi.fn(),
}));
vi.mock('../src/services/users.service.js', () => ({
  listUsers: vi.fn(),
  setAccountStatus: vi.fn(),
  toAccount: (account) => ({
    id: String(account._id),
    fullName: account.fullName,
    email: account.email,
    role: account.role,
    isActive: account.isActive,
  }),
}));
vi.mock('../src/services/notification.service.js', () => ({
  listMyNotifications: vi.fn(),
  countMyUnread: vi.fn(),
  markAllAsRead: vi.fn(),
  notifyEvent: vi.fn(),
}));
vi.mock('../src/services/swapDestination.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getSwapDestinations: vi.fn(),
}));
vi.mock('../src/services/swapRequest.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createSwapRequest: vi.fn(),
}));
vi.mock('../src/services/slotChangeRequest.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getSlotChangeOptions: vi.fn(),
  createSlotChangeRequest: vi.fn(),
}));
vi.mock('../src/services/advisingSchedule.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getDraft: vi.fn(),
  markReadyForReview: vi.fn(),
}));
vi.mock('../src/services/extraHours.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getRequest: vi.fn(),
  decideRequest: vi.fn(),
}));

const user = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role: 'normal_student', isActive: true };
const token = () => `Bearer ${signToken(user)}`;

beforeEach(() => {
  vi.clearAllMocks();
  user.role = 'normal_student';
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

  // Keep a trace ID and field path when stored chat history fails before model execution.
  it('traces invalid blank assistant history at the route boundary', async () => {
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Try again', history: [{ type: 'assistant', content: '' }] });
    expect(response.status).toBe(400);
    expect(response.headers['x-ask-wovn-trace-id']).toBeTruthy();
    expect(response.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'history.0.content' })]),
    );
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
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).traceId).toBe(
      response.headers['x-ask-wovn-trace-id'],
    );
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

  // Keep the provider's structured failure available to the caller for diagnosis.
  it('includes upstream provider diagnostics when the AI service fails', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        error: 'model_unavailable',
        provider: 'anthropic',
        status: 400,
        code: 'invalid_request_error',
        description: 'Unknown model',
      }),
    });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'List the current term courses' });
    expect(response.status).toBe(503);
    expect(response.body.details).toEqual({
      traceId: response.headers['x-ask-wovn-trace-id'],
      aiServiceStatus: 503,
      error: 'model_unavailable',
      provider: 'anthropic',
      providerStatus: 400,
      code: 'invalid_request_error',
      description: 'Unknown model',
    });
    fetchMock.mockRestore();
  });

  // Reject blank model output before it can become an empty success bubble and invalid history.
  it('reports an empty model answer with its trace ID', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ type: 'answer', content: '   ' }),
    });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'List courses' });
    expect(response.status).toBe(503);
    expect(response.body.details).toEqual({
      traceId: response.headers['x-ask-wovn-trace-id'],
      code: 'empty_model_answer',
      step: 1,
    });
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

  it('returns model clarification without a source query', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ type: 'answer', content: 'Which account do you want to deactivate?' }),
    });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Deactivate an account' });
    expect(response.status).toBe(200);
    expect(response.body.data.answer).toBe('Which account do you want to deactivate?');
    fetchMock.mockRestore();
  });

  it('passes prior chat text to the model and rejects oversized history', async () => {
    user.role = 'administrator';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ type: 'answer', content: 'I can look up Ziad Emad again.' }),
    });
    const history = [
      { type: 'user', content: 'List all inactive accounts' },
      { type: 'assistant', content: 'Ziad Emad is inactive.' },
    ];
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Reactivate that account', history });
    expect(response.status).toBe(200);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.messages).toEqual([
      { type: 'user', content: 'List all inactive accounts' },
      { type: 'assistant_text', content: 'Ziad Emad is inactive.' },
      { type: 'user', content: 'Reactivate that account' },
    ]);
    const oversized = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Again', history: Array.from({ length: 13 }, () => history[0]) });
    expect(oversized.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it('uses follow-up context to find the current account before an activation preview', async () => {
    user.role = 'administrator';
    const target = {
      _id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      fullName: 'Ziad Emad',
      email: 'ziad@example.test',
      role: 'advising_student',
      isActive: false,
      statusChangedAt: new Date('2026-09-01T06:00:00.000Z'),
    };
    User.findById.mockImplementation(async (id) =>
      String(id) === String(user._id) ? user : target,
    );
    listUsers.mockResolvedValue({ items: [target], meta: { page: 1, pages: 1, total: 1 } });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: 'accounts',
          id: 'call_search',
          arguments: { search: 'Ziad Emad', status: 'inactive' },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: 'propose_account_status',
          id: 'call_preview',
          arguments: { targetId: String(target._id), isActive: true },
        }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({
        question: 'Reactivate that account',
        history: [
          { type: 'user', content: 'List all inactive accounts' },
          {
            type: 'assistant',
            content: 'There is 1 inactive account: Ziad Emad (ziad@example.test).',
          },
        ],
      });
    expect(response.status).toBe(200);
    expect(listUsers).toHaveBeenCalledWith({
      search: 'Ziad Emad',
      status: 'inactive',
      page: 1,
      limit: 20,
    });
    expect(response.body.data.confirmation.summary).toContain('Activate Ziad Emad');
    expect(setAccountStatus).not.toHaveBeenCalled();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages[1]).toEqual({
      type: 'assistant_text',
      content: 'There is 1 inactive account: Ziad Emad (ziad@example.test).',
    });
    fetchMock.mockRestore();
  });

  it('offers different read tools to each logged-in role', async () => {
    const expected = {
      normal_student: ['my_swap_terms', 'swap_destinations'],
      advising_student: ['my_wallet', 'my_preferences'],
      advisor: ['advising_students', 'extra_hours_requests'],
      coordinator: ['students', 'schedule_activity'],
      administrator: ['academic_terms', 'accounts', 'courses', 'offerings'],
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ type: 'answer', content: 'I can help with your available pages.' }),
    });
    for (const [role, names] of Object.entries(expected)) {
      user.role = role;
      const response = await request(app)
        .post('/api/ask-wovn')
        .set('Authorization', token())
        .send({ question: 'What can you do?' });
      expect(response.status).toBe(200);
      const payload = JSON.parse(fetchMock.mock.calls.at(-1)[1].body);
      const offered = payload.tools.map((tool) => tool.name);
      for (const name of names) expect(offered).toContain(name);
      if (role !== 'administrator') expect(offered).not.toContain('propose_account_status');
    }
    fetchMock.mockRestore();
  });

  it('returns argument feedback to the model and retries without executing the invalid read', async () => {
    user.role = 'administrator';
    listTerms.mockResolvedValue({ items: [], meta: { page: 1, pages: 0, total: 0 } });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: 'academic_terms',
          id: 'call_bad',
          arguments: { page: -1 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: 'academic_terms',
          id: 'call_good',
          arguments: { page: 1 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'answer', content: 'No terms found.' }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Show terms' });
    expect(response.status).toBe(200);
    expect(listTerms).toHaveBeenCalledExactlyOnceWith({ page: 1, limit: 20 });
    const retryPayload = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(retryPayload.messages[2].content).toContain('invalid_arguments');
    fetchMock.mockRestore();
  });

  it.each([
    ['offerings', 'Winter 2026/2027', 'Winter', '2026/2027'],
    ['courses', 'Spring 2027/2028', 'Spring', '2027/2028'],
    ['offerings', 'summer 2028/2029', 'Summer', '2028/2029'],
    ['courses', 'Winter 2025/2026', 'Winter', '2025/2026'],
  ])('resolves %s for %s using the stored term', async (toolName, label, season, academicYear) => {
    user.role = 'administrator';
    const termId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const termLookup = vi.spyOn(Term, 'findOne').mockResolvedValue({ _id: termId });
    listOfferings.mockResolvedValue({ offerings: [], meta: { page: 1, pages: 0, total: 0 } });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: toolName,
          id: 'call_offerings',
          arguments: { term: label },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'answer', content: 'No offerings.' }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: `What courses are present in the ${label} term?` });
    expect(response.status).toBe(200);
    expect(termLookup).toHaveBeenCalledWith({ season, academicYear });
    expect(listOfferings).toHaveBeenCalledWith({ term: termId, page: 1, limit: 100 });
    expect(response.body.data.sources).toEqual(['/offerings']);
    fetchMock.mockRestore();
    termLookup.mockRestore();
  });

  // Keep term course lists compact while retaining full offering details on explicit request.
  it.each([
    ['summary', 100],
    ['full', 20],
  ])('returns %s offering detail to the model', async (detail, limit) => {
    user.role = 'administrator';
    const termId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const offering = {
      course: { code: 'CSEN 401', name: 'Computer Architecture' },
      isPublished: true,
      instructors: ['Dr Example'],
      slots: [{ type: 'lecture', room: 'C1.101' }],
    };
    const termLookup = vi.spyOn(Term, 'findOne').mockResolvedValue({ _id: termId });
    listOfferings.mockResolvedValue({
      offerings: [offering],
      meta: { page: 1, limit, total: 1, pages: 1 },
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: 'offerings',
          id: 'call_offerings',
          arguments: { term: 'Winter 2026/2027', detail },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'answer', content: 'Found one offering.' }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Show offerings' });
    expect(response.status).toBe(200);
    expect(listOfferings).toHaveBeenCalledWith({ term: termId, page: 1, limit });
    const modelPayload = JSON.parse(fetchMock.mock.calls[1][1].body);
    const toolData = JSON.parse(modelPayload.messages[2].content);
    expect(toolData.offerings[0].course).toEqual(offering.course);
    expect(toolData.offerings[0].slots).toEqual(detail === 'full' ? offering.slots : undefined);
    fetchMock.mockRestore();
    termLookup.mockRestore();
  });

  it('passes validated search arguments to the read service', async () => {
    user.role = 'administrator';
    listUsers.mockResolvedValue({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: 'tool',
          name: 'accounts',
          id: 'call_search',
          arguments: { search: 'Mariam', page: 1 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ type: 'answer', content: 'No matching accounts.' }),
      });
    const response = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Find Mariam' });
    expect(response.status).toBe(200);
    expect(listUsers).toHaveBeenCalledWith({ search: 'Mariam', page: 1, limit: 20 });
    const secondPayload = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(secondPayload.messages[1].toolCall.arguments).toEqual({ search: 'Mariam', page: 1 });
    fetchMock.mockRestore();
  });

  it('previews an account change and only writes after a separate confirmation', async () => {
    user.role = 'administrator';
    const target = {
      _id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      fullName: 'Demo Account',
      email: 'demo@guc.edu.eg',
      role: 'advisor',
      isActive: true,
      statusChangedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    User.findById.mockImplementation(async (id) =>
      String(id) === String(user._id) ? user : target,
    );
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'tool',
        name: 'propose_account_status',
        id: 'call_preview',
        arguments: { targetId: String(target._id), isActive: false },
      }),
    });
    const preview = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Deactivate Demo Account' });
    expect(preview.status).toBe(200);
    expect(preview.body.data.confirmation.summary).toContain('Demo Account');
    expect(setAccountStatus).not.toHaveBeenCalled();
    setAccountStatus.mockImplementation(async () => {
      target.isActive = false;
      target.statusChangedAt = new Date('2026-01-02T00:00:00.000Z');
      return { fullName: target.fullName, isActive: false };
    });
    const confirmed = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(confirmed.status).toBe(200);
    expect(setAccountStatus).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'administrator' }),
      String(target._id),
      false,
    );
    expect(confirmed.body.data.answer).toContain('now inactive');
    const replay = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(replay.status).toBe(409);
    target.isActive = true;
    const flippedBack = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(flippedBack.status).toBe(409);
    expect(setAccountStatus).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it('rejects tampered, expired and wrong-role confirmations', async () => {
    user.role = 'administrator';
    const expired = jwt.sign(
      { targetId: 'bbbbbbbbbbbbbbbbbbbbbbbb', isActive: false, currentStatus: true },
      env.jwtSecret,
      { subject: String(user._id), audience: 'ask-wovn-account-status', expiresIn: -1 },
    );
    const expiredResponse = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: expired });
    expect(expiredResponse.status).toBe(400);
    const tampered = `${expired.slice(0, -3)}xxx`;
    const tamperedResponse = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: tampered });
    expect(tamperedResponse.status).toBe(400);
    const validAccountToken = jwt.sign(
      {
        kind: 'propose_account_status',
        targetId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
        isActive: false,
        currentStatus: true,
      },
      env.jwtSecret,
      { subject: String(user._id), audience: 'ask-wovn-account-status', expiresIn: '5m' },
    );
    user.role = 'advisor';
    const wrongRole = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: validAccountToken });
    expect(wrongRole.status).toBe(403);
    expect(setAccountStatus).not.toHaveBeenCalled();
  });

  it('marks notifications read only after confirmation and rejects a changed unread count', async () => {
    countMyUnread.mockResolvedValueOnce(3).mockResolvedValueOnce(3);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'tool',
        name: 'propose_notifications_read',
        id: 'call_read',
        arguments: {},
      }),
    });
    const preview = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Mark all notifications read' });
    expect(preview.status).toBe(200);
    expect(preview.body.data.confirmation.summary).toContain('3 unread notifications');
    expect(markAllAsRead).not.toHaveBeenCalled();
    const confirmed = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(confirmed.status).toBe(200);
    expect(markAllAsRead).toHaveBeenCalledWith(user._id);
    countMyUnread.mockResolvedValue(3);
    RevokedToken.create.mockRejectedValueOnce({ code: 11000 });
    const replay = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(replay.status).toBe(409);
    expect(markAllAsRead).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it('submits a normal-student swap only after confirming eligible groups', async () => {
    const term = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    getSwapDestinations.mockResolvedValue({
      term: { season: 'Winter', academicYear: '2026/2027' },
      currentGroup: { groupNumber: 1 },
      destinations: [{ groupNumber: 2 }],
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'tool',
        name: 'propose_swap_request',
        id: 'call_swap',
        arguments: { term, desiredGroups: [2] },
      }),
    });
    const preview = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Swap to group 2' });
    expect(preview.status).toBe(200);
    expect(createSwapRequest).not.toHaveBeenCalled();
    const confirmed = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(confirmed.status).toBe(200);
    expect(createSwapRequest).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'normal_student' }),
      { term, desiredGroups: [2] },
    );
    fetchMock.mockRestore();
  });

  it('submits an advising-student slot request only after confirmation', async () => {
    user.role = 'advising_student';
    const offeringId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const slotId = 'cccccccccccccccccccccccc';
    getSlotChangeOptions.mockResolvedValue({
      canRequest: true,
      schedule: { _id: 'dddddddddddddddddddddddd' },
      slots: [
        {
          offering: offeringId,
          slotId,
          courseCode: 'CSEN 401',
          slotType: 'lab',
          hasPendingRequest: false,
        },
      ],
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'tool',
        name: 'propose_slot_change',
        id: 'call_slot',
        arguments: { offeringId, slotId, preferenceNote: 'Morning if possible' },
      }),
    });
    const preview = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Change my CSEN 401 lab' });
    expect(preview.status).toBe(200);
    expect(createSlotChangeRequest).not.toHaveBeenCalled();
    const confirmed = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(confirmed.status).toBe(200);
    expect(createSlotChangeRequest).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'advising_student' }),
      { offeringId, slotId, preferenceNote: 'Morning if possible' },
    );
    fetchMock.mockRestore();
  });

  it('marks an assigned advising draft ready only after confirmation', async () => {
    user.role = 'advisor';
    getDraft.mockResolvedValue({
      student: { fullName: 'Demo Student' },
      term: { id: 'bbbbbbbbbbbbbbbbbbbbbbbb' },
      schedule: { version: '2026-12-08T10:00:00.000Z' },
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'tool',
        name: 'propose_schedule_ready',
        id: 'call_ready',
        arguments: { studentId: '64-12345' },
      }),
    });
    const preview = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Mark the draft ready' });
    expect(preview.status).toBe(200);
    expect(markReadyForReview).not.toHaveBeenCalled();
    const confirmed = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(confirmed.status).toBe(200);
    expect(markReadyForReview).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'advisor' }),
      '64-12345',
      { termId: 'bbbbbbbbbbbbbbbbbbbbbbbb', version: '2026-12-08T10:00:00.000Z' },
    );
    fetchMock.mockRestore();
  });

  it('decides extra hours only after a coordinator confirms the exact note', async () => {
    user.role = 'coordinator';
    const requestId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    getExtraHoursRequest.mockResolvedValue({
      status: 'pending',
      student: { fullName: 'Demo Student' },
      totalHours: 3,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        type: 'tool',
        name: 'propose_extra_hours_decision',
        id: 'call_decide',
        arguments: { requestId, decision: 'approved', note: 'Eligible after review' },
      }),
    });
    const preview = await request(app)
      .post('/api/ask-wovn')
      .set('Authorization', token())
      .send({ question: 'Approve the request' });
    expect(preview.status).toBe(200);
    expect(preview.body.data.confirmation.summary).toContain('Eligible after review');
    expect(decideExtraHoursRequest).not.toHaveBeenCalled();
    const confirmed = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: preview.body.data.confirmation.token });
    expect(confirmed.status).toBe(200);
    expect(decideExtraHoursRequest).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'coordinator' }),
      requestId,
      { decision: 'approved', note: 'Eligible after review' },
    );
    fetchMock.mockRestore();
  });

  it('rejects a confirmation when the logged-in role cannot perform that action', async () => {
    user.role = 'normal_student';
    const advisorAction = jwt.sign(
      {
        kind: 'propose_schedule_ready',
        args: { studentId: '64-12345' },
        expected: { termId: 'bbbbbbbbbbbbbbbbbbbbbbbb', version: '2026-12-08T10:00:00.000Z' },
      },
      env.jwtSecret,
      { subject: String(user._id), audience: 'ask-wovn-account-status', expiresIn: '5m' },
    );
    const response = await request(app)
      .post('/api/ask-wovn/confirm')
      .set('Authorization', token())
      .send({ token: advisorAction });
    expect(response.status).toBe(403);
    expect(markReadyForReview).not.toHaveBeenCalled();
  });
});
