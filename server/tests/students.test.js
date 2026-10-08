import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import { signToken } from '../src/utils/jwt.js';
import * as constants from '../src/config/constants.js';

const { ROLES } = constants;

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({
  default: { findOne: vi.fn(), findById: vi.fn(), find: vi.fn(), countDocuments: vi.fn() },
}));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn(), findOne: vi.fn(), findById: vi.fn() },
}));

const COORD_ID = '64b000000000000000000101';
const ADVISOR_ID = '64b000000000000000000201';
const UPDATED_1 = new Date('2026-09-01T10:00:00.000Z');
const UPDATED_2 = new Date('2026-08-15T08:30:00.000Z');

const ROW_KEYS = [
  '_id',
  'studentId',
  'fullName',
  'email',
  'studentType',
  'major',
  'currentSemester',
  'academicStanding',
  'advisor',
  'workflowStatus',
  'blockingStep',
  'isActive',
  'lastUpdated',
].sort();

const makeUser = (overrides = {}) => ({
  _id: COORD_ID,
  email: 'coordinator@guc.edu.eg',
  fullName: 'Cora Coordinator',
  role: ROLES.COORDINATOR,
  isActive: true,
  ...overrides,
});

const call = (url, user = makeUser()) =>
  request(app)
    .get(url)
    .set('Authorization', `Bearer ${signToken(user)}`);

// Fake populated advisor (as returned by populate('advisor', 'fullName email')), with leaked secrets on purpose.
const advisorDoc = () => ({
  _id: ADVISOR_ID,
  fullName: 'Hana Adel',
  email: 'hana.adel@guc.edu.eg',
  passwordHash: 'ADVISOR_HASH_SECRET',
  resetToken: 'ADVISOR_RESET_SECRET',
  resetTokenExpires: new Date('2030-01-01'),
  __v: 3,
});

// Fake populated Student docs (shape after populate + lean).
const advisingWithAdvisor = () => ({
  _id: '64c000000000000000000001',
  user: {
    _id: '64a000000000000000000001',
    fullName: 'Ahmed Hassan',
    email: 'ahmed.hassan@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    isActive: true,
    passwordHash: 'USER_HASH_SECRET',
    resetToken: 'USER_RESET_SECRET',
    resetTokenExpires: new Date('2030-01-01'),
    __v: 0,
  },
  studentId: '64-10001',
  faculty: 'MET',
  major: 'CS',
  currentSemester: 5,
  gpa: 1.9,
  completedHours: 80,
  academicStanding: 'Probation',
  advisingReasons: ['Probation'],
  advisor: advisorDoc(),
  // no workflowStatus, no blockingStep
  createdAt: new Date('2026-01-01'),
  updatedAt: UPDATED_1,
  __v: 2,
});

const normalNoStatus = () => ({
  _id: '64c000000000000000000002',
  user: {
    _id: '64a000000000000000000002',
    fullName: 'Mona Ali',
    email: 'mona.ali@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    isActive: true,
  },
  studentId: '61-2345',
  faculty: 'MET',
  major: 'DMET',
  currentSemester: 3,
  academicStanding: 'Good Academic Standing',
  groupNumber: 4,
  updatedAt: UPDATED_2,
  __v: 0,
});

const normalAssigned = () => ({
  _id: '64c000000000000000000003',
  user: {
    _id: '64a000000000000000000003',
    fullName: 'Omar Samir',
    email: 'omar.samir@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT,
    isActive: true,
  },
  studentId: '62-11111',
  major: 'CS',
  currentSemester: 7,
  academicStanding: 'Good Academic Standing',
  workflowStatus: 'Schedule Assigned',
  updatedAt: UPDATED_2,
});

const advisingDraftUndeclaredInactive = () => ({
  _id: '64c000000000000000000004',
  user: {
    _id: '64a000000000000000000004',
    fullName: 'Laila Fathy',
    email: 'laila.fathy@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT,
    isActive: false,
  },
  studentId: '63-22222',
  // no major (undeclared)
  currentSemester: 2,
  academicStanding: 'Good Academic Standing',
  advisingReasons: ['Undeclared major'],
  workflowStatus: 'Draft',
  blockingStep: 'Waiting for advisor draft',
  updatedAt: UPDATED_2,
});

const orphan = () => ({
  _id: '64c000000000000000000005',
  user: null,
  studentId: '60-33333',
  major: 'CS',
  currentSemester: 9,
  academicStanding: 'Good Academic Standing',
  updatedAt: UPDATED_2,
});

// Student.find(...).populate().populate().sort().skip().limit().lean() resolves to `docs`.
const findReturns = (docs) => {
  const chain = {};
  chain.populate = vi.fn().mockReturnValue(chain);
  chain.sort = vi.fn().mockReturnValue(chain);
  chain.skip = vi.fn().mockReturnValue(chain);
  chain.limit = vi.fn().mockReturnValue(chain);
  chain.select = vi.fn().mockReturnValue(chain);
  chain.lean = vi.fn().mockResolvedValue(docs);
  Student.find.mockReturnValue(chain);
  return chain;
};

const rowFor = (res, id) => res.body.data.find((r) => r._id === id);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue(makeUser());
  findReturns([]);
  Student.countDocuments.mockResolvedValue(0);
});

describe('REQ-006 students list: authentication', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).get('/api/students');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(Student.find).not.toHaveBeenCalled();
  });

  it('returns 401 with a garbage token', async () => {
    const res = await request(app)
      .get('/api/students')
      .set('Authorization', 'Bearer not.a.real.token');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(Student.find).not.toHaveBeenCalled();
  });

  it('returns 401 with a revoked (logged out) token', async () => {
    RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
    const res = await call('/api/students');
    expect(res.status).toBe(401);
    expect(Student.find).not.toHaveBeenCalled();
  });
});

describe('REQ-006 students list: authorization', () => {
  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR])(
    '%s gets 403 and no student query runs',
    async (role) => {
      const user = makeUser({ role });
      User.findById.mockResolvedValue(user);
      const res = await call('/api/students', user);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(Student.find).not.toHaveBeenCalled();
      expect(Student.countDocuments).not.toHaveBeenCalled();
    },
  );

  it.each([ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    '%s gets 200 with data and meta',
    async (role) => {
      const user = makeUser({ role });
      User.findById.mockResolvedValue(user);
      findReturns([advisingWithAdvisor(), normalNoStatus()]);
      Student.countDocuments.mockResolvedValue(2);
      const res = await call('/api/students', user);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 });
    },
  );
});

describe('REQ-006 students list: row shape', () => {
  it('returns exactly the spec keys for every row', async () => {
    findReturns([
      advisingWithAdvisor(),
      normalNoStatus(),
      normalAssigned(),
      advisingDraftUndeclaredInactive(),
      orphan(),
    ]);
    Student.countDocuments.mockResolvedValue(5);
    const res = await call('/api/students');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(5);
    for (const row of res.body.data) {
      expect(Object.keys(row).sort()).toEqual(ROW_KEYS);
    }
  });

  it('maps user and advisor fields for an advising student with an advisor', async () => {
    findReturns([advisingWithAdvisor()]);
    Student.countDocuments.mockResolvedValue(1);
    const res = await call('/api/students');
    expect(res.body.data[0]).toEqual({
      _id: '64c000000000000000000001',
      studentId: '64-10001',
      fullName: 'Ahmed Hassan',
      email: 'ahmed.hassan@student.guc.edu.eg',
      studentType: 'advising_student',
      major: 'CS',
      currentSemester: 5,
      academicStanding: 'Probation',
      advisor: { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'hana.adel@guc.edu.eg' },
      workflowStatus: 'Not Started',
      blockingStep: null,
      isActive: true,
      lastUpdated: UPDATED_1.toISOString(),
    });
  });

  it('studentType equals the user role for normal students and advisor is null when absent', async () => {
    findReturns([normalNoStatus()]);
    Student.countDocuments.mockResolvedValue(1);
    const res = await call('/api/students');
    const row = res.body.data[0];
    expect(row.studentType).toBe('normal_student');
    expect(row.fullName).toBe('Mona Ali');
    expect(row.email).toBe('mona.ali@student.guc.edu.eg');
    expect(row.advisor).toBeNull();
    expect(row.major).toBe('DMET');
    expect(row.currentSemester).toBe(3);
    expect(row.academicStanding).toBe('Good Academic Standing');
    expect(row.lastUpdated).toBe(UPDATED_2.toISOString());
  });

  it('major is null for an undeclared student and isActive reflects an inactive user', async () => {
    findReturns([advisingDraftUndeclaredInactive()]);
    Student.countDocuments.mockResolvedValue(1);
    const res = await call('/api/students');
    const row = res.body.data[0];
    expect(row.major).toBeNull();
    expect(row.isActive).toBe(false);
    expect(row.advisor).toBeNull();
    expect(row.studentType).toBe('advising_student');
  });

  it('an orphan doc (user null) gives null user fields without crashing', async () => {
    findReturns([orphan(), normalNoStatus()]);
    Student.countDocuments.mockResolvedValue(2);
    const res = await call('/api/students');
    expect(res.status).toBe(200);
    const row = rowFor(res, '64c000000000000000000005');
    expect(row.fullName).toBeNull();
    expect(row.email).toBeNull();
    expect(row.studentType).toBeNull();
    expect(row.isActive).toBeNull();
    expect(row.studentId).toBe('60-33333');
    expect(row.advisor).toBeNull();
    expect(row.blockingStep).toBeNull();
  });

  it('never returns passwordHash, resetToken, resetTokenExpires or __v', async () => {
    findReturns([advisingWithAdvisor(), normalNoStatus()]);
    Student.countDocuments.mockResolvedValue(2);
    const res = await call('/api/students');
    const body = JSON.stringify(res.body);
    for (const secret of ['passwordHash', 'resetToken', 'resetTokenExpires', '__v']) {
      expect(body).not.toContain(secret);
    }
    for (const value of [
      'USER_HASH_SECRET',
      'USER_RESET_SECRET',
      'ADVISOR_HASH_SECRET',
      'ADVISOR_RESET_SECRET',
    ]) {
      expect(body).not.toContain(value);
    }
    expect(Object.keys(rowFor(res, '64c000000000000000000001').advisor).sort()).toEqual([
      '_id',
      'email',
      'fullName',
    ]);
  });
});

describe('REQ-006 students list: workflow status and blocking step', () => {
  beforeEach(() => {
    findReturns([
      advisingWithAdvisor(),
      normalNoStatus(),
      normalAssigned(),
      advisingDraftUndeclaredInactive(),
      orphan(),
    ]);
    Student.countDocuments.mockResolvedValue(5);
  });

  it("advising student without a stored status defaults to 'Not Started'", async () => {
    const res = await call('/api/students');
    expect(rowFor(res, '64c000000000000000000001').workflowStatus).toBe('Not Started');
  });

  it('normal student without a stored status gets null', async () => {
    const res = await call('/api/students');
    expect(rowFor(res, '64c000000000000000000002').workflowStatus).toBeNull();
  });

  it('stored statuses are preserved as-is', async () => {
    const res = await call('/api/students');
    expect(rowFor(res, '64c000000000000000000003').workflowStatus).toBe('Schedule Assigned');
    expect(rowFor(res, '64c000000000000000000004').workflowStatus).toBe('Draft');
  });

  it('blockingStep is null when absent and preserved when present', async () => {
    const res = await call('/api/students');
    expect(rowFor(res, '64c000000000000000000001').blockingStep).toBeNull();
    expect(rowFor(res, '64c000000000000000000002').blockingStep).toBeNull();
    expect(rowFor(res, '64c000000000000000000004').blockingStep).toBe('Waiting for advisor draft');
  });
});

describe('REQ-006 students list: pagination and query shape', () => {
  it('defaults to page 1 and limit 20', async () => {
    const chain = findReturns([normalNoStatus()]);
    Student.countDocuments.mockResolvedValue(33);
    const res = await call('/api/students');
    expect(res.status).toBe(200);
    expect(chain.skip).toHaveBeenCalledWith(0);
    expect(chain.limit).toHaveBeenCalledWith(20);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 33, pages: 2 });
  });

  it('?page=2&limit=5 skips 5, limits 5 and reports ceil pages', async () => {
    const chain = findReturns([normalNoStatus()]);
    Student.countDocuments.mockResolvedValue(11);
    const res = await call('/api/students?page=2&limit=5');
    expect(res.status).toBe(200);
    expect(chain.skip).toHaveBeenCalledWith(5);
    expect(chain.limit).toHaveBeenCalledWith(5);
    expect(res.body.meta).toEqual({ page: 2, limit: 5, total: 11, pages: 3 });
  });

  it('empty collection gives data [] with total 0 and pages 0', async () => {
    findReturns([]);
    Student.countDocuments.mockResolvedValue(0);
    const res = await call('/api/students');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 0, pages: 0 });
  });

  it('sorts by updatedAt desc then _id desc and populates user and advisor', async () => {
    const chain = findReturns([advisingWithAdvisor()]);
    Student.countDocuments.mockResolvedValue(1);
    await call('/api/students');
    expect(Student.find).toHaveBeenCalledTimes(1);
    expect(chain.sort).toHaveBeenCalledWith({ updatedAt: -1, _id: -1 });
    const populated = chain.populate.mock.calls.map((c) =>
      typeof c[0] === 'string' ? c[0] : c[0]?.path,
    );
    expect(populated).toEqual(expect.arrayContaining(['user', 'advisor']));
    expect(chain.lean).toHaveBeenCalled();
    expect(Student.countDocuments).toHaveBeenCalledTimes(1);
  });

  it('populated user selection never asks for secret fields', async () => {
    const chain = findReturns([]);
    await call('/api/students');
    const userCall = chain.populate.mock.calls.find(
      (c) => c[0] === 'user' || c[0]?.path === 'user',
    );
    const selection = String(userCall[1] ?? userCall[0]?.select ?? '');
    expect(selection).not.toMatch(/passwordHash|resetToken/);
  });
});

describe('REQ-006 students list: query validation', () => {
  it.each([['page=0'], ['page=-1'], ['limit=0'], ['limit=101'], ['limit=abc'], ['page=1.5']])(
    '?%s returns 400 with details',
    async (qs) => {
      const res = await call(`/api/students?${qs}`);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.details)).toBe(true);
      expect(res.body.details.length).toBeGreaterThan(0);
      expect(Student.find).not.toHaveBeenCalled();
    },
  );

  it('accepts limit=100', async () => {
    const chain = findReturns([]);
    const res = await call('/api/students?limit=100');
    expect(res.status).toBe(200);
    expect(chain.limit).toHaveBeenCalledWith(100);
    expect(res.body.meta.limit).toBe(100);
  });

  it('ignores unknown query params (200)', async () => {
    findReturns([]);
    const res = await call('/api/students?foo=bar&sortBy=name');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe('REQ-006 students list: workflow status constants', () => {
  const ADVISING = [
    'Not Started',
    'Draft',
    'Ready for Student Review',
    'Change Request Pending',
    'Pending Approval',
    'Awaiting Payment Choice',
    'Deferred to Next Installment',
    'Ready to Process',
    'Processed',
    'Reopened',
  ];
  const NORMAL = [
    'Schedule Assigned',
    'Swap Request Open',
    'Swap Completed',
    'Swap Withdrawn',
    'Swap Expired',
  ];

  it('ADVISING_WORKFLOW_STATUS_VALUES holds the 10 advising statuses', () => {
    expect(Array.isArray(constants.ADVISING_WORKFLOW_STATUS_VALUES)).toBe(true);
    expect([...constants.ADVISING_WORKFLOW_STATUS_VALUES].sort()).toEqual([...ADVISING].sort());
  });

  it('WORKFLOW_STATUS_VALUES holds all 15 statuses', () => {
    expect(Array.isArray(constants.WORKFLOW_STATUS_VALUES)).toBe(true);
    expect(constants.WORKFLOW_STATUS_VALUES).toHaveLength(15);
    expect([...constants.WORKFLOW_STATUS_VALUES].sort()).toEqual([...ADVISING, ...NORMAL].sort());
  });
});

describe('REQ-006 students list: extra query and error checks', () => {
  it('populates user and advisor with only the public fields', async () => {
    const chain = findReturns([]);
    await call('/api/students');
    expect(chain.populate).toHaveBeenCalledWith('user', 'fullName email role isActive');
    expect(chain.populate).toHaveBeenCalledWith('advisor', 'fullName email');
  });

  it('find and countDocuments use the same (empty) filter so total matches the list', async () => {
    findReturns([]);
    await call('/api/students');
    expect(Student.find).toHaveBeenCalledWith({});
    expect(Student.countDocuments).toHaveBeenCalledWith({});
  });

  it('accepts limit=1 and a page past the end returns data [] with correct meta', async () => {
    const chain = findReturns([]);
    Student.countDocuments.mockResolvedValue(3);
    const res = await call('/api/students?page=10&limit=1');
    expect(res.status).toBe(200);
    expect(chain.skip).toHaveBeenCalledWith(9);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toEqual({ page: 10, limit: 1, total: 3, pages: 3 });
  });

  it('an advisor reference that no longer exists (populate gives null) returns advisor null', async () => {
    findReturns([{ ...advisingWithAdvisor(), advisor: null }]);
    Student.countDocuments.mockResolvedValue(1);
    const res = await call('/api/students');
    expect(res.status).toBe(200);
    expect(res.body.data[0].advisor).toBeNull();
  });

  it('a database failure is reported as a JSON error, not a crash', async () => {
    const chain = findReturns([]);
    chain.lean.mockRejectedValue(new Error('db down'));
    const res = await call('/api/students');
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });
});
