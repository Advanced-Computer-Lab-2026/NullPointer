import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { ROLES } from '../src/config/constants.js';
import { notifyStudent } from '../src/services/notification.service.js';
import {
  ALREADY_DECIDED,
  NOT_FOUND,
  STUDENT_ALREADY_APPROVED,
  decideExitExamReview,
  listExitExamReviews,
} from '../src/services/exitExamReview.service.js';
import { ADVISOR_ID, STUDENT_ID, chain, id } from './helpers/graduationPlan.fixtures.js';

// REQ-109, the service on its own: the order of the checks and what is saved. The route (access, validation, every
// status code, the list) is in exit-exam-reviews.test.js.

vi.mock('../src/models/ExitExamRequest.js', () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    countDocuments: vi.fn(),
  },
}));

vi.mock('../src/services/notification.service.js', () => ({ notifyStudent: vi.fn() }));

const COORDINATOR_ID = id(0x911);
const REQUEST_ID = id(0xb01);
const coordinator = { _id: COORDINATOR_ID, role: ROLES.COORDINATOR };
const pending = {
  _id: REQUEST_ID,
  student: STUDENT_ID,
  advisor: ADVISOR_ID,
  courseCode: 'CSEN 702',
  status: 'pending',
};

beforeEach(() => {
  vi.resetAllMocks();
  ExitExamRequest.findById.mockReturnValue(chain(pending));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExitExamRequest.findOneAndUpdate.mockImplementation(async (filter, change) => ({
    ...pending,
    ...change.$set,
    history: [change.$push.history],
  }));
});

describe('decideExitExamReview', () => {
  it('saves the decision, the Coordinator, the time and the note, and appends one history entry', async () => {
    const decided = await decideExitExamReview(coordinator, REQUEST_ID, {
      decision: 'approved',
      responseNote: 'Ok.',
    });

    const [filter, change, options] = ExitExamRequest.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: REQUEST_ID, status: 'pending' });
    expect(change.$set).toMatchObject({
      status: 'approved',
      decidedBy: COORDINATOR_ID,
      responseNote: 'Ok.',
    });
    expect(change.$set.decidedAt).toBeInstanceOf(Date);
    expect(change.$push.history).toMatchObject({
      status: 'approved',
      by: COORDINATOR_ID,
      note: 'Ok.',
    });
    expect(change.$push.history.at).toBeInstanceOf(Date);
    // The history is only appended to, never replaced.
    expect(change.$set).not.toHaveProperty('history');
    expect(options).toMatchObject({ returnDocument: 'after' });
    expect(decided.status).toBe('approved');
  });

  it('refuses a user who is not a Coordinator before reading anything', async () => {
    await expect(
      decideExitExamReview({ _id: ADVISOR_ID, role: ROLES.ADVISOR }, REQUEST_ID, {
        decision: 'approved',
        responseNote: 'Ok.',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(ExitExamRequest.findById).not.toHaveBeenCalled();
  });

  it('checks the request first: an unknown one is a 404 and nothing else is read', async () => {
    ExitExamRequest.findById.mockReturnValue(chain(null));
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'approved', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 404, message: NOT_FOUND });
    expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
  });

  it('checks that the request is pending before it looks for an approved exit exam', async () => {
    ExitExamRequest.findById.mockReturnValue(chain({ ...pending, status: 'rejected' }));
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'approved', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 409, message: ALREADY_DECIDED });
    expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
  });

  it('looks for an approved exit exam of the student only for an approval', async () => {
    ExitExamRequest.findOne.mockReturnValue(chain({ _id: id(0xb02), status: 'approved' }));

    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'approved', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 409, message: STUDENT_ALREADY_APPROVED });
    expect(ExitExamRequest.findOneAndUpdate).not.toHaveBeenCalled();

    const rejected = await decideExitExamReview(coordinator, REQUEST_ID, {
      decision: 'rejected',
      responseNote: 'No.',
    });
    expect(rejected.status).toBe('rejected');
    expect(ExitExamRequest.findOne).toHaveBeenCalledTimes(1);
  });

  it('is a 409 when the update finds the request no longer pending', async () => {
    ExitExamRequest.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'rejected', responseNote: 'No.' }),
    ).rejects.toMatchObject({ statusCode: 409, message: ALREADY_DECIDED });
  });

  it('turns a duplicate-key error (one approved exit exam per student) into a 409', async () => {
    ExitExamRequest.findOneAndUpdate.mockRejectedValue(
      Object.assign(new Error('E11000'), { code: 11000 }),
    );
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'approved', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 409, message: STUDENT_ALREADY_APPROVED });
  });

  it('does not hide any other error of the update', async () => {
    ExitExamRequest.findOneAndUpdate.mockRejectedValue(new Error('the database is down'));
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'approved', responseNote: 'Ok.' }),
    ).rejects.toThrow('the database is down');
  });
});

describe('listExitExamReviews', () => {
  it('refuses a user who is not a Coordinator before reading anything', async () => {
    await expect(
      listExitExamReviews({ _id: ADVISOR_ID, role: ROLES.ADVISOR }, { page: 1, limit: 20 }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(ExitExamRequest.find).not.toHaveBeenCalled();
    expect(ExitExamRequest.countDocuments).not.toHaveBeenCalled();
  });

  it('reads the decided group only when the pending ones do not fill the page', async () => {
    const rows = (docs) => {
      const query = {
        sort: () => query,
        skip: () => query,
        limit: () => query,
        populate: () => query,
        lean: async () => docs,
      };
      return query;
    };
    const doc = (n, status) => ({
      _id: id(0xb00 + n),
      status,
      courseCode: 'CSEN 803',
      reason: 'r',
    });
    ExitExamRequest.countDocuments.mockImplementation(async (filter) =>
      filter.status === 'pending' ? 3 : 2,
    );
    ExitExamRequest.find.mockImplementation((filter) =>
      rows(
        filter.status === 'pending' ? [doc(1, 'pending'), doc(2, 'pending')] : [doc(3, 'approved')],
      ),
    );

    // Two pending fill the page of two: the decided group is not read.
    const full = await listExitExamReviews(coordinator, { page: 1, limit: 2 });
    expect(full.items.map((item) => item.status)).toEqual(['pending', 'pending']);
    expect(ExitExamRequest.find).toHaveBeenCalledTimes(1);
    expect(full.meta).toEqual({ page: 1, limit: 2, total: 5, pages: 3 });
  });
});

// REQ-117: the student the exit exam was requested for hears both decisions, only after it is saved.
describe('telling the student', () => {
  it.each(['approved', 'rejected'])('notifies the student when the request is %s, with the course and note', async (decision) => {
    await decideExitExamReview(coordinator, REQUEST_ID, { decision, responseNote: 'Done.' });
    expect(notifyStudent).toHaveBeenCalledTimes(1);
    expect(notifyStudent).toHaveBeenCalledWith('exitExam.decided', STUDENT_ID, {
      actor: COORDINATOR_ID,
      requestId: REQUEST_ID,
      decision,
      courseCode: 'CSEN 702',
      note: 'Done.',
    });
  });

  it('notifies nobody when nothing was decided', async () => {
    ExitExamRequest.findOneAndUpdate.mockResolvedValue(null);
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'rejected', responseNote: 'No.' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    ExitExamRequest.findOneAndUpdate.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000 }));
    await expect(
      decideExitExamReview(coordinator, REQUEST_ID, { decision: 'approved', responseNote: 'Ok.' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(notifyStudent).not.toHaveBeenCalled();
  });
});
