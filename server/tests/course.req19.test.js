import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import { ROLES } from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// The models are mocked so these tests need no database and no hard-coded tokens.
vi.mock('../src/models/User.js', () => ({
  default: { findById: vi.fn() },
}));

vi.mock('../src/models/RevokedToken.js', () => ({
  default: { exists: vi.fn() },
}));

vi.mock('../src/models/Course.js', () => ({
  default: {
    find: vi.fn(),
    findById: vi.fn(),
    countDocuments: vi.fn(),
  },
}));

const makeUser = (role) => ({
  _id: '64b000000000000000000001',
  role,
  isActive: true,
});

const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);

const course1 = {
  _id: '64b000000000000000000101',
  code: 'CSEN 102',
  name: 'Introduction to Computer Science',
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  type: 'core',
  majors: ['CS'],
  recommendedSemesters: [{ major: 'CS', semester: 1 }],
  offeringSeasons: ['Winter'],
  prerequisites: [],
};

const course2 = {
  _id: '64b000000000000000000102',
  code: 'CSEN 9001',
  name: 'Sample Elective',
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  type: 'elective',
  majors: ['CS'],
  recommendedSemesters: [{ major: 'CS', semester: 9 }],
  offeringSeasons: ['Winter'],
  prerequisites: [],
};

let sortMock;
let skipMock;
let limitMock;

// Mock the Mongoose chain:
// Course.find().sort().skip().limit()
const mockCourseList = (courses) => {
  limitMock = vi.fn().mockResolvedValue(courses);
  skipMock = vi.fn().mockReturnValue({ limit: limitMock });
  sortMock = vi.fn().mockReturnValue({ skip: skipMock });

  Course.find.mockReturnValue({
    sort: sortMock,
  });
};

// GET /api/courses as the given user
// (no user = no Authorization header).
const get = (url, user) => {
  const req = request(app).get(url);

  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }

  return req;
};

beforeEach(() => {
  vi.clearAllMocks();

  RevokedToken.exists.mockResolvedValue(null);

  mockCourseList([course1, course2]);

  Course.countDocuments.mockResolvedValue(2);

  Course.findById.mockResolvedValue(course1);
});

describe('REQ-19 - GET /api/courses', () => {
  it('1. administrator can view the course catalogue', async () => {
    const res = await get('/api/courses', admin);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([course1, course2]);

    expect(res.body.meta).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      pages: 1,
    });
  });

  it('2. uses page 1 and limit 20 by default', async () => {
    const res = await get('/api/courses', admin);

    expect(res.status).toBe(200);
    expect(res.body.meta.page).toBe(1);
    expect(res.body.meta.limit).toBe(20);
  });

  it('3. sorts courses by code ascending', async () => {
    const res = await get('/api/courses', admin);

    expect(res.status).toBe(200);
    expect(sortMock).toHaveBeenCalledWith({ code: 1 });
  });

  it('4. accepts valid page and limit query parameters', async () => {
    Course.countDocuments.mockResolvedValue(45);

    const res = await get('/api/courses?page=2&limit=10', admin);

    expect(res.status).toBe(200);

    expect(res.body.meta).toEqual({
      page: 2,
      limit: 10,
      total: 45,
      pages: 5,
    });

    expect(skipMock).toHaveBeenCalledWith(10);
    expect(limitMock).toHaveBeenCalledWith(10);
  });

  it('5. invalid page and limit fall back to defaults', async () => {
    const res = await get('/api/courses?page=-5&limit=abc', admin);

    expect(res.status).toBe(200);
    expect(res.body.meta.page).toBe(1);
    expect(res.body.meta.limit).toBe(20);

    expect(skipMock).toHaveBeenCalledWith(0);
    expect(limitMock).toHaveBeenCalledWith(20);
  });

  it('6. includes electives in the same course catalogue', async () => {
    const res = await get('/api/courses', admin);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[1].type).toBe('elective');
  });

  it('7. returns all course fields', async () => {
    const res = await get('/api/courses', admin);

    expect(res.status).toBe(200);

    expect(res.body.data[0]).toMatchObject({
      code: course1.code,
      name: course1.name,
      creditHours: course1.creditHours,
      lectureHours: course1.lectureHours,
      tutorialHours: course1.tutorialHours,
      labHours: course1.labHours,
      type: course1.type,
      majors: course1.majors,
      recommendedSemesters: course1.recommendedSemesters,
      offeringSeasons: course1.offeringSeasons,
      prerequisites: course1.prerequisites,
    });
  });

  it('8. rejects catalogue request without authentication', async () => {
    const res = await get('/api/courses');

    expect(res.status).toBe(401);
    expect(Course.find).not.toHaveBeenCalled();
  });

  it('9. rejects catalogue request from a non-administrator', async () => {
    const res = await get('/api/courses', student);

    expect(res.status).toBe(403);
    expect(Course.find).not.toHaveBeenCalled();
  });

  it('10. administrator can view the details of one course', async () => {
    Course.findById.mockResolvedValue(course1);

    const res = await get(`/api/courses/${course1._id}`, admin);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual(course1);

    expect(Course.findById).toHaveBeenCalledWith(course1._id);
  });

  it('11. returns 404 when the course does not exist', async () => {
    Course.findById.mockResolvedValue(null);

    const res = await get(
      '/api/courses/64b000000000000000000999',
      admin,
    );

    expect(res.status).toBe(404);
  });

  it('12. returns 400 for a malformed course id', async () => {
    const castError = new Error('Cast to ObjectId failed');
    castError.name = 'CastError';

    Course.findById.mockRejectedValue(castError);

    const res = await get('/api/courses/abc', admin);

    expect(res.status).toBe(400);
  });

  it('13. rejects course details request without authentication', async () => {
    const res = await get(`/api/courses/${course1._id}`);

    expect(res.status).toBe(401);
    expect(Course.findById).not.toHaveBeenCalled();
  });

  it('14. rejects course details request from a non-administrator', async () => {
    const res = await get(
      `/api/courses/${course1._id}`,
      student,
    );

    expect(res.status).toBe(403);
    expect(Course.findById).not.toHaveBeenCalled();
  });
});