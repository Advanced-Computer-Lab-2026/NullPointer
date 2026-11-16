import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { notifyEvent } from '../src/services/notification.service.js';

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Advisor.js', () => ({ default: { findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/AdvisorAssignment.js', () => ({ default: { create: vi.fn(), updateOne: vi.fn(), updateMany: vi.fn(), exists: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));

const USER_ID = '64b000000000000000000001';
const COORDINATOR_ID = '64b000000000000000000003';

const makeUser = (role) => ({
  _id: role === ROLES.COORDINATOR ? COORDINATOR_ID : USER_ID,
  email: role === ROLES.ADVISING_STUDENT ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});

const call = (method, path, user, body = {}) =>
  request(app)
    [method](path)
    .set('Authorization', `Bearer ${signToken(user)}`)
    .send(body);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
});

describe('GET /api/advisors/dropdown-data', () => {
  it('rejects requests without a token', async () => {
    const res = await request(app).get('/api/advisors/dropdown-data');
    expect(res.status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.ADMINISTRATOR])(
    'rejects %s users',
    async (role) => {
      const user = makeUser(role);
      User.findById.mockResolvedValue(user);
      const res = await call('get', '/api/advisors/dropdown-data', user);
      expect(res.status).toBe(403);
      expect(User.find).not.toHaveBeenCalled();
    },
  );

  it('allows coordinators to download dropdown data', async () => {
    const coordinator = makeUser(ROLES.COORDINATOR);
    User.findById.mockResolvedValue(coordinator);

    const mockUsers = [
      { _id: 'u1', fullName: 'Student 1', email: 's1@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
      { _id: 'u2', fullName: 'Student 2', email: 's2@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
    ];
    User.find.mockReturnValue({
      select: vi.fn().mockResolvedValue(mockUsers),
    });

    const mockStudents = [
      {
        _id: 'st1',
        user: { _id: 'u1', fullName: 'Student 1', email: 's1@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
        advisor: { _id: 'a1', fullName: 'Advisor 1', email: 'a1@guc.edu.eg', role: ROLES.ADVISOR }
      },
      {
        _id: 'st2',
        user: { _id: 'u2', fullName: 'Student 2', email: 's2@student.guc.edu.eg', role: ROLES.ADVISING_STUDENT },
        advisor: null
      },
    ];
    Student.find.mockReturnValue({
      populate: vi.fn().mockReturnValue({
        populate: vi.fn().mockResolvedValue(mockStudents),
      }),
    });

    const mockAdvisors = [
      {
        _id: 'rec1',
        user: {
          toObject: () => ({ _id: 'a1', fullName: 'Advisor 1', email: 'a1@guc.edu.eg', role: ROLES.ADVISOR }),
        },
        status: 'active'
      },
    ];
    Advisor.find.mockReturnValue({
      populate: vi.fn().mockResolvedValue(mockAdvisors),
    });

    const res = await call('get', '/api/advisors/dropdown-data', coordinator);

    expect(res.status).toBe(200);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT });
    expect(res.body.data.students).toHaveLength(2);
    expect(res.body.data.advisors).toHaveLength(1);
  });
});

describe('Coordinator Management Smoke Tests', () => {
  const routes = [
    { method: 'get', path: '/api/advisors/lookup', body: { email: 'test@guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/add-system', body: { advisorEmail: 'test@guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/assign', body: { studentEmail: 's@student.guc.edu.eg', advisorEmail: 'a@guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/remove', body: { studentEmail: 's@student.guc.edu.eg' } },
    { method: 'post', path: '/api/advisors/remove-system', body: { advisorEmail: 'a@guc.edu.eg' } },
  ];

  it.each(routes)('rejects non-coordinator users from %s %s', async ({ method, path, body }) => {
    const roles = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.ADMINISTRATOR];
    for (const role of roles) {
      const user = makeUser(role);
      User.findById.mockResolvedValue(user);
      const res = await call(method, path, user, body);
      expect(res.status).toBe(403);
    }
  });

  it.each(routes)('rejects requests without token for %s %s', async ({ method, path, body }) => {
    const res = await request(app)[method](path).send(body);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/advisors/assign', () => {
  const coordinator = makeUser(ROLES.COORDINATOR);
  const studentEmail = 's@student.guc.edu.eg';
  const advisorEmail = 'a@guc.edu.eg';
  const studentUserId = 'su1';
  const advisorUserId = 'au1';
  const advisorRecordId = 'ar1';

  beforeEach(() => {
    User.findById.mockResolvedValue(coordinator);
  });

  it('400 when studentEmail or advisorEmail is missing', async () => {
    const res1 = await call('post', '/api/advisors/assign', coordinator, { advisorEmail });
    expect(res1.status).toBe(400);
    const res2 = await call('post', '/api/advisors/assign', coordinator, { studentEmail });
    expect(res2.status).toBe(400);
  });

  it('404 when the student user does not exist', async () => {
    User.findOne.mockResolvedValueOnce(null);
    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(404);
  });

  it('404 when the Student document is missing', async () => {
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce(null);
    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(404);
  });

  it('400 "Only advising students..." when the user has wrong role', async () => {
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.NORMAL_STUDENT });
    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Only advising students/);
    expect(AdvisorAssignment.create).not.toHaveBeenCalled();
    expect(Student.findOne).not.toHaveBeenCalled();
  });

  it('404 when the advisor email is not an active advisor', async () => {
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce({ _id: 'st1', user: studentUserId });
    User.findOne.mockResolvedValueOnce(null); // advisorUser lookup
    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(404);
  });

  it('409 when student.advisor already equals chosen advisor', async () => {
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce({ _id: 'st1', user: studentUserId, advisor: advisorUserId });
    User.findOne.mockResolvedValueOnce({ _id: advisorUserId, fullName: 'Advisor 1', role: ROLES.ADVISOR });
    Advisor.findOne.mockResolvedValueOnce({ _id: advisorRecordId, status: 'active' });

    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(409);
    expect(AdvisorAssignment.create).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled(); // nothing changed, so the advisor is not told
  });

  it('409 when an open assignment already exists via AdvisorAssignment.exists', async () => {
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce({ _id: 'st1', user: studentUserId, advisor: null });
    User.findOne.mockResolvedValueOnce({ _id: advisorUserId, fullName: 'Advisor 1', role: ROLES.ADVISOR });
    Advisor.findOne.mockResolvedValueOnce({ _id: advisorRecordId, status: 'active' });
    AdvisorAssignment.exists.mockResolvedValueOnce(true);

    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('success, first assignment', async () => {
    const mockStudent = { _id: 'st1', user: studentUserId, advisor: null, save: vi.fn().mockResolvedValue(true) };
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, fullName: 'Layla Samir', role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce(mockStudent);
    User.findOne.mockResolvedValueOnce({ _id: advisorUserId, fullName: 'Advisor 1', role: ROLES.ADVISOR });
    Advisor.findOne.mockResolvedValueOnce({ _id: advisorRecordId, status: 'active' });
    AdvisorAssignment.exists.mockResolvedValueOnce(false);

    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });

    expect(res.status).toBe(200);
    expect(AdvisorAssignment.updateMany).toHaveBeenCalledWith(
      { student: mockStudent._id, unassignedAt: null },
      { $set: { unassignedAt: expect.any(Date) } }
    );
    expect(AdvisorAssignment.create).toHaveBeenCalledWith({
      student: mockStudent._id,
      advisor: advisorRecordId,
      assignedBy: coordinator._id,
    });
    expect(mockStudent.advisor).toBe(advisorUserId);
    expect(mockStudent.save).toHaveBeenCalled();
    // REQ-119: the new advisor hears about it, after the save, with the student's name.
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    expect(notifyEvent).toHaveBeenCalledWith('advisor.studentAssigned', {
      users: [advisorUserId],
      actor: coordinator._id,
      studentName: 'Layla Samir',
    });
    expect(mockStudent.save.mock.invocationCallOrder[0]).toBeLessThan(notifyEvent.mock.invocationCallOrder[0]);
  });

  it('success, reassignment from advisor A to advisor B', async () => {
    const mockStudent = { _id: 'st1', user: studentUserId, advisor: 'au_old', save: vi.fn().mockResolvedValue(true) };
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce(mockStudent);
    User.findOne.mockResolvedValueOnce({ _id: advisorUserId, fullName: 'Advisor 1', role: ROLES.ADVISOR });
    Advisor.findOne.mockResolvedValueOnce({ _id: advisorRecordId, status: 'active' });
    AdvisorAssignment.exists.mockResolvedValueOnce(false);

    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });

    expect(res.status).toBe(200);
    expect(AdvisorAssignment.updateMany).toHaveBeenCalled();
    expect(AdvisorAssignment.create).toHaveBeenCalled();
    expect(mockStudent.advisor).toBe(advisorUserId);
    // REQ-119 says "when I am assigned": only the new advisor is told, not the previous one.
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    expect(notifyEvent).toHaveBeenCalledWith('advisor.studentAssigned', expect.objectContaining({ users: [advisorUserId] }));
  });

  it('does not notify when saving the student fails', async () => {
    const mockStudent = { _id: 'st1', user: studentUserId, advisor: null, save: vi.fn().mockRejectedValue(new Error('db down')) };
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockResolvedValueOnce(mockStudent);
    User.findOne.mockResolvedValueOnce({ _id: advisorUserId, fullName: 'Advisor 1', role: ROLES.ADVISOR });
    Advisor.findOne.mockResolvedValueOnce({ _id: advisorRecordId, status: 'active' });
    AdvisorAssignment.exists.mockResolvedValueOnce(false);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await call('post', '/api/advisors/assign', coordinator, { studentEmail, advisorEmail });
    expect(res.status).toBe(500);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('does not notify anyone when a student is unassigned', async () => {
    User.findOne.mockResolvedValueOnce({ _id: studentUserId, role: ROLES.ADVISING_STUDENT });
    Student.findOne.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValue({ _id: 'st1', advisor: null, save: vi.fn().mockResolvedValue(true) }),
    });
    const res = await call('post', '/api/advisors/remove', coordinator, { studentEmail });
    expect(res.status).toBe(200);
    expect(notifyEvent).not.toHaveBeenCalled();
  });
});

describe('Other Advisor System Rules', () => {
  const coordinator = makeUser(ROLES.COORDINATOR);

  describe('POST /api/advisors/add-system', () => {
    it('400 when the advisor is already active', async () => {
      User.findById.mockResolvedValue(coordinator);
      User.findOne.mockResolvedValue({ _id: 'au1', email: 'a@guc.edu.eg', role: ROLES.ADVISOR });
      Advisor.findOne.mockResolvedValue({ status: 'active' });

      const res = await call('post', '/api/advisors/add-system', coordinator, { advisorEmail: 'a@guc.edu.eg' });
      expect(res.status).toBe(400);
    });

    it('404 for an unknown email', async () => {
      User.findById.mockResolvedValue(coordinator);
      User.findOne.mockResolvedValue(null);

      const res = await call('post', '/api/advisors/add-system', coordinator, { advisorEmail: 'unknown@guc.edu.eg' });
      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/advisors/remove-system', () => {
    it('400 when the advisor is already removed', async () => {
      User.findById.mockResolvedValue(coordinator);
      User.findOne.mockResolvedValue({ _id: 'au1', email: 'a@guc.edu.eg', role: ROLES.ADVISOR });
      Advisor.findOne.mockResolvedValue(null); // status not active

      const res = await call('post', '/api/advisors/remove-system', coordinator, { advisorEmail: 'a@guc.edu.eg' });
      expect(res.status).toBe(400);
    });

    it('closes open assignments and sets student advisor to null', async () => {
      User.findById.mockResolvedValue(coordinator);
      User.findOne.mockResolvedValue({ _id: 'au1', email: 'a@guc.edu.eg', role: ROLES.ADVISOR });
      const advisorRec = { _id: 'ar1', status: 'active', save: vi.fn().mockResolvedValue(true) };
      Advisor.findOne.mockResolvedValue(advisorRec);

      const mockStudent = { _id: 'st1', advisor: 'au1', save: vi.fn().mockResolvedValue(true) };
      Student.find.mockResolvedValue([mockStudent]);

      const res = await call('post', '/api/advisors/remove-system', coordinator, { advisorEmail: 'a@guc.edu.eg' });

      expect(res.status).toBe(200);
      expect(AdvisorAssignment.updateMany).toHaveBeenCalledWith(
        { student: mockStudent._id, advisor: advisorRec._id, unassignedAt: null },
        { $set: { unassignedAt: expect.any(Date) } }
      );
      expect(mockStudent.advisor).toBeNull();
      expect(mockStudent.save).toHaveBeenCalled();
      expect(advisorRec.status).toBe('removed');
    });
  });
});
