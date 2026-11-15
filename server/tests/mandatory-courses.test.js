import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import { findTermById, findOpenAdvisingTerm } from '../src/services/termLookup.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import {
  creditHourBlockers,
  mandatoryCourseIssues,
  mandatoryFirstProblem,
  scheduleHours,
} from '../src/services/advisingCourses.service.js';
import { signToken } from '../src/utils/jwt.js';
import { bachelorTermOf } from '../src/services/bachelorTerm.js';

// REQ-063 (choose the mandatory courses) and REQ-073 (the allowance the hours summary uses).
// The models and the term lookup are mocked, so these tests need no database.
// REQ-060: no student here has a bachelor term (bachelorTerm.js reads BachelorProject, which is not mocked)
vi.mock('../src/services/bachelorTerm.js', async (importOriginal) => ({
  ...(await importOriginal()),
  bachelorTermOf: vi.fn(async () => null),
}));
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));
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
    // the update is a pipeline: Mongoose 9 throws "Cannot pass an array to query updates" without updatePipeline
    expect(options).toMatchObject({ returnDocument: 'after', timestamps: false, updatePipeline: true });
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
  // The allowance is allowedCreditHours() of REQ-059 (creditRules.service.js), so the editor and the advising
  // summary always show the same number.
  const allowanceOf = async (student) => {
    Student.findOne.mockReturnValue(chain({ ...ahmed, ...student }));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    return res.body.data.allowedHours;
  };

  it('follows the semester table', async () => {
    expect(await allowanceOf({ currentSemester: 5 })).toBe(30);
    expect(await allowanceOf({ currentSemester: 8 })).toBe(24);
  });

  it('is empty when the semester has no allowance (semesters 1 and 2)', async () => {
    expect(await allowanceOf({ currentSemester: 2 })).toBeNull();
  });

  it('gives a student with a GPA of 3.70 or above 25% fewer hours, rounded up', async () => {
    expect(await allowanceOf({ currentSemester: 3, gpa: 3.7 })).toBe(26);
  });

  it('does not reduce it for the advising reason alone, like the advising summary', async () => {
    expect(await allowanceOf({ currentSemester: 3, gpa: 2.1, advisingReasons: ['probation'] })).toBe(34);
  });
});

describe('REQ-063 hours above the allowance block processing', () => {
  // two offerings: CSEN 301 (6 hours, two slots picked) and MATH 201 (4 hours)
  const catalogue = {
    offeringsById: new Map([
      ['o1', { _id: 'o1', course: 'c1' }],
      ['o2', { _id: 'o2', course: 'c2' }],
    ]),
    coursesById: new Map([
      ['c1', { _id: 'c1', code: 'CSEN 301', creditHours: 6 }],
      ['c2', { _id: 'c2', code: 'MATH 201', creditHours: 4 }],
    ]),
  };
  const schedule = draft({
    entries: [
      { offering: 'o1', courseCode: 'CSEN 301' },
      { offering: 'o1', courseCode: 'CSEN 301' },
      { offering: 'o2', courseCode: 'MATH 201' },
    ],
  });
  const student = (currentSemester, gpa = 2.1) => ({ ...ahmed, currentSemester, gpa });
  const approved = (...hours) =>
    ExtraHoursRequest.find.mockReturnValue(chain(hours.map((totalHours) => ({ totalHours }))));

  it('counts each course once, however many slots it has', () => {
    expect(scheduleHours(schedule, catalogue)).toBe(10);
  });

  it('does not block a schedule within the allowance and does not look for extra hours', async () => {
    expect(await creditHourBlockers(student(3), schedule, catalogue)).toEqual([]);
    expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
  });

  it('blocks hours above the allowance without approved extra hours', async () => {
    approved();
    const big = {
      offeringsById: catalogue.offeringsById,
      coursesById: new Map([
        ['c1', { _id: 'c1', code: 'CSEN 301', creditHours: 20 }],
        ['c2', { _id: 'c2', code: 'MATH 201', creditHours: 10 }],
      ]),
    };
    const issues = await creditHourBlockers(student(8), schedule, big); // 30 hours, 24 allowed
    expect(issues).toEqual([
      expect.objectContaining({ code: 'CREDIT_HOURS_OVER', message: expect.stringMatching(/30 hours but 24/) }),
    ]);
    expect(ExtraHoursRequest.find).toHaveBeenCalledWith(
      {
        student: STUDENT_PROFILE_ID,
        term: TERM_ID,
        status: 'approved',
        'settlement.status': { $nin: ['refunded', 'cancelled'] },
      },
      'totalHours',
    );
  });

  it('accepts the hours covered by approved extra hours', async () => {
    approved(4, 2);
    const big = {
      offeringsById: catalogue.offeringsById,
      coursesById: new Map([
        ['c1', { _id: 'c1', code: 'CSEN 301', creditHours: 20 }],
        ['c2', { _id: 'c2', code: 'MATH 201', creditHours: 10 }],
      ]),
    };
    expect(await creditHourBlockers(student(8), schedule, big)).toEqual([]);
  });

  it('does not check a semester without an allowance', async () => {
    expect(await creditHourBlockers(student(1), schedule, catalogue)).toEqual([]);
  });
});

describe('REQ-061/063 mandatory courses come first and stay in the schedule', () => {
  // CSEN 301 and MATH 201 are mandatory; CSEN 401 is another course. PHYS 101 is mandatory but not offered this term.
  const offering = (id, courseId, extra = {}) => [id, { _id: id, course: courseId, term: TERM_ID, isPublished: true, ...extra }];
  const catalogue = {
    offeringsById: new Map([offering('o1', 'c1'), offering('o2', 'c2'), offering('o3', 'c3')]),
    coursesById: new Map([
      ['c1', { _id: 'c1', code: 'CSEN 301' }],
      ['c2', { _id: 'c2', code: 'MATH 201' }],
      ['c3', { _id: 'c3', code: 'CSEN 401' }],
    ]),
    mandatory: [{ courseCode: 'CSEN 301' }, { courseCode: 'MATH 201' }, { courseCode: 'PHYS 101' }],
  };
  const term = { _id: TERM_ID };
  const entry = (courseCode, offeringId) => ({ courseCode, offering: offeringId });

  it('refuses to add another course before the mandatory ones are chosen', () => {
    const message = mandatoryFirstProblem(draft(), term, [entry('CSEN 401', 'o3')], catalogue);
    expect(message).toMatch(/Choose the mandatory courses before adding CSEN 401: CSEN 301, MATH 201/);
    expect(message).not.toMatch(/PHYS 101/); // not offered, so it cannot be required
  });

  it('allows the mandatory courses themselves, and another course once they are chosen', () => {
    expect(mandatoryFirstProblem(draft(), term, [entry('CSEN 301', 'o1')], catalogue)).toBeNull();
    const chosen = draft({ mandatoryCourses: ['CSEN 301', 'MATH 201'] });
    expect(mandatoryFirstProblem(chosen, term, [entry('CSEN 401', 'o3')], catalogue)).toBeNull();
  });

  it('never refuses a course that was already in the draft, so courses can still be removed', () => {
    const old = draft({ entries: [entry('CSEN 401', 'o3'), entry('MATH 201', 'o2')] });
    expect(mandatoryFirstProblem(old, term, [entry('CSEN 401', 'o3')], catalogue)).toBeNull();
  });

  it('blocks marking ready while a mandatory course is left out or has no slots', () => {
    const schedule = draft({ mandatoryCourses: ['CSEN 301'], entries: [entry('CSEN 401', 'o3')] });
    expect(mandatoryCourseIssues(schedule, term, catalogue)).toEqual([
      { code: 'MANDATORY_LEFT_OUT', message: 'MATH 201 is mandatory: include it in the schedule or request its removal' },
      { code: 'MANDATORY_NO_SLOTS', message: 'CSEN 301 is a mandatory course: pick its slots' },
    ]);
  });

  it('has no issue when every offered mandatory course is chosen and picked', () => {
    const schedule = draft({
      mandatoryCourses: ['CSEN 301', 'MATH 201'],
      entries: [entry('CSEN 301', 'o1'), entry('MATH 201', 'o2')],
    });
    expect(mandatoryCourseIssues(schedule, term, catalogue)).toEqual([]);
  });
});

// REQ-060: the hours summary of the bachelor term shows the project's hours and its courses
// (docs/schema.md, "Bachelor term"); a normal term has no bachelorProject.
describe('REQ-073 hours in the bachelor term (REQ-060)', () => {
  afterEach(() => bachelorTermOf.mockResolvedValue(null));

  it('has no bachelor project in a normal term', async () => {
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.bachelorProject).toBeNull();
  });

  it('gives the project hours and its courses in the bachelor term', async () => {
    bachelorTermOf.mockResolvedValue({
      projectId: 'p1',
      projectHours: 20,
      courseCodes: ['CSEN 301'],
      requestStatus: 'approved',
      approved: true,
      allowedCodes: ['CSEN 301'],
    });
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.bachelorProject).toMatchObject({
      courseCode: 'CSEN 6801',
      projectHours: 20,
      courseCodes: ['CSEN 301'],
      approved: true,
    });
    expect(bachelorTermOf).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ _id: TERM_ID }));
  });
});
