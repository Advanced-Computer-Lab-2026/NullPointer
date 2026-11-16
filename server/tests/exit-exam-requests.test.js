import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  OTHER_ADVISOR_ID,
  STUDENT_ID,
  STUDENT_NUMBER,
  catalogue,
  chain,
  record,
  records,
  student,
} from './helpers/graduationPlan.fixtures.js';

// REQ-108: an advisor requests an exit exam for ONE failed remaining course of an advising student. The models are
// mocked (no database); the route, validation, controller, service and rules are the real ones. The student of the
// fixtures has CSEN 803 as a failed remaining course; CSEN 801 is remaining but never taken; CSEN 301 is passed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn() },
}));

const BASE = '/api/exit-exam-requests';
const REASON = 'Failed the course once; the exit exam is the last step.';

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const post = (auth, body) => request(app).post(BASE).set('Authorization', auth).send(body);
const ask = (body = {}, auth = login(ROLES.ADVISOR)) =>
  post(auth, { studentId: STUDENT_NUMBER, courseCode: 'CSEN 803', reason: REASON, ...body });

// ExitExamRequest.findOne answers by its filter, like MongoDB: the student, the status and (when asked) the advisor.
const requestsOf = (existing = []) =>
  ExitExamRequest.findOne.mockImplementation((filter) =>
    chain(
      existing.find(
        (item) =>
          String(item.student) === String(filter.student) &&
          item.status === filter.status &&
          (!filter.advisor || String(item.advisor) === String(filter.advisor)),
      ) ?? null,
    ),
  );

const earlier = (status, advisor = ADVISOR_ID, courseCode = 'CSEN 803') => ({
  _id: EXIT_EXAM_ID,
  student: STUDENT_ID,
  advisor,
  courseCode,
  status,
});

// The same student with a second failed remaining course, CSEN 801.
const twoFailedCourses = () =>
  AcademicRecord.find.mockReturnValue(chain([...records, record('CSEN 801', 'failed')]));

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  requestsOf([]);
  ExitExamRequest.create.mockImplementation(async (doc) => ({ _id: EXIT_EXAM_ID, ...doc }));
});

describe('POST /api/exit-exam-requests (REQ-108)', () => {
  describe('creating the request', () => {
    it('creates a pending request and answers 201, with the first history entry', async () => {
      const res = await ask();

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        student: String(STUDENT_ID),
        advisor: String(ADVISOR_ID),
        courseCode: 'CSEN 803',
        reason: REASON,
        status: 'pending',
      });
      expect(ExitExamRequest.create).toHaveBeenCalledTimes(1);
      const [doc] = ExitExamRequest.create.mock.calls[0];
      expect(doc).toMatchObject({
        student: STUDENT_ID,
        advisor: ADVISOR_ID,
        courseCode: 'CSEN 803',
        reason: REASON,
        status: 'pending',
      });
      expect(doc.history).toHaveLength(1);
      expect(doc.history[0]).toMatchObject({ status: 'pending', by: ADVISOR_ID });
      expect(doc.history[0].at).toBeInstanceOf(Date);
    });

    it('trims the reason', async () => {
      const res = await ask({ reason: `   ${REASON}   ` });
      expect(res.status).toBe(201);
      expect(ExitExamRequest.create.mock.calls[0][0].reason).toBe(REASON);
    });

    it('lets an advisor who is not assigned to the student create it', async () => {
      // The student is assigned to ADVISOR_ID; OTHER_ADVISOR_ID is not.
      const res = await ask({}, login(ROLES.ADVISOR, OTHER_ADVISOR_ID));
      expect(res.status).toBe(201);
      expect(ExitExamRequest.create.mock.calls[0][0].advisor).toEqual(OTHER_ADVISOR_ID);
    });

    it('still creates it when the student has another failed course besides the requested one', async () => {
      twoFailedCourses();
      const res = await ask({ courseCode: 'CSEN 803' });
      expect(res.status).toBe(201);
      expect(res.body.data.courseCode).toBe('CSEN 803');
    });

    it('accepts the Student _id as well as a student ID', async () => {
      const res = await ask({ studentId: String(STUDENT_ID) });
      expect(res.status).toBe(201);
      expect(Student.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ _id: String(STUDENT_ID) }),
      );
    });
  });

  describe('who can ask', () => {
    it('401 without a token', async () => {
      const res = await request(app)
        .post(BASE)
        .send({ studentId: STUDENT_NUMBER, courseCode: 'CSEN 803', reason: REASON });
      expect(res.status).toBe(401);
    });

    it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
      '403 for the %s role',
      async (role) => {
        expect((await ask({}, login(role))).status).toBe(403);
        expect(ExitExamRequest.create).not.toHaveBeenCalled();
      },
    );

    it('403 when the user of the student is not an advising student', async () => {
      Student.findOne.mockReturnValue(
        chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
      );
      const res = await ask();
      expect(res.status).toBe(403);
      expect(ExitExamRequest.create).not.toHaveBeenCalled();
    });

    it('404 for an unknown student', async () => {
      Student.findOne.mockReturnValue(chain(null));
      const res = await ask({ studentId: '64-99999' });
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Student not found');
      expect(ExitExamRequest.create).not.toHaveBeenCalled();
    });
  });

  describe('the body is validated', () => {
    const invalid = async (body, path) => {
      const res = await post(login(ROLES.ADVISOR), body);
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toBe(path);
      expect(ExitExamRequest.create).not.toHaveBeenCalled();
    };

    it('400 without a reason', () =>
      invalid({ studentId: STUDENT_NUMBER, courseCode: 'CSEN 803' }, 'reason'));

    it('400 with an empty reason', () => invalid({ ...validBody(), reason: '' }, 'reason'));

    it('400 with a reason of only spaces', () =>
      invalid({ ...validBody(), reason: '    ' }, 'reason'));

    it('400 without a course', () =>
      invalid({ studentId: STUDENT_NUMBER, reason: REASON }, 'courseCode'));

    it('400 when the course is a list: exactly one course', () =>
      invalid({ ...validBody(), courseCode: ['CSEN 803'] }, 'courseCode'));

    it('400 when the course does not look like a course code', () =>
      invalid({ ...validBody(), courseCode: 'not a course' }, 'courseCode'));

    it('400 without a student', () =>
      invalid({ courseCode: 'CSEN 803', reason: REASON }, 'studentId'));

    function validBody() {
      return { studentId: STUDENT_NUMBER, courseCode: 'CSEN 803', reason: REASON };
    }
  });

  describe('the course must be a failed remaining course', () => {
    it.each([
      ['a remaining course that was never taken', 'CSEN 801'],
      ['a course the student already passed', 'CSEN 301'],
      ['a course that is not in the curriculum', 'CSEN 999'],
    ])('400 for %s', async (_name, courseCode) => {
      const res = await ask({ courseCode });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(
        `${courseCode} is not a failed remaining course of this student`,
      );
      expect(ExitExamRequest.create).not.toHaveBeenCalled();
    });

    it('is checked before an approved request: a wrong course is a 400 even when one is approved', async () => {
      requestsOf([earlier('approved', OTHER_ADVISOR_ID)]);
      const res = await ask({ courseCode: 'CSEN 801' });
      expect(res.status).toBe(400);
    });
  });

  describe('an approved exit exam closes the student', () => {
    it.each([
      ['the same advisor', ADVISOR_ID],
      ['another advisor', OTHER_ADVISOR_ID],
    ])('409 when %s already has an approved request for the student', async (_name, advisor) => {
      requestsOf([earlier('approved', advisor)]);
      const res = await ask();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('This student already has an approved exit exam');
      expect(ExitExamRequest.create).not.toHaveBeenCalled();
    });

    it('is checked before the pending request of the advisor', async () => {
      requestsOf([earlier('approved', OTHER_ADVISOR_ID), earlier('pending')]);
      const res = await ask();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('This student already has an approved exit exam');
    });
  });

  describe('one pending request per advisor and student', () => {
    it('409 when this advisor already has a pending request for the same course', async () => {
      requestsOf([earlier('pending')]);
      const res = await ask();
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        'You already have a pending exit exam request for this student',
      );
      expect(ExitExamRequest.create).not.toHaveBeenCalled();
    });

    it('409 when this advisor already has a pending request for a different course', async () => {
      twoFailedCourses();
      requestsOf([earlier('pending', ADVISOR_ID, 'CSEN 801')]);
      const res = await ask({ courseCode: 'CSEN 803' });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        'You already have a pending exit exam request for this student',
      );
    });

    it("asks only for this advisor's own pending request for this student", async () => {
      await ask();
      expect(ExitExamRequest.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        advisor: ADVISOR_ID,
        status: 'pending',
      });
    });

    it('does not block when another advisor has a pending request for the student', async () => {
      requestsOf([earlier('pending', ADVISOR_ID)]);
      const res = await ask({}, login(ROLES.ADVISOR, OTHER_ADVISOR_ID));
      expect(res.status).toBe(201);
      expect(ExitExamRequest.create.mock.calls[0][0].advisor).toEqual(OTHER_ADVISOR_ID);
    });

    it.each([
      ['the same course', 'CSEN 803'],
      ['a different course', 'CSEN 801'],
    ])(
      'does not block when the earlier request of this advisor was rejected (%s)',
      async (_name, courseCode) => {
        twoFailedCourses();
        requestsOf([earlier('rejected', ADVISOR_ID, courseCode)]);
        const res = await ask({ courseCode: 'CSEN 803' });
        expect(res.status).toBe(201);
      },
    );
  });
});
