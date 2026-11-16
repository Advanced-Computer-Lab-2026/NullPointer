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
import { notifyStudent } from '../src/services/notification.service.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  OTHER_ADVISOR_ID,
  SPRING_TERM,
  STUDENT_ID,
  STUDENT_NUMBER,
  catalogue,
  chain,
  id,
  record,
  records,
  savedTerms,
  student,
  term,
} from './helpers/graduationPlan.fixtures.js';

// REQ-113: the Coordinator accepts or rejects a SUBMITTED graduation plan with a response note. The models are mocked
// (no database); the routes, validation, controllers and services are the real ones. An in-memory store stands in for
// the GraduationPlan collection, so a decision is seen by the next request (the plan page read, the update and the
// submit), like in MongoDB.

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
vi.mock('../src/models/ExitExamRequest.js', () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    countDocuments: vi.fn(),
  },
}));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));

// REQ-117: the decision is told to the student; the lookup and message are tested in notify-event.test.js.
// notifyEvent: REQ-120, the Coordinators hear about a (re)submitted plan
vi.mock('../src/services/notification.service.js', () => ({ notifyStudent: vi.fn(), notifyEvent: vi.fn() }));

const BASE = '/api/graduation-plan-decisions';
const COORDINATOR_ID = id(0x911);
const OTHER_STUDENT_ID = id(0x502);

const login = (role, userId = COORDINATOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const asCoordinator = () => login(ROLES.COORDINATOR);
const asAdvisor = (userId = ADVISOR_ID) => login(ROLES.ADVISOR, userId);
const patch = (planId, body, auth = asCoordinator()) =>
  request(app).patch(`${BASE}/${planId}`).set('Authorization', auth).send(body);
const decide = (planId, decision, responseNote = 'Reviewed.') =>
  patch(planId, { decision, responseNote });

// The store: plans by _id; the helpers below answer like MongoDB does.
let plans;
let counter;

const makePlan = ({
  status = 'submitted',
  advisor = ADVISOR_ID,
  student: studentRef = STUDENT_ID,
  terms = savedTerms,
  exitExamRequest = null,
} = {}) => {
  counter += 1;
  const at = new Date(Date.UTC(2026, 10, 1, 10, 0, 0));
  const plan = {
    _id: id(0xc00 + counter),
    student: studentRef,
    advisor,
    status,
    terms,
    exitExamRequest,
    submittedAt: status === 'draft' ? null : at,
    decidedBy: status === 'accepted' ? COORDINATOR_ID : null,
    decidedAt: status === 'accepted' ? at : null,
    responseNote: '',
    history: [
      { status: 'draft', by: advisor, at, note: 'Plan created' },
      ...(status === 'draft'
        ? []
        : [{ status: 'submitted', by: advisor, at, note: 'Plan submitted' }]),
    ],
  };
  plans.push(plan);
  return plan;
};

// Like MongoDB: every key of the filter must match; $or needs one of its filters to match.
const matches = (doc, filter) =>
  Object.entries(filter).every(([key, wanted]) =>
    key === '$or' ? wanted.some((one) => matches(doc, one)) : String(doc[key]) === String(wanted),
  );

const getPlan = (auth = asAdvisor()) =>
  request(app).get(`/api/graduation-plans/draft/${STUDENT_NUMBER}`).set('Authorization', auth);

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  plans = [];
  counter = 0;

  // The student and everything the plan rules read.
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  // The exit exam a plan links to: approved, for the failed CSEN 803 of the fixtures (the accept check reads it).
  ExitExamRequest.findById.mockReturnValue(
    chain({ _id: EXIT_EXAM_ID, status: 'approved', courseCode: 'CSEN 803' }),
  );
  ExtraHoursRequest.find.mockReturnValue(chain([]));

  GraduationPlan.findById.mockImplementation((planId) =>
    chain(plans.find((plan) => String(plan._id) === String(planId)) ?? null),
  );
  GraduationPlan.findOne.mockImplementation((filter) =>
    chain(plans.find((plan) => matches(plan, filter)) ?? null),
  );
  GraduationPlan.findOneAndUpdate.mockImplementation(async (filter, change) => {
    const plan = plans.find((item) => matches(item, filter));
    if (!plan) return null;
    Object.assign(plan, change.$set);
    if (change.$push?.history) plan.history = [...plan.history, change.$push.history];
    return plan;
  });
});

describe('PATCH /api/graduation-plan-decisions/:id (REQ-113)', () => {
  describe('accepting a submitted plan', () => {
    it('sets status accepted, decidedBy, decidedAt and responseNote, and adds a history entry', async () => {
      const submitted = makePlan();
      const res = await decide(submitted._id, 'accepted', 'The plan is complete.');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        _id: String(submitted._id),
        status: 'accepted',
        advisor: String(ADVISOR_ID),
        decidedBy: String(COORDINATOR_ID),
        responseNote: 'The plan is complete.',
      });
      expect(new Date(res.body.data.decidedAt).getTime()).toBeGreaterThan(0);
      // The two earlier entries are kept and one is appended, with the note.
      expect(res.body.data.history).toHaveLength(3);
      expect(res.body.data.history[2]).toMatchObject({
        status: 'accepted',
        by: String(COORDINATOR_ID),
        note: 'The plan is complete.',
      });
      expect(submitted.status).toBe('accepted');
      expect(notifyStudent).toHaveBeenCalledWith('graduationPlan.decided', submitted.student, {
        actor: COORDINATOR_ID,
        requestId: submitted._id,
        decision: 'accepted',
        note: 'The plan is complete.',
      });
    });

    it('is one update that only matches a submitted plan, so a plan decided a moment ago is not changed', async () => {
      const submitted = makePlan();
      await decide(submitted._id, 'accepted');
      const [filter] = GraduationPlan.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ _id: submitted._id, status: 'submitted' });
    });

    it('changes nothing else: the terms and the exit exam link stay', async () => {
      const submitted = makePlan({ exitExamRequest: EXIT_EXAM_ID });
      const res = await decide(submitted._id, 'accepted');
      expect(res.body.data.terms).toEqual(JSON.parse(JSON.stringify(savedTerms)));
      expect(res.body.data.exitExamRequest).toBe(String(EXIT_EXAM_ID));
    });

    it("does not touch another advisor's submitted plan for the student", async () => {
      const first = makePlan();
      const other = makePlan({ advisor: OTHER_ADVISOR_ID });
      await decide(first._id, 'accepted');
      expect(other.status).toBe('submitted');
      expect(other.history).toHaveLength(2);
    });

    it('reads only the linked exit exam (to check the plan again) and never changes an exit exam request', async () => {
      const submitted = makePlan({ exitExamRequest: EXIT_EXAM_ID });
      await decide(submitted._id, 'accepted');
      await decide(makePlan({ advisor: OTHER_ADVISOR_ID })._id, 'rejected');

      expect(ExitExamRequest.findById).toHaveBeenCalledTimes(1);
      expect(ExitExamRequest.findById).toHaveBeenCalledWith(EXIT_EXAM_ID);
      for (const method of ['create', 'findOneAndUpdate']) {
        expect(ExitExamRequest[method]).not.toHaveBeenCalled();
      }
    });

    it('lets any coordinator decide any submitted plan: there is no ownership check', async () => {
      const submitted = makePlan({ advisor: OTHER_ADVISOR_ID });
      const res = await patch(
        submitted._id,
        { decision: 'accepted', responseNote: 'Ok.' },
        login(ROLES.COORDINATOR, id(0x912)),
      );
      expect(res.status).toBe(200);
      expect(res.body.data.decidedBy).toBe(String(id(0x912)));
    });

    it('trims the response note', async () => {
      const submitted = makePlan();
      const res = await decide(submitted._id, 'accepted', '   Done.   ');
      expect(res.body.data.responseNote).toBe('Done.');
    });
  });

  describe('rejecting a submitted plan', () => {
    it('sends it back to draft for the same advisor, saves the note and adds a history entry', async () => {
      const submitted = makePlan();
      const res = await decide(submitted._id, 'rejected', 'Place CSEN 803 in an earlier term.');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        _id: String(submitted._id),
        status: 'draft',
        advisor: String(ADVISOR_ID),
        decidedBy: String(COORDINATOR_ID),
        responseNote: 'Place CSEN 803 in an earlier term.',
      });
      expect(new Date(res.body.data.decidedAt).getTime()).toBeGreaterThan(0);
      expect(res.body.data.history).toHaveLength(3);
      // The history has no "rejected" status: the entry carries the status the plan goes back to, and the Coordinator.
      expect(res.body.data.history[2]).toMatchObject({
        status: 'draft',
        by: String(COORDINATOR_ID),
        note: 'Place CSEN 803 in an earlier term.',
      });
      // The earlier entries are never rewritten.
      expect(res.body.data.history[0]).toMatchObject({ status: 'draft', note: 'Plan created' });
      expect(res.body.data.history[1]).toMatchObject({
        status: 'submitted',
        note: 'Plan submitted',
      });
    });

    it('keeps the terms and the exit exam link as they are', async () => {
      const submitted = makePlan({ exitExamRequest: EXIT_EXAM_ID });
      const res = await decide(submitted._id, 'rejected');
      expect(res.body.data.terms).toEqual(JSON.parse(JSON.stringify(savedTerms)));
      expect(res.body.data.exitExamRequest).toBe(String(EXIT_EXAM_ID));
    });

    it("makes the plan the advisor's private draft again: only its advisor reads it, as a draft", async () => {
      const submitted = makePlan();
      await decide(submitted._id, 'rejected', 'Fix it.');

      const mine = await getPlan(asAdvisor(ADVISOR_ID));
      expect(mine.status).toBe(200);
      expect(mine.body.data.plan).toMatchObject({ status: 'draft', advisor: String(ADVISOR_ID) });
      expect(mine.body.data.plan.acceptedElsewhere).toBeUndefined();
      expect(mine.body.data.plan.hidden).toBeUndefined();
      expect(mine.body.data.plan.history.at(-1)).toMatchObject({
        status: 'draft',
        note: 'Fix it.',
      });

      const other = await getPlan(asAdvisor(OTHER_ADVISOR_ID));
      expect(other.body.data).toEqual({ plan: null });
    });

    it('lets the advisor correct the draft and submit it again, and the Coordinator then accept it', async () => {
      const submitted = makePlan();
      await decide(submitted._id, 'rejected', 'Change the terms.');

      // The draft can be updated (REQ-104)...
      const updated = await request(app)
        .patch(`/api/graduation-plan-updates/${submitted._id}`)
        .set('Authorization', asAdvisor())
        .send({
          terms: [
            term('Winter', 9, 'CSEN 801', 'CSEN 804'),
            term('Spring', 10, 'CSEN 802', 'CSEN 803'),
          ],
        });
      expect(updated.status).toBe(200);
      expect(updated.body.data.status).toBe('draft');

      // ...and submitted again (REQ-107): the draft becomes the submitted plan.
      const again = await request(app)
        .post('/api/graduation-plan-submits')
        .set('Authorization', asAdvisor())
        .send({
          studentId: STUDENT_NUMBER,
          terms: [
            term('Winter', 9, 'CSEN 801', 'CSEN 804'),
            term('Spring', 10, 'CSEN 802', 'CSEN 803'),
          ],
        });
      expect(again.status).toBe(200);
      expect(again.body.data.status).toBe('submitted');
      expect(String(again.body.data._id)).toBe(String(submitted._id));
      // The rejection is no longer the plan's decision: the new submission waits for a new one (it stays in history).
      expect(again.body.data).toMatchObject({ decidedBy: null, decidedAt: null, responseNote: '' });
      expect(again.body.data.history.some((entry) => entry.note === 'Change the terms.')).toBe(true);

      const accepted = await decide(submitted._id, 'accepted', 'Now it is fine.');
      expect(accepted.status).toBe(200);
      expect(accepted.body.data.status).toBe('accepted');
    });

    it('409 when the unique draft index refuses the rejection (the advisor has another draft)', async () => {
      const submitted = makePlan();
      GraduationPlan.findOneAndUpdate.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );
      const res = await decide(submitted._id, 'rejected');
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        'The advisor already has another draft graduation plan for this student',
      );
      expect(submitted.status).toBe('submitted');
    });
  });

  // Acceptance is final, so the plan is checked again on the student's record of today (REQ-107 rules).
  describe('accepting checks the plan again', () => {
    const NO_LONGER_VALID =
      "This plan no longer fits the student's record, so it cannot be accepted. Reject it so the advisor can correct it";
    const without = (code) =>
      savedTerms
        .map((t) => ({ ...t, courseCodes: t.courseCodes.filter((c) => c !== code) }))
        .filter((t) => t.courseCodes.length > 0);

    const refused = async (res, plan, ...mentions) => {
      expect(res.status).toBe(409);
      expect(res.body.message.startsWith(`${NO_LONGER_VALID}: `)).toBe(true);
      for (const text of mentions) expect(res.body.message).toContain(text);
      expect(plan.status).toBe('submitted');
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    };

    it('409 when a remaining course is not in any term any more, and the plan stays submitted', async () => {
      const plan = makePlan({ terms: without('CSEN 802') });
      await refused(await decide(plan._id, 'accepted'), plan, 'CSEN 802');
    });

    it("409 when the student's record changed: a planned course was passed since the plan was submitted", async () => {
      AcademicRecord.find.mockReturnValue(chain([...records, record('CSEN 804', 'passed', 5)]));
      const plan = makePlan();
      await refused(
        await decide(plan._id, 'accepted'),
        plan,
        'CSEN 804 is not a remaining course of this student',
      );
    });

    it('accepts a plan that leaves out the failed course of its linked, approved exit exam', async () => {
      const plan = makePlan({ terms: without('CSEN 803'), exitExamRequest: EXIT_EXAM_ID });
      const res = await decide(plan._id, 'accepted');
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('accepted');
    });

    it('409 when the left-out course has no approved exit exam', async () => {
      ExitExamRequest.findById.mockReturnValue(
        chain({ _id: EXIT_EXAM_ID, status: 'rejected', courseCode: 'CSEN 803' }),
      );
      const plan = makePlan({ terms: without('CSEN 803'), exitExamRequest: EXIT_EXAM_ID });
      await refused(await decide(plan._id, 'accepted'), plan, 'CSEN 803');
    });

    it('does not check a rejection: a plan that no longer fits can still be sent back', async () => {
      const plan = makePlan({ terms: without('CSEN 802') });
      const res = await decide(plan._id, 'rejected');
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('draft');
    });

    it('409 when the unique index on accepted plans refuses the acceptance (accepted a moment ago)', async () => {
      const plan = makePlan();
      GraduationPlan.findOneAndUpdate.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );
      const res = await decide(plan._id, 'accepted');
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A graduation plan for this student was already accepted');
    });
  });

  describe('the body is validated', () => {
    const invalid = async (planId, body, path) => {
      const res = await patch(planId, body);
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toBe(path);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    };

    it.each(['accepted', 'rejected'])(
      '400 without a response note when the decision is %s',
      async (decision) => {
        await invalid(makePlan()._id, { decision }, 'responseNote');
      },
    );

    it.each(['accepted', 'rejected'])(
      '400 with an empty response note when the decision is %s',
      async (decision) => {
        await invalid(makePlan()._id, { decision, responseNote: '' }, 'responseNote');
      },
    );

    it.each(['accepted', 'rejected'])(
      '400 with a response note of only spaces when the decision is %s',
      async (decision) => {
        await invalid(makePlan()._id, { decision, responseNote: '    ' }, 'responseNote');
      },
    );

    it.each(['maybe', 'draft', 'submitted', 'approved', 'Accepted', ''])(
      '400 for the decision %j',
      async (decision) => {
        await invalid(makePlan()._id, { decision, responseNote: 'Ok.' }, 'decision');
      },
    );

    it('400 without a decision', async () => {
      await invalid(makePlan()._id, { responseNote: 'Ok.' }, 'decision');
    });

    it('400 when the decision is not text', async () => {
      await invalid(makePlan()._id, { decision: 5, responseNote: 'Ok.' }, 'decision');
    });

    it('400 when the response note is not text', async () => {
      await invalid(makePlan()._id, { decision: 'accepted', responseNote: 5 }, 'responseNote');
    });

    it('400 for an id that is not valid', async () => {
      const res = await patch('not-an-id', { decision: 'accepted', responseNote: 'Ok.' });
      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({
        path: 'id',
        message: 'Graduation plan is not a valid id',
      });
      expect(GraduationPlan.findById).not.toHaveBeenCalled();
    });
  });

  describe('which plans can be decided', () => {
    it('404 for an unknown plan, and nothing else is read', async () => {
      const res = await decide(id(0xfff), 'accepted');
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Graduation plan not found');
      expect(GraduationPlan.findOne).not.toHaveBeenCalled();
    });

    it.each(['accepted', 'rejected'])(
      '409 for a draft, whatever the decision is (%s)',
      async (decision) => {
        const draft = makePlan({ status: 'draft' });
        const res = await decide(draft._id, decision);
        expect(res.status).toBe(409);
        expect(res.body.message).toBe('Only a submitted graduation plan can be decided');
        expect(draft.status).toBe('draft');
        expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
      },
    );

    it.each(['accepted', 'rejected'])(
      '409 for an already accepted plan, whatever the decision is (%s)',
      async (decision) => {
        const done = makePlan({ status: 'accepted' });
        const res = await decide(done._id, decision);
        expect(res.status).toBe(409);
        expect(res.body.message).toBe('Only a submitted graduation plan can be decided');
        expect(done.status).toBe('accepted');
        expect(done.history).toHaveLength(2);
      },
    );

    it('409 when the plan was decided between the check and the update (nothing matched the filter)', async () => {
      const submitted = makePlan();
      GraduationPlan.findOneAndUpdate.mockResolvedValue(null);
      const res = await decide(submitted._id, 'accepted');
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Only a submitted graduation plan can be decided');
    });
  });

  describe('one accepted plan per student', () => {
    it('409 when the student already has an accepted plan from another advisor, and the plan stays submitted', async () => {
      makePlan({ status: 'accepted', advisor: OTHER_ADVISOR_ID });
      const submitted = makePlan();
      const res = await decide(submitted._id, 'accepted');

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A graduation plan for this student was already accepted');
      expect(submitted.status).toBe('submitted');
      expect(submitted.history).toHaveLength(2);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('asks for the accepted plan of the student of this plan, and another student does not block', async () => {
      makePlan({ status: 'accepted', student: OTHER_STUDENT_ID });
      const submitted = makePlan();
      const res = await decide(submitted._id, 'accepted');

      expect(res.status).toBe(200);
      expect(GraduationPlan.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        status: 'accepted',
      });
    });

    it('lets a rejection through when the student already has an accepted plan, and skips the lookup', async () => {
      makePlan({ status: 'accepted', advisor: OTHER_ADVISOR_ID });
      const submitted = makePlan();
      const res = await decide(submitted._id, 'rejected', 'Another plan was accepted.');

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('draft');
      expect(GraduationPlan.findOne).not.toHaveBeenCalled();
    });

    it('two submitted plans of two advisors: accept the first, the second cannot be accepted but can be rejected', async () => {
      const first = makePlan();
      const second = makePlan({ advisor: OTHER_ADVISOR_ID });

      expect((await decide(first._id, 'accepted')).status).toBe(200);
      const again = await decide(second._id, 'accepted');
      expect(again.status).toBe(409);
      expect(again.body.message).toBe('A graduation plan for this student was already accepted');
      expect(second.status).toBe('submitted');
      const rejected = await decide(second._id, 'rejected', 'The other plan was accepted.');
      expect(rejected.status).toBe(200);
      expect(second.status).toBe('draft');
      expect(second.advisor).toBe(OTHER_ADVISOR_ID);
    });

    it('a rejected plan (now a draft) of the student does not block an acceptance', async () => {
      makePlan({ status: 'draft', advisor: OTHER_ADVISOR_ID });
      const submitted = makePlan();
      expect((await decide(submitted._id, 'accepted')).status).toBe(200);
    });
  });

  describe('who can decide', () => {
    it('401 without a token', async () => {
      const submitted = makePlan();
      const res = await request(app)
        .patch(`${BASE}/${submitted._id}`)
        .send({ decision: 'accepted', responseNote: 'Ok.' });
      expect(res.status).toBe(401);
    });

    it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
      '403 for the %s role',
      async (role) => {
        const submitted = makePlan();
        const res = await patch(
          submitted._id,
          { decision: 'accepted', responseNote: 'Ok.' },
          login(role),
        );
        expect(res.status).toBe(403);
        expect(submitted.status).toBe('submitted');
        expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
      },
    );
  });
});

describe('what an advisor reads on the plan page (REQ-113 and REQ-106)', () => {
  it('an advisor whose own plan is NOT the accepted one still reads their own submitted plan, marked acceptedElsewhere', async () => {
    makePlan({ status: 'accepted', advisor: OTHER_ADVISOR_ID });
    const mine = makePlan({ advisor: ADVISOR_ID });
    const res = await getPlan(asAdvisor(ADVISOR_ID));

    expect(res.status).toBe(200);
    expect(res.body.data.plan).toMatchObject({
      _id: String(mine._id),
      status: 'submitted',
      acceptedElsewhere: true,
    });
    expect(res.body.data.plan.terms).toHaveLength(3);
  });

  it('the same advisor reads their own draft, marked acceptedElsewhere, when they only saved a draft', async () => {
    makePlan({ status: 'accepted', advisor: OTHER_ADVISOR_ID });
    const draft = makePlan({ status: 'draft', advisor: ADVISOR_ID });
    const res = await getPlan(asAdvisor(ADVISOR_ID));

    expect(res.body.data.plan).toMatchObject({
      _id: String(draft._id),
      status: 'draft',
      acceptedElsewhere: true,
    });
  });

  it('prefers the own draft over the own submitted plan when both exist', async () => {
    makePlan({ status: 'accepted', advisor: OTHER_ADVISOR_ID });
    makePlan({ advisor: ADVISOR_ID });
    const draft = makePlan({ status: 'draft', advisor: ADVISOR_ID });
    const res = await getPlan(asAdvisor(ADVISOR_ID));
    expect(res.body.data.plan._id).toBe(String(draft._id));
  });

  it('an advisor with neither a draft nor a submitted plan reads only the empty accepted stub', async () => {
    const accepted = makePlan({ status: 'accepted', advisor: OTHER_ADVISOR_ID });
    const res = await getPlan(asAdvisor(ADVISOR_ID));

    expect(res.body.data.plan).toEqual({
      _id: String(accepted._id),
      status: 'accepted',
      terms: [],
      hidden: true,
    });
  });

  it('the advisor who owns the accepted plan reads it in full, without a mark', async () => {
    const accepted = makePlan({ status: 'accepted', advisor: ADVISOR_ID });
    const res = await getPlan(asAdvisor(ADVISOR_ID));

    expect(res.body.data.plan).toMatchObject({ _id: String(accepted._id), status: 'accepted' });
    expect(res.body.data.plan.terms).toHaveLength(3);
    expect(res.body.data.plan.acceptedElsewhere).toBeUndefined();
    expect(res.body.data.plan.hidden).toBeUndefined();
  });

  it("another advisor's draft or submitted plan is never read", async () => {
    makePlan({ status: 'draft', advisor: OTHER_ADVISOR_ID });
    makePlan({ advisor: OTHER_ADVISOR_ID });
    const res = await getPlan(asAdvisor(ADVISOR_ID));
    expect(res.body.data).toEqual({ plan: null });
  });

  it('with no accepted plan, the own draft is read without a mark, then the own submitted plan, then null', async () => {
    const draft = makePlan({ status: 'draft' });
    expect((await getPlan()).body.data.plan).toMatchObject({
      _id: String(draft._id),
      status: 'draft',
    });
    expect((await getPlan()).body.data.plan.acceptedElsewhere).toBeUndefined();

    plans = [];
    const submitted = makePlan();
    expect((await getPlan()).body.data.plan).toMatchObject({
      _id: String(submitted._id),
      status: 'submitted',
    });

    plans = [];
    expect((await getPlan()).body.data).toEqual({ plan: null });
  });
});
