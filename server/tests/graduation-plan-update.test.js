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
  TERM_DOCS,
  WINTER_TERM,
  catalogue,
  catalogueCourse,
  chain,
  draftPlan,
  extraHoursRequest,
  extraHoursStore,
  id,
  record,
  records,
  student,
  term,
  termLookup,
  validTerms,
} from './helpers/graduationPlan.fixtures.js';

// REQ-104: an advisor updates a draft plan they created. Like the other route tests, the models are mocked, so no
// database is needed; the route, validation, controller, service and rules are the real ones. The terms ahead of the
// student (Summer 8, Winter 9, Spring 10) are described in helpers/graduationPlan.fixtures.js.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findById: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));

const BASE = '/api/graduation-plan-updates';

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const patch = (auth, planId, body) =>
  request(app).patch(`${BASE}/${planId}`).set('Authorization', auth).send(body);
const update = (terms, auth = login(ROLES.ADVISOR)) => patch(auth, PLAN_ID, { terms });

// Terms that differ from the saved plan (validTerms): 801 and 804 in Winter 9, 802 and 803 in Spring 10.
const changedTerms = [
  term('Winter', 9, 'CSEN 801', 'CSEN 804'),
  term('Spring', 10, 'CSEN 802', 'CSEN 803'),
];

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  GraduationPlan.findById.mockReturnValue(chain(draftPlan));
  // The update answers with the plan as it is after the change.
  GraduationPlan.findOneAndUpdate.mockImplementation(async (filter, change) => ({
    ...draftPlan,
    terms: change.$set.terms,
    exitExamRequest: change.$set.exitExamRequest,
    history: [change.$push.history],
  }));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
});

describe('PATCH /api/graduation-plan-updates/:id (REQ-104)', () => {
  describe('updating the draft', () => {
    it('replaces the terms, adds the history entry "Plan updated" and says it changed', async () => {
      const res = await update(changedTerms);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.meta).toEqual({ changed: true });
      expect(res.body.data.terms).toEqual([
        {
          order: 1,
          season: 'Winter',
          semester: 9,
          courseCodes: ['CSEN 801', 'CSEN 804'],
          creditHours: 11,
        },
        {
          order: 2,
          season: 'Spring',
          semester: 10,
          courseCodes: ['CSEN 802', 'CSEN 803'],
          creditHours: 10,
        },
      ]);
      // Only a draft of this advisor can change, and the history grows by one entry.
      const [filter, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ _id: PLAN_ID, advisor: ADVISOR_ID, status: 'draft' });
      expect(change.$push.history).toMatchObject({
        status: 'draft',
        by: ADVISOR_ID,
        note: 'Plan updated',
      });
      expect(res.body.data.history[0].note).toBe('Plan updated');
    });

    it('saves an unfinished plan: not every remaining course has to be assigned', async () => {
      const res = await update([term('Winter', 9, 'CSEN 801')]);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(true);
      expect(res.body.data.terms).toEqual([
        { order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
      ]);
    });

    it('accepts an empty list of terms and clears the plan', async () => {
      const res = await update([]);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(true);
      expect(res.body.data.terms).toEqual([]);
    });

    it('lets the advisor who created the draft update it even when the student is assigned to another advisor', async () => {
      GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, advisor: OTHER_ADVISOR_ID }));
      const res = await update(changedTerms, login(ROLES.ADVISOR, OTHER_ADVISOR_ID));

      expect(res.status).toBe(200);
      expect(GraduationPlan.findOneAndUpdate.mock.calls[0][0]).toMatchObject({
        advisor: OTHER_ADVISOR_ID,
      });
    });
  });

  describe('only when there is something new', () => {
    it('saves nothing when the same courses are in the same terms', async () => {
      const res = await update(validTerms);

      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({ changed: false });
      expect(res.body.data.terms).toHaveLength(3);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('saves nothing when only the order of the terms or of the courses differs', async () => {
      const res = await update([
        term('Spring', 10, 'CSEN 802'),
        term('Winter', 9, 'CSEN 803', 'CSEN 801'),
        term('Summer', 8, 'CSEN 804'),
      ]);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(false);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('saves when one course moves to another term', async () => {
      const res = await update([
        term('Summer', 8, 'CSEN 804'),
        term('Winter', 9, 'CSEN 801'),
        term('Spring', 10, 'CSEN 802', 'CSEN 803'),
      ]);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(true);
      expect(GraduationPlan.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });

    it('still checks the rules when nothing is new', async () => {
      GraduationPlan.findById.mockReturnValue(
        chain({ ...draftPlan, terms: [{ ...draftPlan.terms[0], season: 'Winter', semester: 5 }] }),
      );
      const res = await update([term('Winter', 5, 'CSEN 804')]);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Winter 5 is not one of the remaining terms');
    });
  });

  describe('the exit exam marker', () => {
    const approvedExam = { _id: EXIT_EXAM_ID, courseCode: 'CSEN 803', status: 'approved' };
    // Every remaining course in a term except the failed CSEN 803, which the exit exam covers.
    const termsWithoutExam = [
      term('Summer', 8, 'CSEN 804'),
      term('Winter', 9, 'CSEN 801'),
      term('Spring', 10, 'CSEN 802'),
    ];
    const savedWithoutExam = [
      { order: 1, season: 'Summer', semester: 8, courseCodes: ['CSEN 804'], creditHours: 5 },
      { order: 2, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
      { order: 3, season: 'Spring', semester: 10, courseCodes: ['CSEN 802'], creditHours: 6 },
    ];
    const updateCovered = (coveredByExitExam, terms = termsWithoutExam) =>
      patch(login(ROLES.ADVISOR), PLAN_ID, { terms, coveredByExitExam });

    beforeEach(() => {
      ExitExamRequest.findOne.mockReturnValue(chain(approvedExam));
    });

    it('marking the course as covered saves the link, and that counts as a change', async () => {
      GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, terms: savedWithoutExam }));
      const res = await updateCovered(true);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(true);
      const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(change.$set.exitExamRequest).toEqual(EXIT_EXAM_ID);
      expect(res.body.data.exitExamRequest).toBe(String(EXIT_EXAM_ID));
    });

    it('is not linked when the covered course is also placed in a term, even if marked', async () => {
      // validTerms puts the failed CSEN 803 in Winter 9: a course in a term needs no exit exam.
      GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, terms: savedWithoutExam }));
      const res = await updateCovered(true, validTerms);

      expect(res.status).toBe(200);
      const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(change.$set.exitExamRequest).toBeNull();
    });

    it('is not linked when the exam is for a course that is not a failed remaining course, even if marked', async () => {
      // CSEN 801 is remaining but was never taken, so an exit exam cannot replace it.
      ExitExamRequest.findOne.mockReturnValue(chain({ ...approvedExam, courseCode: 'CSEN 801' }));
      const res = await updateCovered(true, [term('Summer', 8, 'CSEN 804')]);

      expect(res.status).toBe(200);
      const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(change.$set.exitExamRequest).toBeNull();
    });

    it('saves nothing when the same courses are in the same terms and it is still marked', async () => {
      GraduationPlan.findById.mockReturnValue(
        chain({ ...draftPlan, terms: savedWithoutExam, exitExamRequest: EXIT_EXAM_ID }),
      );
      const res = await updateCovered(true);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(false);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('un-marking the course removes the link, and that counts as a change', async () => {
      GraduationPlan.findById.mockReturnValue(
        chain({ ...draftPlan, exitExamRequest: EXIT_EXAM_ID }),
      );
      const res = await updateCovered(false);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(true);
      const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(change.$set.exitExamRequest).toBeNull();
    });

    it('is not linked when the student has no approved exit exam, even if marked', async () => {
      ExitExamRequest.findOne.mockReturnValue(chain(null));
      const res = await updateCovered(true, [term('Winter', 9, 'CSEN 801')]);

      expect(res.status).toBe(200);
      const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(change.$set.exitExamRequest).toBeNull();
    });

    it('400 when coveredByExitExam is not true or false', async () => {
      const res = await patch(login(ROLES.ADVISOR), PLAN_ID, {
        terms: validTerms,
        coveredByExitExam: 'maybe',
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({
        path: 'coveredByExitExam',
        message: 'Covered by exit exam must be true or false',
      });
    });
  });

  describe('who can update', () => {
    it('401 without a login', async () => {
      const res = await request(app).patch(`${BASE}/${PLAN_ID}`).send({ terms: validTerms });
      expect(res.status).toBe(401);
    });

    it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
      '403 for a %s',
      async (role) => {
        const res = await update(changedTerms, login(role));
        expect(res.status).toBe(403);
        expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
      },
    );

    it('404 when another advisor tries to update it (a draft is private), and nothing is changed', async () => {
      const res = await update(changedTerms, login(ROLES.ADVISOR, OTHER_ADVISOR_ID));

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Graduation plan not found');
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('404 for a plan that does not exist', async () => {
      GraduationPlan.findById.mockReturnValue(chain(null));
      const res = await patch(login(ROLES.ADVISOR), id(0x999), { terms: changedTerms });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Graduation plan not found');
    });

    it('400 for an id that is not an id', async () => {
      const res = await patch(login(ROLES.ADVISOR), 'not-an-id', { terms: changedTerms });

      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({
        path: 'id',
        message: 'Graduation plan is not a valid id',
      });
      expect(GraduationPlan.findById).not.toHaveBeenCalled();
    });

    it("404 when the plan's student does not exist any more", async () => {
      Student.findOne.mockReturnValue(chain(null));
      const res = await update(changedTerms);
      expect(res.status).toBe(404);
    });
  });

  describe('a plan that is not a draft', () => {
    it('409 when the plan was submitted, and nothing is changed', async () => {
      GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, status: 'submitted' }));
      const res = await update(changedTerms);

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A submitted plan can no longer be updated');
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('409 when the plan was submitted a moment after it was read', async () => {
      GraduationPlan.findOneAndUpdate.mockResolvedValue(null);
      const res = await update(changedTerms);

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A submitted plan can no longer be updated');
    });
  });

  describe('the rules still hold', () => {
    beforeEach(() => {
      Course.find.mockReturnValue(
        chain([
          ...catalogue,
          catalogueCourse('CSEN 811', 8, ALL_SEASONS),
          catalogueCourse('CSEN 812', 12, ALL_SEASONS),
        ]),
      );
    });

    it('400 for a term that is not one of the remaining terms', async () => {
      const res = await update([term('Winter', 5, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Winter 5 is not one of the remaining terms');
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("offers this year's Summer only when the latest academic term is a Spring", async () => {
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      const res = await update([term('Summer', 8, 'CSEN 804')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Summer 8 is not one of the remaining terms');
    });

    it('400 for a course not offered in its season', async () => {
      const res = await update([term('Summer', 8, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 801 is not offered in Summer');
    });

    it('400 for a prerequisite problem', async () => {
      const res = await update([term('Spring', 10, 'CSEN 801', 'CSEN 802')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('CSEN 802 must come after its prerequisite CSEN 801');
    });

    it('400 for a Summer above 12 credit hours', async () => {
      const res = await update([term('Summer', 8, 'CSEN 804', 'CSEN 811')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(
        'Summer 8 has 13 credit hours, which is above its limit of 12 credit hours',
      );
    });

    it('lets the Summer of the graduation year hold 12 credit hours', async () => {
      // A student in semester 9 in Winter: the next terms are Spring 10, Summer 10 and Winter 11.
      Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 9 }));
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      const res = await update([term('Summer', 10, 'CSEN 812')]);
      expect(res.status).toBe(200);
    });

    it('a student on probation gets the lower limit (18 hours in semester 9)', async () => {
      Student.findOne.mockReturnValue(chain({ ...student, gpa: 3.9 }));
      const res = await update([term('Winter', 9, 'CSEN 801', 'CSEN 803', 'CSEN 812')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(
        'Winter 9 has 22 credit hours, which is above its limit of 18 credit hours',
      );
    });

    it('approved extra hours add to the term they were requested for, and to no other term', async () => {
      Term.findOne.mockImplementation(termLookup());
      ExtraHoursRequest.find.mockImplementation(
        extraHoursStore([
          // Paid for Summer 8 (2 hours) and deferred for Summer 8 (5 hours): the largest, 5, counts.
          extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 2 }),
          extraHoursRequest({
            term: TERM_DOCS.summer8,
            hoursAboveAllowance: 5,
            settlementStatus: 'deferred_to_next_installment',
          }),
          // Not counted: still waiting for the payment choice.
          extraHoursRequest({
            term: TERM_DOCS.winter9,
            hoursAboveAllowance: 9,
            settlementStatus: 'awaiting_payment_choice',
          }),
        ]),
      );

      // Summer 8: 13 hours fit in 12 + 5.
      const first = await update([term('Summer', 8, 'CSEN 804', 'CSEN 811')]);
      expect(first.status).toBe(200);

      // Winter 9 has no counted extra hours: 27 hours are above its limit of 24.
      const later = await update([
        term('Winter', 9, 'CSEN 801', 'CSEN 803', 'CSEN 804', 'CSEN 812'),
      ]);
      expect(later.status).toBe(400);
      expect(later.body.message).toContain(
        'Winter 9 has 27 credit hours, which is above its limit of 24 credit hours',
      );
    });

    it('400 for a student with no declared major, with the reason', async () => {
      Student.findOne.mockReturnValue(chain({ ...student, major: undefined }));
      const res = await update(changedTerms);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe(
        'Remaining courses cannot be listed until the student has a declared major.',
      );
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('lets a student with no remaining course save an empty plan', async () => {
      // Semester 10 in Winter; every course is passed, so nothing needs a term.
      Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 10 }));
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      Course.find.mockReturnValue(chain(catalogue)); // only the five courses that are passed below
      AcademicRecord.find.mockReturnValue(
        chain(
          ['CSEN 301', 'CSEN 801', 'CSEN 802', 'CSEN 803', 'CSEN 804'].map((code) =>
            record(code, 'passed'),
          ),
        ),
      );
      const res = await update([]);

      expect(res.status).toBe(200);
      expect(res.body.meta.changed).toBe(true);
      expect(res.body.data.terms).toEqual([]);
    });

    it('a student in semester 10 can put courses in semesters 11 and 12: there is no last semester', async () => {
      Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 10 }));
      Term.findOne.mockReturnValue(chain(WINTER_TERM));
      const res = await update([term('Winter', 11, 'CSEN 801'), term('Spring', 12, 'CSEN 802')]);
      expect(res.status).toBe(200);
      expect(res.body.data.terms.map((t) => `${t.season} ${t.semester}`)).toEqual([
        'Winter 11',
        'Spring 12',
      ]);
    });

    it('a plan covers only the next 3 terms: a later term is refused', async () => {
      const res = await update([term('Winter', 11, 'CSEN 801')]);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Winter 11 is not one of the remaining terms');
    });
  });

  describe('the body is validated', () => {
    const auth = () => login(ROLES.ADVISOR);

    it('400 when no terms are sent at all', async () => {
      const res = await patch(auth(), PLAN_ID, {});
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toBe('Send the terms of the plan');
    });

    it('400 for more terms than a plan can have', async () => {
      const terms = Array.from({ length: 4 }, () => term('Winter', 9, 'CSEN 801'));
      const res = await patch(auth(), PLAN_ID, { terms });
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toBe('A plan has at most 3 terms');
    });

    it('400 for a season that is not Winter, Spring or Summer', async () => {
      const res = await patch(auth(), PLAN_ID, {
        terms: [{ season: 'Autumn', semester: 9, courseCodes: ['CSEN 801'] }],
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toBe('Season must be one of Winter, Spring, Summer');
    });

    it('400 for a term without a semester', async () => {
      const res = await patch(auth(), PLAN_ID, {
        terms: [{ season: 'Winter', courseCodes: ['CSEN 801'] }],
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toBe('Choose the semester of every term');
    });

    it('400 for a term without courses or with a malformed course code', async () => {
      const empty = await patch(auth(), PLAN_ID, { terms: [term('Winter', 9)] });
      expect(empty.status).toBe(400);
      expect(empty.body.details[0].message).toBe('Put at least one course in every term you send');

      const malformed = await patch(auth(), PLAN_ID, { terms: [term('Winter', 9, 'not a code')] });
      expect(malformed.status).toBe(400);
      expect(malformed.body.details[0].message).toBe('Course codes look like CSEN 601');
    });

    it('changes nothing when the body is invalid', async () => {
      await patch(auth(), PLAN_ID, { terms: [{ season: 'Autumn' }] });
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });
});
