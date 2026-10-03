import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import { signToken } from '../src/utils/jwt.js';
import {
  findStudentByUserId,
  findStudentByStudentId,
  findSchedules,
} from '../src/services/scheduleLookup.js';
import {
  visibleStatuses,
  toSessions,
  buildWeeklyCalendar,
  summarizeCourses,
  buildCourseDetails,
} from '../src/services/schedule.service.js';

// The User model and the schedule lookup are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/services/scheduleLookup.js', () => ({
  findStudentByUserId: vi.fn(),
  findStudentByStudentId: vi.fn(),
  findSchedules: vi.fn(),
}));

const ALL = ['Draft', 'Ready for Student Review', 'Processed'];
const O1 = '64b0000000000000000000a1';
const O2 = '64b0000000000000000000a2';
const slot = (_id, type, groupNumber, day, startTime, endTime, room) => ({
  _id,
  type,
  groupNumber,
  day,
  startTime,
  endTime,
  room,
});
const courses = new Map([
  [
    'c1',
    {
      _id: 'c1',
      code: 'CSEN 301',
      name: 'Data Structures and Algorithms',
      creditHours: 6,
      type: 'core',
    },
  ],
  ['c2', { _id: 'c2', code: 'MATH 301', name: 'Mathematics III', creditHours: 8, type: 'core' }],
]);
const offerings = new Map([
  [
    O1,
    {
      _id: O1,
      course: 'c1',
      instructors: ['Dr. A'],
      slots: [
        slot('s1', 'lecture', 1, 'Saturday', '08:15', '09:45', 'H13'),
        slot('s2', 'tutorial', 3, 'Sunday', '10:00', '11:30', 'C7.201'),
        // 'Lab' is capitalised on purpose: older data must still work
        slot('s3', 'Lab', 3, 'Monday', '11:45', '13:15', 'C6.101'),
      ],
    },
  ],
  [
    O2,
    {
      _id: O2,
      course: 'c2',
      instructors: ['Dr. B'],
      slots: [
        slot('m1', 'lecture', 1, 'Saturday', '10:00', '11:30', 'H14'),
        slot('m2', 'tutorial', 3, 'Sunday', '08:15', '09:45', 'C7.202'),
      ],
    },
  ],
]);
const schedule = (status, extra = {}) => ({
  _id: 'sch1',
  term: 't1',
  kind: 'advising',
  status,
  entries: [
    { offering: O1, courseCode: 'CSEN 301', slotType: 'lecture', slotId: 's1' },
    { offering: O1, courseCode: 'CSEN 301', slotType: 'tutorial', slotId: 's2' },
    { offering: O1, courseCode: 'CSEN 301', slotType: 'lab', slotId: 's3' },
    { offering: O2, courseCode: 'MATH 301', slotType: 'lecture', slotId: 'm1' },
    { offering: O2, courseCode: 'MATH 301', slotType: 'tutorial', slotId: 'm2' },
  ],
  ...extra,
});
const sessions = () => toSessions(schedule('Processed'), offerings, courses);

describe('REQ-031 visibility rules', () => {
  it('normal student: only their own processed schedule', () => {
    expect(visibleStatuses('normal_student', 'normal_student', true)).toEqual(['Processed']);
    expect(visibleStatuses('normal_student', 'normal_student', false)).toBeNull();
  });
  it('advising student: own schedule once ready for review or processed (drafts hidden)', () => {
    expect(visibleStatuses('advising_student', 'advising_student', true)).toEqual([
      'Ready for Student Review',
      'Processed',
    ]);
  });
  it('advisor: every status of an advising student, but not normal students', () => {
    expect(visibleStatuses('advisor', 'advising_student', false)).toEqual(ALL);
    expect(visibleStatuses('advisor', 'normal_student', false)).toBeNull();
  });
  it('coordinator and administrator: every status', () => {
    expect(visibleStatuses('coordinator', 'normal_student', false)).toEqual(ALL);
    expect(visibleStatuses('administrator', 'advising_student', false)).toEqual(ALL);
  });
});

describe('REQ-031 weekly calendar', () => {
  it('places sessions on their days, sorted by time, with days off', () => {
    const cal = buildWeeklyCalendar(sessions());
    expect(cal.days.map((d) => d.day)).toEqual([
      'Saturday',
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
    ]);
    expect(cal.days[0].sessions.map((s) => `${s.courseCode} ${s.type}`)).toEqual([
      'CSEN 301 lecture',
      'MATH 301 lecture',
    ]);
    expect(cal.days[1].sessions[0]).toMatchObject({
      courseCode: 'MATH 301',
      type: 'tutorial',
      room: 'C7.202',
    });
    expect(cal.daysOff).toEqual(['Tuesday', 'Wednesday', 'Thursday']);
    expect(cal.summary).toMatchObject({
      totalCourses: 2,
      totalSessions: 5,
      earliestStart: '08:15',
      latestEnd: '13:15',
      hasClashes: false,
    });
  });
  it('flags overlapping sessions', () => {
    const clash = [
      ...sessions(),
      {
        ...sessions()[0],
        offeringId: 'o9',
        slotId: 'x',
        courseCode: 'X 1',
        startTime: '09:00',
        endTime: '10:30',
      },
    ];
    const cal = buildWeeklyCalendar(clash);
    expect(cal.summary.hasClashes).toBe(true);
  });
  it('skips entries whose offering or slot no longer exists', () => {
    const broken = schedule('Processed', {
      entries: [
        { offering: 'missing', slotId: 's1' },
        { offering: O1, slotId: 'gone' },
      ],
    });
    expect(toSessions(broken, offerings, courses)).toEqual([]);
  });
});

describe('REQ-032 registered courses', () => {
  it('lists each course once with credit hours, components and the total', () => {
    const result = summarizeCourses(sessions());
    expect(result.courses).toEqual([
      {
        offeringId: O1,
        code: 'CSEN 301',
        name: 'Data Structures and Algorithms',
        creditHours: 6,
        courseType: 'core',
        components: ['lecture', 'tutorial', 'lab'],
      },
      {
        offeringId: O2,
        code: 'MATH 301',
        name: 'Mathematics III',
        creditHours: 8,
        courseType: 'core',
        components: ['lecture', 'tutorial'],
      },
    ]);
    expect(result.totalCreditHours).toBe(14);
    expect(summarizeCourses([])).toEqual({ courses: [], courseCount: 0, totalCreditHours: 0 });
  });
});

describe('REQ-033 course details', () => {
  it('returns the assigned lecture, tutorial and lab of one course', () => {
    const d = buildCourseDetails(sessions(), O1);
    expect(d).toMatchObject({
      code: 'CSEN 301',
      creditHours: 6,
      instructors: ['Dr. A'],
      totalSessions: 3,
      weeklyHours: 4.5,
    });
    expect(d.lectures).toEqual([
      {
        slotId: 's1',
        type: 'lecture',
        groupNumber: 1,
        day: 'Saturday',
        startTime: '08:15',
        endTime: '09:45',
        room: 'H13',
      },
    ]);
    expect(d.tutorials[0].groupNumber).toBe(3);
    expect(d.labs[0]).toMatchObject({ type: 'lab', room: 'C6.101' }); // 'Lab' was normalised
    expect(buildCourseDetails(sessions(), O2).labs).toEqual([]);
    expect(buildCourseDetails(sessions(), 'nope')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------
const user = (role) => ({ _id: '64b000000000000000000021', role, isActive: true });
const tokenFor = (u) => {
  User.findById.mockResolvedValue(u);
  return `Bearer ${signToken(u)}`;
};
const profile = (role) => ({
  _id: '64b0000000000000000000c1',
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 3,
  user: { fullName: 'Ahmed Hassan', role },
});
const term = {
  _id: 't1',
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: new Date('2026-09-19'),
};
const lookupReturns = (scheduleList) =>
  findSchedules.mockImplementation(async (_id, statuses) => ({
    schedules: scheduleList.filter((s) => statuses.includes(s.status)),
    termsById: new Map([['t1', term]]),
    offeringsById: offerings,
    coursesById: courses,
  }));
const get = (url, role) =>
  request(app)
    .get(url)
    .set('Authorization', tokenFor(user(role)));

beforeEach(() => {
  vi.clearAllMocks();
  findStudentByUserId.mockResolvedValue(profile('advising_student'));
  findStudentByStudentId.mockResolvedValue(profile('advising_student'));
});

describe('REQ-031/032/033 endpoints', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/schedules/me')).status).toBe(401);
  });

  it('shows an advising student their review-ready schedule', async () => {
    lookupReturns([schedule('Ready for Student Review')]);
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'Ready for Student Review',
      isFinal: false,
      student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
    });
    expect(res.body.data.daysOff).toEqual(['Tuesday', 'Wednesday', 'Thursday']);
  });

  it('hides a draft from the advising student', async () => {
    lookupReturns([schedule('Draft')]);
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Your schedule is not available yet');
  });

  it('hides a review-ready schedule from a normal student (processed only)', async () => {
    findStudentByUserId.mockResolvedValue(profile('normal_student'));
    lookupReturns([schedule('Ready for Student Review')]);
    expect((await get('/api/schedules/me', 'normal_student')).status).toBe(404);
  });

  it('lets an advisor see an advising student draft', async () => {
    lookupReturns([schedule('Draft')]);
    const res = await get('/api/schedules/students/64-10001', 'advisor');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('Draft');
  });

  it('blocks an advisor from a normal student', async () => {
    findStudentByStudentId.mockResolvedValue(profile('normal_student'));
    expect((await get('/api/schedules/students/64-10001', 'advisor')).status).toBe(403);
  });

  it('blocks students from the staff endpoint and validates the student ID', async () => {
    expect((await get('/api/schedules/students/64-10001', 'advising_student')).status).toBe(403);
    expect((await get('/api/schedules/students/abc', 'administrator')).status).toBe(400);
  });

  it('REQ-032 returns courses and total credit hours', async () => {
    lookupReturns([schedule('Processed')]);
    const res = await get('/api/schedules/me/courses', 'advising_student');
    expect(res.status).toBe(200);
    expect(res.body.data.courses.map((c) => c.code)).toEqual(['CSEN 301', 'MATH 301']);
    expect(res.body.data.totalCreditHours).toBe(14);
  });

  it('REQ-033 returns one course and rejects a course the student is not registered in', async () => {
    lookupReturns([schedule('Processed')]);
    const ok = await get(`/api/schedules/me/courses/${O1}`, 'advising_student');
    expect(ok.status).toBe(200);
    expect(ok.body.data.course).toMatchObject({ code: 'CSEN 301', totalSessions: 3 });
    const notMine = await get(
      '/api/schedules/me/courses/64b0000000000000000000ff',
      'advising_student',
    );
    expect(notMine.status).toBe(404);
    expect(notMine.body.message).toBe('This course is not one of your registered courses');
    expect((await get('/api/schedules/me/courses/abc', 'advising_student')).status).toBe(400);
  });
});