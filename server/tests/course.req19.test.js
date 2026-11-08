import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import RevokedToken from '../src/models/RevokedToken.js';
import * as constants from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';

// The models are mocked so these tests need no database and no hard-coded tokens.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({
  default: { find: vi.fn(), countDocuments: vi.fn(), findById: vi.fn() },
}));

const { ROLES } = constants;
const MAJOR_LIST = constants.MAJORSCODE ?? constants.MAJORS;
const [major, otherMajor] = MAJOR_LIST;

const makeUser = (role, isActive = true) => ({ _id: '64b000000000000000000001', role, isActive });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);
const coordinator = makeUser(ROLES.COORDINATOR);
const advisor = makeUser(ROLES.ADVISOR);

const COURSE_ID = '64b0000000000000000000c1';

// A complete course as the database returns it.
const coreCourse = {
  _id: COURSE_ID,
  code: 'CSEN 9001',
  name: 'Core Course',
  creditHours: 6,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 2,
  type: 'core',
  majors: [major, otherMajor],
  recommendedSemesters: [
    { major: otherMajor, semester: 5 },
    { major, semester: 7 },
  ],
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: ['CSEN 9000'],
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-02T10:00:00.000Z',
};
const electiveCourse = {
  ...coreCourse,
  _id: '64b0000000000000000000c2',
  code: 'CSEN 9101',
  name: 'Elective Course',
  type: 'elective',
  majors: [major],
  recommendedSemesters: [{ major, semester: 9 }],
  prerequisites: [],
};

// Sets up the chain Course.find().sort().skip().limit() and the total count.
const mockList = (rows = [coreCourse, electiveCourse], total = rows.length) => {
  const limit = vi.fn().mockResolvedValue(rows);
  const skip = vi.fn().mockReturnValue({ limit });
  const sort = vi.fn().mockReturnValue({ skip });
  Course.find.mockReturnValue({ sort });
  Course.countDocuments.mockResolvedValue(total);
  return { sort, skip, limit };
};

// GET as the given user (no user = no Authorization header).
const get = (url, user) => {
  const req = request(app).get(url);
  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }
  return req;
};

let chain;

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  chain = mockList();
  Course.findById.mockResolvedValue(coreCourse);
});

describe('REQ-19 - GET /api/courses and GET /api/courses/:id (view the catalogue)', () => {
  describe('access control', () => {
    it('1. rejects the list without authentication', async () => {
      const res = await get('/api/courses');
      expect(res.status).toBe(401);
      expect(Course.find).not.toHaveBeenCalled();
    });

    it('2. rejects the list with a garbage token', async () => {
      const res = await request(app).get('/api/courses').set('Authorization', 'Bearer abc');
      expect(res.status).toBe(401);
      expect(Course.find).not.toHaveBeenCalled();
    });

    it('3. rejects the list for a student', async () => {
      const res = await get('/api/courses', student);
      expect(res.status).toBe(403);
      expect(Course.find).not.toHaveBeenCalled();
    });

    it('4. rejects the list for a coordinator', async () => {
      const res = await get('/api/courses', coordinator);
      expect(res.status).toBe(403);
    });

    it('5. rejects the list for an advisor', async () => {
      const res = await get('/api/courses', advisor);
      expect(res.status).toBe(403);
    });

    it('6. rejects the details without authentication', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`);
      expect(res.status).toBe(401);
      expect(Course.findById).not.toHaveBeenCalled();
    });

    it('7. rejects the details for a student', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, student);
      expect(res.status).toBe(403);
      expect(Course.findById).not.toHaveBeenCalled();
    });

    it('8. rejects the details for a coordinator', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, coordinator);
      expect(res.status).toBe(403);
    });
  });

  describe('the list response', () => {
    it('9. administrator gets 200 with success, data and meta', async () => {
      const res = await get('/api/courses', admin);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.meta).toBeTypeOf('object');
    });

    it('10. returns the courses found by the model', async () => {
      const res = await get('/api/courses', admin);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data.map((c) => c.code)).toEqual(['CSEN 9001', 'CSEN 9101']);
    });

    it('11. keeps every field of every course, electives included', async () => {
      const res = await get('/api/courses', admin);
      const fields = [
        '_id',
        'code',
        'name',
        'creditHours',
        'lectureHours',
        'tutorialHours',
        'labHours',
        'type',
        'majors',
        'recommendedSemesters',
        'offeringSeasons',
        'prerequisites',
        'createdAt',
        'updatedAt',
      ];
      res.body.data.forEach((course) =>
        fields.forEach((field) => expect(course).toHaveProperty(field)),
      );
      expect(res.body.data.some((c) => c.type === 'elective')).toBe(true);
    });

    it('12. meta defaults to page 1 and limit 20', async () => {
      const res = await get('/api/courses', admin);
      expect(res.body.meta.page).toBe(1);
      expect(res.body.meta.limit).toBe(20);
    });

    it('13. sorts the courses by code ascending', async () => {
      await get('/api/courses', admin);
      expect(chain.sort).toHaveBeenCalledWith({ code: 1 });
    });

    it('14. skips nothing and takes 20 by default', async () => {
      await get('/api/courses', admin);
      expect(chain.skip).toHaveBeenCalledWith(0);
      expect(chain.limit).toHaveBeenCalledWith(20);
    });

    it('15. meta reports the total and the number of pages', async () => {
      chain = mockList([coreCourse], 45);
      const res = await get('/api/courses', admin);
      expect(res.body.meta.total).toBe(45);
      expect(res.body.meta.pages).toBe(3);
    });

    it('16. an empty catalogue returns an empty list, not an error', async () => {
      chain = mockList([], 0);
      const res = await get('/api/courses', admin);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.total).toBe(0);
      expect(res.body.meta.pages).toBe(0);
    });
  });

  describe('pagination', () => {
    it('17. page=2&limit=5 skips 5 and takes 5', async () => {
      const res = await get('/api/courses?page=2&limit=5', admin);
      expect(chain.skip).toHaveBeenCalledWith(5);
      expect(chain.limit).toHaveBeenCalledWith(5);
      expect(res.body.meta.page).toBe(2);
      expect(res.body.meta.limit).toBe(5);
    });

    it('18. page=3&limit=10 skips 20', async () => {
      await get('/api/courses?page=3&limit=10', admin);
      expect(chain.skip).toHaveBeenCalledWith(20);
      expect(chain.limit).toHaveBeenCalledWith(10);
    });

    it('19. 45 courses with limit 20 make 3 pages', async () => {
      chain = mockList([coreCourse], 45);
      const res = await get('/api/courses?limit=20', admin);
      expect(res.body.meta.pages).toBe(3);
    });

    it('20. exactly 20 courses with limit 20 make 1 page', async () => {
      chain = mockList([coreCourse], 20);
      const res = await get('/api/courses', admin);
      expect(res.body.meta.pages).toBe(1);
    });

    it('21. 21 courses with limit 20 make 2 pages', async () => {
      chain = mockList([coreCourse], 21);
      const res = await get('/api/courses', admin);
      expect(res.body.meta.pages).toBe(2);
    });

    it('22. a page beyond the last page returns 200 with an empty list', async () => {
      chain = mockList([], 2);
      const res = await get('/api/courses?page=9999', admin);
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.page).toBe(9999);
      expect(res.body.meta.total).toBe(2);
    });

    it('23. page=0 falls back to page 1', async () => {
      const res = await get('/api/courses?page=0', admin);
      expect(res.body.meta.page).toBe(1);
      expect(chain.skip).toHaveBeenCalledWith(0);
    });

    it('24. a negative page falls back to page 1', async () => {
      const res = await get('/api/courses?page=-3', admin);
      expect(res.body.meta.page).toBe(1);
    });

    it('25. a page that is not a number falls back to page 1', async () => {
      const res = await get('/api/courses?page=abc', admin);
      expect(res.body.meta.page).toBe(1);
    });

    it('26. limit=0 falls back to 20', async () => {
      const res = await get('/api/courses?limit=0', admin);
      expect(res.body.meta.limit).toBe(20);
    });

    it('27. a negative limit falls back to 20', async () => {
      const res = await get('/api/courses?limit=-5', admin);
      expect(res.body.meta.limit).toBe(20);
    });

    it('28. a limit that is not a number falls back to 20', async () => {
      const res = await get('/api/courses?limit=abc', admin);
      expect(res.body.meta.limit).toBe(20);
    });

    it('29. limit=1000 is not capped', async () => {
      const res = await get('/api/courses?limit=1000', admin);
      expect(res.body.meta.limit).toBe(1000);
      expect(chain.limit).toHaveBeenCalledWith(1000);
    });

    it('30. limit=100000 is not capped either', async () => {
      const res = await get('/api/courses?limit=100000', admin);
      expect(res.body.meta.limit).toBe(100000);
    });

    it('31. empty page and limit values use the defaults', async () => {
      const res = await get('/api/courses?page=&limit=', admin);
      expect(res.body.meta.page).toBe(1);
      expect(res.body.meta.limit).toBe(20);
    });

    it('32. a decimal limit is cut to a whole number', async () => {
      const res = await get('/api/courses?limit=2.9', admin);
      expect(res.body.meta.limit).toBe(2);
    });
  });

  describe('no filters', () => {
    it('33. unknown query parameters are ignored (find gets no filter)', async () => {
      const res = await get('/api/courses?foo=bar&type=elective&q=zzz', admin);
      expect(res.status).toBe(200);
      expect(Course.find).toHaveBeenCalledWith();
    });

    it('34. the total is counted without a filter', async () => {
      await get('/api/courses?type=elective', admin);
      expect(Course.countDocuments).toHaveBeenCalledWith();
    });

    it('35. sort, skip and limit are each used exactly once', async () => {
      await get('/api/courses', admin);
      expect(chain.sort).toHaveBeenCalledTimes(1);
      expect(chain.skip).toHaveBeenCalledTimes(1);
      expect(chain.limit).toHaveBeenCalledTimes(1);
    });
  });

  describe('course details', () => {
    it('36. administrator gets 200 and the course', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, admin);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.code).toBe('CSEN 9001');
      expect(Array.isArray(res.body.data)).toBe(false);
    });

    it('37. looks the course up by the id in the URL', async () => {
      await get(`/api/courses/${COURSE_ID}`, admin);
      expect(Course.findById).toHaveBeenCalledWith(COURSE_ID);
    });

    it('38. returns an elective with its type', async () => {
      Course.findById.mockResolvedValue(electiveCourse);
      const res = await get(`/api/courses/${electiveCourse._id}`, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.type).toBe('elective');
    });

    it('39. returns the recommended semester of each major', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, admin);
      expect(res.body.data.recommendedSemesters).toEqual([
        { major: otherMajor, semester: 5 },
        { major, semester: 7 },
      ]);
    });

    it('40. returns the prerequisites and the offering seasons', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, admin);
      expect(res.body.data.prerequisites).toEqual(['CSEN 9000']);
      expect(res.body.data.offeringSeasons).toEqual(['Winter', 'Spring']);
    });

    it('41. returns credit, lecture, tutorial and lab hours', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, admin);
      const { creditHours, lectureHours, tutorialHours, labHours } = res.body.data;
      expect([creditHours, lectureHours, tutorialHours, labHours]).toEqual([6, 2, 2, 2]);
    });

    it('42. an unknown id returns 404 Course not found', async () => {
      Course.findById.mockResolvedValue(null);
      const res = await get('/api/courses/64b0000000000000000000ff', admin);
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Course not found');
    });

    it('43. a malformed id returns 400 (the database reports a cast error)', async () => {
      Course.findById.mockRejectedValue(
        Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError', path: '_id' }),
      );
      const res = await get('/api/courses/abc', admin);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Invalid _id');
    });

    it('44. viewing the details does not run the list queries', async () => {
      await get(`/api/courses/${COURSE_ID}`, admin);
      expect(Course.find).not.toHaveBeenCalled();
      expect(Course.countDocuments).not.toHaveBeenCalled();
    });

    it('45. a database error on the details returns 500', async () => {
      Course.findById.mockRejectedValue(new Error('db down'));
      const res = await get(`/api/courses/${COURSE_ID}`, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });
  });

  describe('other cases', () => {
    it('46. rejects the list for an inactive administrator', async () => {
      const res = await get('/api/courses', makeUser(ROLES.ADMINISTRATOR, false));
      expect(res.status).toBe(401);
      expect(Course.find).not.toHaveBeenCalled();
    });

    it('47. rejects the list for a token that was logged out', async () => {
      RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
      const res = await get('/api/courses', admin);
      expect(res.status).toBe(401);
    });

    it('48. a database error on the list returns 500', async () => {
      Course.countDocuments.mockRejectedValue(new Error('db down'));
      const res = await get('/api/courses', admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it('49. the list runs one find and one count', async () => {
      await get('/api/courses', admin);
      expect(Course.find).toHaveBeenCalledTimes(1);
      expect(Course.countDocuments).toHaveBeenCalledTimes(1);
    });

    it('50. rejects the details for an inactive administrator', async () => {
      const res = await get(`/api/courses/${COURSE_ID}`, makeUser(ROLES.ADMINISTRATOR, false));
      expect(res.status).toBe(401);
      expect(Course.findById).not.toHaveBeenCalled();
    });
  });
});
