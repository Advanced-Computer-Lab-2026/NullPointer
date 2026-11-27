import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import SwapRequest from '../src/models/SwapRequest.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-122: the Coordinator's pending-work dashboard. No database: models are mocked.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/SwapRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));
// dev now has these models: mock them so the dashboard never queries a real database.
// The "adds them once registered" test still registers its own fake through mongoose.models.
vi.mock('../src/models/GraduationPlan.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const SUMMARY = '/api/dashboard/pending-work';
const STUDENTS = '/api/dashboard/pending-work/students';
const ADVISOR = 'ddddddddddddddddddddddd1';
const id = (n) => `aaaaaaaaaaaaaaaaaaaaaa${String(n).padStart(2, '0')}`;

const chain = (value) => {
  const query = {};
  for (const method of ['select', 'populate', 'sort', 'skip', 'limit']) query[method] = vi.fn(() => query);
  query.lean = vi.fn(async () => value);
  return query;
};

const tokenFor = (role) => {
  const user = { _id: 'ddddddddddddddddddddddd9', role, fullName: 'Karim', email: 'karim@guc.edu.eg', isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const asCoordinator = () => tokenFor('coordinator');

const student = (n, role, extra = {}) => ({
  _id: id(n),
  studentId: `64-1000${n}`,
  user: { _id: `u${n}`, fullName: `Student ${n}`, role },
  workflowStatus: null,
  blockingStep: null,
  advisor: null,
  ...extra,
});
const hana = { _id: ADVISOR, fullName: 'Hana Adel', email: 'hana.adel@guc.edu.eg' };

const STUDENT_ROWS = [
  student(1, 'normal_student', { workflowStatus: 'Swap Request Open', blockingStep: 'Swap request awaiting review' }),
  student(2, 'normal_student', { workflowStatus: 'Swap Completed', blockingStep: 'none' }),
  student(3, 'advising_student', {
    workflowStatus: 'Pending Approval',
    blockingStep: 'Approval pending',
    advisor: hana,
  }),
  student(4, 'advising_student', { workflowStatus: 'Change Request Pending', blockingStep: 'Slot-change request decision' }),
  student(5, 'advising_student', { workflowStatus: 'Processed', advisor: hana }),
  { _id: id(9), studentId: '64-10009', user: { fullName: 'Not a student', role: 'advisor' } }, // ignored
];

beforeEach(() => {
  vi.clearAllMocks();
  Student.find.mockReturnValue(chain(STUDENT_ROWS));
  SwapRequest.find.mockReturnValue(
    chain([
      { student: id(1), status: 'open' },
      { student: id(2), status: 'completed' },
    ]),
  );
  SlotChangeRequest.find.mockReturnValue(chain([{ student: id(4), status: 'pending' }]));
  MandatoryRemovalRequest.find.mockReturnValue(chain([{ student: id(3), status: 'pending' }]));
  ExtraHoursRequest.find.mockImplementation((filter) =>
    chain(
      filter.status === 'pending'
        ? [{ student: id(3), status: 'pending' }]
        : [
            { student: id(3), status: 'approved', settlement: { status: 'awaiting_payment_choice' } },
            { student: id(5), status: 'approved', settlement: { status: 'paid' } },
          ],
    ),
  );
});
afterEach(() => {
  delete mongoose.models.GraduationPlan;
});

describe('roles (REQ-122: Coordinator only)', () => {
  it('requires a login (401)', async () => {
    expect((await request(app).get(SUMMARY)).status).toBe(401);
    expect((await request(app).get(STUDENTS)).status).toBe(401);
  });

  it.each(['administrator', 'advisor', 'normal_student', 'advising_student'])('forbids %s (403)', async (role) => {
    expect((await request(app).get(SUMMARY).set('Authorization', tokenFor(role))).status).toBe(403);
    expect((await request(app).get(STUDENTS).set('Authorization', tokenFor(role))).status).toBe(403);
  });
});

describe('GET /api/dashboard/pending-work', () => {
  it('returns totals and the groupings by student type, request type and advisor', async () => {
    const res = await request(app).get(SUMMARY).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { totals, byStudentType, byRequestType, byAdvisor } = res.body.data;

    // awaiting: swap(1), slot change(4), removal(3), extra hours(3), settlement(3) = 5
    expect(totals).toEqual({ students: 5, blocked: 3, awaitingAction: 5, completedSwaps: 1 });
    expect(byStudentType).toEqual([
      {
        key: 'normal_student',
        label: 'Normal students',
        students: 2,
        blocked: 1,
        awaitingAction: 1,
        statuses: [
          { status: 'Swap Request Open', count: 1 },
          { status: 'Swap Completed', count: 1 },
        ],
      },
      expect.objectContaining({ key: 'advising_student', label: 'Advising students', students: 3, blocked: 2, awaitingAction: 4 }),
    ]);
    expect(byRequestType).toEqual([
      { key: 'swap', label: 'Group swaps', awaitingAction: 1, completed: 1 },
      { key: 'slotChange', label: 'Slot-change requests', awaitingAction: 1, completed: 0 },
      { key: 'mandatoryRemoval', label: 'Mandatory-course removals', awaitingAction: 1, completed: 0 },
      { key: 'extraHours', label: 'Extra-hours decisions', awaitingAction: 1, completed: 0 },
      { key: 'settlement', label: 'Extra-hours settlements', awaitingAction: 1, completed: 1 },
    ]);
    // advising students only; the one without an advisor is "Unassigned", listed last
    expect(byAdvisor).toEqual([
      { advisorId: ADVISOR, name: 'Hana Adel', email: 'hana.adel@guc.edu.eg', students: 2, blocked: 1, awaitingAction: 3 },
      { advisorId: null, name: 'Unassigned', email: null, students: 1, blocked: 1, awaitingAction: 1 },
    ]);
  });

  it('queries each request type once with its awaiting and completed statuses (no per-student queries)', async () => {
    await request(app).get(SUMMARY).set('Authorization', asCoordinator());
    expect(Student.find).toHaveBeenCalledTimes(1);
    expect(SwapRequest.find).toHaveBeenCalledWith({ $or: [{ status: 'open' }, { status: 'completed' }] });
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({ status: 'pending' });
    expect(ExtraHoursRequest.find).toHaveBeenCalledTimes(2);
  });

  it('skips request types whose model is not registered, and adds them once registered', async () => {
    let res = await request(app).get(SUMMARY).set('Authorization', asCoordinator());
    const keys = res.body.data.byRequestType.map((type) => type.key);
    expect(keys).not.toContain('graduationPlan');
    expect(keys).not.toContain('exitExam');

    const GraduationPlan = { find: vi.fn(() => chain([{ student: id(5), status: 'submitted' }])) };
    mongoose.models.GraduationPlan = GraduationPlan;
    res = await request(app).get(SUMMARY).set('Authorization', asCoordinator());
    expect(GraduationPlan.find).toHaveBeenCalledWith({ $or: [{ status: 'submitted' }, { status: 'accepted' }] });
    expect(res.body.data.byRequestType).toContainEqual({
      key: 'graduationPlan',
      label: 'Graduation plans',
      awaitingAction: 1,
      completed: 0,
    });
  });

  it('handles an empty database: zeros, both student types, no advisor groups', async () => {
    Student.find.mockReturnValue(chain([]));
    for (const Model of [SwapRequest, SlotChangeRequest, MandatoryRemovalRequest, ExtraHoursRequest]) {
      Model.find.mockReturnValue(chain([]));
    }
    const res = await request(app).get(SUMMARY).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toEqual({ students: 0, blocked: 0, awaitingAction: 0, completedSwaps: 0 });
    expect(res.body.data.byStudentType.map((g) => [g.key, g.students, g.statuses])).toEqual([
      ['normal_student', 0, []],
      ['advising_student', 0, []],
    ]);
    expect(res.body.data.byAdvisor).toEqual([]);
    const list = await request(app).get(STUDENTS).query({ page: 3 }).set('Authorization', asCoordinator());
    expect(list.body.data).toEqual({ items: [], meta: { page: 3, limit: 20, total: 0, pages: 0 } });
  });

  it('skips a student whose User was deleted instead of crashing', async () => {
    Student.find.mockReturnValue(chain([...STUDENT_ROWS, { _id: id(8), studentId: '64-10008', user: null }]));
    const res = await request(app).get(SUMMARY).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.totals.students).toBe(5);
  });

  it('rejects query parameters (400)', async () => {
    const res = await request(app).get(SUMMARY).query({ x: 1 }).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });
});

describe('GET /api/dashboard/pending-work/students', () => {
  it('lists students with their requests, most awaiting first, then by student ID', async () => {
    const res = await request(app).get(STUDENTS).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 5, pages: 1 });
    expect(res.body.data.items.map((item) => item.studentId)).toEqual([
      '64-10003',
      '64-10001',
      '64-10004',
      '64-10002',
      '64-10005',
    ]);
    expect(res.body.data.items[0]).toEqual({
      id: id(3),
      studentId: '64-10003',
      fullName: 'Student 3',
      studentType: 'advising_student',
      workflowStatus: 'Pending Approval',
      blockingStep: 'Approval pending',
      advisor: { id: ADVISOR, name: 'Hana Adel', email: 'hana.adel@guc.edu.eg' },
      requests: [
        { key: 'mandatoryRemoval', label: 'Mandatory-course removals', status: 'pending', awaitingAction: true },
        { key: 'extraHours', label: 'Extra-hours decisions', status: 'pending', awaitingAction: true },
        { key: 'settlement', label: 'Extra-hours settlements', status: 'awaiting_payment_choice', awaitingAction: true },
      ],
      awaitingAction: 3,
    });
    expect(res.body.data.items[3]).toMatchObject({ advisor: null, awaitingAction: 0 });
  });

  it.each([
    [{ studentType: 'normal_student' }, ['64-10001', '64-10002']],
    [{ workflowStatus: 'Processed' }, ['64-10005']],
    [{ blockingStep: 'Slot-change request decision' }, ['64-10004']],
    [{ blockingStep: 'none' }, ['64-10002', '64-10005']],
    [{ requestType: 'swap' }, ['64-10001', '64-10002']],
    [{ requestType: 'settlement' }, ['64-10003', '64-10005']],
    [{ advisor: ADVISOR }, ['64-10003', '64-10005']],
    [{ advisor: 'none' }, ['64-10004']],
    [{ blocked: 'true' }, ['64-10003', '64-10001', '64-10004']],
    [{ blocked: 'false' }, ['64-10002', '64-10005']],
    [{ awaiting: 'true' }, ['64-10003', '64-10001', '64-10004']],
    [{ q: 'student 2' }, ['64-10002']],
    [{ q: '  64-10005 ' }, ['64-10005']],
    [{ q: '' }, ['64-10003', '64-10001', '64-10004', '64-10002', '64-10005']],
    [{ blocked: 'true', studentType: 'advising_student' }, ['64-10003', '64-10004']],
  ])('filters by %o', async (query, expected) => {
    const res = await request(app).get(STUDENTS).query(query).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.items.map((item) => item.studentId)).toEqual(expected);
    expect(res.body.data.meta.total).toBe(expected.length);
  });

  it('pages the list', async () => {
    const res = await request(app).get(STUDENTS).query({ page: 2, limit: 2 }).set('Authorization', asCoordinator());
    expect(res.body.data.meta).toEqual({ page: 2, limit: 2, total: 5, pages: 3 });
    expect(res.body.data.items.map((item) => item.studentId)).toEqual(['64-10004', '64-10002']);
  });

  it.each([
    { studentType: 'advisor' },
    { workflowStatus: 'Sleeping' },
    { blockingStep: 'Nothing' },
    { requestType: 'refund' },
    { advisor: 'nobody' },
    { limit: 500 },
    { other: 'x' },
    { blocked: 'maybe' },
    { awaiting: 'sometimes' },
    { q: 'x'.repeat(101) },
  ])('rejects bad query %o (400)', async (query) => {
    const res = await request(app).get(STUDENTS).query(query).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
    expect(Student.find).not.toHaveBeenCalled();
  });
});
