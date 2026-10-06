import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Preference from '../src/models/Preference.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { findTermById, findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { signToken } from '../src/utils/jwt.js';

// Models and the term lookup are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } })); // REQ-003: no token is logged out
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Preference.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));

const ADVISOR_ID = '64b000000000000000000011';
const OTHER_ADVISOR_ID = '64b000000000000000000012';
const COORDINATOR_ID = '64b000000000000000000013';
const STUDENT_PROFILE_ID = '64b0000000000000000000b1';
const TERM_ID = '64b0000000000000000000a1';
const URL = '/api/advising-schedules/students/64-10001';

const lean = (value) => ({ lean: vi.fn().mockResolvedValue(value) });
// Student.findOne(...).populate(...).populate(...).lean()
const populated = (value) => {
  const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(value) };
  return chain;
};
const staff = (_id, role) => ({ _id, role, isActive: true });
const tokenFor = (u) => {
  User.findById.mockResolvedValue(u);
  return `Bearer ${signToken(u)}`;
};
const advisor = () => tokenFor(staff(ADVISOR_ID, 'advisor'));
const coordinator = () => tokenFor(staff(COORDINATOR_ID, 'coordinator'));

const day = 24 * 3600 * 1000;
const openTerm = {
  _id: TERM_ID,
  academicYear: '2026/2027',
  season: 'Winter',
  advisingDeadline: new Date(Date.now() + 7 * day),
};
const closedTerm = { ...openTerm, advisingDeadline: new Date(Date.now() - day) };
const ahmed = {
  _id: STUDENT_PROFILE_ID,
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 3,
  advisingReasons: ['probation'],
  user: {
    fullName: 'Ahmed Hassan',
    email: 'ahmed.hassan@student.guc.edu.eg',
    role: 'advising_student',
  },
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Advisor One', email: 'advisor1@guc.edu.eg' },
};
const preference = {
  items: [{ priority: 1, type: 'desiredDayOff', day: 'Tuesday' }],
  note: 'I work on Tuesdays',
  submittedAt: new Date('2026-10-01T10:00:00Z'),
  updatedAt: new Date('2026-10-02T10:00:00Z'),
  revision: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(populated(ahmed));
  Preference.findOne.mockReturnValue(lean(preference));
  AdvisingSchedule.findOne.mockReturnValue(lean(null));
  AdvisingSchedule.create.mockImplementation(async (doc) => ({
    _id: '64b0000000000000000000c1',
    ...doc,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  findOpenAdvisingTerm.mockResolvedValue(openTerm);
  findTermById.mockResolvedValue(openTerm);
});

describe('REQ-062 draft setup (GET)', () => {
  it('shows the assigned advisor the student, the open term and the submitted preferences', async () => {
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.student).toMatchObject({
      studentId: '64-10001',
      fullName: 'Ahmed Hassan',
    });
    expect(res.body.data.term).toMatchObject({ id: TERM_ID, season: 'Winter' });
    expect(res.body.data.isOpen).toBe(true);
    expect(res.body.data.preferences.items).toHaveLength(1);
    expect(res.body.data.preferences.note).toBe('I work on Tuesdays');
    expect(res.body.data.schedule).toBeNull();
  });

  it('works when the student submitted no preferences', async () => {
    Preference.findOne.mockReturnValue(lean(null));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.preferences).toBeNull();
  });

  it('shows an existing draft', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean({ _id: '64b0000000000000000000c1', status: 'draft', entries: [] }),
    );
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.schedule).toMatchObject({ status: 'draft', entryCount: 0 });
  });

  it('returns no term when no term is open for advising', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.term).toBeNull();
    expect(res.body.data.isOpen).toBe(false);
  });
});

describe('REQ-062 create a draft (POST)', () => {
  it('creates an empty draft for the assigned advisor', async () => {
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(201);
    expect(AdvisingSchedule.create).toHaveBeenCalledWith({
      student: STUDENT_PROFILE_ID,
      term: TERM_ID,
      status: 'draft',
      entries: [],
      createdBy: ADVISOR_ID,
      updatedBy: ADVISOR_ID,
    });
    expect(res.body.data.schedule).toMatchObject({ status: 'draft', entryCount: 0 });
    expect(res.body.data.preferences.items).toHaveLength(1); // still shown after creating
  });

  it('lets a coordinator create a draft for any advising student', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).post(URL).set('Authorization', coordinator()).send({});
    expect(res.status).toBe(201);
  });

  it('does not need submitted preferences', async () => {
    Preference.findOne.mockReturnValue(lean(null));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(201);
    expect(res.body.data.preferences).toBeNull();
  });

  it('uses the requested term', async () => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', advisor())
      .send({ termId: TERM_ID });
    expect(res.status).toBe(201);
    expect(findTermById).toHaveBeenCalledWith(TERM_ID);
  });

  it('refuses a second schedule for the same term (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean({ _id: 'x', status: 'draft', entries: [] }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });

  it('refuses when another user created it at the same moment (409)', async () => {
    AdvisingSchedule.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(409);
  });

  it('refuses after the advising deadline (403)', async () => {
    findTermById.mockResolvedValue(closedTerm);
    const res = await request(app)
      .post(URL)
      .set('Authorization', advisor())
      .send({ termId: TERM_ID });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/deadline/);
  });

  it('refuses when no term is open for advising (404)', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(404);
  });
});

describe('REQ-062 who may build a schedule', () => {
  it('an advisor cannot build a schedule for a student assigned to another advisor', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(403);
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });

  it('refuses a normal student (400)', async () => {
    Student.findOne.mockReturnValue(
      populated({ ...ahmed, user: { ...ahmed.user, role: 'normal_student' } }),
    );
    const res = await request(app).post(URL).set('Authorization', coordinator()).send({});
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown student ID', async () => {
    Student.findOne.mockReturnValue(populated(null));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(404);
  });

  it('rejects a malformed student ID (400)', async () => {
    const res = await request(app)
      .get('/api/advising-schedules/students/abc')
      .set('Authorization', coordinator());
    expect(res.status).toBe(400);
  });

  it.each(['advising_student', 'normal_student', 'administrator'])(
    'denies the %s role (403)',
    async (role) => {
      const res = await request(app)
        .post(URL)
        .set('Authorization', tokenFor(staff(ADVISOR_ID, role)))
        .send({});
      expect(res.status).toBe(403);
    },
  );

  it('requires a login (401)', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });
});
