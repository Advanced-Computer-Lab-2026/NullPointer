import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  STUDENT_ID,
  STUDENT_NUMBER,
  chain,
  student,
} from './helpers/graduationPlan.fixtures.js';

// REQ-109: the plan page reads the exit exam of the student: the approved one (with the Coordinator's note), or, when the
// advisor's latest request was rejected, that request with the note (`rejectedExitExam`).

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));

const login = (role = ROLES.ADVISOR) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: ADVISOR_ID, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};
const read = (auth = login()) =>
  request(app).get(`/api/graduation-plans/exit-exam/${STUDENT_NUMBER}`).set('Authorization', auth);

const DECIDED_AT = new Date(Date.UTC(2026, 10, 14, 9, 30));
const decided = (status, note) => ({
  _id: EXIT_EXAM_ID,
  student: STUDENT_ID,
  advisor: ADVISOR_ID,
  courseCode: 'CSEN 803',
  reason: 'Failed once.',
  status,
  responseNote: note,
  decidedAt: DECIDED_AT,
  history: [{ status }],
});

// The approved lookup asks for status approved; the latest-request lookup does not name a status.
const requestsAre = ({ approved = null, latest = null } = {}) =>
  ExitExamRequest.findOne.mockImplementation((filter) =>
    chain(filter.status === 'approved' ? approved : latest),
  );

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  requestsAre();
});

describe('GET /api/graduation-plans/exit-exam/:studentId (REQ-109)', () => {
  it('answers the approved exit exam with the Coordinator note, and asks for nothing else', async () => {
    requestsAre({ approved: decided('approved', 'The last step.') });
    const res = await read();

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      exitExam: {
        _id: String(EXIT_EXAM_ID),
        courseCode: 'CSEN 803',
        reason: 'Failed once.',
        decidedAt: DECIDED_AT.toISOString(),
        responseNote: 'The last step.',
      },
    });
    expect(ExitExamRequest.findOne).toHaveBeenCalledTimes(1);
  });

  it('answers the rejected request with the note when the latest request of this advisor was rejected', async () => {
    requestsAre({ latest: decided('rejected', 'Place it in a term.') });
    const res = await read();

    expect(res.body.data).toEqual({
      exitExam: null,
      rejectedExitExam: {
        _id: String(EXIT_EXAM_ID),
        courseCode: 'CSEN 803',
        reason: 'Failed once.',
        decidedAt: DECIDED_AT.toISOString(),
        responseNote: 'Place it in a term.',
      },
    });
  });

  it('asks for the latest request of THIS advisor for this student, newest first', async () => {
    const sort = vi.fn(() => ({ lean: async () => null }));
    ExitExamRequest.findOne.mockImplementation((filter) =>
      filter.status === 'approved' ? chain(null) : { sort },
    );
    await read();

    expect(ExitExamRequest.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
    });
    expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it.each(['pending', 'approved'])(
    'answers no rejection when the latest request is %s',
    async (status) => {
      requestsAre({ latest: decided(status, '') });
      const res = await read();
      expect(res.body.data).toEqual({ exitExam: null });
    },
  );

  it('answers no rejection when the advisor made no request', async () => {
    const res = await read();
    expect(res.body.data).toEqual({ exitExam: null });
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT])('403 for the %s role', async (role) => {
    expect((await read(login(role))).status).toBe(403);
  });
});
