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
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import {
  ADVISOR_ID,
  ALL_SEASONS,
  EXIT_EXAM_ID,
  OTHER_ADVISOR_ID,
  PLAN_ID,
  SPRING_TERM,
  STUDENT_ID,
  STUDENT_NUMBER,
  TERM_DOCS,
  WINTER_TERM,
  catalogue,
  catalogueCourse,
  chain,
  extraHoursRequest,
  extraHoursStore,
  record,
  records,
  savedTerms,
  student,
  term,
  termLookup,
  validTerms,
} from './helpers/graduationPlan.fixtures.js';

// REQ-103: an advisor creates a graduation plan as a draft. Like the other route tests, the models are mocked, so no
// database is needed; the route, validation, controller, service and rules are the real ones. The terms ahead of the
// student (Summer 8, Winter 9, Spring 10) are described in helpers/graduationPlan.fixtures.js.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));

const BASE = '/api/graduation-plan-drafts';

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const post = (auth, body) => request(app).post(BASE).set('Authorization', auth).send(body);
const create = (terms, auth = login(ROLES.ADVISOR)) =>
  post(auth, { studentId: STUDENT_NUMBER, terms });

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  GraduationPlan.findOne.mockReturnValue(chain(null));
  GraduationPlan.create.mockImplementation(async (doc) => ({ _id: PLAN_ID, ...doc }));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
});

describe('POST /api/graduation-plan-drafts (REQ-103)', () => {
  describe('saving the draft', () => {
    it('saves a draft and answers 201 { success, data }', async () => {
      const res = await create(validTerms);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({ status: 'draft', exitExamRequest: null });
      expect(res.body.data.terms).toEqual(savedTerms);
      expect(GraduationPlan.create).toHaveBeenCalledWith(
        expect.objectContaining({
          student: STUDENT_ID,
          advisor: ADVISOR_ID,
          status: 'draft',
          history: [
            expect.objectContaining({ status: 'draft', by: ADVISOR_ID, note: 'Plan created' }),
          ],
        }),
      );
    });

    it('works out order and credit hours itself and ignores the ones sent', async () => {
      const res = await create([
        { ...term('Summer', 8, 'CSEN 804'), order: 7, creditHours: 99 },
        { ...term('Winter', 9, 'CSEN 801', 'CSEN 803'), creditHours: 1 },
        term('Spring', 10, 'CSEN 802'),
      ]);

      expect(res.status).toBe(201);
      expect(res.body.data.terms.map((t) => [t.order, t.creditHours])).toEqual([
        [1, 5],
        [2, 10],
        [3, 6],
      ]);
    });

    it('keeps the terms in the order of the timeline, whatever order they are sent in', async () => {
      const res = await create([...validTerms].reverse());

      expect(res.status).toBe(201);
      expect(res.body.data.terms.map((t) => `${t.season} ${t.semester}`)).toEqual([
        'Summer 8',
        'Winter 9',
        'Spring 10',
      ]);
    });

    it('saves an unfinished plan: not every remaining course has to be assigned', async () => {
      const res = await create([term('Winter', 9, 'CSEN 801')]);

      expect(res.status).toBe(201);
      expect(res.body.data.terms).toEqual([
        { order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
      ]);
    });

    it('lets any advisor plan for any advising student, even one assigned to another advisor', async () => {
      const res = await create(validTerms, login(ROLES.ADVISOR, OTHER_ADVISOR_ID));

      expect(res.status).toBe(201);
      expect(GraduationPlan.create).toHaveBeenCalledWith(
        expect.objectContaining({ student: STUDENT_ID, advisor: OTHER_ADVISOR_ID }),
      );
    });
  });

  describe('who can create', () => {
    it('401 without a login', async () => {
      const res = await request(app)
        .post(BASE)
        .send({ studentId: STUDENT_NUMBER, terms: validTerms });
      expect(res.status).toBe(401);
    });

    it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
      '403 for a %s',
      async (role) => {
        const res = await create(validTerms, login(role));
        expect(res.status).toBe(403);
        expect(GraduationPlan.create).not.toHaveBeenCalled();
      },
    );

    it('404 for an unknown student', async () => {
      Student.findOne.mockReturnValue(chain(null));
      const res = await post(login(ROLES.ADVISOR), { studentId: '64-99999', terms: validTerms });
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Student not found');
    });

    it('403 for a user that is not an advising student', async () => {
      Student.findOne.mockReturnValue(
        chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
      );
      const res = await create(validTerms);
      expect(res.status).toBe(403);
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });
  });

  describe('the student', () => {
    it('400 for a student with no declared major', async () => {
      Student.findOne.mockReturnValue(chain({ ...student, major: undefined }));
      const res = await create(validTerms);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(
        'Remaining courses cannot be listed until the student has a declared major.',
      );
    });

    it('400 for a student with no remaining courses', async () => {
      AcademicRecord.find.mockReturnValue(
        chain(
          ['CSEN 301', 'CSEN 801', 'CSEN 802', 'CSEN 803', 'CSEN 804'].map((code) =>
            record(code, 'passed'),
          ),
        ),
      );
      const res = await create(validTerms);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('This student has no remaining courses');
    });

    it('a student in semester 10 is not at the end: the plan goes on to semesters 11 and 12', async () => {
      // There is no last semester: the next 3 terms of semester 10 in Winter are Winter 11, Spring 12 and Summer 12.
      Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 10 }));
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      const res = await create([term('Winter', 11, 'CSEN 801'), term('Spring', 12, 'CSEN 802')]);
      expect(res.status).toBe(201);
      expect(res.body.data.terms.map((t) => `${t.season} ${t.semester}`)).toEqual([
        'Winter 11',
        'Spring 12',
      ]);
    });

    it('a plan covers only the next 3 terms: a later term is refused', async () => {
      const res = await create([term('Winter', 11, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Winter 11 is not one of the remaining terms');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });
  });

  describe('the terms the advisor chose', () => {
    it('400 for a term that is not one of the remaining terms, and names it', async () => {
      const res = await create([term('Winter', 5, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Winter 5 is not one of the remaining terms');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it("offers this year's Summer only when the latest academic term is a Spring", async () => {
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      const res = await create([term('Summer', 8, 'CSEN 804')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Summer 8 is not one of the remaining terms');
    });

    it('400 when the same term is sent twice', async () => {
      const res = await create([term('Winter', 9, 'CSEN 801'), term('Winter', 9, 'CSEN 803')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Winter 9 appears more than once');
    });

    it('400 for a course that is not remaining', async () => {
      const res = await create([term('Winter', 9, 'CSEN 301')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 301');
    });

    it('400 for a course placed in two terms', async () => {
      const res = await create([term('Winter', 9, 'CSEN 801'), term('Spring', 10, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 801');
    });

    it('400 for a course not offered in its season', async () => {
      const res = await create([term('Summer', 8, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 801 is not offered in Summer');
    });

    it('400 when a course is in the same term as its prerequisite', async () => {
      const res = await create([term('Spring', 10, 'CSEN 801', 'CSEN 802')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 802 must come after its prerequisite CSEN 801');
    });

    it('accepts a prerequisite placed in an earlier term', async () => {
      const res = await create([term('Winter', 9, 'CSEN 801'), term('Spring', 10, 'CSEN 802')]);
      expect(res.status).toBe(201);
    });

    it('400 when a prerequisite is placed after the course', async () => {
      const res = await create([term('Summer', 8, 'CSEN 802'), term('Winter', 9, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 802 must come after its prerequisite CSEN 801');
    });

    it('400 when a course needs a prerequisite that is not placed in an earlier term', async () => {
      const res = await create([term('Spring', 10, 'CSEN 802')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(
        'CSEN 802 needs CSEN 801, which is not placed in an earlier term',
      );
    });

    it('lists every problem in one message', async () => {
      const res = await create([term('Summer', 8, 'CSEN 801'), term('Spring', 10, 'CSEN 802')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/^Cannot save the plan: /);
      expect(res.body.message).toContain('CSEN 801 is not offered in Summer');
    });
  });

  describe('the credit-hour limits', () => {
    beforeEach(() => {
      Course.find.mockReturnValue(
        chain([
          ...catalogue,
          catalogueCourse('CSEN 811', 8, ALL_SEASONS),
          catalogueCourse('CSEN 812', 12, ALL_SEASONS),
          catalogueCourse('CSEN 813', 4, ALL_SEASONS),
        ]),
      );
    });

    it('a Summer holds at most 12 credit hours', async () => {
      const res = await create([term('Summer', 8, 'CSEN 804', 'CSEN 811')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(
        'Summer 8 has 13 credit hours, which is above its limit of 12 credit hours',
      );
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('a Summer of exactly 12 credit hours is accepted', async () => {
      const res = await create([term('Summer', 8, 'CSEN 811', 'CSEN 813')]);
      expect(res.status).toBe(201);
      expect(res.body.data.terms[0].creditHours).toBe(12);
    });

    it('the Summer of the graduation year holds up to 12 credit hours', async () => {
      // A student in semester 9 in Winter: the next terms are Spring 10, Summer 10 and Winter 11.
      Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 9 }));
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      const ok = await create([term('Summer', 10, 'CSEN 812')]);
      expect(ok.status).toBe(201);

      const tooMany = await create([term('Summer', 10, 'CSEN 812', 'CSEN 804')]);
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.message).toContain(
        'Summer 10 has 17 credit hours, which is above its limit of 12 credit hours',
      );
    });

    it('a Winter or Spring term uses the allowance of its semester (24 hours in semester 9)', async () => {
      const res = await create([
        term('Winter', 9, 'CSEN 801', 'CSEN 803', 'CSEN 804', 'CSEN 811', 'CSEN 812'),
      ]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(
        'Winter 9 has 35 credit hours, which is above its limit of 24 credit hours',
      );
    });

    it('a student on probation gets the lower limit (18 hours in semester 9)', async () => {
      Student.findOne.mockReturnValue(chain({ ...student, gpa: 3.9 }));
      const res = await create([term('Winter', 9, 'CSEN 801', 'CSEN 803', 'CSEN 812')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(
        'Winter 9 has 22 credit hours, which is above its limit of 18 credit hours',
      );
    });
  });

  describe('approved extra hours (each term has its own)', () => {
    // Summer 8 (12 hours) holds 13 hours only with extra hours; Winter 9 (24) holds 27 only with extra hours.
    const summer = [term('Summer', 8, 'CSEN 804', 'CSEN 811')]; // 5 + 8 = 13
    const winter = [term('Winter', 9, 'CSEN 801', 'CSEN 803', 'CSEN 804', 'CSEN 812')]; // 6 + 4 + 5 + 12 = 27
    const withRequests = (requests) =>
      ExtraHoursRequest.find.mockImplementation(extraHoursStore(requests));

    beforeEach(() => {
      Course.find.mockReturnValue(
        chain([
          ...catalogue,
          catalogueCourse('CSEN 811', 8, ALL_SEASONS),
          catalogueCourse('CSEN 812', 12, ALL_SEASONS),
        ]),
      );
      Term.findOne.mockImplementation(termLookup());
    });

    it('add to the term they were requested for, and to no other term', async () => {
      withRequests([extraHoursRequest({ term: TERM_DOCS.winter9, hoursAboveAllowance: 3 })]);

      // Winter 9 is the 2nd term: 27 hours fit in 24 + 3.
      expect((await create(winter)).status).toBe(201);

      // Summer 8, the first term, has no extra hours: 13 hours are above its limit of 12.
      const first = await create(summer);
      expect(first.status).toBe(400);
      expect(first.body.message).toContain(
        'Summer 8 has 13 credit hours, which is above its limit of 12 credit hours',
      );
    });

    it('without a request every term keeps its own limit', async () => {
      withRequests([]);
      const res = await create(winter);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('above its limit of 24 credit hours');
    });

    it('one request: its hours above the allowance are added', async () => {
      withRequests([extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 2 })]);
      expect((await create(summer)).status).toBe(201); // 13 hours fit in 12 + 2
    });

    it('two requests for the same term: the largest wins', async () => {
      withRequests([
        extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 2 }),
        extraHoursRequest({
          term: TERM_DOCS.summer8,
          hoursAboveAllowance: 5,
          settlementStatus: 'deferred_to_next_installment',
        }),
      ]);
      expect((await create(summer)).status).toBe(201); // 13 hours fit in 12 + 5

      const tooMany = await create([term('Summer', 8, 'CSEN 811', 'CSEN 812')]); // 20 hours
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.message).toContain(
        'Summer 8 has 20 credit hours, which is above its limit of 17 credit hours',
      );
    });

    it.each([
      ['pending', null],
      ['approved', 'awaiting_payment_choice'],
      ['approved', 'cancelled'],
      ['rejected', null],
    ])('a %s request with settlement %s adds nothing', async (status, settlementStatus) => {
      withRequests([
        extraHoursRequest({
          term: TERM_DOCS.summer8,
          hoursAboveAllowance: 9,
          status,
          settlementStatus,
        }),
      ]);
      const res = await create(summer);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('above its limit of 12 credit hours');
    });

    it('a plan term with no Term document has 0 extra hours', async () => {
      Term.findOne.mockImplementation(termLookup({ docs: [] }));
      withRequests([extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 5 })]);
      const res = await create(summer);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('above its limit of 12 credit hours');
    });

    it('asks for each plan term only the approved requests that are paid or deferred', async () => {
      withRequests([]);
      await create(validTerms);

      expect(ExtraHoursRequest.find).toHaveBeenCalledTimes(3);
      const [filter] = ExtraHoursRequest.find.mock.calls[0];
      expect(filter).toMatchObject({
        student: STUDENT_ID,
        term: TERM_DOCS.summer8._id,
        status: 'approved',
        'settlement.status': { $in: ['paid', 'deferred_to_next_installment'] },
      });
      expect(filter).not.toHaveProperty('eligibility.graduatingWithinYear');
    });
  });

  describe('the exit exam', () => {
    const approvedExam = { _id: EXIT_EXAM_ID, courseCode: 'CSEN 803', status: 'approved' };

    it('is not linked when the failed course is placed in a term', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
      const res = await create(validTerms);
      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBeNull();
    });

    it('is not linked when the advisor did not mark the course as covered', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
      const res = await create([term('Winter', 9, 'CSEN 801')]);
      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBeNull();
    });

    const createCovered = (coveredByExitExam, terms = [term('Winter', 9, 'CSEN 801')]) =>
      post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms, coveredByExitExam });

    it('is saved with the plan when the advisor marked the course as covered', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
      const res = await createCovered(true);

      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBe(String(EXIT_EXAM_ID));
      expect(GraduationPlan.create).toHaveBeenCalledWith(
        expect.objectContaining({ exitExamRequest: EXIT_EXAM_ID }),
      );
    });

    it('is not linked when the covered course is also placed in a term, even if marked', async () => {
      // The failed CSEN 803 is in Winter 9: a course in a term needs no exit exam.
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
      const res = await createCovered(true, [term('Winter', 9, 'CSEN 801', 'CSEN 803')]);

      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBeNull();
      expect(GraduationPlan.create).toHaveBeenCalledWith(
        expect.objectContaining({ exitExamRequest: null }),
      );
    });

    it('is not linked when the exam is for a course that is not a failed remaining course, even if marked', async () => {
      // CSEN 804 is remaining but was never taken, so an exit exam cannot replace it.
      ExitExamRequest.findOne.mockReturnValue(chain({ ...approvedExam, courseCode: 'CSEN 804' }));
      const res = await createCovered(true);

      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBeNull();
    });

    it('is saved on an empty plan too', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
      const res = await createCovered(true, []);

      expect(res.status).toBe(201);
      expect(res.body.data.terms).toEqual([]);
      expect(res.body.data.exitExamRequest).toBe(String(EXIT_EXAM_ID));
    });

    it('is not linked when coveredByExitExam is false', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
      const res = await createCovered(false);

      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBeNull();
    });

    it('is not linked when the student has no approved exit exam, even if marked', async () => {
      const res = await createCovered(true);

      expect(res.status).toBe(201);
      expect(res.body.data.exitExamRequest).toBeNull();
    });
  });

  describe('one draft per advisor and student', () => {
    it('409 for a second draft of the same advisor and student', async () => {
      GraduationPlan.findOne.mockReturnValue(chain({ _id: PLAN_ID }));
      const res = await create(validTerms);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You already have a draft graduation plan for this student');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it("looks only at this advisor's own draft for this student", async () => {
      await create(validTerms);
      expect(GraduationPlan.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        advisor: ADVISOR_ID,
        status: 'draft',
      });
    });

    // The first lookup is the advisor's own draft; the second (with $or) is an accepted plan of anyone, or this
    // advisor's own submitted plan.
    const blockedBy = (plan) =>
      GraduationPlan.findOne.mockImplementation((filter) => chain(filter.$or ? plan : null));

    it('409 when this advisor already submitted a plan for the student', async () => {
      blockedBy({ _id: PLAN_ID, status: 'submitted' });
      const res = await create(validTerms);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You already submitted a graduation plan for this student');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('409 when any advisor already has an accepted plan for the student', async () => {
      blockedBy({ _id: PLAN_ID, status: 'accepted' });
      const res = await create(validTerms);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A graduation plan for this student was already accepted');
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('does not let a draft or a submitted plan of another advisor block: only accepted, or own submitted, do', async () => {
      await create(validTerms);
      expect(GraduationPlan.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        $or: [{ status: 'accepted' }, { advisor: ADVISOR_ID, status: 'submitted' }],
      });
      expect(GraduationPlan.create).toHaveBeenCalledTimes(1);
    });

    it('409 when two requests at the same moment reach the unique draft index', async () => {
      GraduationPlan.create.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );
      const res = await create(validTerms);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You already have a draft graduation plan for this student');
    });
  });

  describe('the body is validated', () => {
    const auth = () => login(ROLES.ADVISOR);

    it('400 without a student', async () => {
      const res = await post(auth(), { terms: validTerms });
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toBe('studentId');
    });

    it('400 without terms', async () => {
      const missing = await post(auth(), { studentId: STUDENT_NUMBER });
      expect(missing.status).toBe(400);
      expect(missing.body.details[0].path).toBe('terms');
      expect(missing.body.details[0].message).toBe('Send the terms of the plan');
    });

    it('accepts an empty list of terms: an empty plan can be saved as a draft', async () => {
      const res = await post(auth(), { studentId: STUDENT_NUMBER, terms: [] });
      expect(res.status).toBe(201);
    });

    it('400 when coveredByExitExam is not true or false', async () => {
      const res = await post(auth(), {
        studentId: STUDENT_NUMBER,
        terms: validTerms,
        coveredByExitExam: 'maybe',
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({
        path: 'coveredByExitExam',
        message: 'Covered by exit exam must be true or false',
      });
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });

    it('400 for more terms than a plan can have', async () => {
      const terms = Array.from({ length: 4 }, () => term('Winter', 9, 'CSEN 801'));
      const res = await post(auth(), { studentId: STUDENT_NUMBER, terms });
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toBe('A plan has at most 3 terms');
    });

    it('400 for a season that is not Winter, Spring or Summer', async () => {
      const res = await create(
        [{ season: 'Autumn', semester: 9, courseCodes: ['CSEN 801'] }],
        auth(),
      );
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toBe('Season must be one of Winter, Spring, Summer');
    });

    it('400 for a term without a semester or with a semester below 1, and no upper limit', async () => {
      const missing = await create([{ season: 'Winter', courseCodes: ['CSEN 801'] }], auth());
      expect(missing.status).toBe(400);
      expect(missing.body.details[0].message).toBe('Choose the semester of every term');

      const below = await create([term('Winter', 0, 'CSEN 801')], auth());
      expect(below.status).toBe(400);
      expect(below.body.details[0].message).toBe('Semester must be a whole number of at least 1');

      // Semester 13 passes the request validation (the service refuses it because it is not ahead of this student).
      const past = await create([term('Winter', 13, 'CSEN 801')], auth());
      expect(past.body.details).toBeUndefined();
    });

    it('400 for a term without courses or with a malformed course code', async () => {
      const empty = await create([term('Winter', 9)], auth());
      expect(empty.status).toBe(400);
      expect(empty.body.details[0].message).toBe('Put at least one course in every term you send');

      const malformed = await create([term('Winter', 9, 'not a code')], auth());
      expect(malformed.status).toBe(400);
      expect(malformed.body.details[0].message).toBe('Course codes look like CSEN 601');
    });

    it('does not save anything when the body is invalid', async () => {
      await post(auth(), {
        studentId: STUDENT_NUMBER,
        terms: [{ season: 'Autumn', semester: 9, courseCodes: ['CSEN 801'] }],
      });
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    });
  });
});
