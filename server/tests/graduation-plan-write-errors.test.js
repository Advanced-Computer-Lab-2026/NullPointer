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
  SPRING_TERM,
  STUDENT_NUMBER,
  catalogue,
  chain,
  draftPlan,
  records,
  student,
  validTerms,
} from './helpers/graduationPlan.fixtures.js';

// REQ-103 and REQ-107: what happens when the database refuses a write. A duplicate-key error (two requests at the same
// moment reach a unique index) is a 409; any other error is not hidden (a 500).

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findById: vi.fn(), findOne: vi.fn(), create: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));

const login = () => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: ADVISOR_ID, role: ROLES.ADVISOR, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const duplicateKey = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
const body = { studentId: STUDENT_NUMBER, terms: validTerms };
const submit = () =>
  request(app).post('/api/graduation-plan-submits').set('Authorization', login()).send(body);
const create = () =>
  request(app).post('/api/graduation-plan-drafts').set('Authorization', login()).send(body);

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  GraduationPlan.findOne.mockReturnValue(chain(null));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
});

describe('submitting when the database refuses the write (REQ-107)', () => {
  it('409 when the unique index refuses a second submitted plan created at the same moment', async () => {
    GraduationPlan.create.mockRejectedValue(duplicateKey());
    const res = await submit();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('You already submitted a graduation plan for this student');
  });

  it('409 when the unique index refuses the draft that becomes the submitted plan', async () => {
    GraduationPlan.findOne.mockImplementation((filter) =>
      chain(!filter.$or && filter.status === 'draft' ? draftPlan : null),
    );
    GraduationPlan.findOneAndUpdate.mockRejectedValue(duplicateKey());
    const res = await submit();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('You already submitted a graduation plan for this student');
  });

  it('does not hide any other error of creating the submitted plan', async () => {
    GraduationPlan.create.mockRejectedValue(new Error('the database is down'));
    expect((await submit()).status).toBe(500);
  });

  it('does not hide any other error of turning the draft into the submitted plan', async () => {
    GraduationPlan.findOne.mockImplementation((filter) =>
      chain(!filter.$or && filter.status === 'draft' ? draftPlan : null),
    );
    GraduationPlan.findOneAndUpdate.mockRejectedValue(new Error('the database is down'));
    expect((await submit()).status).toBe(500);
  });
});

describe('creating a draft when the database refuses the write (REQ-103)', () => {
  it('409 when the unique index refuses a second draft created at the same moment', async () => {
    GraduationPlan.create.mockRejectedValue(duplicateKey());
    const res = await create();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('You already have a draft graduation plan for this student');
  });

  it('does not hide any other error of creating the draft', async () => {
    GraduationPlan.create.mockRejectedValue(new Error('the database is down'));
    expect((await create()).status).toBe(500);
  });
});
