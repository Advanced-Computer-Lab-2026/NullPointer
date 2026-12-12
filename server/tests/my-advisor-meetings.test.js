import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AdvisorAvailability from '../src/models/AdvisorAvailability.js';
import AdvisorMeeting from '../src/models/AdvisorMeeting.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { paginate } from '../src/utils/pagination.js';
import { buildSlots } from '../src/services/myAdvisorMeetings.service.js';
import { ROLES } from '../src/config/constants.js';

// Advisor office hours, student side: free times, booking, cancelling and rescheduling.
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AdvisorAvailability.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AdvisorMeeting.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/utils/pagination.js', async (importOriginal) => ({
  ...(await importOriginal()),
  paginate: vi.fn(),
}));

const ME = '64b000000000000000000001';
const ADVISOR_ID = '64b0000000000000000000a1';
const STUDENT_ID = '64b0000000000000000000c1';
const MEETING_ID = '64b0000000000000000000e1';
const ADVISOR = { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'hana@guc.edu.eg' };

// Sunday 6 Dec 2026, 10:00 in Cairo (UTC+2 in winter).
const NOW = new Date('2026-12-06T08:00:00Z');
const at = (iso) => new Date(iso);
const WINDOWS = [
  { date: '2026-12-06', startTime: '10:00', endTime: '11:00' },
  { date: '2026-12-07', startTime: '09:00', endTime: '09:30' },
];

// A query chain: builder methods return the chain, lean() resolves the value.
const chain = (value) => {
  const query = {
    select: () => query,
    populate: () => query,
    sort: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

const makeUser = (role) => ({
  _id: ME,
  email: 'u@student.guc.edu.eg',
  fullName: 'Mostafa',
  role,
  isActive: true,
});
const send = (method, url, body, role = ROLES.ADVISING_STUDENT) => {
  const user = makeUser(role);
  User.findById.mockResolvedValue(user);
  const req = request(app)
    [method](url)
    .set('Authorization', `Bearer ${signToken(user)}`);
  return body ? req.send(body) : req;
};

const studentIs = (doc) => Student.findOne.mockReturnValue(chain(doc));
const advisorIs = (doc) => User.findOne.mockReturnValue(chain(doc));
const windowsAre = (windows) => AdvisorAvailability.findOne.mockReturnValue(chain({ windows }));
const takenAre = (meetings) => AdvisorMeeting.find.mockReturnValue(chain(meetings));
// findOne is called for the upcoming meeting (book, slots) or the meeting to change (cancel, reschedule).
const meetingIs = (doc) => AdvisorMeeting.findOne.mockReturnValue(chain(doc));

const booked = (overrides = {}) => ({
  _id: MEETING_ID,
  advisor: ADVISOR_ID,
  student: STUDENT_ID,
  startAt: at('2026-12-07T07:00:00Z'), // Monday 09:00 Cairo, 23 hours away
  endAt: at('2026-12-07T07:15:00Z'),
  status: 'booked',
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  RevokedToken.exists.mockResolvedValue(null);
  studentIs({ _id: STUDENT_ID, advisor: ADVISOR_ID });
  advisorIs(ADVISOR);
  windowsAre(WINDOWS);
  takenAre([]);
  meetingIs(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('buildSlots', () => {
  it('cuts each window into 15-minute times for 7 days, skipping times that started', () => {
    const slots = buildSlots(WINDOWS, NOW);
    // Sunday 6 Dec: 10:15, 10:30, 10:45 (10:00 is now). Monday 7 Dec: 09:00, 09:15.
    expect(slots).toHaveLength(5);
    expect(slots[0]).toMatchObject({ date: '2026-12-06', day: 'Sunday', time: '10:15' });
    expect(slots[0].startAt.toISOString()).toBe('2026-12-06T08:15:00.000Z');
    expect(slots[0].endAt.toISOString()).toBe('2026-12-06T08:30:00.000Z');
    expect(slots.at(-1)).toMatchObject({ date: '2026-12-07', time: '09:15' });
  });

  it('uses each window once, on its own date', () => {
    const slots = buildSlots([{ date: '2026-12-08', startTime: '12:00', endTime: '12:15' }], NOW);
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ date: '2026-12-08', day: 'Tuesday', time: '12:00' });
  });

  it('leaves out past dates, dates after the booking window, Fridays and windows without a date', () => {
    const slots = buildSlots(
      [
        { date: '2026-12-05', startTime: '12:00', endTime: '12:15' }, // yesterday
        { date: '2026-12-13', startTime: '12:00', endTime: '12:15' }, // 7 days ahead, outside
        { date: '2026-12-11', startTime: '12:00', endTime: '12:15' }, // Friday
        { day: 'Monday', startTime: '12:00', endTime: '12:15' }, // saved before windows had dates
        { date: '2026-12-12', startTime: '12:00', endTime: '12:15' }, // Saturday, last day
      ],
      NOW,
    );
    expect(slots.map((s) => s.date)).toEqual(['2026-12-12']);
  });
});

describe('GET /api/my-advisor-meetings/slots', () => {
  const URL = '/api/my-advisor-meetings/slots';

  it('rejects a request without a token', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    'refuses a %s',
    async (role) => {
      expect((await send('get', URL, null, role)).status).toBe(403);
    },
  );

  it('returns 404 when the account has no student profile', async () => {
    studentIs(null);
    expect((await send('get', URL)).status).toBe(404);
  });

  it("groups the advisor's free times by day and hides booked ones", async () => {
    takenAre([{ startAt: at('2026-12-06T08:30:00Z') }]); // Sunday 10:30 is booked by someone
    const res = await send('get', URL);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toMatchObject({
      slotMinutes: 15,
      bookingWindowDays: 7,
      changeCutoffHours: 2,
      advisor: { name: 'Hana Adel', email: 'hana@guc.edu.eg' },
      canBook: true,
      blockedReason: null,
      upcoming: null,
    });
    expect(data.days[0]).toMatchObject({ date: '2026-12-06', day: 'Sunday' });
    expect(data.days[0].slots.map((s) => s.time)).toEqual(['10:15', '10:45']);
    expect(data.days.map((d) => d.date)).toEqual(['2026-12-06', '2026-12-07']);
    expect(AdvisorAvailability.findOne).toHaveBeenCalledWith({ advisor: ADVISOR_ID });
    expect(AdvisorMeeting.find.mock.calls[0][0]).toMatchObject({
      advisor: ADVISOR_ID,
      status: 'booked',
    });
  });

  it('cannot book while an upcoming meeting exists, and shows it', async () => {
    meetingIs({ ...booked(), advisor: ADVISOR });
    const res = await send('get', URL);
    expect(res.body.data).toMatchObject({ canBook: false, blockedReason: 'has_upcoming' });
    expect(res.body.data.upcoming).toMatchObject({
      id: MEETING_ID,
      status: 'booked',
      canCancel: true,
    });
  });

  it('cannot book without an advisor', async () => {
    studentIs({ _id: STUDENT_ID, advisor: null });
    const res = await send('get', URL);
    expect(res.body.data).toMatchObject({
      advisor: null,
      canBook: false,
      blockedReason: 'no_advisor',
      days: [],
    });
    expect(AdvisorAvailability.findOne).not.toHaveBeenCalled();
  });

  it('treats a deactivated advisor account as no advisor', async () => {
    advisorIs(null);
    const res = await send('get', URL);
    expect(res.body.data.blockedReason).toBe('no_advisor');
    expect(User.findOne).toHaveBeenCalledWith({
      _id: ADVISOR_ID,
      role: ROLES.ADVISOR,
      isActive: true,
    });
  });

  it('returns no days when the advisor has no availability', async () => {
    windowsAre([]);
    const res = await send('get', URL);
    expect(res.body.data).toMatchObject({ canBook: true, days: [] });
    expect(AdvisorMeeting.find).not.toHaveBeenCalled();
  });
});

describe('GET /api/my-advisor-meetings', () => {
  it('lists only my meetings, latest first, with what I can still do', async () => {
    paginate.mockResolvedValue({
      items: [
        { ...booked(), advisor: ADVISOR },
        {
          ...booked({
            _id: '64b0000000000000000000e2',
            status: 'cancelled',
            startAt: at('2026-12-06T09:00:00Z'),
          }),
          advisor: ADVISOR,
          cancelledAt: NOW,
          note: 'private advisor note',
        },
        // booked but starts in 1 hour: too late to change
        {
          ...booked({ _id: '64b0000000000000000000e3', startAt: at('2026-12-06T09:00:00Z') }),
          advisor: ADVISOR,
        },
      ],
      meta: { page: 1, limit: 20, total: 3, pages: 1 },
    });
    const res = await send('get', '/api/my-advisor-meetings?page=1');
    expect(res.status).toBe(200);
    expect(paginate).toHaveBeenCalledWith(
      AdvisorMeeting,
      { student: STUDENT_ID },
      expect.objectContaining({ sort: { startAt: -1, _id: -1 }, page: 1 }),
    );
    const [first, second, third] = res.body.data.items;
    expect(first).toMatchObject({
      status: 'booked',
      canCancel: true,
      canReschedule: true,
      advisor: { name: 'Hana Adel' },
    });
    expect(first.changeDeadline).toBe('2026-12-07T05:00:00.000Z');
    expect(second).toMatchObject({ status: 'cancelled', canCancel: false, changeDeadline: null });
    expect(second).not.toHaveProperty('note');
    expect(third).toMatchObject({ status: 'booked', canCancel: false, canReschedule: false });
    expect(res.body.data.meta.total).toBe(3);
  });
});

describe('POST /api/my-advisor-meetings', () => {
  const URL = '/api/my-advisor-meetings';

  it('refuses an advisor', async () => {
    expect(
      (await send('post', URL, { startAt: '2026-12-07T07:00:00Z' }, ROLES.ADVISOR)).status,
    ).toBe(403);
  });

  it('requires a start time', async () => {
    const res = await send('post', URL, {});
    expect(res.status).toBe(400);
    expect(AdvisorMeeting.create).not.toHaveBeenCalled();
  });

  it('books a free time with my advisor', async () => {
    AdvisorMeeting.create.mockImplementation(async (doc) => ({ _id: MEETING_ID, ...doc }));
    const res = await send('post', URL, { startAt: '2026-12-07T07:00:00.000Z' });
    expect(res.status).toBe(201);
    const doc = AdvisorMeeting.create.mock.calls[0][0];
    expect(doc).toMatchObject({
      advisor: ADVISOR_ID,
      student: STUDENT_ID,
      studentUser: ME,
      status: 'booked',
    });
    expect(doc.startAt.toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(doc.endAt.toISOString()).toBe('2026-12-07T07:15:00.000Z');
    expect(doc.history).toEqual([{ action: 'booked', by: ME, at: NOW }]);
    expect(res.body.data).toMatchObject({
      id: MEETING_ID,
      status: 'booked',
      advisor: { name: 'Hana Adel' },
    });
  });

  it('refuses a second upcoming meeting', async () => {
    meetingIs(booked());
    const res = await send('post', URL, { startAt: '2026-12-07T07:15:00.000Z' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already have an upcoming meeting/);
    expect(AdvisorMeeting.create).not.toHaveBeenCalled();
  });

  it('refuses a student without an advisor', async () => {
    studentIs({ _id: STUDENT_ID });
    const res = await send('post', URL, { startAt: '2026-12-07T07:00:00.000Z' });
    expect(res.status).toBe(409);
    expect(AdvisorMeeting.create).not.toHaveBeenCalled();
  });

  it('refuses a time outside the advisor availability', async () => {
    const res = await send('post', URL, { startAt: '2026-12-07T07:05:00.000Z' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Pick one of the times offered/);
  });

  it('refuses a time that already started', async () => {
    const res = await send('post', URL, { startAt: '2026-12-06T08:00:00.000Z' });
    expect(res.status).toBe(400);
  });

  it('refuses a time someone else booked', async () => {
    takenAre([{ startAt: at('2026-12-07T07:00:00Z') }]);
    const res = await send('post', URL, { startAt: '2026-12-07T07:00:00.000Z' });
    expect(res.status).toBe(409);
    expect(AdvisorMeeting.create).not.toHaveBeenCalled();
  });

  it('answers 409 when two students book the same time at once', async () => {
    AdvisorMeeting.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const res = await send('post', URL, { startAt: '2026-12-07T07:00:00.000Z' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/just booked/);
  });
});

describe('POST /api/my-advisor-meetings/:id/cancel', () => {
  const URL = `/api/my-advisor-meetings/${MEETING_ID}/cancel`;

  it('refuses a bad id', async () => {
    expect((await send('post', '/api/my-advisor-meetings/nope/cancel', {})).status).toBe(400);
  });

  it('returns 404 for a meeting that is not mine', async () => {
    const res = await send('post', URL, {});
    expect(res.status).toBe(404);
    expect(AdvisorMeeting.findOne).toHaveBeenCalledWith({ _id: MEETING_ID, student: STUDENT_ID });
  });

  it('cancels my booked meeting and keeps it as cancelled', async () => {
    meetingIs(booked());
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(
      chain({
        ...booked(),
        status: 'cancelled',
        cancelledAt: NOW,
        cancelReason: 'Exam clash',
        advisor: ADVISOR,
      }),
    );
    const res = await send('post', URL, { reason: '  Exam clash ' });
    expect(res.status).toBe(200);
    const [filter, update] = AdvisorMeeting.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: MEETING_ID, status: 'booked', startAt: booked().startAt });
    expect(update.$set).toMatchObject({
      status: 'cancelled',
      cancelledBy: ME,
      cancelReason: 'Exam clash',
    });
    expect(update.$push.history).toMatchObject({ action: 'cancelled', by: ME, note: 'Exam clash' });
    expect(res.body.data).toMatchObject({
      status: 'cancelled',
      canCancel: false,
      cancelReason: 'Exam clash',
    });
  });

  it('cancels without a reason', async () => {
    meetingIs(booked());
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(
      chain({ ...booked(), status: 'cancelled', advisor: ADVISOR }),
    );
    const res = await send('post', URL, {});
    expect(res.status).toBe(200);
    expect(AdvisorMeeting.findOneAndUpdate.mock.calls[0][1].$set).not.toHaveProperty(
      'cancelReason',
    );
  });

  it('allows cancelling exactly 2 hours before', async () => {
    meetingIs(booked({ startAt: at('2026-12-06T10:00:00Z') }));
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(
      chain({ ...booked(), status: 'cancelled', advisor: ADVISOR }),
    );
    expect((await send('post', URL, {})).status).toBe(200);
  });

  it('refuses less than 2 hours before', async () => {
    meetingIs(booked({ startAt: at('2026-12-06T09:59:00Z') }));
    const res = await send('post', URL, {});
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/until 2 hours before/);
    expect(AdvisorMeeting.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each(['cancelled', 'attended', 'no_show'])('refuses a %s meeting', async (status) => {
    meetingIs(booked({ status }));
    expect((await send('post', URL, {})).status).toBe(409);
  });

  it('answers 409 when the meeting changed meanwhile', async () => {
    meetingIs(booked());
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(chain(null));
    expect((await send('post', URL, {})).status).toBe(409);
  });
});

describe('POST /api/my-advisor-meetings/:id/reschedule', () => {
  const URL = `/api/my-advisor-meetings/${MEETING_ID}/reschedule`;

  it('moves my meeting to another free time and records the old time', async () => {
    meetingIs(booked());
    AdvisorMeeting.findOneAndUpdate.mockReturnValue(
      chain({
        ...booked({ startAt: at('2026-12-07T07:15:00Z'), endAt: at('2026-12-07T07:30:00Z') }),
        advisor: ADVISOR,
      }),
    );
    takenAre([{ startAt: booked().startAt }]); // my own current time is booked
    const res = await send('post', URL, { startAt: '2026-12-07T07:15:00.000Z' });
    expect(res.status).toBe(200);
    expect(AdvisorAvailability.findOne).toHaveBeenCalledWith({ advisor: ADVISOR_ID });
    const [filter, update] = AdvisorMeeting.findOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({ _id: MEETING_ID, status: 'booked' });
    expect(update.$set.startAt.toISOString()).toBe('2026-12-07T07:15:00.000Z');
    expect(update.$set.endAt.toISOString()).toBe('2026-12-07T07:30:00.000Z');
    expect(update.$unset).toEqual({ reminderSentAt: 1 });
    expect(update.$push.history).toMatchObject({ action: 'rescheduled', by: ME });
    expect(new Date(update.$push.history.from).toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(res.body.data.startAt).toBe('2026-12-07T07:15:00.000Z');
  });

  it('refuses the same time', async () => {
    meetingIs(booked());
    const res = await send('post', URL, { startAt: '2026-12-07T07:00:00.000Z' });
    expect(res.status).toBe(400);
  });

  it('refuses a booked time', async () => {
    meetingIs(booked());
    takenAre([{ startAt: at('2026-12-07T07:15:00Z') }]);
    const res = await send('post', URL, { startAt: '2026-12-07T07:15:00.000Z' });
    expect(res.status).toBe(409);
    expect(AdvisorMeeting.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses less than 2 hours before the current meeting', async () => {
    meetingIs(booked({ startAt: at('2026-12-06T08:45:00Z') }));
    const res = await send('post', URL, { startAt: '2026-12-07T07:15:00.000Z' });
    expect(res.status).toBe(409);
  });

  it('answers 409 when the new time was taken at the same moment', async () => {
    meetingIs(booked());
    AdvisorMeeting.findOneAndUpdate.mockReturnValue({
      populate: () => ({
        lean: async () => Promise.reject(Object.assign(new Error('dup'), { code: 11000 })),
      }),
    });
    const res = await send('post', URL, { startAt: '2026-12-07T07:15:00.000Z' });
    expect(res.status).toBe(409);
  });
});
