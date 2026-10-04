import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { ROLES, COURSE_TYPES, SEASONS, MAJORSCODE } from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// The models are mocked so these tests need no database and no hard-coded tokens.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({
  default: { exists: vi.fn(), find: vi.fn(), create: vi.fn() },
}));

const makeUser = (role) => ({ _id: '64b000000000000000000001', role, isActive: true });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);

const major = MAJORSCODE[0];
const season = SEASONS[0];

const validCourse = {
  code: 'CSEN 9001',
  name: 'REQ-18 Automated Test Course',
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  type: 'core',
  majors: [major],
  recommendedSemesters: [{ major, semester: 5 }],
  offeringSeasons: [season],
  prerequisites: [],
};

// POST /api/courses as the given user (no user = no Authorization header).
const post = (body, user) => {
  const req = request(app).post('/api/courses');
  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }
  return req.send(body);
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Course.exists.mockResolvedValue(null); // no duplicate by default
  Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([]) }); // no existing courses by default
  Course.create.mockImplementation(async (data) => data);
});

describe('REQ-18 - POST /api/courses', () => {
  it('1. administrator can create a valid course', async () => {
    const res = await post(validCourse, admin);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.code).toBe(validCourse.code);
    expect(Course.create).toHaveBeenCalledTimes(1);
  });

  it('2. rejects request without authentication', async () => {
    const res = await post(validCourse);
    expect(res.status).toBe(401);
    expect(Course.create).not.toHaveBeenCalled();
  });

  it('3. rejects logged-in non-administrator', async () => {
    const res = await post(validCourse, student);
    expect(res.status).toBe(403);
    expect(Course.create).not.toHaveBeenCalled();
  });

  it('4. rejects missing required name', async () => {
    const { name, ...data } = validCourse;
    const res = await post(data, admin);
    expect(res.status).toBe(400);
  });

  it('5. rejects invalid course code format', async () => {
    const res = await post({ ...validCourse, code: 'wrong-code' }, admin);
    expect(res.status).toBe(400);
  });

  it('6. rejects duplicate course code with 409', async () => {
    Course.exists.mockResolvedValue({ _id: 'x' });
    const res = await post(validCourse, admin);
    expect(res.status).toBe(409);
    expect(Course.create).not.toHaveBeenCalled();
  });

  it('7. rejects invalid course type', async () => {
    const res = await post({ ...validCourse, type: 'invalid-type' }, admin);
    expect(res.status).toBe(400);
  });

  it('8. rejects invalid major', async () => {
    const res = await post({ ...validCourse, majors: ['INVALID_MAJOR'] }, admin);
    expect(res.status).toBe(400);
  });

  it('9. rejects duplicate majors', async () => {
    const res = await post({ ...validCourse, majors: [major, major] }, admin);
    expect(res.status).toBe(400);
  });

  it('10. rejects a core course without recommended semester', async () => {
    const res = await post({ ...validCourse, type: 'core', recommendedSemesters: [] }, admin);
    expect(res.status).toBe(400);
  });

  it('11. rejects recommended semester using an unselected major', async () => {
    const otherMajor = MAJORSCODE.find((m) => m !== major);
    const res = await post(
      { ...validCourse, majors: [major], recommendedSemesters: [{ major: otherMajor, semester: 5 }] },
      admin,
    );
    expect(res.status).toBe(400);
  });

  it('12. rejects recommended semester greater than 10', async () => {
    const res = await post({ ...validCourse, recommendedSemesters: [{ major, semester: 11 }] }, admin);
    expect(res.status).toBe(400);
  });

  it('13. rejects duplicate offering seasons', async () => {
    const res = await post({ ...validCourse, offeringSeasons: [season, season] }, admin);
    expect(res.status).toBe(400);
  });

  it('14. rejects negative credit hours', async () => {
    const res = await post({ ...validCourse, creditHours: -1 }, admin);
    expect(res.status).toBe(400);
  });

  it('15. rejects negative lecture hours', async () => {
    const res = await post({ ...validCourse, lectureHours: -1 }, admin);
    expect(res.status).toBe(400);
  });

  it('16. rejects course using itself as prerequisite', async () => {
    const res = await post({ ...validCourse, prerequisites: [validCourse.code] }, admin);
    expect(res.status).toBe(400);
  });

  it('17. rejects prerequisite that does not exist', async () => {
    const res = await post({ ...validCourse, prerequisites: ['CSEN 9002'] }, admin);
    expect(res.status).toBe(400);
    expect(Course.create).not.toHaveBeenCalled();
  });

  it('18. creates course when prerequisite exists', async () => {
    Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([{ code: 'CSEN 9002' }]) });
    const res = await post({ ...validCourse, prerequisites: ['CSEN 9002'] }, admin);
    expect(res.status).toBe(201);
  });

  it('19. defaults omitted lecture/tutorial/lab hours to zero', async () => {
    const { lectureHours, tutorialHours, labHours, ...data } = validCourse;
    const res = await post(data, admin);
    expect(res.status).toBe(201);
    expect(res.body.data.lectureHours).toBe(0);
    expect(res.body.data.tutorialHours).toBe(0);
    expect(res.body.data.labHours).toBe(0);
  });

  it('20. strips unknown fields before saving', async () => {
    const res = await post({ ...validCourse, somethingRandom: 'should disappear' }, admin);
    expect(res.status).toBe(201);
    expect(res.body.data.somethingRandom).toBeUndefined();
    expect(Course.create.mock.calls[0][0].somethingRandom).toBeUndefined();
  });
});
