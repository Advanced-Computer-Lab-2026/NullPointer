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
  PLAN_ID,
  SPRING_TERM,
  STUDENT_NUMBER,
  catalogue,
  chain,
  draftPlan,
  records,
  student,
} from './helpers/graduationPlan.fixtures.js';

// REQ-103 and REQ-104: a student with remaining courses but no term ahead is refused with 400 "no term left". The real
// rules always give 3 terms (a student may plan semesters 11, 12 and more), so this branch is reached by making
// `remainingTerms` answer an empty list.

vi.mock('../src/services/graduationPlanRules.js', async (importOriginal) => ({
  ...(await importOriginal()),
  remainingTerms: vi.fn(() => []),
}));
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
  },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));

const login = () => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: ADVISOR_ID, role: ROLES.ADVISOR, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  GraduationPlan.findOne.mockReturnValue(chain(null));
  GraduationPlan.findById.mockReturnValue(chain(draftPlan));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
});

describe('no term left to plan', () => {
  it('POST /api/graduation-plan-drafts answers 400 and creates nothing', async () => {
    const res = await request(app)
      .post('/api/graduation-plan-drafts')
      .set('Authorization', login())
      .send({ studentId: STUDENT_NUMBER, terms: [] });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('This student has no term left to plan');
    expect(GraduationPlan.create).not.toHaveBeenCalled();
  });

  it('PATCH /api/graduation-plan-updates/:id answers 400 and changes nothing', async () => {
    const res = await request(app)
      .patch(`/api/graduation-plan-updates/${PLAN_ID}`)
      .set('Authorization', login())
      .send({ terms: [] });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('This student has no term left to plan');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('the plan terms read answers an empty list', async () => {
    const res = await request(app)
      .get(`/api/graduation-plans/terms/${STUDENT_NUMBER}`)
      .set('Authorization', login());

    expect(res.status).toBe(200);
    expect(res.body.data.terms).toEqual([]);
  });
});
