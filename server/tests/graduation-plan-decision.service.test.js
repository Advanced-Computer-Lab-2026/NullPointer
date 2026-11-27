import { describe, it, expect, vi, beforeEach } from 'vitest';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { ApiError } from '../src/utils/ApiError.js';
import {
  findViewableStudent,
  getAcademicHistory,
} from '../src/services/academicHistory.service.js';
import { checkPlanTerms } from '../src/services/graduationPlanRules.js';
import { plannedTermsFor } from '../src/services/graduationPlan.service.js';
import { ROLES } from '../src/config/constants.js';
import { notifyStudent } from '../src/services/notification.service.js';
import {
  NOT_SUBMITTED,
  NO_LONGER_VALID,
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
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/services/notification.service.js', () => ({ notifyStudent: vi.fn() }));
// What the accept check reads; the rules themselves run for real in graduation-plan-decisions.test.js.
vi.mock('../src/services/academicHistory.service.js', () => ({
  findViewableStudent: vi.fn(),
  getAcademicHistory: vi.fn(),
}));
vi.mock('../src/services/graduationPlanRules.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkPlanTerms: vi.fn(),
}));
vi.mock('../src/services/graduationPlan.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  plannedTermsFor: vi.fn(),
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
  findViewableStudent.mockResolvedValue({ _id: STUDENT_ID, currentSemester: 8 });
  getAcademicHistory.mockResolvedValue({ remainingCourses: [], remainingNote: null });
  plannedTermsFor.mockResolvedValue([]);
  checkPlanTerms.mockReturnValue({ terms: [], exitExamCourseCode: null });
  ExitExamRequest.findById.mockReturnValue(chain(null));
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
    expect(options).toMatchObject({ returnDocument: 'after' });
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

describe('the accept check', () => {
  const accept = () =>
    decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' });

  it("runs the REQ-107 rules on the saved terms and the student's record of today, every course required", async () => {
    const remainingCourses = [{ code: 'CSEN 804', status: 'remaining' }];
    const plannedTerms = [{ season: 'Winter', semester: 9, limit: 21 }];
    getAcademicHistory.mockResolvedValue({ remainingCourses, remainingNote: null });
    plannedTermsFor.mockResolvedValue(plannedTerms);
    GraduationPlan.findById.mockReturnValue(
      chain({
        ...submitted,
        terms: [{ order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 804'], creditHours: 5 }],
      }),
    );

    await accept();

    expect(getAcademicHistory).toHaveBeenCalledWith(coordinator, String(STUDENT_ID));
    expect(checkPlanTerms).toHaveBeenCalledWith({
      requestedTerms: [{ season: 'Winter', semester: 9, courseCodes: ['CSEN 804'] }],
      remainingCourses,
      plannedTerms,
      requireComplete: true,
      exitExamCourseCode: null,
    });
  });

  it('lets the course of the linked exit exam stay out only while that exam is approved', async () => {
    const EXAM_ID = id(0x801);
    GraduationPlan.findById.mockReturnValue(chain({ ...submitted, exitExamRequest: EXAM_ID }));
    ExitExamRequest.findById.mockReturnValue(chain({ status: 'approved', courseCode: 'CSEN 803' }));
    await accept();
    expect(ExitExamRequest.findById).toHaveBeenCalledWith(EXAM_ID);
    expect(checkPlanTerms.mock.calls[0][0].exitExamCourseCode).toBe('CSEN 803');

    ExitExamRequest.findById.mockReturnValue(chain({ status: 'rejected', courseCode: 'CSEN 803' }));
    await accept();
    expect(checkPlanTerms.mock.calls[1][0].exitExamCourseCode).toBeNull();
  });

  it('turns the problems of the rules into one 409, and nothing is saved', async () => {
    checkPlanTerms.mockImplementation(() => {
      throw ApiError.badRequest('Cannot save the plan: CSEN 802 is not offered in Summer');
    });
    await expect(accept()).rejects.toMatchObject({
      statusCode: 409,
      message: `${NO_LONGER_VALID}: CSEN 802 is not offered in Summer`,
    });
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("409 with the history's note when the remaining courses cannot be worked out", async () => {
    getAcademicHistory.mockResolvedValue({ remainingCourses: [], remainingNote: 'No catalogue' });
    await expect(accept()).rejects.toMatchObject({
      statusCode: 409,
      message: `${NO_LONGER_VALID}: No catalogue`,
    });
    expect(checkPlanTerms).not.toHaveBeenCalled();
  });

  it('does not hide an unexpected error of the rules', async () => {
    checkPlanTerms.mockImplementation(() => {
      throw new Error('bug');
    });
    await expect(accept()).rejects.toThrow('bug');
  });

  it('is skipped for a rejection', async () => {
    await decideGraduationPlan(coordinator, PLAN_ID, { decision: 'rejected', responseNote: 'No.' });
    expect(getAcademicHistory).not.toHaveBeenCalled();
    expect(checkPlanTerms).not.toHaveBeenCalled();
  });

  it('turns a duplicate-key error of an acceptance (one accepted plan per student) into a 409', async () => {
    GraduationPlan.findOneAndUpdate.mockRejectedValue(
      Object.assign(new Error('E11000'), { code: 11000 }),
    );
    await expect(accept()).rejects.toMatchObject({
      statusCode: 409,
      message: 'A graduation plan for this student was already accepted',
    });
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

// REQ-117: the student hears every graduation-plan decision ("graduation-plan decisions"), only after it is saved.
describe('telling the student', () => {
  it('notifies the student of the plan when it is accepted, with the note', async () => {
    await decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' });
    expect(notifyStudent).toHaveBeenCalledTimes(1);
    expect(notifyStudent).toHaveBeenCalledWith('graduationPlan.decided', STUDENT_ID, {
      actor: COORDINATOR_ID,
      requestId: PLAN_ID,
      decision: 'accepted',
      note: 'Ok.',
    });
  });

  it('notifies the student when it is rejected, as "rejected" (not the draft status it goes back to)', async () => {
    await decideGraduationPlan(coordinator, PLAN_ID, { decision: 'rejected', responseNote: 'Change it.' });
    expect(notifyStudent).toHaveBeenCalledWith(
      'graduationPlan.decided',
      STUDENT_ID,
      expect.objectContaining({ decision: 'rejected', note: 'Change it.' }),
    );
  });

  it('notifies nobody when nothing was decided', async () => {
    GraduationPlan.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'rejected', responseNote: 'No.' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    GraduationPlan.findById.mockReturnValue(chain({ ...submitted, status: 'draft' }));
    await expect(
      decideGraduationPlan(coordinator, PLAN_ID, { decision: 'accepted', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(notifyStudent).not.toHaveBeenCalled();
  });
});
