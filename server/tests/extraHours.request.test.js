import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Student from '../src/models/Student.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { IDS, world, asAdvisor, asCoordinator, asStudent, tokenFor } from './helpers/extraHoursWorld.js';

// REQ-083: an Advisor requests extra credit hours for an assigned advising student (and REQ-120: the Coordinators hear
// about it). Models are mocked, so no database is needed; helpers/extraHoursWorld.js answers every query.
// REQ-060: no student here has a bachelor term (bachelorTerm.js reads BachelorProject, which is not mocked)
vi.mock('../src/services/bachelorTerm.js', async (importOriginal) => ({
  ...(await importOriginal()),
  bachelorTermOf: vi.fn(async () => null),
}));
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), countDocuments: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({ findTermById: vi.fn(), findOpenAdvisingTerm: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const URL = '/api/extra-hours/students/64-10001';
const send = (body, token = asAdvisor()) => request(app).post(URL).set('Authorization', token).send(body);
const saved = () => ExtraHoursRequest.create.mock.calls[0][0][0];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/extra-hours/students/:studentId (REQ-083)', () => {
  it('saves a request priced from the catalogue, with each eligibility rule and its first history entry', async () => {
    world({ draftHours: 28 }); // semester 5: allowance 30
    const res = await send({ courseIds: [IDS.newCourse] });

    expect(res.status).toBe(201);
    expect(saved()).toMatchObject({
      student: IDS.student,
      term: IDS.term,
      advisingSchedule: IDS.schedule,
      requestedBy: IDS.advisor,
      courses: [{ course: IDS.newCourse, courseCode: 'CSEN 601', hours: 3, isRepeat: false, rate: 800, subtotal: 2400 }],
      totalHours: 3,
      totalCost: 2400,
      status: 'pending',
      history: [expect.objectContaining({ status: 'pending', by: IDS.advisor })],
    });
    expect(saved().eligibility).toEqual({
      notOnProbation: true,
      graduatingWithinYear: false,
      allowance: 30,
      scheduledHours: 28,
      otherExtraHours: 0,
      projectedHours: 31,
      maximumHours: 34,
      hoursAboveAllowance: 1,
      hoursAboveAllowanceLimit: 3,
      passed: true,
    });
    expect(res.body.data).toMatchObject({ id: IDS.request, status: 'pending', totalHours: 3, totalCost: 2400 });
  });

  it('prices a course the student failed before as a repeat (1000 EGP per hour)', async () => {
    world({ draftHours: 28, records: [{ course: IDS.repeatCourse, courseCode: 'MATH 301', status: 'failed' }] });
    const res = await send({ courseIds: [IDS.newCourse, IDS.repeatCourse] });

    expect(res.status).toBe(201);
    expect(saved().courses).toEqual([
      expect.objectContaining({ courseCode: 'CSEN 601', isRepeat: false, rate: 800, subtotal: 2400 }),
      expect.objectContaining({ courseCode: 'MATH 301', isRepeat: true, rate: 1000, subtotal: 2000 }),
    ]);
    expect(saved().totalCost).toBe(4400);
  });

  it('refuses a student on probation', async () => {
    world({ draftHours: 28, student: { gpa: 3.8, academicStanding: 'Probation' } });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/probation/);
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });

  it('refuses more than 34 hours in total, even for a student graduating within a year', async () => {
    world({ draftHours: 32, student: { currentSemester: 7 } }); // 32 + 3 = 35
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/35 credit hours.*maximum is 34/);
  });

  it('refuses more than 3 hours above the allowance for a student not graduating within a year', async () => {
    // allowance 30: draft 29 + another open request 2 + this 3 = 34 hours, 4 above the allowance
    world({ draftHours: 29, others: [{ courseId: 'x1', hours: 2 }] });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/4 hours above their allowance of 30.*at most 3/);
  });

  it('lets a student graduating within a year (semester 7+) go more than 3 hours above the allowance', async () => {
    world({ draftHours: 27, student: { currentSemester: 7 } }); // allowance 28; 27 + 3 + 2 = 32 -> 4 above
    const res = await send({ courseIds: [IDS.newCourse, IDS.repeatCourse] });
    expect(res.status).toBe(201);
    expect(saved().eligibility).toMatchObject({
      graduatingWithinYear: true,
      allowance: 28,
      hoursAboveAllowance: 4,
      hoursAboveAllowanceLimit: null,
      passed: true,
    });
  });

  it('uses the reduced allowance of REQ-059 (allowedCreditHours) for the limits', async () => {
    // semester 8 allowance 24; draft 22 + 3 = 25 -> 1 above, allowed
    world({ draftHours: 22, student: { currentSemester: 8 } });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(201);
    expect(saved().eligibility).toMatchObject({ allowance: 24, projectedHours: 25, hoursAboveAllowance: 1 });
  });

  it('refuses courses that fit within the allowance (they belong in the draft)', async () => {
    world({ draftHours: 20 }); // 20 + 3 = 23 <= 30
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/fit within the student's allowance of 30/);
  });

  it('counts each course once: hours already in the draft or another request are not added twice', async () => {
    world({ draftHours: 28, others: [{ courseId: IDS.draftCourse, hours: 6 }] });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(201);
    expect(saved().eligibility).toMatchObject({ otherExtraHours: 0, projectedHours: 31 });
  });

  it('refuses a course already in another open request', async () => {
    world({ draftHours: 28, others: [{ courseId: IDS.newCourse, hours: 3 }] });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/CSEN 601 is already/);
  });

  it('refuses a course that is not offered in the term', async () => {
    world({ draftHours: 28, offered: [IDS.repeatCourse] });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/CSEN 601 is not offered in Winter 2026\/2027/);
  });

  it('refuses a course the student already passed', async () => {
    world({ draftHours: 28, records: [{ course: IDS.newCourse, courseCode: 'CSEN 601', status: 'passed' }] });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already passed CSEN 601/);
  });

  it('checks the limits inside a transaction after locking the student, so two requests cannot both pass', async () => {
    world({ draftHours: 28 });
    await send({ courseIds: [IDS.newCourse] });
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: IDS.student },
      { $currentDate: { updatedAt: true } },
      { session: null },
    );
    expect(ExtraHoursRequest.create.mock.calls[0][1]).toEqual({ session: null });
  });

  it('updates the workflow state and notifies the Coordinators after saving (REQ-120)', async () => {
    world({ draftHours: 28 });
    await send({ courseIds: [IDS.newCourse] });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(IDS.student);
    expect(notifyEvent).toHaveBeenCalledWith('extraHours.requested', {
      actor: IDS.advisor,
      requestId: IDS.request,
      advisorName: 'Hana Adel',
      studentName: 'Ahmed Hassan',
    });
  });

  it('notifies nobody when the request is refused', async () => {
    world({ draftHours: 20 });
    await send({ courseIds: [IDS.newCourse] });
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
  });

  it("refuses an Advisor who is not the student's assigned advisor (403)", async () => {
    world({ draftHours: 28, student: { advisor: IDS.otherAdvisor } });
    const res = await send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(403);
  });

  it.each([
    ['a Coordinator', () => asCoordinator()],
    ['an advising student', () => asStudent()],
    ['an administrator', () => tokenFor('administrator', '64b000000000000000000099')],
  ])('is for Advisors only (refuses %s)', async (_who, token) => {
    world({ draftHours: 28 });
    const res = await send({ courseIds: [IDS.newCourse] }, token());
    expect(res.status).toBe(403);
  });

  it.each([
    [{}, 'no courses'],
    [{ courseIds: [] }, 'an empty list'],
    [{ courseIds: ['abc'] }, 'a bad course id'],
    [{ courseIds: [IDS.newCourse, IDS.newCourse] }, 'the same course twice'],
  ])('rejects %o (%s)', async (body) => {
    world({ draftHours: 28 });
    const res = await send(body);
    expect(res.status).toBe(400);
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown student', async () => {
    world({ draftHours: 28 });
    const res = await request(app)
      .post('/api/extra-hours/students/64-99999')
      .set('Authorization', asAdvisor())
      .send({ courseIds: [IDS.newCourse] });
    expect(res.status).toBe(404);
  });
});

describe('GET /api/extra-hours/students/:studentId/options (REQ-083)', () => {
  it("lists the term's courses the student can request, marking repeats, with the student's hours picture", async () => {
    world({ draftHours: 28, records: [{ course: IDS.repeatCourse, courseCode: 'MATH 301', status: 'unattended' }] });
    const res = await request(app).get(`${URL}/options`).set('Authorization', asAdvisor());

    expect(res.status).toBe(200);
    expect(res.body.data.courses).toEqual([
      { id: IDS.newCourse, code: 'CSEN 601', name: 'Computer Architecture', hours: 3, isRepeat: false, rate: 800 },
      { id: IDS.repeatCourse, code: 'MATH 301', name: 'Numerical Analysis', hours: 2, isRepeat: true, rate: 1000 },
    ]);
    expect(res.body.data.eligibility).toMatchObject({ allowance: 30, scheduledHours: 28, maximumHours: 34 });
    expect(res.body.data.term).toEqual({ id: IDS.term, label: 'Winter 2026/2027' });
  });

  it('leaves out passed courses and courses already requested', async () => {
    world({
      draftHours: 28,
      records: [{ course: IDS.newCourse, courseCode: 'CSEN 601', status: 'passed' }],
      others: [{ courseId: IDS.repeatCourse, hours: 2 }],
    });
    const res = await request(app).get(`${URL}/options`).set('Authorization', asAdvisor());
    expect(res.body.data.courses).toEqual([]);
  });

  it('is for the assigned Advisor only', async () => {
    world({ draftHours: 28 });
    const res = await request(app).get(`${URL}/options`).set('Authorization', asCoordinator());
    expect(res.status).toBe(403);
  });
});
