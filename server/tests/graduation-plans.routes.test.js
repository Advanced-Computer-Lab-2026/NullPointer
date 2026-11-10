import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';

// REQ-103 (create a graduation plan) and REQ-104 (update a draft plan). Like the other route tests, the models are
// mocked, so no database is needed; the services, the rules and the credit-hour limit are the real ones. Every test
// builds its own courses, student, records and exit exam request below.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), findById: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));

const BASE = '/api/graduation-plans';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const ADVISOR_ID = id(0x901);
const OTHER_ADVISOR_ID = id(0x902);
const STUDENT_ID = id(0x501);
const PLAN_ID = id(0x701);
const EXIT_EXAM_ID = id(0x801);
const STUDENT_NUMBER = '64-10001';

// A query chain whose populate() and sort() return itself and whose lean() resolves to `value`.
const chain = (value) => {
  const query = { populate: () => query, sort: () => query, lean: async () => value };
  return query;
};

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

// ---- fixtures ----

// The student: an advising CS student in his last year, assigned to ADVISOR_ID, not on probation (limit 24 a term).
const student = {
  _id: STUDENT_ID,
  studentId: STUDENT_NUMBER,
  major: 'CS',
  currentSemester: 9,
  gpa: 2,
  completedHours: 100,
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
};

const catalogueCourse = (code, creditHours, offeringSeasons, prerequisites = []) => ({
  code,
  name: `${code} name`,
  type: 'core',
  majors: ['CSEN'],
  creditHours,
  recommendedSemesters: [{ major: 'CSEN', semester: 9 }],
  prerequisites,
  offeringSeasons,
});

const ALL_SEASONS = ['Winter', 'Spring', 'Summer'];

// CSEN 301 is passed. Left to plan: 801 (6 h), 802 (6 h, needs 801, not given in Winter), 803 (4 h, failed), 804 (5 h).
const catalogue = [
  catalogueCourse('CSEN 301', 6, ['Winter', 'Spring']),
  catalogueCourse('CSEN 801', 6, ['Winter', 'Spring']),
  catalogueCourse('CSEN 802', 6, ['Spring', 'Summer'], ['CSEN 801']),
  catalogueCourse('CSEN 803', 4, ['Winter', 'Spring']),
  catalogueCourse('CSEN 804', 5, ALL_SEASONS),
];

const record = (courseCode, status, creditHours = 6) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours,
  academicYear: '2025/2026',
  season: 'Winter',
  sitting: 'regular',
  status,
  ...(status === 'passed' ? { grade: 'B', gradePoint: 2 } : {}),
  ...(status === 'failed' ? { grade: 'F', gradePoint: 5 } : {}),
});
const records = [record('CSEN 301', 'passed'), record('CSEN 803', 'failed', 4)];

const winter = (...courseCodes) => ({ season: 'Winter', courseCodes });
const spring = (...courseCodes) => ({ season: 'Spring', courseCodes });

// A complete, valid choice for the fixtures above.
const validTerms = [winter('CSEN 801', 'CSEN 803', 'CSEN 804'), spring('CSEN 802')];

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  AcademicRecord.find.mockReturnValue(chain(records));
  Course.find.mockReturnValue(chain(catalogue));
  GraduationPlan.findOne.mockReturnValue(chain(null));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  GraduationPlan.create.mockImplementation(async (doc) => ({ _id: PLAN_ID, ...doc }));
});

const post = (auth, body) => request(app).post(BASE).set('Authorization', auth).send(body);
const patch = (auth, planId, body) =>
  request(app).patch(`${BASE}/${planId}`).set('Authorization', auth).send(body);

describe('POST /api/graduation-plans (REQ-103)', () => {
  it('saves a draft: at most 3 terms, every course once, the reply shape { success, data }', async () => {
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ status: 'draft', exitExamRequest: null });
    expect(res.body.data.terms.length).toBeLessThanOrEqual(3);
    expect(res.body.data.terms).toEqual([
      {
        order: 1,
        season: 'Winter',
        courseCodes: ['CSEN 801', 'CSEN 803', 'CSEN 804'],
        creditHours: 15,
      },
      { order: 2, season: 'Spring', courseCodes: ['CSEN 802'], creditHours: 6 },
    ]);
    const placed = res.body.data.terms.flatMap((t) => t.courseCodes);
    expect(new Set(placed).size).toBe(placed.length);
    expect(GraduationPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        student: STUDENT_ID,
        advisor: ADVISOR_ID,
        status: 'draft',
        history: [
          expect.objectContaining({ status: 'draft', by: ADVISOR_ID, note: 'Plan created' }),
        ],
      }),
    );
  });

  it('works out order and credit hours itself and ignores the ones sent', async () => {
    const terms = [
      { ...winter('CSEN 801', 'CSEN 803', 'CSEN 804'), order: 7, creditHours: 99 },
      { ...spring('CSEN 802'), creditHours: 1 },
    ];
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms });

    expect(res.status).toBe(201);
    expect(res.body.data.terms.map((t) => [t.order, t.creditHours])).toEqual([
      [1, 15],
      [2, 6],
    ]);
  });

  it('401 without a login', async () => {
    const res = await request(app)
      .post(BASE)
      .send({ studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(401);
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
    '403 for a %s',
    async (role) => {
      const res = await post(login(role), { studentId: STUDENT_NUMBER, terms: validTerms });
      expect(res.status).toBe(403);
      expect(GraduationPlan.create).not.toHaveBeenCalled();
    },
  );

  it('403 for a student assigned to another advisor', async () => {
    Student.findOne.mockReturnValue(
      chain({ ...student, advisor: { _id: OTHER_ADVISOR_ID, fullName: 'Omar Fathy' } }),
    );
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(
      'You can only create graduation plans for advising students assigned to you',
    );
    expect(GraduationPlan.create).not.toHaveBeenCalled();
  });

  it('404 for an unknown student', async () => {
    Student.findOne.mockReturnValue(chain(null));
    const res = await post(login(ROLES.ADVISOR), { studentId: '64-99999', terms: validTerms });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Student not found');
  });

  it('400 for a student with no declared major', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, major: undefined }));
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(
      'Remaining courses cannot be listed until the student has a declared major.',
    );
  });

  it('400 for a student with no remaining courses', async () => {
    AcademicRecord.find.mockReturnValue(
      chain(
        ['CSEN 301', 'CSEN 801', 'CSEN 802', 'CSEN 803', 'CSEN 804'].map((code) =>
          record(code, 'passed'),
        ),
      ),
    );
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('This student has no remaining courses');
  });

  it('400 when a remaining course is not assigned, and names it', async () => {
    const res = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [winter('CSEN 801', 'CSEN 803'), spring('CSEN 802')],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain(
      'these remaining courses are not assigned to a term: CSEN 804',
    );
    expect(GraduationPlan.create).not.toHaveBeenCalled();
  });

  it('400 for a course not offered in its season', async () => {
    const res = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [winter('CSEN 801', 'CSEN 802', 'CSEN 803', 'CSEN 804')],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('CSEN 802 is not offered in Winter');
  });

  it('400 for a prerequisite order problem', async () => {
    const res = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [winter('CSEN 803', 'CSEN 804'), spring('CSEN 801', 'CSEN 802')],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('CSEN 802 must come after its prerequisite CSEN 801');
  });

  it('400 for hours above the limit (24 for a student not on probation)', async () => {
    Course.find.mockReturnValue(
      chain([
        ...catalogue,
        catalogueCourse('CSEN 811', 12, ALL_SEASONS),
        catalogueCourse('CSEN 812', 12, ALL_SEASONS),
      ]),
    );
    const res = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [
        winter('CSEN 801', 'CSEN 803', 'CSEN 804', 'CSEN 811', 'CSEN 812'),
        spring('CSEN 802'),
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Winter has 39 credit hours, above the limit of 24');
  });

  it('uses the lower limit of a student on probation (18 hours a term)', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, gpa: 3.9 }));
    Course.find.mockReturnValue(chain([...catalogue, catalogueCourse('CSEN 811', 6, ALL_SEASONS)]));
    const res = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [winter('CSEN 801', 'CSEN 803', 'CSEN 804', 'CSEN 811'), spring('CSEN 802')],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Winter has 21 credit hours, above the limit of 18');
  });

  it('409 for a second draft of the same advisor and student', async () => {
    GraduationPlan.findOne.mockReturnValue(chain({ _id: PLAN_ID }));
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('You already have a draft graduation plan for this student');
    expect(GraduationPlan.create).not.toHaveBeenCalled();
  });

  it('409 when two requests at the same moment reach the unique draft index', async () => {
    GraduationPlan.create.mockRejectedValue(
      Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
    );
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(409);
  });

  it('lets an approved exit exam replace the failed course and links the request', async () => {
    ExitExamRequest.findOne.mockReturnValue(chain({ _id: EXIT_EXAM_ID, courseCode: 'CSEN 803' }));
    const res = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [winter('CSEN 801', 'CSEN 804'), spring('CSEN 802')],
    });

    expect(res.status).toBe(201);
    expect(res.body.data.terms.flatMap((t) => t.courseCodes)).not.toContain('CSEN 803');
    expect(String(res.body.data.exitExamRequest)).toBe(String(EXIT_EXAM_ID));
    expect(GraduationPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({ exitExamRequest: EXIT_EXAM_ID }),
    );
  });

  it('does not link the exit exam when the failed course is placed anyway', async () => {
    ExitExamRequest.findOne.mockReturnValue(chain({ _id: EXIT_EXAM_ID, courseCode: 'CSEN 803' }));
    const res = await post(login(ROLES.ADVISOR), { studentId: STUDENT_NUMBER, terms: validTerms });
    expect(res.status).toBe(201);
    expect(res.body.data.exitExamRequest).toBeNull();
  });

  it('ignores an approved exit exam for a course that is not failed', async () => {
    ExitExamRequest.findOne.mockReturnValue(chain({ _id: EXIT_EXAM_ID, courseCode: 'CSEN 804' }));

    // CSEN 804 was not failed, so it may not stay unassigned...
    const left = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: [winter('CSEN 801', 'CSEN 803'), spring('CSEN 802')],
    });
    expect(left.status).toBe(400);
    expect(left.body.message).toContain('not assigned to a term: CSEN 804');

    // ...and when it is placed, the plan is saved without linking the request.
    const placed = await post(login(ROLES.ADVISOR), {
      studentId: STUDENT_NUMBER,
      terms: validTerms,
    });
    expect(placed.status).toBe(201);
    expect(placed.body.data.exitExamRequest).toBeNull();
  });

  describe('the body is validated', () => {
    const send = (body) => post(login(ROLES.ADVISOR), body);

    it('400 without a student', async () => {
      const res = await send({ terms: validTerms });
      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({
        path: 'studentId',
        message: 'Choose the student to plan for',
      });
    });

    it('400 without terms or with an empty list', async () => {
      expect((await send({ studentId: STUDENT_NUMBER })).status).toBe(400);
      expect((await send({ studentId: STUDENT_NUMBER, terms: [] })).status).toBe(400);
    });

    it('400 for more than three terms', async () => {
      const res = await send({
        studentId: STUDENT_NUMBER,
        terms: [
          winter('CSEN 801'),
          spring('CSEN 802'),
          { season: 'Summer', courseCodes: ['CSEN 804'] },
          winter('CSEN 803'),
        ],
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0].message).toContain('at most 3 terms');
    });

    it('400 for a season that is not Winter, Spring or Summer', async () => {
      const res = await send({
        studentId: STUDENT_NUMBER,
        terms: [{ season: 'Autumn', courseCodes: ['CSEN 801'] }],
      });
      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({ path: 'terms.0.season' });
    });

    it('400 for a term without courses or with a malformed course code', async () => {
      expect((await send({ studentId: STUDENT_NUMBER, terms: [winter()] })).status).toBe(400);
      const bad = await send({ studentId: STUDENT_NUMBER, terms: [winter('not a code')] });
      expect(bad.status).toBe(400);
      expect(bad.body.details[0].message).toBe('Course codes look like CSEN 601');
    });
  });
});

// ---- the draft saved earlier, opened for editing (REQ-103 and REQ-104) ----

const getDraft = (auth, studentRef) =>
  request(app).get(`${BASE}/draft/${studentRef}`).set('Authorization', auth);

describe('GET /api/graduation-plans/draft/:studentId', () => {
  const saved = {
    _id: PLAN_ID,
    student: STUDENT_ID,
    advisor: ADVISOR_ID,
    status: 'draft',
    terms: [{ order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 }],
    history: [{ status: 'draft', note: 'Plan created' }],
  };

  it('answers the draft this advisor saved for the student, so it can be edited', async () => {
    GraduationPlan.findOne.mockReturnValue(chain(saved));
    const res = await getDraft(login(ROLES.ADVISOR), STUDENT_NUMBER);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(String(res.body.data.plan._id)).toBe(String(PLAN_ID));
    expect(res.body.data.plan.terms).toEqual(saved.terms);
    // Only this advisor's draft of this student: another advisor's draft is never returned.
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'draft',
    });
  });

  it('answers null when there is no draft yet', async () => {
    const res = await getDraft(login(ROLES.ADVISOR), STUDENT_NUMBER);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ plan: null });
  });

  it('401 without a login', async () => {
    expect((await request(app).get(`${BASE}/draft/${STUDENT_NUMBER}`)).status).toBe(401);
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
    '403 for a %s',
    async (role) => {
      expect((await getDraft(login(role), STUDENT_NUMBER)).status).toBe(403);
      expect(GraduationPlan.findOne).not.toHaveBeenCalled();
    },
  );

  it('403 for a student assigned to another advisor, and no plan is looked up', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, advisor: { _id: OTHER_ADVISOR_ID } }));
    expect((await getDraft(login(ROLES.ADVISOR), STUDENT_NUMBER)).status).toBe(403);
    expect(GraduationPlan.findOne).not.toHaveBeenCalled();
  });

  it('404 for an unknown student and 400 for a student that is not an ID', async () => {
    Student.findOne.mockReturnValue(chain(null));
    expect((await getDraft(login(ROLES.ADVISOR), '64-99999')).status).toBe(404);
    expect((await getDraft(login(ROLES.ADVISOR), 'someone')).status).toBe(400);
  });
});

// ---- the approved exit exam, shown on the create page (REQ-103) ----

const get = (auth, studentRef) =>
  request(app).get(`${BASE}/exit-exam/${studentRef}`).set('Authorization', auth);

describe('GET /api/graduation-plans/exit-exam/:studentId (REQ-103)', () => {
  const approved = {
    _id: EXIT_EXAM_ID,
    courseCode: 'CSEN 803',
    reason: 'Failed the course once',
    status: 'approved',
    decidedAt: new Date('2026-10-14T12:00:00Z'),
    responseNote: 'Approved',
    history: [{ status: 'pending' }],
  };

  it('answers the approved exit exam of the student, without its history', async () => {
    ExitExamRequest.findOne.mockReturnValue(chain(approved));
    const res = await get(login(ROLES.ADVISOR), STUDENT_NUMBER);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.exitExam).toMatchObject({
      courseCode: 'CSEN 803',
      reason: 'Failed the course once',
      responseNote: 'Approved',
    });
    expect(res.body.data.exitExam.history).toBeUndefined();
    expect(ExitExamRequest.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'approved',
    });
  });

  it('answers null when the student has no approved exit exam', async () => {
    const res = await get(login(ROLES.ADVISOR), STUDENT_NUMBER);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ exitExam: null });
  });

  it('accepts a Student _id as well as a student ID', async () => {
    const res = await get(login(ROLES.ADVISOR), String(STUDENT_ID));
    expect(res.status).toBe(200);
    expect(Student.findOne).toHaveBeenCalledWith({ _id: String(STUDENT_ID) });
  });

  it('401 without a login', async () => {
    expect((await request(app).get(`${BASE}/exit-exam/${STUDENT_NUMBER}`)).status).toBe(401);
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
    '403 for a %s',
    async (role) => {
      expect((await get(login(role), STUDENT_NUMBER)).status).toBe(403);
      expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
    },
  );

  it('403 for a student assigned to another advisor', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await get(login(ROLES.ADVISOR), STUDENT_NUMBER);
    expect(res.status).toBe(403);
    expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
  });

  it('404 for an unknown student', async () => {
    Student.findOne.mockReturnValue(chain(null));
    expect((await get(login(ROLES.ADVISOR), '64-99999')).status).toBe(404);
  });

  it('400 for a student that is not an ID', async () => {
    const res = await get(login(ROLES.ADVISOR), 'someone');
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('studentId');
  });
});

// ---- REQ-104 ----

const draftPlan = {
  _id: PLAN_ID,
  student: STUDENT_ID,
  advisor: ADVISOR_ID,
  status: 'draft',
  terms: [],
  history: [],
};

describe('PATCH /api/graduation-plans/:id (REQ-104)', () => {
  beforeEach(() => {
    GraduationPlan.findById.mockReturnValue(chain(draftPlan));
    // The update answers with the plan as it is after the change.
    GraduationPlan.findOneAndUpdate.mockImplementation(async (filter, update) => ({
      ...draftPlan,
      terms: update.$set.terms,
      history: [update.$push.history],
    }));
  });

  it('replaces the terms and adds the history entry "Plan updated"', async () => {
    const res = await patch(login(ROLES.ADVISOR), PLAN_ID, {
      terms: [winter('CSEN 801', 'CSEN 804'), spring('CSEN 802', 'CSEN 803')],
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.terms).toEqual([
      { order: 1, season: 'Winter', courseCodes: ['CSEN 801', 'CSEN 804'], creditHours: 11 },
      { order: 2, season: 'Spring', courseCodes: ['CSEN 802', 'CSEN 803'], creditHours: 10 },
    ]);
    // Only a draft of this advisor can change, and the history grows by one entry.
    const [filter, update] = GraduationPlan.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: PLAN_ID, advisor: ADVISOR_ID, status: 'draft' });
    expect(update.$push.history).toMatchObject({
      status: 'draft',
      by: ADVISOR_ID,
      note: 'Plan updated',
    });
    expect(res.body.data.history).toHaveLength(1);
    expect(res.body.data.history[0].note).toBe('Plan updated');
  });

  it('accepts an unfinished draft: only some courses, or no term at all', async () => {
    const some = await patch(login(ROLES.ADVISOR), PLAN_ID, { terms: [winter('CSEN 801')] });
    expect(some.status).toBe(200);
    expect(some.body.data.terms).toEqual([
      { order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 },
    ]);

    const none = await patch(login(ROLES.ADVISOR), PLAN_ID, { terms: [] });
    expect(none.status).toBe(200);
    expect(none.body.data.terms).toEqual([]);
  });

  it('409 when the plan is not a draft any more, and nothing is changed', async () => {
    GraduationPlan.findById.mockReturnValue(chain({ ...draftPlan, status: 'submitted' }));
    const res = await patch(login(ROLES.ADVISOR), PLAN_ID, { terms: validTerms });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('A submitted plan can no longer be updated');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('409 when the plan was submitted a moment after it was read', async () => {
    GraduationPlan.findOneAndUpdate.mockResolvedValue(null);
    const res = await patch(login(ROLES.ADVISOR), PLAN_ID, { terms: validTerms });
    expect(res.status).toBe(409);
  });

  it('404 when another advisor tries to update it (a draft is private)', async () => {
    const res = await patch(login(ROLES.ADVISOR, OTHER_ADVISOR_ID), PLAN_ID, { terms: validTerms });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Graduation plan not found');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('404 for a plan that does not exist', async () => {
    GraduationPlan.findById.mockReturnValue(chain(null));
    const res = await patch(login(ROLES.ADVISOR), id(0x999), { terms: validTerms });
    expect(res.status).toBe(404);
  });

  it('400 for an id that is not an id', async () => {
    const res = await patch(login(ROLES.ADVISOR), 'not-an-id', { terms: validTerms });
    expect(res.status).toBe(400);
    expect(res.body.details[0]).toMatchObject({
      path: 'id',
      message: 'Graduation plan is not a valid id',
    });
  });

  it('401 without a login', async () => {
    const res = await request(app).patch(`${BASE}/${PLAN_ID}`).send({ terms: validTerms });
    expect(res.status).toBe(401);
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
    '403 for a %s',
    async (role) => {
      const res = await patch(login(role), PLAN_ID, { terms: validTerms });
      expect(res.status).toBe(403);
      expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('400 for an invalid term', async () => {
    const res = await patch(login(ROLES.ADVISOR), PLAN_ID, {
      terms: [{ season: 'Autumn', courseCodes: ['CSEN 801'] }],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('400 when no terms are sent at all', async () => {
    expect((await patch(login(ROLES.ADVISOR), PLAN_ID, {})).status).toBe(400);
  });

  it('400 when the choice breaks a rule (a course that is not remaining)', async () => {
    const res = await patch(login(ROLES.ADVISOR), PLAN_ID, { terms: [winter('CSEN 999')] });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('CSEN 999 is not a remaining course of this student');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('400 for a prerequisite problem, even in an unfinished draft', async () => {
    const res = await patch(login(ROLES.ADVISOR), PLAN_ID, { terms: [spring('CSEN 802')] });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain(
      'CSEN 802 needs CSEN 801, which is not placed in an earlier term',
    );
  });
});
