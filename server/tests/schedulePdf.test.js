import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import { signToken } from '../src/utils/jwt.js';
import { findStudentByUserId, findSchedules } from '../src/services/scheduleLookup.js';
import {
  placeSessionsInGrid,
  renderSchedulePdf,
  scheduleFileName,
} from '../src/services/schedulePdf.service.js';

// The User model and the schedule lookup are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } })); // REQ-003: no token is logged out
vi.mock('../src/services/scheduleLookup.js', () => ({
  findStudentByUserId: vi.fn(),
  findStudentByStudentId: vi.fn(),
  findSchedules: vi.fn(),
}));

const session = (courseCode, day, startTime, endTime, extra = {}) => ({
  courseCode,
  day,
  type: 'lecture',
  groupNumber: 1,
  room: 'H13',
  startTime,
  endTime,
  ...extra,
});

describe('REQ-049 PDF layout', () => {
  it('places sessions in the matching day and time-slot cell', () => {
    const { cells, unplaced } = placeSessionsInGrid([
      {
        day: 'Saturday',
        sessions: [
          session('CSEN 301', 'Saturday', '08:15', '09:45'),
          session('MATH 301', 'Saturday', '11:45', '13:15'),
        ],
      },
      { day: 'Sunday', sessions: [session('ELCT 301', 'Sunday', '18:00', '19:30')] },
    ]);
    expect(cells.get('Saturday|0').map((s) => s.courseCode)).toEqual(['CSEN 301']);
    expect(cells.get('Saturday|2').map((s) => s.courseCode)).toEqual(['MATH 301']);
    expect(unplaced.map((s) => s.courseCode)).toEqual(['ELCT 301']);
  });

  it('builds a safe file name', () => {
    expect(
      scheduleFileName({
        student: { studentId: '65-20001' },
        term: { season: 'Winter', academicYear: '2026/2027' },
      }),
    ).toBe('schedule-65-20001-Winter-2026-2027.pdf');
  });

  it('renders a valid PDF', async () => {
    const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'].map(
      (day) => ({
        day,
        isDayOff: day !== 'Saturday',
        sessions: day === 'Saturday' ? [session('CSEN 301', 'Saturday', '08:15', '09:45')] : [],
      }),
    );
    const pdf = await renderSchedulePdf({
      student: { studentId: '65-20001', fullName: 'Rana Yasser', major: 'CS', currentSemester: 1 },
      term: { season: 'Winter', academicYear: '2026/2027' },
      groupNumber: 3,
      updatedAt: new Date('2026-09-20'),
      days,
      daysOff: days.filter((d) => d.isDayOff).map((d) => d.day),
      registered: {
        courses: [
          { code: 'CSEN 301', name: 'Data Structures', components: ['lecture'], creditHours: 6 },
        ],
        totalCreditHours: 6,
      },
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

// ---------------------------------------------------------------------------
// GET /api/schedules/me/pdf
// ---------------------------------------------------------------------------
const OFFERING = '64b0000000000000000000a1';
const offerings = new Map([
  [
    OFFERING,
    {
      _id: OFFERING,
      course: 'c1',
      instructors: ['Dr. A'],
      slots: [
        {
          _id: 's1',
          type: 'lecture',
          groupNumber: 1,
          day: 'Saturday',
          startTime: '08:15',
          endTime: '09:45',
          room: 'H1',
        },
      ],
    },
  ],
]);
const courses = new Map([
  ['c1', { _id: 'c1', code: 'CSEN 102', name: 'Intro to CS', creditHours: 6, type: 'core' }],
]);
const term = {
  _id: 't1',
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: new Date('2026-09-19'),
};
const scheduleWith = (status) => ({
  _id: 'sch1',
  term: 't1',
  kind: 'standard',
  groupNumber: 3,
  status,
  entries: [
    { offering: OFFERING, courseCode: 'CSEN 102', slotType: 'lecture', slotId: 's1', week: 'A' },
  ],
});
const lookupReturns = (status) =>
  findSchedules.mockImplementation(async (_id, statuses) => ({
    schedules: [scheduleWith(status)].filter((s) => statuses.includes(s.status)),
    termsById: new Map([['t1', term]]),
    offeringsById: offerings,
    coursesById: courses,
  }));
const tokenFor = (role) => {
  const u = { _id: '64b000000000000000000031', role, isActive: true };
  User.findById.mockResolvedValue(u);
  return `Bearer ${signToken(u)}`;
};
const profile = (role) => ({
  _id: '64b0000000000000000000c2',
  studentId: '65-20001',
  major: 'CS',
  currentSemester: 1,
  user: { fullName: 'Rana Yasser', role },
});

beforeEach(() => {
  vi.clearAllMocks();
  findStudentByUserId.mockResolvedValue(profile('normal_student'));
});

describe('REQ-049 /api/schedules/me/pdf', () => {
  it('downloads the processed schedule as a PDF', async () => {
    lookupReturns('processed');
    const res = await request(app)
      .get('/api/schedules/me/pdf')
      .set('Authorization', tokenFor('normal_student'))
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="schedule-65-20001-Winter-2026-2027.pdf"',
    );
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('can open the PDF in the browser for printing', async () => {
    lookupReturns('processed');
    const res = await request(app)
      .get('/api/schedules/me/pdf?disposition=inline')
      .set('Authorization', tokenFor('normal_student'));
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
  });

  it('refuses when there is no processed schedule yet', async () => {
    findStudentByUserId.mockResolvedValue(profile('advising_student'));
    lookupReturns('draft');
    const res = await request(app)
      .get('/api/schedules/me/pdf')
      .set('Authorization', tokenFor('advising_student'));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Your processed schedule is not available yet');
  });

  it('refuses a schedule that is only ready for review (the PDF is for processed schedules)', async () => {
    findStudentByUserId.mockResolvedValue(profile('advising_student'));
    lookupReturns('ready_for_review');
    const res = await request(app)
      .get('/api/schedules/me/pdf')
      .set('Authorization', tokenFor('advising_student'));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Your processed schedule is not available yet');
    expect(findSchedules.mock.calls[0][1]).toEqual(['processed']);
  });

  it('validates the disposition and requires a student login', async () => {
    const bad = await request(app)
      .get('/api/schedules/me/pdf?disposition=zzz')
      .set('Authorization', tokenFor('normal_student'));
    expect(bad.status).toBe(400);
    const staff = await request(app)
      .get('/api/schedules/me/pdf')
      .set('Authorization', tokenFor('advisor'));
    expect(staff.status).toBe(403);
  });
});
