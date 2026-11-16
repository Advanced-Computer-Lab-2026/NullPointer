import { describe, it, expect, vi, beforeEach } from 'vitest';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { ROLES } from '../src/config/constants.js';
import { notifyEvent } from '../src/services/notification.service.js';
import {
  ALREADY_APPROVED,
  ALREADY_PENDING,
  createExitExamRequest,
} from '../src/services/exitExamRequest.service.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  OTHER_ADVISOR_ID,
  STUDENT_ID,
  STUDENT_NUMBER,
  catalogue,
  chain,
  records,
  student,
} from './helpers/graduationPlan.fixtures.js';

// REQ-108, the service on its own: the order of the checks and what is saved. The route (access, validation, every
// status code) is in exit-exam-requests.test.js.

vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));

const advisor = { _id: ADVISOR_ID, role: ROLES.ADVISOR };
const body = { studentId: STUDENT_NUMBER, courseCode: 'CSEN 803', reason: 'Failed once.' };

beforeEach(() => {
  vi.resetAllMocks();
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExitExamRequest.create.mockImplementation(async (doc) => ({ _id: EXIT_EXAM_ID, ...doc }));
});

describe('createExitExamRequest', () => {
  it('saves a pending request of this advisor with one history entry and returns it', async () => {
    const created = await createExitExamRequest(advisor, body);

    expect(created).toMatchObject({
      _id: EXIT_EXAM_ID,
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      courseCode: 'CSEN 803',
      reason: 'Failed once.',
      status: 'pending',
    });
    expect(created.history).toHaveLength(1);
    expect(created.history[0]).toMatchObject({ status: 'pending', by: ADVISOR_ID });
  });

  it('tells the Coordinators that a request waits for a decision (REQ-120)', async () => {
    await createExitExamRequest({ ...advisor, fullName: 'Hana Adel' }, body);

    expect(notifyEvent).toHaveBeenCalledTimes(1);
    expect(notifyEvent).toHaveBeenCalledWith('exitExam.requested', {
      actor: ADVISOR_ID,
      requestId: EXIT_EXAM_ID,
      advisorName: 'Hana Adel',
      courseCode: 'CSEN 803',
    });
  });

  it('does not notify when the request is refused', async () => {
    await expect(createExitExamRequest({ ...advisor, role: ROLES.COORDINATOR }, body)).rejects.toBeTruthy();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('saves the code as the catalogue writes it, whatever the case it was sent in', async () => {
    const created = await createExitExamRequest(advisor, { ...body, courseCode: 'csen 803' });
    expect(created.courseCode).toBe('CSEN 803');
  });

  it('refuses a user who is not an advisor before looking at anything', async () => {
    await expect(
      createExitExamRequest({ _id: ADVISOR_ID, role: ROLES.COORDINATOR }, body),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(Student.findOne).not.toHaveBeenCalled();
  });

  it('looks up the student first: an unknown student is a 404 and nothing else is read', async () => {
    Student.findOne.mockReturnValue(chain(null));
    await expect(createExitExamRequest(advisor, body)).rejects.toMatchObject({ statusCode: 404 });
    expect(AcademicRecord.find).not.toHaveBeenCalled();
    expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
  });

  it('checks the course before the exit exam requests: a wrong course reads no request', async () => {
    await expect(
      createExitExamRequest(advisor, { ...body, courseCode: 'CSEN 801' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
    expect(ExitExamRequest.create).not.toHaveBeenCalled();
  });

  it('checks the approved request before the pending one', async () => {
    ExitExamRequest.findOne.mockImplementation((filter) =>
      chain(filter.status === 'approved' ? { _id: EXIT_EXAM_ID, courseCode: 'CSEN 803' } : null),
    );
    await expect(createExitExamRequest(advisor, body)).rejects.toMatchObject({
      statusCode: 409,
      message: ALREADY_APPROVED,
    });
    // Only the approved lookup ran.
    expect(ExitExamRequest.findOne).toHaveBeenCalledTimes(1);
  });

  it('refuses a second pending request of the same advisor, and only that advisor', async () => {
    ExitExamRequest.findOne.mockImplementation((filter) =>
      chain(
        filter.status === 'pending' && String(filter.advisor) === String(ADVISOR_ID)
          ? { _id: EXIT_EXAM_ID }
          : null,
      ),
    );
    await expect(createExitExamRequest(advisor, body)).rejects.toMatchObject({
      statusCode: 409,
      message: ALREADY_PENDING,
    });
    // Another advisor is not blocked by it.
    const created = await createExitExamRequest(
      { _id: OTHER_ADVISOR_ID, role: ROLES.ADVISOR },
      body,
    );
    expect(created.advisor).toEqual(OTHER_ADVISOR_ID);
  });
});
