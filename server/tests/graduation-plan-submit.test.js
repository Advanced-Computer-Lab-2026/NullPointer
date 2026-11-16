import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { notifyEvent } from '../src/services/notification.service.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  OTHER_ADVISOR_ID,
  PLAN_ID,
  SPRING_TERM,
  STUDENT_ID,
  STUDENT_NUMBER,
  catalogue,
  catalogueCourse,
  chain,
  draftPlan,
  id,
  record,
  records,
  savedTerms,
  student,
  term,
  validTerms,
} from './helpers/graduationPlan.fixtures.js';

// REQ-107: an advisor submits a finalized plan, with or without a saved draft. The models are mocked (no database);
// the route, validation, controller, service and rules are the real ones. The terms ahead of the student are Summer 8
// (12 h), Winter 9 (24) and Spring 10 (24).

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: {
    findById: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));

const BASE = '/api/graduation-plan-submits';

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const post = (auth, body) => request(app).post(BASE).set('Authorization', auth).send(body);
const submit = (terms = validTerms, extra = {}, auth = login(ROLES.ADVISOR)) =>
  post(auth, { studentId: STUDENT_NUMBER, terms, ...extra });

const placed = (order, season, semester, courseCodes, creditHours) => ({
  order,
  season,
  semester,
  courseCodes,
  creditHours,
});

// Everything except the failed CSEN 803, which an approved exit exam covers.
const termsWithoutExam = [
  term('Summer', 8, 'CSEN 804'),
  term('Winter', 9, 'CSEN 801'),
  term('Spring', 10, 'CSEN 802'),
];
const approvedExam = { _id: EXIT_EXAM_ID, courseCode: 'CSEN 803', status: 'approved' };

// GraduationPlan.findOne answers by the filter, like MongoDB: the lookup with $or finds an accepted plan (or this
// advisor's submitted one); the lookup by status finds this advisor's draft.
const plansOf = ({ blocking = null, draft = null } = {}) =>
  GraduationPlan.findOne.mockImplementation((filter) =>
    chain(filter.$or ? blocking : filter.status === 'draft' ? draft : null),
  );

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  plansOf();
  GraduationPlan.create.mockImplementation(async (doc) => ({ _id: PLAN_ID, ...doc }));
  GraduationPlan.findOneAndUpdate.mockImplementation(async (filter, change) => ({
    ...draftPlan,
    ...change.$set,
    history: [change.$push.history],
  }));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
});

describe('POST /api/graduation-plan-submits (REQ-107)', () => {
  describe('without a saved draft', () => {
    it('creates the plan directly as submitted, with the checked terms and a history entry', async () => {
      const res = await submit();

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('submitted');
      expect(res.body.data.terms).toEqual(savedTerms);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
      expect(GraduationPlan.create).toHaveBeenCalledTimes(1);
      const [doc] = GraduationPlan.create.mock.calls[0];
      expect(doc).toMatchObject({
        student: STUDENT_ID,
        advisor: ADVISOR_ID,
        status: 'submitted',
        terms: savedTerms,
        exitExamRequest: null,
      });
      expect(doc.submittedAt).toBeInstanceOf(Date);
      expect(doc.history).toHaveLength(1);
      expect(doc.history[0]).toMatchObject({
        status: 'submitted',
        by: ADVISOR_ID,
        note: 'Plan submitted',
      });
      // REQ-120: the Coordinators hear about the submitted plan
      expect(notifyEvent).toHaveBeenCalledTimes(1);
      expect(notifyEvent).toHaveBeenCalledWith(
        'graduationPlan.submitted',
        expect.objectContaining({ actor: ADVISOR_ID, requestId: PLAN_ID }),
      );
    });

    it('makes the plan read-only: update and delete refuse a submitted plan', async () => {
      GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, status: 'submitted' }));
      const auth = login(ROLES.ADVISOR);

      const updated = await request(app)
        .patch('/api/graduation-plan-updates/' + PLAN_ID)
        .set('Authorization', auth)
        .send({ terms: [] });
      const deleted = await request(app)
        .delete('/api/graduation-plan-deletes/' + PLAN_ID)
        .set('Authorization', auth);

      expect(updated.status).toBe(409);
      expect(deleted.status).toBe(409);
      expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
    });
  });

  describe('with a saved draft', () => {
    it('turns the draft into the submitted plan and uses the terms that were sent', async () => {
      plansOf({ draft: { ...draftPlan, terms: [placed(1, 'Winter', 9, ['CSEN 801'], 6)] } });
      const res = await submit();

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('submitted');
      expect(res.body.data.terms).toEqual(savedTerms);
      expect(GraduationPlan.create).not.toHaveBeenCalled();
      // One atomic write, only for a draft of this advisor.
      expect(GraduationPlan.findOneAndUpdate).toHaveBeenCalledTimes(1);
      const [filter, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ _id: PLAN_ID, advisor: ADVISOR_ID, status: 'draft' });
      expect(change.$set).toMatchObject({
        terms: savedTerms,
        status: 'submitted',
        exitExamRequest: null,
      });
      expect(change.$set.submittedAt).toBeInstanceOf(Date);
      expect(change.$push.history).toMatchObject({
        status: 'submitted',
        by: ADVISOR_ID,
        note: 'Plan submitted',
      });
      expect(notifyEvent).toHaveBeenCalledWith(
        'graduationPlan.submitted',
        expect.objectContaining({ actor: ADVISOR_ID, requestId: PLAN_ID }),
      );
    });

    it('409 when the draft was submitted a moment ago (nothing matched the draft filter)', async () => {
      plansOf({ draft: draftPlan });
      GraduationPlan.findOneAndUpdate.mockResolvedValue(null);
      expect((await submit()).status).toBe(409);
    });

    it("another advisor's draft is not touched: it is not this advisor's draft", async () => {
      await submit();
      expect(GraduationPlan.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        advisor: ADVISOR_ID,
        status: 'draft',
      });
    });
  });

  describe('other plans of the student', () => {
    it('409 when any advisor already has an accepted plan for the student', async () => {
      plansOf({ blocking: { _id: id(0x777), status: 'accepted' } });
      const res = await submit();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A graduation plan for this student was already accepted');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
      expect(notifyEvent).not.toHaveBeenCalled();
    });

    it('409 when this advisor already has a submitted plan for the student', async () => {
      plansOf({ blocking: { _id: id(0x778), status: 'submitted' } });
      const res = await submit();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You already submitted a graduation plan for this student');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('asks only for an accepted plan of anyone, or a submitted plan of this advisor', async () => {
      await submit();
      expect(GraduationPlan.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        $or: [{ status: 'accepted' }, { advisor: ADVISOR_ID, status: 'submitted' }],
      });
    });

    it('409 when a second submit at the same moment hits the unique index (no draft)', async () => {
      GraduationPlan.create.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000 }));
      const res = await submit();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You already submitted a graduation plan for this student');
    });

    it('409 when a second submit at the same moment hits the unique index (from a draft)', async () => {
      plansOf({ draft: draftPlan });
      GraduationPlan.findOneAndUpdate.mockRejectedValue(
        Object.assign(new Error('E11000'), { code: 11000 }),
      );
      const res = await submit();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You already submitted a graduation plan for this student');
    });

    it('a submitted plan of another advisor does not block: the plan is submitted', async () => {
      const res = await submit(validTerms, {}, login(ROLES.ADVISOR, OTHER_ADVISOR_ID));
      expect(res.status).toBe(200);
      expect(GraduationPlan.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        $or: [{ status: 'accepted' }, { advisor: OTHER_ADVISOR_ID, status: 'submitted' }],
      });
      expect(GraduationPlan.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('who can submit', () => {
    it('401 without a token', async () => {
      const res = await request(app).post(BASE).send({ studentId: STUDENT_NUMBER, terms: [] });
      expect(res.status).toBe(401);
    });

    it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
      '403 for the %s role',
      async (role) => {
        expect((await submit(validTerms, {}, login(role))).status).toBe(403);
        expect(GraduationPlan.create).not.toHaveBeenCalled();
      },
    );

    it('400 without a student', async () => {
      const res = await post(login(ROLES.ADVISOR), { terms: validTerms });
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toBe('studentId');
    });

    it('400 without the terms', async () => {
      const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER });
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toBe('terms');
    });
  });

  describe('the plan is checked and nothing is created when it fails', () => {
    const expectNothingSaved = () => {
      expect(GraduationPlan.create).not.toHaveBeenCalled();
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    };

    it('refuses a plan with an unassigned course and names it', async () => {
      const res = await submit(termsWithoutExam);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('not assigned to a term: CSEN 803');
      expectNothingSaved();
    });

    it('refuses an incomplete plan even when a draft exists, and keeps the draft as it is', async () => {
      plansOf({ draft: draftPlan });
      const res = await submit(termsWithoutExam);
      expect(res.status).toBe(400);
      expectNothingSaved();
    });

    it('refuses an empty list of terms', async () => {
      const res = await submit([]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('not assigned to a term');
      expectNothingSaved();
    });

    it('refuses a student with no remaining courses', async () => {
      AcademicRecord.find.mockReturnValue(
        chain(catalogue.map((course) => record(course.code, 'passed', course.creditHours))),
      );
      const res = await submit([]);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('This student has no remaining courses');
      expectNothingSaved();
    });

    it('enforces the credit-hour limit of a term', async () => {
      // CSEN 804 is made a 13-hour course and placed in Summer 8, whose limit is 12.
      Course.find.mockReturnValue(
        chain([
          ...catalogue.filter((course) => course.code !== 'CSEN 804'),
          catalogueCourse('CSEN 804', 13, ['Winter', 'Spring', 'Summer']),
        ]),
      );
      const res = await submit();
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Summer 8 has 13 credit hours');
      expectNothingSaved();
    });

    it('enforces the prerequisite order', async () => {
      // CSEN 802 needs CSEN 801: both in Winter 9 is not "after".
      const res = await submit([
        term('Summer', 8, 'CSEN 804'),
        term('Winter', 9, 'CSEN 801', 'CSEN 802', 'CSEN 803'),
      ]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 802');
      expectNothingSaved();
    });

    it('refuses a course that is placed in a term it is not offered in', async () => {
      const res = await submit([
        term('Summer', 8, 'CSEN 803'),
        term('Winter', 9, 'CSEN 801', 'CSEN 804'),
        term('Spring', 10, 'CSEN 802'),
      ]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 803 is not offered in Summer');
      expectNothingSaved();
    });
  });

  describe('the exit exam', () => {
    beforeEach(() => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
    });

    it('a ticked exit exam with an approved exam submits and links the exam', async () => {
      const res = await submit(termsWithoutExam, { coveredByExitExam: true });

      expect(res.status).toBe(200);
      expect(res.body.data.exitExamRequest).toBe(String(EXIT_EXAM_ID));
      const [doc] = GraduationPlan.create.mock.calls[0];
      expect(doc.exitExamRequest).toEqual(EXIT_EXAM_ID);
    });

    it('links the exam on a draft that is converted too', async () => {
      plansOf({ draft: draftPlan });
      await submit(termsWithoutExam, { coveredByExitExam: true });
      const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(change.$set.exitExamRequest).toEqual(EXIT_EXAM_ID);
    });

    it('refuses an unticked plan with an unplaced failed course, even if an approved exam exists', async () => {
      const res = await submit(termsWithoutExam, { coveredByExitExam: false });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('not assigned to a term: CSEN 803');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('refuses a ticked plan when the exam is no longer approved', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(null));
      const res = await submit(termsWithoutExam, { coveredByExitExam: true });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('not assigned to a term: CSEN 803');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('refuses a ticked plan when the exam course is not a failed course', async () => {
      // CSEN 804 was never taken: an exit exam cannot replace it, so it stays unassigned.
      ExitExamRequest.findOne.mockReturnValue(chain({ ...approvedExam, courseCode: 'CSEN 804' }));
      const res = await submit(
        [term('Winter', 9, 'CSEN 801', 'CSEN 803'), term('Spring', 10, 'CSEN 802')],
        { coveredByExitExam: true },
      );
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('not assigned to a term: CSEN 804');
    });

    it('keeps no link when the covered course is placed in a term, even if ticked', async () => {
      const res = await submit(validTerms, { coveredByExitExam: true });
      expect(res.status).toBe(200);
      expect(res.body.data.exitExamRequest).toBeNull();
    });

    it('keeps no link when the plan was not ticked and every course is placed', async () => {
      const res = await submit(validTerms);
      expect(res.status).toBe(200);
      expect(res.body.data.exitExamRequest).toBeNull();
    });
  });
});
