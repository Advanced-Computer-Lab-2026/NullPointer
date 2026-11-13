import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import { findTermById, findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import mandatoryRemovalRule from '../src/services/workflowRules/mandatoryRemoval.rule.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-064: an advisor requests the removal of a mandatory course. The models and the helpers are mocked,
// so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({
  default: { find: vi.fn(), create: vi.fn(), exists: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const ADVISOR_ID = '64b000000000000000000011';
const OTHER_ADVISOR_ID = '64b000000000000000000012';
const COORDINATOR_ID = '64b000000000000000000013';
const STUDENT_PROFILE_ID = '64b0000000000000000000b1';
const TERM_ID = '64b0000000000000000000a1';
const REQUEST_ID = '64b0000000000000000000d1';
const URL = '/api/mandatory-removals';

const chain = (value) => {
  const query = {
    populate: vi.fn(() => query),
    sort: vi.fn(() => query),
    lean: vi.fn().mockResolvedValue(value),
  };
  return query;
};
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const advisor = () =>
  tokenFor({ _id: ADVISOR_ID, role: 'advisor', isActive: true, fullName: 'Dr. Advisor One' });
const coordinator = () => tokenFor({ _id: COORDINATOR_ID, role: 'coordinator', isActive: true });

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
  currentSemester: 5,
  gpa: 2.1,
  completedHours: 120,
  advisingReasons: [],
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Advisor One', email: 'advisor1@guc.edu.eg' },
};
const rec = (courseCode, status, creditHours = 6) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours,
  academicYear: '2025/2026',
  season: 'Winter',
  sitting: 'regular',
  status,
});
const records = [rec('CSEN 301', 'failed'), rec('MATH 201', 'unattended', 4)];

const body = (overrides = {}) => ({
  studentId: '64-10001',
  courseCode: 'CSEN 301',
  reason: 'makeup_eligibility',
  note: 'The student can still sit the first makeup.',
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain(ahmed));
  AcademicRecord.find.mockReturnValue(chain(records));
  MandatoryRemovalRequest.find.mockReturnValue(chain([]));
  AdvisingSchedule.findOne.mockReturnValue(chain({ status: 'draft' }));
  MandatoryRemovalRequest.create.mockImplementation(async (doc) => ({
    _id: REQUEST_ID,
    ...doc,
    createdAt: new Date('2026-11-09T10:00:00Z'),
  }));
  findOpenAdvisingTerm.mockResolvedValue(openTerm);
  findTermById.mockResolvedValue(openTerm);
});

describe('REQ-064 request the removal of a mandatory course (POST)', () => {
  it('saves a pending request, marks the student Pending Approval and notifies the Coordinators', async () => {
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(201);
    expect(MandatoryRemovalRequest.create).toHaveBeenCalledWith({
      student: STUDENT_PROFILE_ID,
      term: TERM_ID,
      courseCode: 'CSEN 301',
      reason: 'makeup_eligibility',
      note: 'The student can still sit the first makeup.',
      requestedBy: ADVISOR_ID,
      status: 'pending',
      history: [{ action: 'requested', by: ADVISOR_ID, note: 'The student can still sit the first makeup.' }],
    });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_PROFILE_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'mandatoryRemoval.requested',
      expect.objectContaining({
        actor: ADVISOR_ID,
        requestId: REQUEST_ID,
        advisorName: 'Dr. Advisor One',
        courseCode: 'CSEN 301',
      }),
    );
    expect(res.body.data).toMatchObject({
      id: REQUEST_ID,
      studentId: '64-10001',
      courseCode: 'CSEN 301',
      courseName: 'CSEN 301 name',
      status: 'pending',
      reason: 'makeup_eligibility',
    });
  });

  it('stores the course code in its stored spelling', async () => {
    await request(app).post(URL).set('Authorization', advisor()).send(body({ courseCode: 'csen 301' }));
    expect(MandatoryRemovalRequest.create.mock.calls[0][0].courseCode).toBe('CSEN 301');
  });

  it('accepts every valid reason', async () => {
    for (const reason of ['makeup_eligibility', 'restricted_course_pair']) {
      const res = await request(app).post(URL).set('Authorization', advisor()).send(body({ reason }));
      expect(res.status).toBe(201);
    }
  });

  it('accepts a deferral only when the student completed more than 157 hours', async () => {
    const reason = 'deferral_over_157_hours';
    const refused = await request(app).post(URL).set('Authorization', advisor()).send(body({ reason }));
    expect(refused.status).toBe(400);
    expect(refused.body.message).toMatch(/157/);
    expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();

    Student.findOne.mockReturnValue(chain({ ...ahmed, completedHours: 157 }));
    expect((await request(app).post(URL).set('Authorization', advisor()).send(body({ reason }))).status).toBe(400);

    Student.findOne.mockReturnValue(chain({ ...ahmed, completedHours: 158 }));
    expect((await request(app).post(URL).set('Authorization', advisor()).send(body({ reason }))).status).toBe(201);
  });

  it('can be sent again after a rejection', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(
      chain([{ _id: 'r0', courseCode: 'CSEN 301', status: 'rejected', decisionNote: 'No' }]),
    );
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(201);
  });

  it('refuses a second request while one is waiting (409)', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(
      chain([{ _id: 'r0', courseCode: 'CSEN 301', status: 'pending' }]),
    );
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(409);
    expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();
  });

  it('refuses a course whose removal was already approved (409)', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(
      chain([{ _id: 'r0', courseCode: 'CSEN 301', status: 'approved' }]),
    );
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(409);
  });

  it('answers 409 when two requests arrive at the same moment', async () => {
    MandatoryRemovalRequest.create.mockRejectedValue({ code: 11000 });
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('refuses a course that is not mandatory for the student (400)', async () => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', advisor())
      .send(body({ courseCode: 'CSEN 999' }));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not a mandatory course/);
    expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();
  });

  it('refuses a request after the advising deadline (403)', async () => {
    findOpenAdvisingTerm.mockResolvedValue(closedTerm);
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(403);
  });

  it.each(['ready_for_review', 'processed'])(
    'refuses a request once the schedule is %s (409)',
    async (status) => {
      AdvisingSchedule.findOne.mockReturnValue(chain({ status }));
      const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/only be requested while the schedule is a draft/);
      expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();
      expect(recomputeWorkflowState).not.toHaveBeenCalled();
    },
  );

  it('accepts a request before the draft is created', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(null));
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(201);
  });

  describe('makeup eligibility (first makeup always, second only with one or two failed courses)', () => {
    const send = (records) => {
      AcademicRecord.find.mockReturnValue(chain(records));
      return request(app).post(URL).set('Authorization', advisor()).send(body());
    };

    it('accepts a course whose first makeup is still available', async () => {
      expect((await send([rec('CSEN 301', 'failed')])).status).toBe(201);
    });

    it('accepts a second makeup when the student has one or two failed courses', async () => {
      const res = await send([{ ...rec('CSEN 301', 'failed'), sitting: 'first_makeup' }, rec('MATH 201', 'failed')]);
      expect(res.status).toBe(201);
    });

    it('refuses a second makeup with three failed courses (400)', async () => {
      const res = await send([
        { ...rec('CSEN 301', 'failed'), sitting: 'first_makeup' },
        rec('MATH 201', 'failed'),
        rec('PHYS 101', 'failed'),
      ]);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/second makeup needs one or two failed courses \(the student has 3\)/);
      expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();
    });

    it('counts a failed course whose removal was approved (400 with three failed courses)', async () => {
      MandatoryRemovalRequest.find.mockReturnValue(
        chain([{ _id: 'r0', courseCode: 'PHYS 101', status: 'approved' }]),
      );
      const res = await send([
        { ...rec('CSEN 301', 'failed'), sitting: 'first_makeup' },
        rec('MATH 201', 'failed'),
        rec('PHYS 101', 'failed'),
      ]);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/the student has 3/);
      expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();
    });

    it('refuses a course whose two makeups were used (400)', async () => {
      const res = await send([{ ...rec('CSEN 301', 'failed'), sitting: 'second_makeup' }]);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/first and second makeups were already used/);
    });

    it('does not apply to the deferral reasons', async () => {
      AcademicRecord.find.mockReturnValue(chain([{ ...rec('CSEN 301', 'failed'), sitting: 'second_makeup' }]));
      const res = await request(app)
        .post(URL)
        .set('Authorization', advisor())
        .send(body({ reason: 'restricted_course_pair' }));
      expect(res.status).toBe(201);
    });
  });

  it('returns 404 when no term is open', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(404);
  });

  it("refuses an advisor for another advisor's student (403)", async () => {
    Student.findOne.mockReturnValue(chain({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(403);
  });

  it('is for advisors only: a coordinator and an anonymous caller are refused', async () => {
    expect((await request(app).post(URL).set('Authorization', coordinator()).send(body())).status).toBe(403);
    expect((await request(app).post(URL).send(body())).status).toBe(401);
  });

  it('validates the body with field messages (400)', async () => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', advisor())
      .send({ studentId: 'abc', courseCode: '', reason: 'because', note: '' });
    expect(res.status).toBe(400);
    const paths = res.body.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['studentId', 'courseCode', 'reason', 'note']));
    expect(MandatoryRemovalRequest.create).not.toHaveBeenCalled();
  });

  it('still succeeds when the workflow update fails (the request is saved)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    recomputeWorkflowState.mockRejectedValue(new Error('boom'));
    const res = await request(app).post(URL).set('Authorization', advisor()).send(body());
    expect(res.status).toBe(201);
    expect(notifyEvent).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('REQ-064 workflow rule (Pending Approval)', () => {
  const context = (role = 'advising_student') => ({ student: { _id: STUDENT_PROFILE_ID }, role });

  it('makes an advising student Pending Approval while a request waits', async () => {
    MandatoryRemovalRequest.exists.mockResolvedValue({ _id: REQUEST_ID });
    const result = await mandatoryRemovalRule.evaluate(context());
    expect(result).toEqual({ workflowStatus: 'Pending Approval', blockingStep: 'Approval pending' });
    expect(MandatoryRemovalRequest.exists).toHaveBeenCalledWith({
      student: STUDENT_PROFILE_ID,
      status: 'pending',
    });
  });

  it('steps aside when nothing waits, so the schedule rule decides again', async () => {
    MandatoryRemovalRequest.exists.mockResolvedValue(null);
    expect(await mandatoryRemovalRule.evaluate(context())).toBeNull();
  });

  it('has the priority of an open request (50), below "Reopened" (60)', () => {
    expect(mandatoryRemovalRule.priority).toBe(50);
  });

  it('does not apply to other roles', async () => {
    expect(await mandatoryRemovalRule.evaluate(context('normal_student'))).toBeNull();
    expect(MandatoryRemovalRequest.exists).not.toHaveBeenCalled();
  });
});
