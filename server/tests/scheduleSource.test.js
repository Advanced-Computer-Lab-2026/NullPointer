import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';
import Schedule from '../src/models/Schedule.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-031/049 with REQ-062 on: for an advising student, the AdvisingSchedule of a term is the only source.
// An old Schedule record in the same term is ignored, for the student and for staff.
// The models are mocked, so the real scheduleLookup.js and schedule.service.js run without a database.

const lean = (value) => ({ lean: vi.fn(async () => value) });
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ScheduleTemplate.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { find: vi.fn(), distinct: vi.fn() },
}));

const STAFF_ID = '64b000000000000000000021';
const STUDENT_PROFILE = '64b0000000000000000000c1';
const TERM = '64b0000000000000000000a1';
const OFFERING = '64b0000000000000000000f1';
const COURSE = '64b0000000000000000000e1';
const LECTURE = '64b0000000000000000000d1';
const TEMPLATE = '64b0000000000000000000b1';
const OLD_SCHEDULE = '64b000000000000000000501';
const ADVISING_SCHEDULE = '64b000000000000000000601';

const term = {
  _id: TERM,
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: new Date('2026-09-19'),
};
const course = { _id: COURSE, code: 'CSEN 301', name: 'Data Structures', creditHours: 6 };
const offering = {
  _id: OFFERING,
  course: COURSE,
  instructors: ['Dr. Slim'],
  slots: [
    {
      _id: LECTURE,
      type: 'lecture',
      groupNumber: 1,
      day: 'Saturday',
      startTime: '08:15',
      endTime: '09:45',
      room: 'H13',
    },
  ],
};
const template = {
  _id: TEMPLATE,
  courses: [{ offering: OFFERING, slots: [{ slotId: LECTURE, week: null }] }],
};
const entry = {
  offering: OFFERING,
  courseCode: 'CSEN 301',
  slotType: 'lecture',
  slotId: LECTURE,
  week: null,
};
// The old record: processed, with entries (as left over from early testing)
const oldSchedule = {
  _id: OLD_SCHEDULE,
  student: STUDENT_PROFILE,
  term: TERM,
  status: 'processed',
  entries: [entry],
};
// The real advising schedule of the same term: a reopened draft
const advisingDraft = {
  _id: ADVISING_SCHEDULE,
  student: STUDENT_PROFILE,
  term: TERM,
  status: 'draft',
  entries: [entry],
  reopenedAt: new Date('2026-11-09'),
};

const profile = (role) => ({
  _id: STUDENT_PROFILE,
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 3,
  advisor: STAFF_ID,
  user: { fullName: 'Ahmed Hassan', role },
});
const user = (role) => ({ _id: STAFF_ID, role, isActive: true });
const get = (url, role) => {
  User.findById.mockResolvedValue(user(role));
  return request(app)
    .get(url)
    .set('Authorization', `Bearer ${signToken(user(role))}`);
};

// The stored records; find() applies the status filter like MongoDB would.
function database({ schedules = [], advising = [], studentRole = 'advising_student' }) {
  const byStatus = (docs) => (filter) =>
    lean(docs.filter((d) => filter.status.$in.includes(d.status)));
  Schedule.find.mockImplementation(byStatus(schedules));
  AdvisingSchedule.find.mockImplementation(byStatus(advising));
  AdvisingSchedule.distinct.mockImplementation(async (field, filter) => {
    expect(filter.status).toBeUndefined(); // every status counts
    return advising.map((d) => d[field]);
  });
  Student.findOne.mockReturnValue({ populate: () => lean(profile(studentRole)) });
  Term.find.mockReturnValue(lean([term]));
  ScheduleTemplate.find.mockReturnValue(lean([template]));
  Offering.find.mockReturnValue(lean([offering]));
  Course.find.mockReturnValue(lean([course]));
}

beforeEach(() => vi.clearAllMocks());

describe('an advising student with an old Schedule and an AdvisingSchedule in the same term', () => {
  beforeEach(() => database({ schedules: [oldSchedule], advising: [advisingDraft] }));

  it('shows the student nothing while the advising schedule is a draft', async () => {
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Your schedule is not available yet');
    const courses = await get('/api/schedules/me/courses', 'advising_student');
    expect(courses.status).toBe(404);
  });

  it('refuses the PDF (REQ-049)', async () => {
    const res = await get('/api/schedules/me/pdf', 'advising_student');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Your processed schedule is not available yet');
  });

  it.each(['advisor', 'coordinator', 'administrator'])(
    'shows the %s the advising draft, not the old Schedule',
    async (role) => {
      const res = await get('/api/schedules/students/64-10001', role);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        scheduleId: ADVISING_SCHEDULE,
        kind: 'advising',
        status: 'draft',
        isFinal: false,
      });
    },
  );

  it('shows the student the advising schedule once it is processed again', async () => {
    database({ schedules: [oldSchedule], advising: [{ ...advisingDraft, status: 'processed' }] });
    const res = await get('/api/schedules/me', 'advising_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ scheduleId: ADVISING_SCHEDULE, kind: 'advising' });
  });
});

describe('a normal student with only a Schedule record (REQ-030)', () => {
  it('still sees the processed standard schedule from its template', async () => {
    database({
      schedules: [
        {
          _id: OLD_SCHEDULE,
          student: STUDENT_PROFILE,
          term: TERM,
          status: 'processed',
          template: TEMPLATE,
          groupNumber: 3,
          entries: [],
        },
      ],
      studentRole: 'normal_student',
    });
    const res = await get('/api/schedules/me', 'normal_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      scheduleId: OLD_SCHEDULE,
      kind: 'standard',
      groupNumber: 3,
      isFinal: true,
    });
    expect(res.body.data.summary.totalCourses).toBe(1);
  });

  it('labels a Schedule record standard even when it has entries', async () => {
    database({ schedules: [oldSchedule], studentRole: 'normal_student' });
    const res = await get('/api/schedules/me', 'normal_student');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ scheduleId: OLD_SCHEDULE, kind: 'standard' });
  });
});
