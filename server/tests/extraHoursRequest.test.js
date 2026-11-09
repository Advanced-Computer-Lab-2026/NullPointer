import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Course from '../src/models/Course.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-083: an Advisor requests extra credit hours; the eligibility checks are saved with the request
// and returned by the Coordinator's list (REQ-084), which the details page shows.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), find: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));

const ADVISOR_ID = '64b000000000000000000011';
const COURSE_ID = '64b0000000000000000000e1';
const URL = '/api/advising-schedules/students/64-10001/extra-credit';

const tokenFor = (role) => {
  const user = { _id: ADVISOR_ID, role, isActive: true, fullName: 'Dr. Advisor One' };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const lean = (value) => ({ lean: vi.fn().mockResolvedValue(value) });

const studentDoc = (overrides = {}) => ({
  _id: '64b0000000000000000000b1',
  studentId: '64-10001',
  currentSemester: 5,
  academicStanding: 'Good Academic Standing',
  user: { fullName: 'Ahmed Hassan', email: 'a@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Advisor One' },
  ...overrides,
});
const studentIs = (doc) => {
  const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(doc) };
  Student.findOne.mockReturnValue(chain);
};

beforeEach(() => {
  vi.clearAllMocks();
  studentIs(studentDoc());
  findOpenAdvisingTerm.mockResolvedValue({ _id: '64b0000000000000000000a1', season: 'Winter', academicYear: '2026/2027' });
  Course.find.mockReturnValue(lean([{ _id: COURSE_ID, code: 'CSEN 601', creditHours: 2 }]));
  AdvisingSchedule.findOne.mockResolvedValue(null); // no schedule yet for this term
  AdvisingSchedule.create.mockImplementation(async (doc) => ({ ...doc, _id: '64b0000000000000000000c1' }));
});

const send = (body) =>
  request(app).post(URL).set('Authorization', tokenFor('advisor')).send(body);
const savedRequest = () => AdvisingSchedule.create.mock.calls[0][0].extraCreditRequests[0];

describe('POST /api/advising-schedules/students/:studentId/extra-credit (REQ-083)', () => {
  it('saves the eligibility checks with a new request', async () => {
    const res = await send({ courses: [{ courseId: COURSE_ID, hours: 2, isRepeated: false }], requestedHours: 2 });

    expect(res.status).toBe(201);
    expect(savedRequest().eligibility).toEqual({
      notOnProbation: true,
      isGraduatingWithinYear: false,
      extraHoursAfterRequest: 2,
      extraHoursLimit: 3,
      projectedTotalCredits: 2,
      maxTotalCredits: 34,
      passed: true,
    });
    expect(savedRequest().totalCost).toBe(1600);
    expect(savedRequest().decision).toEqual({ status: 'pending' });
    // REQ-095: the first history entry
    expect(savedRequest().history).toEqual([
      expect.objectContaining({ status: 'pending', by: ADVISOR_ID }),
    ]);
  });

  it('returns the saved eligibility checks in the Coordinator list (what the details page shows)', async () => {
    await send({ courses: [{ courseId: COURSE_ID, hours: 2, isRepeated: false }], requestedHours: 2 });
    const created = AdvisingSchedule.create.mock.calls[0][0];

    // the list reads back exactly what was saved
    const stored = {
      ...created,
      _id: '64b0000000000000000000c1',
      student: { ...studentDoc(), user: { fullName: 'Ahmed Hassan' } },
      term: { _id: created.term, season: 'Winter', academicYear: '2026/2027' },
      extraCreditRequests: [{ ...savedRequest(), _id: '64b0000000000000000000d1' }],
    };
    const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue([stored]) };
    AdvisingSchedule.find.mockReturnValue(chain);

    const res = await request(app)
      .get('/api/advising-schedules/extra-credit-requests')
      .set('Authorization', tokenFor('coordinator'));

    expect(res.status).toBe(200);
    expect(res.body.data[0].eligibility).toMatchObject({
      notOnProbation: true,
      isGraduatingWithinYear: false,
      extraHoursAfterRequest: 2,
      extraHoursLimit: 3,
      passed: true,
    });
  });

  it('marks a semester 7 student as graduating within a year, with no 3-hour limit', async () => {
    studentIs(studentDoc({ currentSemester: 7 }));
    const res = await send({ courses: [{ courseId: COURSE_ID, hours: 4, isRepeated: true }], requestedHours: 4 });

    expect(res.status).toBe(201);
    expect(savedRequest().eligibility).toMatchObject({ isGraduatingWithinYear: true, extraHoursLimit: null });
    expect(savedRequest().totalCost).toBe(4000);
  });

  it('notifies the Coordinators that the request needs a decision (REQ-120)', async () => {
    const res = await send({ courses: [{ courseId: COURSE_ID, hours: 2, isRepeated: false }], requestedHours: 2 });

    expect(res.status).toBe(201);
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    expect(notifyEvent).toHaveBeenCalledWith('extraHours.requested', {
      actor: ADVISOR_ID,
      requestId: savedRequest()._id,
      advisorName: 'Dr. Advisor One',
      studentName: 'Ahmed Hassan',
    });
    // the notification points at the saved request, and the reply returns its id
    expect(String(savedRequest()._id)).toMatch(/^[a-f\d]{24}$/);
    expect(res.body.data.requestId).toBe(String(savedRequest()._id));
  });

  it('refuses a student on probation', async () => {
    studentIs(studentDoc({ academicStanding: 'Probation' }));
    const res = await send({ courses: [{ courseId: COURSE_ID, hours: 2, isRepeated: false }], requestedHours: 2 });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/probation/i);
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
    // nothing was saved, so nobody is notified
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('refuses more than 3 extra hours for a student not graduating within a year', async () => {
    const res = await send({ courses: [{ courseId: COURSE_ID, hours: 4, isRepeated: false }], requestedHours: 4 });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/3 extra credit hours/);
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });

  it('refuses when course hours do not add up to the requested hours', async () => {
    const res = await send({ courses: [{ courseId: COURSE_ID, hours: 1, isRepeated: false }], requestedHours: 2 });
    expect(res.status).toBe(400);
  });

  it('is for Advisors and Coordinators only', async () => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', tokenFor('normal_student'))
      .send({ courses: [{ courseId: COURSE_ID, hours: 2, isRepeated: false }], requestedHours: 2 });
    expect(res.status).toBe(403);
  });
});
