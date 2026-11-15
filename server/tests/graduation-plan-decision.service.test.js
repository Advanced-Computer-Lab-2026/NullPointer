import { describe, it, expect, vi, beforeEach } from 'vitest';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { ROLES } from '../src/config/constants.js';
import {
  NOT_SUBMITTED,
  REJECTED_DECISION,
  decideGraduationPlan,
} from '../src/services/graduationPlanDecision.service.js';
import { ALREADY_ACCEPTED, findAcceptedPlan } from '../src/services/graduationPlan.service.js';
import { ADVISOR_ID, PLAN_ID, STUDENT_ID, chain, id } from './helpers/graduationPlan.fixtures.js';

// REQ-113, the service on its own: the order of the checks and what is saved. The route (access, validation, every
// status code, the plan page reads) is in graduation-plan-decisions.test.js.

vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findById: vi.fn(), findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));

const COORDINATOR_ID = id(0x911);
const coordinator = { _id: COORDINATOR_ID, role: ROLES.COORDINATOR };
const submitted = { _id: PLAN_ID, student: STUDENT_ID, advisor: ADVISOR_ID, status: 'submitted' };

beforeEach(() => {
  vi.resetAllMocks();
  GraduationPlan.findById.mockReturnValue(chain(submitted));
  GraduationPlan.findOne.mockReturnValue(chain(null));
  GraduationPlan.findOneAndUpdate.mockImplementation(async (filter, change) => ({
    ...submitted,
    ...change.$set,
    history: [change.$push.history],
  }));
});

describe('decideGraduationPlan', () => {
  it('exports "rejected" as the only decision that is not a plan status', () => {
    expect(REJECTED_DECISION).toBe('rejected');
  });

  it('accepting saves the status, the Coordinator, the time and the note, and appends one history entry', async () => {
    const decided = await decideGraduationPlan(coordinator, PLAN_ID, {
      decision: 'accepted',
      responseNote: 'Ok.',
    });

    const [filter, change, options] = GraduationPlan.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: PLAN_ID, status: 'submitted' });
    expect(change.$set).toMatchObject({
      status: 'accepted',
      decidedBy: COORDINATOR_ID,
      responseNote: 'Ok.',
    });
    expect(change.$set.decidedAt).toBeInstanceOf(Date);
    expect(change.$push.history).toMatchObject({
      status: 'accepted',
      by: COORDINATOR_ID,
      note: 'Ok.',
    });
    expect(change.$push.history.at).toBeInstanceOf(Date);
    // The history is only appended to, never replaced; the advisor, terms and exit exam link are not in the update.
    for (const field of ['history', 'advisor', 'terms', 'exitExamRequest', 'student']) {
      expect(change.$set).not.toHaveProperty(field);
    }
    expect(options).toMatchObject({ new: true });
    expect(decided.status).toBe('accepted');
  });

  it('rejecting sends the plan back to draft with the Coordinator and the note, and keeps its advisor', async () => {
    const decided = await decideGraduationPlan(coordinator, PLAN_ID, {
      decision: 'rejected',
      responseNote: 'Change it.',
    });

    const [, change] = GraduationPlan.findOneAndUpdate.mock.calls[0];
    expect(change.$set).toMatchObject({
      status: 'draft',
      decidedBy: COORDINATOR_ID,
      responseNote: 'Change it.',
    });
    expect(change.$set).not.toHaveProperty('advisor');
    expect(change.$push.history).toMatchObject({
      status: 'draft',
      by: COORDINATOR_ID,
      note: 'Change it.',
    });
    expect(decided.status).toBe('draft');
    expect(decided.advisor).toBe(ADVISOR_ID);
  });

  it('refuses a user who is not a Coordinator before reading anything', async () => {
    await expect(
      decideGraduationPlan({ _id: ADVISOR_ID, role: ROLES.ADVISOR }, PLAN_ID, {
        decision: 'accepted',
        responseNote: 'Ok.',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(GraduationPlan.findById).not.toHaveBeenCalled();
  });

  it('checks the plan first: an unknown one is a 404 and nothing else is read', async () => {
    GraduationPlan.findById.mockReturnValue(chain(null));
    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(GraduationPlan.findOne).not.toHaveBeenCalled();
  });

  it.each(['draft', 'accepted'])(
    'checks that the plan is submitted before the accepted-plan lookup (%s)',
    async (status) => {
      GraduationPlan.findById.mockReturnValue(chain({ ...submitted, status }));
      await expect(
        decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' }),
      ).rejects.toMatchObject({ statusCode: 409, message: NOT_SUBMITTED });
      expect(GraduationPlan.findOne).not.toHaveBeenCalled();
    },
  );

  it('looks for an accepted plan of the student only for an acceptance', async () => {
    GraduationPlan.findOne.mockReturnValue(chain({ _id: id(0xc02), status: 'accepted' }));

    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 409, message: ALREADY_ACCEPTED });
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'accepted',
    });
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();

    const rejected = await decideGraduationPlan(coordinator, PLAN_ID, {
      decision: 'rejected',
      responseNote: 'No.',
    });
    expect(rejected.status).toBe('draft');
    expect(GraduationPlan.findOne).toHaveBeenCalledTimes(1);
  });

  it('is a 409 when the update finds the plan no longer submitted', async () => {
    GraduationPlan.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'rejected', responseNote: 'No.' }),
    ).rejects.toMatchObject({ statusCode: 409, message: NOT_SUBMITTED });
  });

  it('turns a duplicate-key error of the draft index into a 409', async () => {
    GraduationPlan.findOneAndUpdate.mockRejectedValue(
      Object.assign(new Error('E11000'), { code: 11000 }),
    );
    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'rejected', responseNote: 'No.' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'The advisor already has another draft graduation plan for this student',
    });
  });

  it('does not hide any other error of the update', async () => {
    GraduationPlan.findOneAndUpdate.mockRejectedValue(new Error('the database is down'));
    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' }),
    ).rejects.toThrow('the database is down');
  });
});

describe('findAcceptedPlan', () => {
  it('asks for the accepted plan of the student, from any advisor', async () => {
    GraduationPlan.findOne.mockReturnValue(chain({ _id: id(0xc03), status: 'accepted' }));
    const found = await findAcceptedPlan(STUDENT_ID);

    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'accepted',
    });
    expect(found).toMatchObject({ status: 'accepted' });
  });

  it('answers null when the student has none', async () => {
    expect(await findAcceptedPlan(STUDENT_ID)).toBeNull();
  });
});
