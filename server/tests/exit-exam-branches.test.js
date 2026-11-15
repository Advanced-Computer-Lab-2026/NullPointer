import { describe, it, expect, vi, beforeEach } from 'vitest';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { ROLES } from '../src/config/constants.js';
import { createExitExamRequest } from '../src/services/exitExamRequest.service.js';
import { listExitExamReviews } from '../src/services/exitExamReview.service.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  STUDENT_ID,
  STUDENT_NUMBER,
  catalogue,
  chain,
  id,
  records,
  student,
} from './helpers/graduationPlan.fixtures.js';

// REQ-108 and REQ-109: the branches the other exit exam tests do not reach: a student with no declared major, and a list
// whose students, advisors and Coordinators are missing or have no name.

vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), countDocuments: vi.fn() },
}));

const advisor = { _id: ADVISOR_ID, role: ROLES.ADVISOR };
const coordinator = { _id: id(0x911), role: ROLES.COORDINATOR };

beforeEach(() => {
  vi.resetAllMocks();
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
});

describe('requesting an exit exam for a student with no declared major (REQ-108)', () => {
  it('400 with the reason the remaining courses cannot be listed, and nothing is saved', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, major: undefined }));
    await expect(
      createExitExamRequest(advisor, {
        studentId: STUDENT_NUMBER,
        courseCode: 'CSEN 803',
        reason: 'Failed once.',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Remaining courses cannot be listed until the student has a declared major.',
    });
    expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
    expect(ExitExamRequest.create).not.toHaveBeenCalled();
  });
});

describe('the list of exit exam requests with incomplete data (REQ-109)', () => {
  // A find() query that answers `docs` whatever it is asked.
  const answer = (docs) => {
    const query = {
      sort: () => query,
      skip: () => query,
      limit: () => query,
      populate: () => query,
      lean: async () => docs,
    };
    return query;
  };
  const bare = {
    _id: EXIT_EXAM_ID,
    status: 'pending',
    courseCode: 'CSEN 803',
    reason: 'Failed once.',
    createdAt: new Date(Date.UTC(2026, 10, 1)),
  };

  it('answers null for a student, advisor or Coordinator that is missing, and empty values for what is not stored', async () => {
    ExitExamRequest.find.mockReturnValue(answer([bare]));
    ExitExamRequest.countDocuments.mockResolvedValue(1);
    const { items } = await listExitExamReviews(coordinator, {
      status: 'pending',
      page: 1,
      limit: 20,
    });

    expect(items).toEqual([
      {
        id: EXIT_EXAM_ID,
        status: 'pending',
        courseCode: 'CSEN 803',
        reason: 'Failed once.',
        responseNote: '',
        decidedAt: null,
        decidedBy: null,
        createdAt: bare.createdAt,
        student: null,
        advisor: null,
      },
    ]);
  });

  it('answers an empty name when the user of the student, the advisor or the Coordinator has none', async () => {
    ExitExamRequest.find.mockReturnValue(
      answer([
        {
          ...bare,
          status: 'approved',
          responseNote: 'Ok.',
          decidedAt: new Date(Date.UTC(2026, 10, 2)),
          student: { _id: STUDENT_ID, studentId: STUDENT_NUMBER },
          advisor: { _id: ADVISOR_ID },
          decidedBy: { _id: id(0x911) },
        },
      ]),
    );
    ExitExamRequest.countDocuments.mockResolvedValue(1);
    const { items } = await listExitExamReviews(coordinator, {
      status: 'approved',
      page: 1,
      limit: 20,
    });

    expect(items[0]).toMatchObject({
      student: { id: STUDENT_ID, studentId: STUDENT_NUMBER, fullName: '' },
      advisor: { id: ADVISOR_ID, fullName: '' },
      decidedBy: { id: id(0x911), fullName: '' },
      responseNote: 'Ok.',
    });
  });
});
