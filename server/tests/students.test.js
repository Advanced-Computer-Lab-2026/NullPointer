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

// REQ-008 change: the only allowed blocking steps (exact text, this order).
const BLOCKING_STEPS = [
  'Swap request awaiting review',
  'Advisor to create the draft',
  'Advisor to complete the draft',
  'Student review or slot-change request',
  'Slot-change request decision',
  'Approval pending',
  'Student payment choice',
  'Awaiting settlement (next installment)',
  'Advisor to process the schedule',
  'Advisor to update the reopened schedule',
];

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
  blockingStep: 'Advisor to create the draft',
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
    expect(rowFor(res, '64c000000000000000000004').blockingStep).toBe(
      'Advisor to create the draft',
    );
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

// ---------------------------------------------------------------------------
// REQ-007 (search) + REQ-008 (filters)
// ---------------------------------------------------------------------------

const VALID_ADVISOR = '64b0000000000000000002aa';
// Ids returned by the mocked User.find(cond).distinct('_id'), chosen by the shape of `cond`.
const TEXT_IDS = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
const ACTIVE_IDS = ['64a0000000000000000000a1'];
const INACTIVE_IDS = ['64a0000000000000000000b1'];
const ADVISING_IDS = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
const NORMAL_IDS = ['64a0000000000000000000e1'];

const idsFor = (cond = {}) => {
  if (cond.$or) return TEXT_IDS;
  if ('isActive' in cond) return cond.isActive ? ACTIVE_IDS : INACTIVE_IDS;
  if (cond.role === ROLES.ADVISING_STUDENT) return ADVISING_IDS;
  if (cond.role === ROLES.NORMAL_STUDENT) return NORMAL_IDS;
  return [];
};

const mockUserFind = () => {
  User.find.mockImplementation((cond) => ({
    distinct: vi.fn().mockResolvedValue(idsFor(cond)),
  }));
};

// The filter passed to Student.find (first call).
const studentFilter = () => Student.find.mock.calls[0][0];
// The conditions inside { $and: [...] }.
const conditions = () => studentFilter().$and;
// All User.find conditions, in any order.
const userConds = () => User.find.mock.calls.map((c) => c[0]);
const textUserCond = () => userConds().find((c) => c && c.$or);
// The { $or: [{ studentId }, { user }] } search condition.
const searchCond = () =>
  conditions().find((c) => Array.isArray(c.$or) && c.$or.some((o) => 'studentId' in o));
const searchRegex = () => searchCond().$or.find((o) => 'studentId' in o).studentId;

const expectSameFilterForFindAndCount = () => {
  expect(Student.find).toHaveBeenCalledTimes(1);
  expect(Student.countDocuments).toHaveBeenCalledTimes(1);
  expect(Student.countDocuments.mock.calls[0][0]).toEqual(Student.find.mock.calls[0][0]);
};

const expect400 = (res) => {
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
  expect(res.body.message).toBe('Validation failed');
  expect(Array.isArray(res.body.details)).toBe(true);
  expect(res.body.details.length).toBeGreaterThan(0);
  expect(Student.find).not.toHaveBeenCalled();
  expect(Student.countDocuments).not.toHaveBeenCalled();
};

describe('REQ-007 students search: matching', () => {
  beforeEach(mockUserFind);

  it('builds { $or: [studentId regex, user $in text ids] } for q', async () => {
    const res = await call('/api/students?q=ahmed');
    expect(res.status).toBe(200);
    expect(conditions()).toHaveLength(1);
    expect(searchCond()).toEqual({
      $or: [{ studentId: expect.any(RegExp) }, { user: { $in: TEXT_IDS } }],
    });
    expectSameFilterForFindAndCount();
  });

  it('matches by student ID (regex on studentId)', async () => {
    const res = await call('/api/students?q=64-10001');
    expect(res.status).toBe(200);
    const re = searchRegex();
    expect(re.test('64-10001')).toBe(true);
    expect(re.test('61-2345')).toBe(false);
  });

  it('matches by full name: the User text query uses $or on fullName and email', async () => {
    const res = await call('/api/students?q=Ahmed');
    expect(res.status).toBe(200);
    const cond = textUserCond();
    expect(cond).toBeDefined();
    expect(cond.$or).toEqual([{ fullName: expect.any(RegExp) }, { email: expect.any(RegExp) }]);
    expect(cond.$or[0].fullName.test('Ahmed Hassan')).toBe(true);
    expect(cond.$or[0].fullName.test('Mona Ali')).toBe(false);
    // only student users are searched
    expect(cond.role).toEqual({ $in: constants.STUDENT_ROLES });
    expect(searchCond().$or[1]).toEqual({ user: { $in: TEXT_IDS } });
  });

  it('matches by GUC email', async () => {
    const res = await call('/api/students?q=mona.ali%40student');
    expect(res.status).toBe(200);
    const emailRe = textUserCond().$or[1].email;
    expect(emailRe.test('mona.ali@student.guc.edu.eg')).toBe(true);
    expect(emailRe.test('monaXali@student.guc.edu.eg')).toBe(false);
  });

  it('is case-insensitive (flag i) on studentId, fullName and email', async () => {
    await call('/api/students?q=AHMED');
    expect(searchRegex().flags).toContain('i');
    const [{ fullName }, { email }] = textUserCond().$or;
    expect(fullName.flags).toContain('i');
    expect(email.flags).toContain('i');
    expect(fullName.test('ahmed hassan')).toBe(true);
  });

  it('escapes regex special characters (q=a.b -> source a\\.b)', async () => {
    const res = await call('/api/students?q=a.b');
    expect(res.status).toBe(200);
    expect(searchRegex().source).toBe('a\\.b');
    expect(textUserCond().$or[0].fullName.source).toBe('a\\.b');
    expect(searchRegex().test('axb')).toBe(false);
    expect(searchRegex().test('a.b')).toBe(true);
  });

  it('q=( does not throw and returns 200', async () => {
    const res = await call('/api/students?q=(');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(searchRegex().source).toBe('\\(');
  });

  it.each([['.*'], ['a+b'], ['[x]'], ['$^'], ['a|b'], ['\\']])(
    'q=%s is matched literally',
    async (q) => {
      const res = await call(`/api/students?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      expect(searchRegex().test(q)).toBe(true);
    },
  );

  it('trims q before searching', async () => {
    const res = await call('/api/students?q=%20%20ahmed%20');
    expect(res.status).toBe(200);
    expect(searchRegex().source).toBe('ahmed');
  });
});

describe('REQ-007 students search: empty, too long, pagination', () => {
  beforeEach(mockUserFind);

  it.each([['q='], ['q=%20%20']])(
    '?%s means no search: plain list, empty filter, no User.find',
    async (qs) => {
      findReturns([normalNoStatus()]);
      Student.countDocuments.mockResolvedValue(1);
      const res = await call(`/api/students?${qs}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(Student.find).toHaveBeenCalledWith({});
      expect(Student.countDocuments).toHaveBeenCalledWith({});
      expect(User.find).not.toHaveBeenCalled();
    },
  );

  it('q longer than 100 chars returns 400', async () => {
    const res = await call(`/api/students?q=${'a'.repeat(101)}`);
    expect400(res);
    expect(User.find).not.toHaveBeenCalled();
  });

  it('q of exactly 100 chars is accepted', async () => {
    const res = await call(`/api/students?q=${'a'.repeat(100)}`);
    expect(res.status).toBe(200);
  });

  it('search + pagination: meta.total is the filtered count and find/count share the filter', async () => {
    const chain = findReturns([advisingWithAdvisor()]);
    Student.countDocuments.mockResolvedValue(7);
    const res = await call('/api/students?q=ahmed&page=2&limit=3');
    expect(res.status).toBe(200);
    expect(chain.skip).toHaveBeenCalledWith(3);
    expect(chain.limit).toHaveBeenCalledWith(3);
    expect(res.body.meta).toEqual({ page: 2, limit: 3, total: 7, pages: 3 });
    expectSameFilterForFindAndCount();
    expect(studentFilter()).toEqual({ $and: [searchCond()] });
  });

  it('keeps the REQ-006 sort and populate when searching', async () => {
    const chain = findReturns([]);
    await call('/api/students?q=ahmed');
    expect(chain.sort).toHaveBeenCalledWith({ updatedAt: -1, _id: -1 });
    expect(chain.populate).toHaveBeenCalledWith('user', 'fullName email role isActive');
    expect(chain.populate).toHaveBeenCalledWith('advisor', 'fullName email');
  });

  it('plain list (no user-level params) makes no User.find call at all', async () => {
    const res = await call('/api/students?page=1&limit=20');
    expect(res.status).toBe(200);
    expect(User.find).not.toHaveBeenCalled();
    expect(Student.find).toHaveBeenCalledWith({});
  });

  it('student-field filters alone make no User.find call', async () => {
    const res = await call(
      `/api/students?major=CS&currentSemester=3&advisor=${VALID_ADVISOR}&academicStanding=Probation&workflowStatus=Draft&blockingStep=Approval%20pending`,
    );
    expect(res.status).toBe(200);
    expect(User.find).not.toHaveBeenCalled();
  });
});

describe('REQ-008 students filter: single filters', () => {
  beforeEach(mockUserFind);

  it.each([
    [ROLES.NORMAL_STUDENT, NORMAL_IDS],
    [ROLES.ADVISING_STUDENT, ADVISING_IDS],
  ])('studentType=%s queries Users by that role then filters by user $in', async (role, ids) => {
    const res = await call(`/api/students?studentType=${role}`);
    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledTimes(1);
    expect(User.find).toHaveBeenCalledWith({ role });
    expect(conditions()).toEqual([{ user: { $in: ids } }]);
    expectSameFilterForFindAndCount();
  });

  it('distinct is asked for _id', async () => {
    let distinct;
    User.find.mockImplementation((cond) => {
      distinct = vi.fn().mockResolvedValue(idsFor(cond));
      return { distinct };
    });
    await call(`/api/students?studentType=${ROLES.NORMAL_STUDENT}`);
    expect(distinct).toHaveBeenCalledWith('_id');
  });

  it('advisor filters by the advisor id', async () => {
    const res = await call(`/api/students?advisor=${VALID_ADVISOR}`);
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ advisor: VALID_ADVISOR }]);
    expectSameFilterForFindAndCount();
  });

  it.each([['CS'], ['DMET']])('major=%s filters by major', async (major) => {
    const res = await call(`/api/students?major=${major}`);
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ major }]);
  });

  it('currentSemester is passed as a number, not a string', async () => {
    const res = await call('/api/students?currentSemester=5');
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ currentSemester: 5 }]);
    expect(typeof conditions()[0].currentSemester).toBe('number');
  });

  it.each([['1'], ['12']])('currentSemester=%s (boundary) is accepted', async (s) => {
    const res = await call(`/api/students?currentSemester=${s}`);
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ currentSemester: Number(s) }]);
  });

  it.each(constants.ACADEMIC_STANDINGS)('academicStanding=%s filters by standing', async (s) => {
    const res = await call(`/api/students?academicStanding=${encodeURIComponent(s)}`);
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ academicStanding: s }]);
  });

  it.each([['Schedule Assigned'], ['Draft'], ['Processed'], ['Swap Expired']])(
    'workflowStatus=%s filters by the stored status',
    async (status) => {
      const res = await call(`/api/students?workflowStatus=${encodeURIComponent(status)}`);
      expect(res.status).toBe(200);
      expect(conditions()).toEqual([{ workflowStatus: status }]);
      expect(User.find).not.toHaveBeenCalled();
    },
  );

  it('workflowStatus=Not Started also matches advising students with no stored status', async () => {
    const res = await call('/api/students?workflowStatus=Not%20Started');
    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledTimes(1);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT });
    expect(conditions()).toEqual([
      {
        $or: [
          { workflowStatus: 'Not Started' },
          { workflowStatus: null, user: { $in: ADVISING_IDS } },
        ],
      },
    ]);
    expectSameFilterForFindAndCount();
  });

  it.each(BLOCKING_STEPS)('blockingStep=%s filters by that exact step', async (step) => {
    const res = await call(`/api/students?blockingStep=${encodeURIComponent(step)}`);
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ blockingStep: step }]);
    expect(User.find).not.toHaveBeenCalled();
    expectSameFilterForFindAndCount();
  });

  it('blockingStep=none matches students with no blocking step (null or missing)', async () => {
    const res = await call('/api/students?blockingStep=none');
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ blockingStep: null }]);
    expect(User.find).not.toHaveBeenCalled();
    expectSameFilterForFindAndCount();
  });

  it('accountStatus=active queries student-role Users with isActive true', async () => {
    const res = await call('/api/students?accountStatus=active');
    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledTimes(1);
    expect(User.find).toHaveBeenCalledWith({
      role: { $in: constants.STUDENT_ROLES },
      isActive: true,
    });
    expect(conditions()).toEqual([{ user: { $in: ACTIVE_IDS } }]);
  });

  it('accountStatus=inactive queries student-role Users with isActive false', async () => {
    const res = await call('/api/students?accountStatus=inactive');
    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledWith({
      role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] },
      isActive: false,
    });
    expect(conditions()).toEqual([{ user: { $in: INACTIVE_IDS } }]);
  });
});

describe('REQ-008 students filter: combined filters and search', () => {
  beforeEach(mockUserFind);

  it('studentType + accountStatus become one User condition with role and isActive', async () => {
    const res = await call(
      `/api/students?studentType=${ROLES.ADVISING_STUDENT}&accountStatus=inactive`,
    );
    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledTimes(1);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT, isActive: false });
    expect(conditions()).toEqual([{ user: { $in: INACTIVE_IDS } }]);
  });

  it('several filters + q are ANDed in { $and: [...] } with every condition', async () => {
    findReturns([advisingWithAdvisor()]);
    Student.countDocuments.mockResolvedValue(1);
    const res = await call(
      `/api/students?q=ahmed&studentType=${ROLES.ADVISING_STUDENT}&accountStatus=active` +
        `&advisor=${VALID_ADVISOR}&major=CS&currentSemester=5&academicStanding=Probation` +
        `&workflowStatus=Draft&blockingStep=Approval%20pending&page=1&limit=10`,
    );
    expect(res.status).toBe(200);
    expect(Object.keys(studentFilter())).toEqual(['$and']);
    const conds = conditions();
    expect(conds).toHaveLength(8);
    expect(conds).toEqual(
      expect.arrayContaining([
        { user: { $in: ACTIVE_IDS } },
        { $or: [{ studentId: expect.any(RegExp) }, { user: { $in: TEXT_IDS } }] },
        { advisor: VALID_ADVISOR },
        { major: 'CS' },
        { currentSemester: 5 },
        { academicStanding: 'Probation' },
        { workflowStatus: 'Draft' },
        { blockingStep: 'Approval pending' },
      ]),
    );
    // the text search is restricted by the same user condition
    expect(textUserCond()).toEqual({
      role: ROLES.ADVISING_STUDENT,
      isActive: true,
      $or: [{ fullName: expect.any(RegExp) }, { email: expect.any(RegExp) }],
    });
    expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 1, pages: 1 });
    expectSameFilterForFindAndCount();
  });

  it('q + workflowStatus=Not Started combines the search $or and the Not Started $or', async () => {
    const res = await call('/api/students?q=64-1&workflowStatus=Not%20Started');
    expect(res.status).toBe(200);
    expect(conditions()).toHaveLength(2);
    expect(conditions()).toEqual(
      expect.arrayContaining([
        { $or: [{ studentId: expect.any(RegExp) }, { user: { $in: TEXT_IDS } }] },
        {
          $or: [
            { workflowStatus: 'Not Started' },
            { workflowStatus: null, user: { $in: ADVISING_IDS } },
          ],
        },
      ]),
    );
  });

  it('empty filtered result gives data [], total 0, pages 0', async () => {
    findReturns([]);
    Student.countDocuments.mockResolvedValue(0);
    const res = await call('/api/students?major=DMET&currentSemester=12&q=nobody');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 0, pages: 0 });
  });

  it('unknown params are still stripped alongside valid filters', async () => {
    const res = await call('/api/students?major=CS&foo=bar');
    expect(res.status).toBe(200);
    expect(conditions()).toEqual([{ major: 'CS' }]);
  });
});

describe('REQ-008 students filter: validation', () => {
  beforeEach(mockUserFind);

  it.each([
    ['studentType=advisor'],
    ['studentType=coordinator'],
    ['advisor=notanid'],
    [`advisor=${'a'.repeat(23)}`],
    [`advisor=${'g'.repeat(24)}`],
    ['major=MATH'],
    ['major=CSEN'],
    ['currentSemester=0'],
    ['currentSemester=13'],
    ['currentSemester=abc'],
    ['currentSemester=2.5'],
    ['academicStanding=Excellent'],
    ['workflowStatus=Done'],
    ['accountStatus=deleted'],
    [`blockingStep=${'b'.repeat(101)}`],
    ['blockingStep=Awaiting%20Advisor'],
    ['blockingStep=approval%20pending'],
    ['blockingStep=None'],
  ])('?%s returns 400 with details and runs no query', async (qs) => {
    const res = await call(`/api/students?${qs}`);
    expect400(res);
    expect(User.find).not.toHaveBeenCalled();
    for (const d of res.body.details) {
      expect(d).toHaveProperty('path');
      expect(d).toHaveProperty('message');
    }
  });

  it('a valid filter does not rescue an invalid one (400)', async () => {
    const res = await call('/api/students?major=CS&currentSemester=13');
    expect400(res);
  });
});

describe('REQ-008 students filter: auth still applies', () => {
  beforeEach(mockUserFind);

  it('401 without a token even with filters', async () => {
    const res = await request(app).get('/api/students?major=CS&q=ahmed');
    expect(res.status).toBe(401);
    expect(Student.find).not.toHaveBeenCalled();
    expect(User.find).not.toHaveBeenCalled();
  });

  it.each([ROLES.ADVISOR, ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT])(
    '%s gets 403 with filters and no Student/User query runs',
    async (role) => {
      const user = makeUser({ role });
      User.findById.mockResolvedValue(user);
      const res = await call(
        `/api/students?studentType=${ROLES.ADVISING_STUDENT}&major=CS&q=ahmed`,
        user,
      );
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(Student.find).not.toHaveBeenCalled();
      expect(Student.countDocuments).not.toHaveBeenCalled();
      expect(User.find).not.toHaveBeenCalled();
    },
  );

  it('administrator can use filters (200)', async () => {
    const user = makeUser({ role: ROLES.ADMINISTRATOR });
    User.findById.mockResolvedValue(user);
    const res = await call('/api/students?accountStatus=active', user);
    expect(res.status).toBe(200);
  });
});

describe('REQ-008 students filter: constants', () => {
  it("ACCOUNT_STATUS_VALUES equals ['active', 'inactive']", () => {
    expect(constants.ACCOUNT_STATUS_VALUES).toEqual(['active', 'inactive']);
  });

  it('ACCOUNT_STATUSES is a frozen object with ACTIVE and INACTIVE', () => {
    expect(constants.ACCOUNT_STATUSES).toEqual({ ACTIVE: 'active', INACTIVE: 'inactive' });
    expect(Object.isFrozen(constants.ACCOUNT_STATUSES)).toBe(true);
  });

  it('BLOCKING_STEPS holds the 10 allowed steps in order', () => {
    expect(constants.BLOCKING_STEPS).toEqual(BLOCKING_STEPS);
    expect(constants.BLOCKING_STEPS).toHaveLength(10);
  });

  it("BLOCKING_STEP_NONE is 'none'", () => {
    expect(constants.BLOCKING_STEP_NONE).toBe('none');
  });
});

// ---------------------------------------------------------------------------
// REQ-009 (student details: GET /api/students/:id)
// ---------------------------------------------------------------------------

const DETAIL_ID = '64c000000000000000000001';

const DETAIL_KEYS = [
  ...ROW_KEYS,
  'faculty',
  'gpa',
  'completedHours',
  'advisingReasons',
  'groupNumber',
  'createdAt',
  'probationStreak', // REQ-118
  'probationWarningSentAt', // REQ-118
].sort();

// Student.findById(id).populate().populate().lean() resolves to `doc` (or null).
const findByIdReturns = (doc) => {
  const chain = {};
  chain.populate = vi.fn().mockReturnValue(chain);
  chain.select = vi.fn().mockReturnValue(chain);
  chain.lean = vi.fn().mockResolvedValue(doc);
  Student.findById.mockReturnValue(chain);
  return chain;
};

const details = (id = DETAIL_ID, user) => call(`/api/students/${id}`, user);

describe('REQ-009 student details: authentication', () => {
  beforeEach(() => findByIdReturns(advisingWithAdvisor()));

  it('returns 401 without a token', async () => {
    const res = await request(app).get(`/api/students/${DETAIL_ID}`);
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(Student.findById).not.toHaveBeenCalled();
  });

  it('returns 401 with a garbage token', async () => {
    const res = await request(app)
      .get(`/api/students/${DETAIL_ID}`)
      .set('Authorization', 'Bearer not.a.real.token');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(Student.findById).not.toHaveBeenCalled();
  });
});

describe('REQ-009 student details: authorization', () => {
  beforeEach(() => findByIdReturns(advisingWithAdvisor()));

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR])(
    '%s gets 403 and Student.findById is not called',
    async (role) => {
      const user = makeUser({ role });
      User.findById.mockResolvedValue(user);
      const res = await details(DETAIL_ID, user);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(Student.findById).not.toHaveBeenCalled();
    },
  );

  it.each([ROLES.COORDINATOR, ROLES.ADMINISTRATOR])('%s gets 200', async (role) => {
    const user = makeUser({ role });
    User.findById.mockResolvedValue(user);
    const res = await details(DETAIL_ID, user);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data._id).toBe(DETAIL_ID);
  });
});

describe('REQ-009 student details: response shape', () => {
  it('returns success true and exactly the 19 spec keys plus the 2 REQ-118 probation keys', async () => {
    findByIdReturns(advisingWithAdvisor());
    const res = await details();
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(DETAIL_KEYS).toHaveLength(21);
    expect(Object.keys(res.body.data).sort()).toEqual(DETAIL_KEYS);
  });

  it('maps every field for an advising student with an advisor', async () => {
    findByIdReturns(advisingWithAdvisor());
    const res = await details();
    expect(res.body.data).toEqual({
      _id: DETAIL_ID,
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
      faculty: 'MET',
      gpa: 1.9,
      completedHours: 80,
      advisingReasons: ['Probation'],
      groupNumber: null,
      createdAt: new Date('2026-01-01').toISOString(),
      probationStreak: 0,
      probationWarningSentAt: null,
    });
  });

  // REQ-118: the probation counter and the date of its warning email, so staff can see the email went out.
  it('shows the probation counter and when the warning email was sent', async () => {
    const sentAt = new Date('2026-06-20T10:00:00.000Z');
    findByIdReturns({ ...advisingWithAdvisor(), probationStreak: 2, probationWarningSentAt: sentAt });
    const res = await details();
    expect(res.body.data).toMatchObject({ probationStreak: 2, probationWarningSentAt: sentAt.toISOString() });
  });

  it('lastUpdated is the doc updatedAt and createdAt is the doc createdAt', async () => {
    const created = new Date('2025-12-24T12:00:00.000Z');
    findByIdReturns({ ...advisingWithAdvisor(), createdAt: created, updatedAt: UPDATED_2 });
    const res = await details();
    expect(res.body.data.lastUpdated).toBe(UPDATED_2.toISOString());
    expect(res.body.data.createdAt).toBe(created.toISOString());
  });

  it('normal student: advisor null, groupNumber kept, inactive user reflected', async () => {
    const doc = normalNoStatus();
    doc.user.isActive = false;
    findByIdReturns(doc);
    const res = await details('64c000000000000000000002');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.studentType).toBe('normal_student');
    expect(d.fullName).toBe('Mona Ali');
    expect(d.email).toBe('mona.ali@student.guc.edu.eg');
    expect(d.isActive).toBe(false);
    expect(d.advisor).toBeNull();
    expect(d.groupNumber).toBe(4);
    expect(d.faculty).toBe('MET');
  });

  it('stored workflowStatus and blockingStep are preserved', async () => {
    findByIdReturns(advisingDraftUndeclaredInactive());
    const res = await details('64c000000000000000000004');
    expect(res.body.data.workflowStatus).toBe('Draft');
    expect(res.body.data.blockingStep).toBe('Advisor to create the draft');
    expect(res.body.data.major).toBeNull();
    expect(res.body.data.advisingReasons).toEqual(['Undeclared major']);
  });

  it('an advisor reference that no longer exists (populate gives null) returns advisor null', async () => {
    findByIdReturns({ ...advisingWithAdvisor(), advisor: null });
    const res = await details();
    expect(res.status).toBe(200);
    expect(res.body.data.advisor).toBeNull();
  });
});

describe('REQ-009 student details: defaults', () => {
  it('advising student without workflowStatus gets Not Started', async () => {
    findByIdReturns(advisingWithAdvisor());
    const res = await details();
    expect(res.body.data.workflowStatus).toBe('Not Started');
  });

  it('normal student without workflowStatus gets null', async () => {
    findByIdReturns(normalNoStatus());
    const res = await details('64c000000000000000000002');
    expect(res.body.data.workflowStatus).toBeNull();
  });

  it('missing gpa/faculty/groupNumber/createdAt -> null, completedHours -> 0, advisingReasons -> []', async () => {
    findByIdReturns(normalAssigned()); // has none of these fields
    const res = await details('64c000000000000000000003');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.gpa).toBeNull();
    expect(d.faculty).toBeNull();
    expect(d.groupNumber).toBeNull();
    expect(d.completedHours).toBe(0);
    expect(d.advisingReasons).toEqual([]);
    expect(d.createdAt).toBeNull();
    expect(d.blockingStep).toBeNull();
    expect(Object.keys(d).sort()).toEqual(DETAIL_KEYS);
  });

  it('stored gpa 0 and completedHours 0 are kept as 0', async () => {
    findByIdReturns({ ...advisingWithAdvisor(), gpa: 0, completedHours: 0 });
    const res = await details();
    expect(res.body.data.gpa).toBe(0);
    expect(res.body.data.completedHours).toBe(0);
  });
});

describe('REQ-009 student details: secrets', () => {
  it('never returns passwordHash, resetToken, resetTokenExpires or __v', async () => {
    findByIdReturns({
      ...advisingWithAdvisor(),
      passwordHash: 'DOC_HASH_SECRET',
      resetToken: 'DOC_RESET_SECRET',
      resetTokenExpires: new Date('2031-01-01'),
    });
    const res = await details();
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body);
    for (const secret of ['passwordHash', 'resetToken', 'resetTokenExpires', '__v']) {
      expect(body).not.toContain(secret);
    }
    for (const value of [
      'USER_HASH_SECRET',
      'USER_RESET_SECRET',
      'ADVISOR_HASH_SECRET',
      'ADVISOR_RESET_SECRET',
      'DOC_HASH_SECRET',
      'DOC_RESET_SECRET',
    ]) {
      expect(body).not.toContain(value);
    }
    expect(Object.keys(res.body.data.advisor).sort()).toEqual(['_id', 'email', 'fullName']);
  });

  it('does not leak the raw populated user object or updatedAt', async () => {
    findByIdReturns(advisingWithAdvisor());
    const res = await details();
    expect(res.body.data).not.toHaveProperty('user');
    expect(res.body.data).not.toHaveProperty('updatedAt');
  });
});

describe('REQ-009 student details: query shape', () => {
  it('calls findById with the id and populates user and advisor with public fields', async () => {
    const chain = findByIdReturns(advisingWithAdvisor());
    await details();
    expect(Student.findById).toHaveBeenCalledTimes(1);
    expect(Student.findById).toHaveBeenCalledWith(DETAIL_ID);
    expect(chain.populate).toHaveBeenCalledWith('user', 'fullName email role isActive');
    expect(chain.populate).toHaveBeenCalledWith('advisor', 'fullName email');
    expect(chain.lean).toHaveBeenCalled();
  });

  it('accepts an uppercase hex id', async () => {
    findByIdReturns(advisingWithAdvisor());
    const res = await details('64C0000000000000000000AB');
    expect(res.status).toBe(200);
    expect(Student.findById).toHaveBeenCalledTimes(1);
  });

  it('does not use the list query (Student.find / countDocuments)', async () => {
    findByIdReturns(advisingWithAdvisor());
    await details();
    expect(Student.find).not.toHaveBeenCalled();
    expect(Student.countDocuments).not.toHaveBeenCalled();
  });
});

describe('REQ-009 student details: not found', () => {
  it('404 when findById resolves null', async () => {
    findByIdReturns(null);
    const res = await details();
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body).not.toHaveProperty('data');
  });

  it('404 for an orphan Student (user null)', async () => {
    findByIdReturns(orphan());
    const res = await details('64c000000000000000000005');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it.each([ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])(
    '404 when the linked user role is %s (staff record)',
    async (role) => {
      const doc = advisingWithAdvisor();
      doc.user.role = role;
      findByIdReturns(doc);
      const res = await details();
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(JSON.stringify(res.body)).not.toContain('Ahmed Hassan');
    },
  );
});

describe('REQ-009 student details: id validation', () => {
  it.each([
    ['notanid'],
    ['a'.repeat(23)],
    ['a'.repeat(25)],
    ['g'.repeat(24)],
    ['64c00000000000000000000z'],
  ])('id=%s returns 400 with details on path id and runs no query', async (id) => {
    findByIdReturns(advisingWithAdvisor());
    const res = await details(id);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Validation failed');
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.details.length).toBeGreaterThan(0);
    expect(res.body.details.some((d) => d.path === 'id')).toBe(true);
    expect(Student.findById).not.toHaveBeenCalled();
  });

  it('403 wins over a bad id for a non-staff role (no query)', async () => {
    const user = makeUser({ role: ROLES.NORMAL_STUDENT });
    User.findById.mockResolvedValue(user);
    const res = await details('notanid', user);
    expect(res.status).toBe(403);
    expect(Student.findById).not.toHaveBeenCalled();
  });
});

describe('REQ-009 student details: errors', () => {
  it('500 JSON when findById rejects', async () => {
    const chain = findByIdReturns(null);
    chain.lean.mockRejectedValue(new Error('db down'));
    const res = await details();
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.headers['content-type']).toMatch(/json/);
  });
});

describe('REQ-009 student details: list route not shadowed', () => {
  it('GET /api/students still returns the paginated list', async () => {
    findReturns([advisingWithAdvisor(), normalNoStatus()]);
    Student.countDocuments.mockResolvedValue(2);
    const res = await call('/api/students');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 });
    expect(Student.findById).not.toHaveBeenCalled();
    for (const row of res.body.data) {
      expect(Object.keys(row).sort()).toEqual(ROW_KEYS);
    }
  });

  it('GET /api/students/ (trailing slash) is the list, not details', async () => {
    findReturns([]);
    const res = await call('/api/students/');
    expect(res.status).toBe(200);
    expect(res.body.meta).toBeDefined();
    expect(Student.findById).not.toHaveBeenCalled();
  });
});
