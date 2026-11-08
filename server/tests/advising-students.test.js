import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Preference from '../src/models/Preference.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { findOpenAdvisingTerm, findLatestTerm } from '../src/services/termLookup.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Preference.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/services/termLookup.js', () => ({
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));

const ADVISOR_ID = '64b000000000000000000001';
const STUDENT_ID = '64b0000000000000000000a1';
const ADVISING_USER_IDS = ['64b0000000000000000000b1', '64b0000000000000000000b2'];
const TERM_ID = '64b0000000000000000000c1';

const makeUser = (role) => ({
  _id: ADVISOR_ID,
  email: 'staff@guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});

const asRole = (role) => {
  const user = makeUser(role);
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};

const get = (path, role = ROLES.ADVISOR) =>
  request(app).get(path).set('Authorization', asRole(role));

// Student.find(...).populate().populate().lean()
let studentRows;
const chain = (result) => {
  const c = { populate: vi.fn(), lean: vi.fn().mockResolvedValue(result) };
  c.populate.mockReturnValue(c);
  return c;
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  studentRows = [{ _id: STUDENT_ID, studentId: '64-10001', updatedAt: '2026-01-01T00:00:00.000Z' }];
  User.find.mockImplementation((q) => {
    if (q && q.role) return { distinct: vi.fn().mockResolvedValue(ADVISING_USER_IDS) };
    return Promise.resolve([{ _id: ADVISING_USER_IDS[0] }]);
  });
  Student.find.mockImplementation(() => chain(studentRows));
});

const lastStudentQuery = () => Student.find.mock.calls.at(-1)[0];

describe('access control', () => {
  const routes = [
    '/api/advising-students',
    '/api/advising-students/search',
    '/api/advising-students/filter',
    `/api/advising-students/${STUDENT_ID}`,
  ];

  beforeEach(() => {
    Student.findById.mockImplementation(() =>
      chain({ _id: STUDENT_ID, user: { _id: ADVISING_USER_IDS[0], role: ROLES.ADVISING_STUDENT } }),
    );
  });

  it.each(routes)('GET %s answers 401 without a token', async (path) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(401);
  });

  describe.each(routes)('GET %s', (path) => {
    it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
      'answers 403 for %s',
      async (role) => {
        const res = await get(path, role);
        expect(res.status).toBe(403);
        expect(Student.find).not.toHaveBeenCalled();
        expect(Student.findById).not.toHaveBeenCalled();
      },
    );

    it('answers 200 for advisor', async () => {
      const res = await get(path, ROLES.ADVISOR);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('GET /:id/preferences', () => {
    const path = `/api/advising-students/${STUDENT_ID}/preferences`;

    beforeEach(() => {
      findOpenAdvisingTerm.mockResolvedValue(null);
      findLatestTerm.mockResolvedValue(null);
    });

    it('answers 401 without a token', async () => {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
    });

    it.each([ROLES.ADVISOR, ROLES.COORDINATOR])('answers 200 for %s', async (role) => {
      const res = await get(path, role);
      expect(res.status).toBe(200);
    });

    it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
      'answers 403 for %s',
      async (role) => {
        const res = await get(path, role);
        expect(res.status).toBe(403);
        expect(Student.findById).not.toHaveBeenCalled();
      },
    );
  });
});

describe('REQ-050 GET /api/advising-students', () => {
  it('only queries users with the advising_student role', async () => {
    const res = await get('/api/advising-students');

    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT });
    expect(lastStudentQuery()).toEqual({ user: { $in: ADVISING_USER_IDS } });
  });

  it('defaults workflowStatus to Not Started, blockingStep to null and adds lastUpdated', async () => {
    const res = await get('/api/advising-students');

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      studentId: '64-10001',
      workflowStatus: 'Not Started',
      blockingStep: null,
      lastUpdated: '2026-01-01T00:00:00.000Z',
    });
  });

  it('keeps a stored workflowStatus and blockingStep', async () => {
    studentRows = [
      {
        _id: STUDENT_ID,
        workflowStatus: 'Draft',
        blockingStep: 'Approval pending',
        updatedAt: '2026-02-02T00:00:00.000Z',
      },
    ];
    const res = await get('/api/advising-students');

    expect(res.body.data[0]).toMatchObject({
      workflowStatus: 'Draft',
      blockingStep: 'Approval pending',
      lastUpdated: '2026-02-02T00:00:00.000Z',
    });
  });
});

describe('REQ-051 GET /api/advising-students/search', () => {
  const searchUserQuery = () => User.find.mock.calls.find(([q]) => q && q.$or)[0];

  it('matches student ID, full name or email', async () => {
    const res = await get('/api/advising-students/search?search=ali');

    expect(res.status).toBe(200);
    const userQuery = searchUserQuery();
    expect(userQuery._id).toEqual({ $in: ADVISING_USER_IDS });
    expect(userQuery.$or).toEqual([{ fullName: /ali/i }, { email: /ali/i }]);

    const studentQuery = lastStudentQuery();
    expect(studentQuery.user).toEqual({ $in: ADVISING_USER_IDS });
    expect(studentQuery.$or).toEqual([
      { studentId: /ali/i },
      { user: { $in: [ADVISING_USER_IDS[0]] } },
    ]);
  });

  it.each(['a.b', '('])('treats %s literally (no 500)', async (text) => {
    const res = await get(`/api/advising-students/search?search=${encodeURIComponent(text)}`);

    expect(res.status).toBe(200);
    const regex = lastStudentQuery().$or[0].studentId;
    expect(regex.test(text)).toBe(true);
    if (text === 'a.b') expect(regex.test('axb')).toBe(false);
  });

  it('returns everything for an empty search', async () => {
    const res = await get('/api/advising-students/search?search=');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(lastStudentQuery().$or[0].studentId.test('anything')).toBe(true);
  });

  it('returns everything when search is missing', async () => {
    const res = await get('/api/advising-students/search');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
  });

  it('adds the same default fields to each row', async () => {
    const res = await get('/api/advising-students/search?search=64');

    expect(res.body.data[0]).toMatchObject({ workflowStatus: 'Not Started', blockingStep: null });
  });
});

describe('REQ-052 GET /api/advising-students/filter', () => {
  const filter = (qs = '') => get(`/api/advising-students/filter${qs}`);

  it('with no filter returns the same set and query as the plain list', async () => {
    const plain = await get('/api/advising-students');
    const plainQuery = lastStudentQuery();
    const res = await filter();

    expect(res.status).toBe(200);
    expect(lastStudentQuery()).toEqual(plainQuery);
    expect(res.body.data).toEqual(plain.body.data);
  });

  it('ignores blank filter values', async () => {
    const res = await filter('?advisor=&major=%20&blockingStep=');

    expect(res.status).toBe(200);
    expect(lastStudentQuery()).toEqual({ user: { $in: ADVISING_USER_IDS } });
  });

  it('filters by advisor id', async () => {
    const res = await filter(`?advisor=${ADVISOR_ID}`);

    expect(res.status).toBe(200);
    expect(lastStudentQuery().advisor).toBe(ADVISOR_ID);
  });

  it('answers 400 for an invalid advisor id', async () => {
    const res = await filter('?advisor=not-an-id');

    expect(res.status).toBe(400);
    expect(Student.find).not.toHaveBeenCalled();
  });

  it('filters by major', async () => {
    await filter('?major=CS');
    expect(lastStudentQuery().major).toBe('CS');
  });

  it('filters by advising reason', async () => {
    await filter('?advisingReason=Probation');
    expect(lastStudentQuery().advisingReasons).toBe('Probation');
  });

  it('filters by schedule status', async () => {
    await filter('?scheduleStatus=Draft');
    expect(lastStudentQuery().workflowStatus).toBe('Draft');
  });

  it("matches missing status too for 'Not Started'", async () => {
    await filter('?scheduleStatus=Not%20Started');
    expect(lastStudentQuery().workflowStatus).toEqual({ $in: ['Not Started', null] });
  });

  describe('blockingStep (pending-request type)', () => {
    it('puts a valid step in the query as-is', async () => {
      const res = await filter(`?blockingStep=${encodeURIComponent('Approval pending')}`);

      expect(res.status).toBe(200);
      expect(lastStudentQuery().blockingStep).toBe('Approval pending');
    });

    it("turns 'none' into blockingStep: null", async () => {
      const res = await filter('?blockingStep=none');

      expect(res.status).toBe(200);
      const query = lastStudentQuery();
      expect(query).toHaveProperty('blockingStep', null);
    });

    it("answers 400 for 'Swap request awaiting review'", async () => {
      const res = await filter(
        `?blockingStep=${encodeURIComponent('Swap request awaiting review')}`,
      );

      expect(res.status).toBe(400);
      expect(Student.find).not.toHaveBeenCalled();
    });

    it('answers 400 for an unknown value and never calls Student.find', async () => {
      const res = await filter('?blockingStep=whatever');

      expect(res.status).toBe(400);
      expect(Student.find).not.toHaveBeenCalled();
    });
  });

  it('combines several filters in the same query (AND)', async () => {
    const res = await filter(
      `?advisor=${ADVISOR_ID}&major=CS&advisingReason=Probation&scheduleStatus=Draft&blockingStep=${encodeURIComponent('Approval pending')}`,
    );

    expect(res.status).toBe(200);
    expect(Student.find).toHaveBeenCalledTimes(1);
    expect(lastStudentQuery()).toEqual({
      user: { $in: ADVISING_USER_IDS },
      advisor: ADVISOR_ID,
      major: 'CS',
      advisingReasons: 'Probation',
      workflowStatus: 'Draft',
      blockingStep: 'Approval pending',
    });
  });

  it.each([
    '?advisor[$ne]=x',
    '?major[$ne]=x',
    '?advisingReason[$ne]=x',
    '?scheduleStatus[$ne]=x',
    '?blockingStep[$ne]=x',
    '?major=CS&major=IT',
    '?advisor[]=x',
  ])('never lets %s reach the query as an operator', async (qs) => {
    const res = await filter(qs);

    expect([200, 400]).toContain(res.status);
    if (Student.find.mock.calls.length) {
      expect(lastStudentQuery()).toEqual({ user: { $in: ADVISING_USER_IDS } });
    }
  });
});

describe('REQ-053 GET /api/advising-students/:id', () => {
  const advisingStudent = () => ({
    _id: STUDENT_ID,
    studentId: '64-10001',
    updatedAt: '2026-03-03T00:00:00.000Z',
    user: {
      _id: ADVISING_USER_IDS[0],
      fullName: 'Sam Student',
      email: 'sam@student.guc.edu.eg',
      role: ROLES.ADVISING_STUDENT,
    },
  });

  it('returns the details of a valid id', async () => {
    Student.findById.mockImplementation(() => chain(advisingStudent()));
    const res = await get(`/api/advising-students/${STUDENT_ID}`);

    expect(res.status).toBe(200);
    expect(Student.findById).toHaveBeenCalledWith(STUDENT_ID);
    expect(res.body.data).toMatchObject({
      studentId: '64-10001',
      user: {
        _id: ADVISING_USER_IDS[0],
        fullName: 'Sam Student',
        email: 'sam@student.guc.edu.eg',
      },
      workflowStatus: 'Not Started',
      blockingStep: null,
      lastUpdated: '2026-03-03T00:00:00.000Z',
    });
    expect(res.body.data.user.role).toBeUndefined();
  });

  it('answers 400 for a malformed id', async () => {
    const res = await get('/api/advising-students/not-an-id');

    expect(res.status).toBe(400);
    expect(Student.findById).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown id', async () => {
    Student.findById.mockImplementation(() => chain(null));
    const res = await get(`/api/advising-students/${STUDENT_ID}`);

    expect(res.status).toBe(404);
  });

  it('answers 404 when the student is not an advising student', async () => {
    const doc = advisingStudent();
    doc.user.role = ROLES.NORMAL_STUDENT;
    Student.findById.mockImplementation(() => chain(doc));
    const res = await get(`/api/advising-students/${STUDENT_ID}`);

    expect(res.status).toBe(404);
  });
});

describe('REQ-058 GET /api/advising-students/:id/preferences', () => {
  const path = `/api/advising-students/${STUDENT_ID}/preferences`;
  const term = { _id: TERM_ID, academicYear: '2026-2027', season: 'Fall' };

  const preferenceLean = (doc) => ({ lean: vi.fn().mockResolvedValue(doc) });

  beforeEach(() => {
    Student.findById.mockImplementation(() =>
      chain({ _id: STUDENT_ID, user: { role: ROLES.ADVISING_STUDENT } }),
    );
    findOpenAdvisingTerm.mockResolvedValue(term);
    findLatestTerm.mockResolvedValue(null);
  });

  it('answers 400 for a malformed id', async () => {
    const res = await get('/api/advising-students/not-an-id/preferences');

    expect(res.status).toBe(400);
    expect(Student.findById).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown student', async () => {
    Student.findById.mockImplementation(() => chain(null));
    const res = await get(path);

    expect(res.status).toBe(404);
  });

  it('answers 404 when the student is not an advising student', async () => {
    Student.findById.mockImplementation(() =>
      chain({ _id: STUDENT_ID, user: { role: ROLES.NORMAL_STUDENT } }),
    );
    const res = await get(path);

    expect(res.status).toBe(404);
  });

  it('returns the submitted preferences sorted by priority', async () => {
    Preference.findOne.mockReturnValue(
      preferenceLean({
        items: [
          { course: 'B', priority: 2 },
          { course: 'A', priority: 1 },
        ],
        note: 'Prefer mornings',
        submittedAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-02T00:00:00.000Z',
      }),
    );
    const res = await get(path);

    expect(res.status).toBe(200);
    expect(Preference.findOne).toHaveBeenCalledWith({ student: STUDENT_ID, term: TERM_ID });
    expect(res.body.data).toEqual({
      term: { id: TERM_ID, academicYear: '2026-2027', season: 'Fall' },
      submitted: true,
      preferences: {
        items: [
          { course: 'A', priority: 1 },
          { course: 'B', priority: 2 },
        ],
        note: 'Prefer mornings',
        submittedAt: '2026-04-01T00:00:00.000Z',
        lastUpdated: '2026-04-02T00:00:00.000Z',
      },
    });
  });

  it('returns an empty state (not an error) when nothing was submitted', async () => {
    Preference.findOne.mockReturnValue(preferenceLean(null));
    const res = await get(path);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      term: { id: TERM_ID, academicYear: '2026-2027', season: 'Fall' },
      submitted: false,
      preferences: null,
    });
  });

  it('falls back to the latest term when no advising term is open', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    findLatestTerm.mockResolvedValue(term);
    Preference.findOne.mockReturnValue(preferenceLean(null));
    const res = await get(path);

    expect(res.status).toBe(200);
    expect(Preference.findOne).toHaveBeenCalledWith({ student: STUDENT_ID, term: TERM_ID });
  });

  it('returns term null when there is no term at all', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    findLatestTerm.mockResolvedValue(null);
    const res = await get(path);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ term: null, submitted: false, preferences: null });
    expect(Preference.findOne).not.toHaveBeenCalled();
  });
});
