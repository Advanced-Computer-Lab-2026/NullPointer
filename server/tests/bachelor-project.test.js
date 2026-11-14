import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { signToken } from '../src/utils/jwt.js';
import {
  ENGLISH_COURSE_CODES,
  evaluateBachelorProject,
  checkProjectCourses,
  courseGroup,
  createBachelorProject,
  getBachelorProjectView,
} from '../src/services/bachelorProject.service.js';
import {
  allowedCreditHours,
  getCreditHourAllowance,
  isOnProbation,
} from '../src/services/creditRules.service.js';
import { ROLES } from '../src/config/constants.js';


// REQ-059: bachelor-project eligibility. The rule is a pure function, so no database is needed.
const REQUIRED = ['CSEN 101', 'CSEN 102', 'MATH 201', 'PHYS 101'];
const passedAll = (codes) => codes.map((courseCode) => ({ courseCode, status: 'passed' }));
const english = () => passedAll(ENGLISH_COURSE_CODES);
const evaluate = (records, requiredCodes = [...REQUIRED, ...ENGLISH_COURSE_CODES]) =>
  evaluateBachelorProject({ requiredCodes, records });

describe('evaluateBachelorProject (REQ-059)', () => {
  it('is eligible when semesters 1-6 and all English courses are passed', () => {
    const result = evaluate([...passedAll(REQUIRED), ...english()]);
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it.each([1, 2])('stays eligible with %i failed courses when English is complete', (count) => {
    const failed = REQUIRED.slice(0, count).map((courseCode) => ({ courseCode, status: 'failed' }));
    const result = evaluate([...failed, ...passedAll(REQUIRED.slice(count)), ...english()]);
    expect(result.eligible).toBe(true);
    expect(result.failedCourses).toHaveLength(count);
  });

  it('is not eligible with three failed courses', () => {
    const failed = REQUIRED.slice(0, 3).map((courseCode) => ({ courseCode, status: 'failed' }));
    const result = evaluate([...failed, ...passedAll(REQUIRED.slice(3)), ...english()]);
    expect(result.eligible).toBe(false);
    expect(result.failedCourses).toHaveLength(3);
    expect(result.reasons[0]).toMatch(/3 failed courses/);
  });

  it('is not eligible when a course was never taken or is unattended', () => {
    const result = evaluate([...passedAll(REQUIRED.slice(1)), ...english()]);
    expect(result.eligible).toBe(false);
    expect(result.incompleteCourses).toEqual([REQUIRED[0]]);
  });

  it.each(ENGLISH_COURSE_CODES)('is not eligible when %s is not passed', (missing) => {
    const records = [...passedAll(REQUIRED), ...passedAll(ENGLISH_COURSE_CODES.filter((c) => c !== missing))];
    const result = evaluate(records);
    expect(result.eligible).toBe(false);
    expect(result.missingEnglishCourses).toEqual([missing]);
  });

  it('is not eligible when an English course is failed, even with only one failure overall', () => {
    const records = [
      ...passedAll(REQUIRED),
      ...passedAll(ENGLISH_COURSE_CODES.filter((c) => c !== 'RPW 401')),
      { courseCode: 'RPW 401', status: 'failed' },
    ];
    const result = evaluate(records);
    expect(result.eligible).toBe(false);
    expect(result.missingEnglishCourses).toEqual(['RPW 401']);
  });

  it('does not count an English course twice (English list and semesters 1-6 list)', () => {
    const records = [...passedAll(REQUIRED), ...passedAll(ENGLISH_COURSE_CODES.filter((c) => c !== 'AS 102')), { courseCode: 'AS 102', status: 'failed' }];
    const result = evaluate(records);
    expect(result.failedCourses).toEqual([]);
    expect(result.missingEnglishCourses).toEqual(['AS 102']);
  });

  it('counts a course failed first and passed in a makeup as passed', () => {
    const records = [
      { courseCode: 'CSEN 101', status: 'failed' },
      { courseCode: 'CSEN 101', status: 'passed' },
      ...passedAll(REQUIRED.slice(1)),
      ...english(),
    ];
    const result = evaluate(records);
    expect(result.eligible).toBe(true);
    expect(result.failedCourses).toEqual([]);
  });

  it('matches course codes without regard to case or spaces around them', () => {
    const result = evaluate([...passedAll(REQUIRED.map((c) => ` ${c.toLowerCase()} `)), ...english()]);
    expect(result.eligible).toBe(true);
  });

  it('lists every reason when several rules are broken', () => {
    const result = evaluate([]);
    expect(result.eligible).toBe(false);
    expect(result.reasons).toHaveLength(2); // English not passed, courses not completed
  });
});

// REQ-059: the allowance table and the probation rule.
describe('credit-hour allowance (REQ-059)', () => {
  const at = (currentSemester, gpa = 2) => ({ currentSemester, gpa });

  it.each([
    [3, 34],
    [4, 34],
    [5, 30],
    [6, 30],
    [7, 28],
    [8, 24],
    [11, 24],
  ])('gives semester %i a standard allowance of %i hours', (semester, hours) => {
    expect(allowedCreditHours(at(semester))).toBe(hours);
  });

  it.each([1, 2])('gives semester %i no allowance', (semester) => {
    expect(allowedCreditHours(at(semester))).toBeNull();
  });

  it('treats GPA 3.70 as probation and 3.69 as not', () => {
    expect(isOnProbation({ gpa: 3.7 })).toBe(true);
    expect(isOnProbation({ gpa: 3.69 })).toBe(false);
    expect(isOnProbation({})).toBe(false);
  });

  it.each([
    [3, 26], // 34 -> 25.5 -> 26
    [5, 23], // 30 -> 22.5 -> 23
    [7, 21], // 28 -> 21
    [8, 18], // 24 -> 18
  ])('cuts a probation student in semester %i to %i hours (25%%, rounded up)', (semester, hours) => {
    expect(allowedCreditHours(at(semester, 3.7))).toBe(hours);
  });

  it('says a probation student cannot receive an increase', () => {
    expect(getCreditHourAllowance(at(4, 3.9))).toEqual({
      hours: 26,
      standardHours: 34,
      onProbation: true,
      canReceiveIncrease: false,
    });
    expect(getCreditHourAllowance(at(4, 2)).canReceiveIncrease).toBe(true);
  });
});

// REQ-060: bachelor project endpoints and rules

vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
// the rules stay real; only the functions that read the database are replaced
vi.mock('../src/services/bachelorProject.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getBachelorProjectEligibility: vi.fn(),
  getBachelorProjectView: vi.fn(),
  createBachelorProject: vi.fn(),
}));

const makeUser = (role) => ({
  _id: '64b000000000000000000001',
  email: 'user@guc.edu.eg',
  fullName: 'Test User',
  role,
  isActive: true,
});

const call = (method, path, user, body) => {
  User.findById.mockResolvedValue(user);
  const req = request(app)[method](path).set('Authorization', `Bearer ${signToken(user)}`);
  return body ? req.send(body) : req;
};

const GOOD_BODY = { studentId: '64-10001', season: 'Winter', courseIds: ['64b0000000000000000000c1'] };

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  getBachelorProjectView.mockResolvedValue({ eligibility: { eligible: true } });
  createBachelorProject.mockResolvedValue({ id: 'p1' });
});

describe('bachelor project endpoints (REQ-060)', () => {
  it('rejects requests without a token', async () => {
    expect((await request(app).get('/api/bachelor-projects/64-10001')).status).toBe(401);
    expect((await request(app).post('/api/bachelor-projects').send(GOOD_BODY)).status).toBe(401);
  });

  it.each([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])('refuses a %s', async (role) => {
    expect((await call('get', '/api/bachelor-projects/64-10001', makeUser(role))).status).toBe(403);
    expect((await call('post', '/api/bachelor-projects', makeUser(role), GOOD_BODY)).status).toBe(403);
    expect(createBachelorProject).not.toHaveBeenCalled();
  });

  it.each([ROLES.ADVISOR, ROLES.COORDINATOR])('lets a %s read a student', async (role) => {
    const user = makeUser(role);
    const res = await call('get', '/api/bachelor-projects/64-10001?season=Winter', user);
    expect(res.status).toBe(200);
    expect(getBachelorProjectView).toHaveBeenCalledWith(user, '64-10001', expect.anything());
  });

  it.each([
    ['a student ID in the wrong format', { ...GOOD_BODY, studentId: 'abc' }],
    ['a season that is not Winter or Spring', { ...GOOD_BODY, season: 'Summer' }],
    ['a missing season', { studentId: '64-10001' }],
    ['a course id that is not valid', { ...GOOD_BODY, courseIds: ['abc'] }],
  ])('rejects %s', async (_label, body) => {
    const res = await call('post', '/api/bachelor-projects', makeUser(ROLES.ADVISOR), body);
    expect(res.status).toBe(400);
    expect(createBachelorProject).not.toHaveBeenCalled();
  });

  it('adds the project for an advisor', async () => {
    const user = makeUser(ROLES.ADVISOR);
    const res = await call('post', '/api/bachelor-projects', user, GOOD_BODY);
    expect(res.status).toBe(201);
    expect(createBachelorProject).toHaveBeenCalledWith(
      user,
      expect.objectContaining({ studentId: '64-10001', season: 'Winter' }),
    );
  });
});

describe('project course rules (REQ-060)', () => {
  const course = (code, name, type) => ({ _id: code, code, name, type });

  it('treats German, Seminar and the management courses as humanities, even when typed core', () => {
    expect(courseGroup(course('DE 101', 'German 1', 'huma'))).toBe('humanities');
    expect(courseGroup(course('CSEN 1004', 'Seminar', 'core'))).toBe('humanities');
    expect(courseGroup(course('MNGT 601', 'Introduction to Management', 'core'))).toBe('humanities');
    expect(courseGroup(course('HUMA 1001', 'Project Management', 'huma'))).toBe('humanities');
  });

  it('accepts two core and two humanities courses', () => {
    const { problems, items } = checkProjectCourses([
      course('A 101', 'Software Engineering', 'core'),
      course('B 101', 'Operating Systems', 'core'),
      course('DE 101', 'German 1', 'huma'),
      course('CSEN 1004', 'Seminar', 'core'),
    ]);
    expect(problems).toEqual([]);
    expect(items).toHaveLength(4);
  });

  it('refuses a third core course, a third humanities course and any other course', () => {
    expect(
      checkProjectCourses([course('A 1', 'X', 'core'), course('B 1', 'Y', 'core'), course('C 1', 'Z', 'core')])
        .problems[0],
    ).toMatch(/At most 2 core/);
    expect(
      checkProjectCourses([
        course('DE 101', 'German 1', 'huma'),
        course('DE 202', 'German 2', 'huma'),
        course('HUMA 1001', 'Project Management', 'huma'),
      ]).problems[0],
    ).toMatch(/At most 2 humanities/);
    expect(checkProjectCourses([course('CSEN 801', 'Machine Learning', 'elective')]).problems).toHaveLength(1);
    expect(checkProjectCourses([course('HUMA 101', 'Ethics in Technology', 'huma')]).problems).toHaveLength(1);
  });
});