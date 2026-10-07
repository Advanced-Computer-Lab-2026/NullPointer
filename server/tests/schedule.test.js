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
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } })); // REQ-003: no token is logged out
vi.mock('../src/services/scheduleLookup.js', () => ({
  findStudentByUserId: vi.fn(),
  findStudentByStudentId: vi.fn(),
  findSchedules: vi.fn(),
}));

// Standard (REQ-030) and advising (REQ-062 on) statuses
const ALL = ['processed', 'draft', 'ready_for_review'];
const STUDENT = ['processed', 'ready_for_review'];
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
const sessions = () => toSessions(schedule('processed'), offerings, courses);

// A standard (normal student) schedule: no entries, the classes come from the group's template.
const T1 = '64b0000000000000000000b1';
const templates = new Map([
  [
    T1,
    {
      _id: T1,
      courses: [
        {
          offering: O1,
          slots: [
            { slotId: 's1', week: null },
            { slotId: 's3', week: 'A' },
          ],
        },
        { offering: O2, slotIds: ['m1'] }, // older template shape: weekly slots listed in slotIds
      ],
    },
  ],
]);
const standardSchedule = {
  _id: 'sch2',
  term: 't1',
  kind: 'standard',
  status: 'processed',
  groupNumber: 3,
  template: T1,
  entries: [],
};

describe('REQ-031 visibility rules', () => {
  it('students: only their own schedule; advising students also once ready for review', () => {
    expect(visibleStatuses('normal_student', 'normal_student', true)).toEqual(['processed']);
    expect(visibleStatuses('advising_student', 'advising_student', true)).toEqual(STUDENT);
    expect(visibleStatuses('advising_student', 'advising_student', true)).not.toContain('draft');
    expect(visibleStatuses('normal_student', 'normal_student', false)).toBeNull();
    expect(visibleStatuses('advising_student', 'advising_student', false)).toBeNull();
  });
  it('advisor: only the advising students assigned to them, never normal students', () => {
    expect(visibleStatuses('advisor', 'advising_student', false, true)).toEqual(ALL);
    expect(visibleStatuses('advisor', 'advising_student', false, false)).toBeNull();
    expect(visibleStatuses('advisor', 'normal_student', false, true)).toBeNull();
  });
  it('coordinator and administrator: any student', () => {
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
  it('a standard schedule takes its classes from the group template, with weeks', () => {
    const list = toSessions(standardSchedule, offerings, courses, templates);
    expect(list.map((x) => `${x.courseCode} ${x.type} ${x.week}`)).toEqual([
      'CSEN 301 lecture null',
      'CSEN 301 lab A',
      'MATH 301 lecture null',
    ]);
    expect(
      toSessions({ ...standardSchedule, template: 'missing' }, offerings, courses, templates),
    ).toEqual([]);
  });
  it('week A and week B sessions at the same time do not clash', () => {
    const base = { ...sessions()[0], startTime: '08:15', endTime: '09:45', day: 'Tuesday' };
    const a = { ...base, slotId: 'a', week: 'A' };
    const b = { ...base, slotId: 'b', offeringId: 'o9', week: 'B' };
    expect(buildWeeklyCalendar([a, b]).summary.hasClashes).toBe(false);
    expect(buildWeeklyCalendar([a, { ...b, week: null }]).summary.hasClashes).toBe(true);
  });
  it('skips entries whose offering or slot no longer exists', () => {
    const broken = schedule('processed', {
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
        week: null,
      },
    ]);
    expect(d.tutorials[0].groupNumber).toBe(3);
    expect(d.labs[0]).toMatchObject({ type: 'lab', room: 'C6.101' }); // 'Lab' was normalised
    expect(buildCourseDetails(sessions(), O2).labs).toEqual([]);
    expect(buildCourseDetails(sessions(), 'nope')).toBeNull();
    // a lab every other week counts as half its length per week
    const alternating = sessions().map((x) => (x.slotId === 's3' ? { ...x, week: 'B' } : x));
    expect(buildCourseDetails(alternating, O1).weeklyHours).toBe(3.75);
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
  advisor: '64b000000000000000000021', // the logged-in test user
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
    templatesById: templates,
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

  it('shows an advising student their processed schedule', async () => {
    lookupReturns([schedule('processed')]);
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'processed',
      isFinal: true,
      student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
    });
    expect(res.body.data.daysOff).toEqual(['Tuesday', 'Wednesday', 'Thursday']);
  });

  it('shows a normal student the standard schedule of their group', async () => {
    findStudentByUserId.mockResolvedValue(profile('normal_student'));
    lookupReturns([standardSchedule]);
    const res = await get('/api/schedules/me', 'normal_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ kind: 'standard', groupNumber: 3, isFinal: true });
    expect(res.body.data.summary.totalSessions).toBe(3);
    expect(res.body.data.days[2].sessions[0]).toMatchObject({ type: 'lab', week: 'A' });
  });

  it('shows an advising student their schedule once it is ready for review, not yet final', async () => {
    lookupReturns([schedule('ready_for_review')]);
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ready_for_review', isFinal: false });
    expect(findSchedules.mock.calls[0][1]).toEqual(STUDENT);
  });

  it('says when there is no schedule yet, or one with an unknown status', async () => {
    lookupReturns([schedule('draft')]);
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Your schedule is not available yet');
  });

  it("lets an advisor see an advising student's schedule", async () => {
    lookupReturns([schedule('processed')]);
    const res = await get('/api/schedules/students/64-10001', 'advisor');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('processed');
  });

  it("lets the assigned advisor see an advising student's draft", async () => {
    lookupReturns([schedule('draft')]);
    const res = await get('/api/schedules/students/64-10001', 'advisor');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'draft', isFinal: false });
  });

  it('blocks an advisor from an advising student assigned to another advisor', async () => {
    findStudentByStudentId.mockResolvedValue({
      ...profile('advising_student'),
      advisor: '64b0000000000000000000ff',
    });
    lookupReturns([schedule('processed')]);
    const res = await get('/api/schedules/students/64-10001', 'advisor');
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(
      'You can only view the schedules of advising students assigned to you',
    );
  });

  it.each(['coordinator', 'administrator'])(
    "lets a %s see any student's schedule",
    async (role) => {
      lookupReturns([schedule('processed')]);
      const res = await get('/api/schedules/students/64-10001', role);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('processed');
    },
  );

  it('blocks an advisor from a normal student', async () => {
    findStudentByStudentId.mockResolvedValue(profile('normal_student'));
    expect((await get('/api/schedules/students/64-10001', 'advisor')).status).toBe(403);
  });

  it('blocks students from the staff endpoint and validates the student ID', async () => {
    expect((await get('/api/schedules/students/64-10001', 'advising_student')).status).toBe(403);
    expect((await get('/api/schedules/students/abc', 'administrator')).status).toBe(400);
  });

  it('REQ-032 returns courses and total credit hours', async () => {
    lookupReturns([schedule('processed')]);
    const res = await get('/api/schedules/me/courses', 'advising_student');
    expect(res.status).toBe(200);
    expect(res.body.data.courses.map((c) => c.code)).toEqual(['CSEN 301', 'MATH 301']);
    expect(res.body.data.totalCreditHours).toBe(14);
  });

  it('REQ-033 returns one course and rejects a course the student is not registered in', async () => {
    lookupReturns([schedule('processed')]);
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
