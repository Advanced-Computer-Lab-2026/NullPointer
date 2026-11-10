import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import { findTermById, findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { allowedCreditHours } from '../src/services/advisingCourses.service.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-063 (choose the mandatory courses) and REQ-073 (the allowance the hours summary uses).
// The models and the term lookup are mocked, so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));

const ADVISOR_ID = '64b000000000000000000011';
const OTHER_ADVISOR_ID = '64b000000000000000000012';
const COORDINATOR_ID = '64b000000000000000000013';
const STUDENT_PROFILE_ID = '64b0000000000000000000b1';
const TERM_ID = '64b0000000000000000000a1';
const SCHEDULE_ID = '64b0000000000000000000c1';
const URL = '/api/advising-courses/students/64-10001';
const MANDATORY_URL = `${URL}/mandatory`;

// A query chain: populate/sort/select return the chain, lean() resolves to `value`.
const chain = (value) => {
  const query = {
    populate: vi.fn(() => query),
    sort: vi.fn(() => query),
    select: vi.fn(() => query),
    lean: vi.fn().mockResolvedValue(value),
  };
  return query;
};
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const advisor = () => tokenFor({ _id: ADVISOR_ID, role: 'advisor', isActive: true });
const coordinator = () => tokenFor({ _id: COORDINATOR_ID, role: 'coordinator', isActive: true });
const advisingStudentToken = () => tokenFor({ _id: STUDENT_PROFILE_ID, role: 'advising_student', isActive: true });

const day = 24 * 3600 * 1000;
const openTerm = {
  _id: TERM_ID,
  academicYear: '2026/2027',
  season: 'Winter',
  advisingDeadline: new Date(Date.now() + 7 * day),
};
const closedTerm = { ...openTerm, advisingDeadline: new Date(Date.now() - day) };

const ahmed = {
  _id: STUDENT_PROFILE_ID,
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 3,
  gpa: 2.1,
  completedHours: 100,
  advisingReasons: [],
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Advisor One', email: 'advisor1@guc.edu.eg' },
};

const rec = (courseCode, status, creditHours = 6) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours,
  academicYear: '2025/2026',
  season: 'Winter',
  sitting: 'regular',
  status,
});
// two mandatory candidates (failed, unattended) and one passed course
const records = [rec('CSEN 301', 'failed', 6), rec('MATH 201', 'unattended', 4), rec('CSEN 201', 'passed')];

const draft = (overrides = {}) => ({
  _id: SCHEDULE_ID,
  student: STUDENT_PROFILE_ID,
  term: TERM_ID,
  status: 'draft',
  entries: [],
  mandatoryCourses: [],
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain(ahmed));
  AcademicRecord.find.mockReturnValue(chain(records));
  MandatoryRemovalRequest.find.mockReturnValue(chain([]));
  AdvisingSchedule.findOne.mockReturnValue(chain(draft()));
  AdvisingSchedule.findOneAndUpdate.mockReturnValue(chain(draft({ mandatoryCourses: ['CSEN 301'] })));
  findOpenAdvisingTerm.mockResolvedValue(openTerm);
  findTermById.mockResolvedValue(openTerm);
});

describe('REQ-063 mandatory candidates and the chosen ones (GET)', () => {
  it('lists the failed and unattended courses with the allowance', async () => {
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.candidates.map((c) => c.courseCode)).toEqual(['CSEN 301', 'MATH 201']);
    expect(data.candidates.every((c) => c.selected === false)).toBe(true);
    expect(data.allowedHours).toBe(34);
    expect(data.mandatoryHours).toBe(0);
    expect(data.isEditable).toBe(true);
    expect(data.term).toMatchObject({ id: TERM_ID, season: 'Winter' });
  });

  it('marks the courses already chosen and adds up their hours', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: ['csen 301'] })));
    const res = await request(app).get(URL).set('Authorization', advisor());
    const byCode = Object.fromEntries(res.body.data.candidates.map((c) => [c.courseCode, c]));
    expect(byCode['CSEN 301'].selected).toBe(true);
    expect(byCode['MATH 201'].selected).toBe(false);
    expect(res.body.data.mandatoryHours).toBe(6);
  });

  it('leaves out a course whose removal was approved and lists it separately', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(
      chain([{ _id: 'r1', courseCode: 'math 201', status: 'approved', reason: 'makeup_eligibility', note: 'ok' }]),
    );
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.candidates.map((c) => c.courseCode)).toEqual(['CSEN 301']);
    expect(res.body.data.removedCourses).toEqual([
      { courseCode: 'MATH 201', courseName: 'MATH 201 name', creditHours: 4 },
    ]);
  });

  it('shows a pending or rejected removal request on the course', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(
      chain([
        { _id: 'r1', courseCode: 'CSEN 301', status: 'pending', reason: 'makeup_eligibility', note: 'eligible' },
        { _id: 'r2', courseCode: 'MATH 201', status: 'rejected', reason: 'restricted_course_pair', note: 'pair', decisionNote: 'Not a restricted pair' },
      ]),
    );
    const res = await request(app).get(URL).set('Authorization', advisor());
    const byCode = Object.fromEntries(res.body.data.candidates.map((c) => [c.courseCode, c]));
    expect(byCode['CSEN 301'].removalRequest).toMatchObject({ status: 'pending' });
    expect(byCode['MATH 201'].removalRequest).toMatchObject({
      status: 'rejected',
      decisionNote: 'Not a restricted pair',
    });
  });

  it('is read-only once the schedule is no longer a draft', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ status: 'ready_for_review' })));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.isEditable).toBe(false);
  });

  it('returns 404 when the student has no schedule yet', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/Create a draft first/);
  });

  it("refuses an advisor for another advisor's student (403)", async () => {
    Student.findOne.mockReturnValue(chain({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(403);
  });

  it('lets a coordinator open any advising student', async () => {
    Student.findOne.mockReturnValue(chain({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(200);
  });

  it('refuses a student and an anonymous caller', async () => {
    expect((await request(app).get(URL).set('Authorization', advisingStudentToken())).status).toBe(403);
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it('rejects a term id that is not an id (400)', async () => {
    const res = await request(app).get(`${URL}?termId=nope`).set('Authorization', advisor());
    expect(res.status).toBe(400);
  });
});

describe('REQ-063 choose the mandatory courses (PUT)', () => {
  const put = (body, auth = advisor()) =>
    request(app).put(MANDATORY_URL).set('Authorization', auth).send(body);

  it('saves the chosen courses in their stored spelling and flags the draft entries', async () => {
    const res = await put({ courseCodes: ['csen 301'] });
    expect(res.status).toBe(200);
    const [filter, update, options] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'draft' });
    expect(update[0].$set.mandatoryCourses).toEqual({ $literal: ['CSEN 301'] });
    expect(update[0].$set.updatedBy).toBe(ADVISOR_ID);
    expect(update[0].$set.entries.$map.input).toBe('$entries');
    expect(options).toMatchObject({ returnDocument: 'after', timestamps: false });
    const chosen = res.body.data.candidates.find((c) => c.courseCode === 'CSEN 301');
    expect(chosen.selected).toBe(true);
    expect(res.body.data.mandatoryHours).toBe(6);
  });

  it('treats the same course twice as one choice', async () => {
    await put({ courseCodes: ['CSEN 301', 'csen 301'] });
    const update = AdvisingSchedule.findOneAndUpdate.mock.calls[0][1];
    expect(update[0].$set.mandatoryCourses).toEqual({ $literal: ['CSEN 301'] });
  });

  it('allows choosing no course at all', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(chain(draft()));
    const res = await put({ courseCodes: [] });
    expect(res.status).toBe(200);
    expect(AdvisingSchedule.findOneAndUpdate.mock.calls[0][1][0].$set.mandatoryCourses).toEqual({ $literal: [] });
  });

  it('refuses a course that is not a mandatory candidate (400)', async () => {
    const res = await put({ courseCodes: ['CSEN 999'] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not a mandatory course/);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a course whose removal was approved (400)', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(
      chain([{ _id: 'r1', courseCode: 'MATH 201', status: 'approved' }]),
    );
    const res = await put({ courseCodes: ['MATH 201'] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/was removed from the mandatory courses/);
  });

  it('refuses a schedule that is not a draft (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ status: 'processed' })));
    const res = await put({ courseCodes: ['CSEN 301'] });
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a change after the advising deadline (403)', async () => {
    findOpenAdvisingTerm.mockResolvedValue(closedTerm);
    const res = await put({ courseCodes: ['CSEN 301'] });
    expect(res.status).toBe(403);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('answers 409 when the draft changed status meanwhile', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await put({ courseCodes: ['CSEN 301'] });
    expect(res.status).toBe(409);
  });

  it('validates the body (400)', async () => {
    expect((await put({})).status).toBe(400);
    expect((await put({ courseCodes: 'CSEN 301' })).status).toBe(400);
  });

  it("refuses an advisor for another advisor's student (403) but lets a coordinator in", async () => {
    Student.findOne.mockReturnValue(chain({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    expect((await put({ courseCodes: ['CSEN 301'] })).status).toBe(403);
    expect((await put({ courseCodes: ['CSEN 301'] }, coordinator())).status).toBe(200);
  });

  it('refuses a student (403)', async () => {
    expect((await put({ courseCodes: [] }, advisingStudentToken())).status).toBe(403);
  });
});

describe('REQ-073 allowed credit hours (the allowance of the hours summary)', () => {
  const hours = (currentSemester, extra = {}) => allowedCreditHours({ currentSemester, ...extra });

  it('follows the semester table', () => {
    expect([3, 4].map((s) => hours(s))).toEqual([34, 34]);
    expect([5, 6].map((s) => hours(s))).toEqual([30, 30]);
    expect(hours(7)).toBe(28);
    expect([8, 9, 10].map((s) => hours(s))).toEqual([24, 24, 24]);
  });

  it('uses the maximum below semester 3 until the PM decides', () => {
    expect(hours(1)).toBe(34);
  });

  it('gives a student on probation 25% fewer hours, rounded up', () => {
    expect(hours(3, { advisingReasons: ['Probation'] })).toBe(26); // 25.5
    expect(hours(5, { advisingReasons: ['Probation'] })).toBe(23); // 22.5
    expect(hours(7, { advisingReasons: ['Probation'] })).toBe(21);
    expect(hours(8, { advisingReasons: ['Probation'] })).toBe(18);
  });

  it('also treats a GPA of 3.70 or above as probation', () => {
    expect(hours(3, { gpa: 3.7 })).toBe(26);
    expect(hours(3, { gpa: 3.69 })).toBe(34);
  });
});
