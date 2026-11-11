import { describe, it, expect, vi, beforeEach } from 'vitest';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { ROLES } from '../src/config/constants.js';
import {
  getApprovedExitExam,
  getDraftPlan,
  getPlanTerms,
} from '../src/services/graduationPlan.service.js';
import { createGraduationPlan } from '../src/services/graduationPlanSave.service.js';
import { updateGraduationPlan } from '../src/services/graduationPlanUpdate.service.js';
import { deleteGraduationPlan } from '../src/services/graduationPlanDelete.service.js';
import {
  ADVISOR_ID,
  PLAN_ID,
  SPRING_TERM,
  STUDENT_NUMBER,
  catalogue,
  chain,
  draftPlan,
  records,
  student,
  term,
} from './helpers/graduationPlan.fixtures.js';

// REQ-103 to 106: the branches of the graduation plan services that the routes never reach. The routes already refuse a
// user who is not an advisor (authorize) and a plan id that is not an id (Joi), and they always send a body, so these
// tests call the services directly: the role check inside each service, an id that is not valid, missing arguments
// (the default values), and an error that is not a duplicate key. The models are mocked, so no database is needed.

vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: {
    findOne: vi.fn(),
    create: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { findOne: vi.fn() } }));

const advisor = { _id: ADVISOR_ID, role: ROLES.ADVISOR };

beforeEach(() => {
  vi.resetAllMocks();
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  GraduationPlan.findOne.mockReturnValue(chain(null));
  GraduationPlan.findById.mockReturnValue(chain(draftPlan));
  GraduationPlan.create.mockImplementation(async (doc) => ({ _id: PLAN_ID, ...doc }));
  GraduationPlan.findOneAndUpdate.mockImplementation(async (filter, change) => ({
    ...draftPlan,
    terms: change.$set.terms,
    exitExamRequest: change.$set.exitExamRequest,
  }));
  GraduationPlan.findOneAndDelete.mockResolvedValue(draftPlan);
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.findOne.mockReturnValue(chain(null));
});

describe('every service refuses a user who is not an advisor, before reading anything', () => {
  const calls = [
    ['getPlanTerms', (viewer) => getPlanTerms(viewer, STUDENT_NUMBER)],
    ['getApprovedExitExam', (viewer) => getApprovedExitExam(viewer, STUDENT_NUMBER)],
    ['getDraftPlan', (viewer) => getDraftPlan(viewer, STUDENT_NUMBER)],
    [
      'createGraduationPlan',
      (viewer) => createGraduationPlan(viewer, STUDENT_NUMBER, { terms: [] }),
    ],
    [
      'updateGraduationPlan',
      (viewer) => updateGraduationPlan(viewer, String(PLAN_ID), { terms: [] }),
    ],
    ['deleteGraduationPlan', (viewer) => deleteGraduationPlan(viewer, String(PLAN_ID))],
  ];

  describe.each(calls)('%s', (_name, call) => {
    it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
      '403 for a %s',
      async (role) => {
        await expect(call({ _id: ADVISOR_ID, role })).rejects.toMatchObject({ statusCode: 403 });
        expect(Student.findOne).not.toHaveBeenCalled();
        expect(GraduationPlan.findById).not.toHaveBeenCalled();
        expect(GraduationPlan.create).not.toHaveBeenCalled();
        expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
        expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
      },
    );
  });

  it('the messages say what the advisor could not do', async () => {
    await expect(
      createGraduationPlan({ _id: ADVISOR_ID, role: ROLES.COORDINATOR }, STUDENT_NUMBER),
    ).rejects.toThrow('Only advisors can create a graduation plan');
    await expect(
      updateGraduationPlan({ _id: ADVISOR_ID, role: ROLES.COORDINATOR }, String(PLAN_ID)),
    ).rejects.toThrow('Only advisors can update a graduation plan');
    await expect(
      deleteGraduationPlan({ _id: ADVISOR_ID, role: ROLES.COORDINATOR }, String(PLAN_ID)),
    ).rejects.toThrow('Only advisors can delete a graduation plan');
  });
});

describe('a plan id that is not an id', () => {
  it('update answers "not found" and reads no plan', async () => {
    await expect(updateGraduationPlan(advisor, 'not-an-id', { terms: [] })).rejects.toMatchObject({
      statusCode: 404,
      message: 'Graduation plan not found',
    });
    expect(GraduationPlan.findById).not.toHaveBeenCalled();
  });

  it('delete answers "not found" and deletes nothing', async () => {
    await expect(deleteGraduationPlan(advisor, 'not-an-id')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Graduation plan not found',
    });
    expect(GraduationPlan.findById).not.toHaveBeenCalled();
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
  });
});

describe('createGraduationPlan with missing arguments', () => {
  it('saves an empty draft when no options are given at all', async () => {
    const plan = await createGraduationPlan(advisor, STUDENT_NUMBER);

    expect(plan.status).toBe('draft');
    expect(plan.terms).toEqual([]);
    expect(plan.exitExamRequest).toBeNull();
  });

  it('saves an empty draft when the options hold no terms and no marker', async () => {
    const plan = await createGraduationPlan(advisor, STUDENT_NUMBER, {});

    expect(plan.terms).toEqual([]);
    expect(plan.exitExamRequest).toBeNull();
  });

  it('answers an error that is not a duplicate key as it is', async () => {
    GraduationPlan.create.mockRejectedValue(new Error('the database is down'));

    await expect(
      createGraduationPlan(advisor, STUDENT_NUMBER, { terms: [term('Winter', 9, 'CSEN 801')] }),
    ).rejects.toThrow('the database is down');
  });

  it('answers an error with another code as it is too', async () => {
    GraduationPlan.create.mockRejectedValue(
      Object.assign(new Error('write failed'), { code: 121 }),
    );

    await expect(createGraduationPlan(advisor, STUDENT_NUMBER, { terms: [] })).rejects.toThrow(
      'write failed',
    );
  });
});

describe('updateGraduationPlan with missing arguments', () => {
  it('clears the terms when no options are given at all', async () => {
    const result = await updateGraduationPlan(advisor, String(PLAN_ID));

    expect(result.changed).toBe(true);
    expect(result.plan.terms).toEqual([]);
  });

  it('clears the terms when the options hold no terms and no marker', async () => {
    const result = await updateGraduationPlan(advisor, String(PLAN_ID), {});

    expect(result.changed).toBe(true);
    expect(result.plan.exitExamRequest).toBeNull();
  });

  it('changes nothing for a plan that is already empty', async () => {
    GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, terms: [] }));

    const result = await updateGraduationPlan(advisor, String(PLAN_ID), {});

    expect(result.changed).toBe(false);
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('the reads of the plan page', () => {
  it('getDraftPlan answers the draft of this advisor, or null', async () => {
    GraduationPlan.findOne.mockReturnValue(chain(draftPlan));
    expect(await getDraftPlan(advisor, STUDENT_NUMBER)).toEqual({ plan: draftPlan });

    GraduationPlan.findOne.mockReturnValue(chain(null));
    expect(await getDraftPlan(advisor, STUDENT_NUMBER)).toEqual({ plan: null });
  });

  it('getApprovedExitExam answers null, or the fields the page needs and nothing else', async () => {
    expect(await getApprovedExitExam(advisor, STUDENT_NUMBER)).toEqual({ exitExam: null });

    ExitExamRequest.findOne.mockReturnValue(
      chain({
        _id: 'x1',
        courseCode: 'CSEN 803',
        reason: 'r',
        decidedAt: 'd',
        responseNote: 'n',
        history: [],
      }),
    );
    expect(await getApprovedExitExam(advisor, STUDENT_NUMBER)).toEqual({
      exitExam: {
        _id: 'x1',
        courseCode: 'CSEN 803',
        reason: 'r',
        decidedAt: 'd',
        responseNote: 'n',
      },
    });
  });

  it('getPlanTerms answers the terms with their limits', async () => {
    const { terms } = await getPlanTerms(advisor, STUDENT_NUMBER);
    expect(terms.map((t) => `${t.season} ${t.semester}: ${t.limit}`)).toEqual([
      'Summer 8: 10',
      'Winter 9: 24',
      'Spring 10: 24',
      'Summer 10: 12',
    ]);
  });
});
