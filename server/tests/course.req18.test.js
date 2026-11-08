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
  default: { exists: vi.fn(), find: vi.fn(), create: vi.fn() },
}));

const { ROLES, SEASONS } = constants;
// The list of course majors. It is read from the constants file, so no major name is typed in this test.
const MAJOR_LIST = constants.MAJORSCODE ?? constants.MAJORS;
const [major, otherMajor] = MAJOR_LIST;
const season = SEASONS[0];
// How the service asks MongoDB for codes: "CSEN 100" and "csen 100" are the same course.
const IGNORE_CASE = { collation: { locale: 'en', strength: 2 } };

// Makes Course.find answer like the database: only the stored courses whose code was asked for, in any case.
const storedCourses = (...codes) =>
  Course.find.mockImplementation((filter) => ({
    select: vi
      .fn()
      .mockResolvedValue(
        codes
          .filter((code) =>
            filter.code.$in.some((asked) => asked.toLowerCase() === code.toLowerCase()),
          )
          .map((code) => ({ _id: code, code })),
      ),
  }));

const makeUser = (role, isActive = true) => ({ _id: '64b000000000000000000001', role, isActive });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);
const coordinator = makeUser(ROLES.COORDINATOR);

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

// A copy of the valid course without one field.
const without = (key) => {
  const { [key]: _removed, ...rest } = validCourse;
  return rest;
};

// Checks a rejected request: 400, an error body, the field is named, and nothing is saved.
const expectRejected = (res, text) => {
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
  if (text) expect(JSON.stringify(res.body)).toContain(text);
  expect(Course.create).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([]) }); // no existing courses by default (no duplicate)
  Course.create.mockImplementation(async (data) => data);
});

describe('REQ-18 - POST /api/courses (create a course)', () => {
  describe('access control', () => {
    it('1. rejects a request without authentication', async () => {
      const res = await post(validCourse);
      expect(res.status).toBe(401);
      expect(Course.create).not.toHaveBeenCalled();
    });

    it('2. rejects a logged-in student', async () => {
      const res = await post(validCourse, student);
      expect(res.status).toBe(403);
      expect(Course.create).not.toHaveBeenCalled();
    });

    it('3. rejects a coordinator (staff, but not an administrator)', async () => {
      const res = await post(validCourse, coordinator);
      expect(res.status).toBe(403);
      expect(Course.create).not.toHaveBeenCalled();
    });

    it('4. rejects a token that was logged out', async () => {
      RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
      const res = await post(validCourse, admin);
      expect(res.status).toBe(401);
      expect(Course.create).not.toHaveBeenCalled();
    });
  });

  describe('valid courses', () => {
    it('5. administrator can create a valid course', async () => {
      const res = await post(validCourse, admin);
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.code).toBe(validCourse.code);
      expect(Course.create).toHaveBeenCalledTimes(1);
    });

    it('6. creates an elective that has a recommended semester', async () => {
      const res = await post({ ...validCourse, code: 'CSEN 9101', type: 'elective' }, admin);
      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('elective');
    });

    it('7. creates a huma course that has a recommended semester', async () => {
      const res = await post({ ...validCourse, code: 'HUMA 1001', type: 'huma' }, admin);
      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('huma');
    });

    it('8. creates a course with a different semester for each major', async () => {
      const res = await post(
        {
          ...validCourse,
          majors: [major, otherMajor],
          recommendedSemesters: [
            { major: otherMajor, semester: 5 },
            { major, semester: 7 },
          ],
        },
        admin,
      );
      expect(res.status).toBe(201);
      expect(Course.create.mock.calls[0][0].recommendedSemesters).toHaveLength(2);
    });

    it('9. requires lecture, tutorial and lab hours', async () => {
      const { lectureHours, tutorialHours, labHours, ...data } = validCourse;
      const res = await post(data, admin);
      expectRejected(res, 'lectureHours');
      expect(JSON.stringify(res.body)).toContain('tutorialHours');
      expect(JSON.stringify(res.body)).toContain('labHours');
    });

    it('10. saves an empty prerequisites list when prerequisites are omitted', async () => {
      const res = await post(without('prerequisites'), admin);
      expect(res.status).toBe(201);
      expect(Course.create.mock.calls[0][0].prerequisites).toEqual([]);
    });

    it('11. trims spaces around the code and the name before saving', async () => {
      const res = await post(
        { ...validCourse, code: ' CSEN 9001 ', name: '  Spaced Name  ' },
        admin,
      );
      expect(res.status).toBe(201);
      const saved = Course.create.mock.calls[0][0];
      expect(saved.code).toBe('CSEN 9001');
      expect(saved.name).toBe('Spaced Name');
      expect(Course.find).toHaveBeenCalledWith({ code: { $in: ['CSEN 9001'] } }, null, IGNORE_CASE);
    });

    it('12. converts numeric strings to numbers', async () => {
      const res = await post(
        {
          ...validCourse,
          creditHours: '4',
          lectureHours: '2',
          recommendedSemesters: [{ major, semester: '5' }],
        },
        admin,
      );
      expect(res.status).toBe(201);
      const saved = Course.create.mock.calls[0][0];
      expect(saved.creditHours).toBe(4);
      expect(saved.lectureHours).toBe(2);
      expect(saved.recommendedSemesters[0].semester).toBe(5);
    });

    it('13. strips unknown fields before saving', async () => {
      const res = await post(
        { ...validCourse, somethingRandom: 'should disappear', _id: '64b000000000000000000099' },
        admin,
      );
      expect(res.status).toBe(201);
      expect(res.body.data.somethingRandom).toBeUndefined();
      expect(Course.create.mock.calls[0][0].somethingRandom).toBeUndefined();
      expect(Course.create.mock.calls[0][0]._id).toBeUndefined();
    });

    it('14. creates a course when its prerequisite exists', async () => {
      storedCourses('CSEN 9002');
      const res = await post({ ...validCourse, prerequisites: ['CSEN 9002'] }, admin);
      expect(res.status).toBe(201);
      expect(Course.find).toHaveBeenCalledWith({ code: { $in: ['CSEN 9002'] } }, null, IGNORE_CASE);
    });

    it('15. accepts the semester boundaries 1 and 10', async () => {
      const res = await post(
        {
          ...validCourse,
          majors: [major, otherMajor],
          recommendedSemesters: [
            { major, semester: 1 },
            { major: otherMajor, semester: 10 },
          ],
        },
        admin,
      );
      expect(res.status).toBe(201);
    });
  });

  describe('duplicate code', () => {
    it('16. rejects a duplicate course code with 409', async () => {
      Course.find.mockReturnValue({
        select: vi.fn().mockResolvedValue([{ _id: 'x', code: 'CSEN 9001' }]),
      });
      const res = await post(validCourse, admin);
      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(Course.create).not.toHaveBeenCalled();
    });
  });

  describe('missing fields', () => {
    it('17. rejects a missing code', async () => {
      expectRejected(await post(without('code'), admin), 'code');
    });

    it('18. rejects a missing name', async () => {
      expectRejected(await post(without('name'), admin), 'name');
    });

    it('19. rejects a missing creditHours', async () => {
      expectRejected(await post(without('creditHours'), admin), 'creditHours');
    });

    it('20. rejects a missing type', async () => {
      expectRejected(await post(without('type'), admin), 'type');
    });

    it('21. rejects a missing majors list', async () => {
      expectRejected(await post(without('majors'), admin), 'majors');
    });

    it('22. rejects missing recommendedSemesters', async () => {
      expectRejected(await post(without('recommendedSemesters'), admin), 'recommendedSemesters');
    });

    it('23. rejects missing offeringSeasons', async () => {
      expectRejected(await post(without('offeringSeasons'), admin), 'offeringSeasons');
    });

    it('24. rejects an empty body and names every required field', async () => {
      const res = await post({}, admin);
      expectRejected(res);
      const text = JSON.stringify(res.body.details);
      [
        'code',
        'name',
        'creditHours',
        'type',
        'majors',
        'recommendedSemesters',
        'offeringSeasons',
      ].forEach((field) => expect(text).toContain(field));
    });
  });

  describe('invalid values', () => {
    it('25. rejects a code without a space', async () => {
      expectRejected(await post({ ...validCourse, code: 'CSEN102' }, admin), 'code');
    });

    it('26. rejects a lowercase code', async () => {
      expectRejected(await post({ ...validCourse, code: 'csen 10d2' }, admin), 'code');
    });

    it('27. rejects a code with a slash', async () => {
      expectRejected(await post({ ...validCourse, code: 'CSEN/DMET 101' }, admin), 'code');
    });

    it('28. rejects the placeholder code xxxx', async () => {
      expectRejected(await post({ ...validCourse, code: 'xxxx' }, admin), 'code');
    });

    it('29. rejects an empty name', async () => {
      expectRejected(await post({ ...validCourse, name: '' }, admin), 'name');
    });

    it('30. rejects negative credit hours', async () => {
      expectRejected(await post({ ...validCourse, creditHours: -1 }, admin), 'creditHours');
    });

    it('31. rejects credit hours that are not a number', async () => {
      expectRejected(await post({ ...validCourse, creditHours: 'abc' }, admin), 'creditHours');
    });

    it('32. rejects negative lecture hours', async () => {
      expectRejected(await post({ ...validCourse, lectureHours: -1 }, admin), 'lectureHours');
    });

    it('33. rejects hours that do not add up to credit hours', async () => {
      expectRejected(await post({ ...validCourse, labHours: 1 }, admin), 'hours must add up');
    });

    it('34. rejects an invalid course type', async () => {
      expectRejected(await post({ ...validCourse, type: 'invalid-type' }, admin), 'type');
    });

    it('34. rejects a course with two majors but only one recommended semester', async () => {
      const res = await post(
        {
          ...validCourse,
          majors: [major, otherMajor],
          recommendedSemesters: [{ major, semester: 5 }],
        },
        admin,
      );
      expectRejected(res, 'Every selected major needs a recommended semester');
    });

    it('35. rejects an empty majors list', async () => {
      expectRejected(await post({ ...validCourse, majors: [] }, admin), 'majors');
    });

    it('36. rejects an invalid major', async () => {
      expectRejected(await post({ ...validCourse, majors: ['INVALID_MAJOR'] }, admin), 'majors');
    });

    it('37. rejects duplicate majors', async () => {
      expectRejected(await post({ ...validCourse, majors: [major, major] }, admin), 'majors');
    });

    it('38. rejects a core course with an empty recommendedSemesters list', async () => {
      expectRejected(
        await post({ ...validCourse, type: 'core', recommendedSemesters: [] }, admin),
        'recommendedSemesters',
      );
    });

    it('39. rejects an elective with an empty recommendedSemesters list (every type needs one)', async () => {
      expectRejected(
        await post({ ...validCourse, type: 'elective', recommendedSemesters: [] }, admin),
        'recommendedSemesters',
      );
    });

    it('40. rejects a huma course with no recommendedSemesters (every type needs one)', async () => {
      expectRejected(
        await post({ ...without('recommendedSemesters'), type: 'huma' }, admin),
        'recommendedSemesters',
      );
    });

    it('41. rejects semester 0', async () => {
      expectRejected(
        await post({ ...validCourse, recommendedSemesters: [{ major, semester: 0 }] }, admin),
        'recommendedSemesters',
      );
    });

    it('42. rejects a recommended semester greater than 10', async () => {
      expectRejected(
        await post({ ...validCourse, recommendedSemesters: [{ major, semester: 11 }] }, admin),
        'recommendedSemesters',
      );
    });

    it('43. rejects the same major twice in recommendedSemesters', async () => {
      const res = await post(
        {
          ...validCourse,
          recommendedSemesters: [
            { major, semester: 1 },
            { major, semester: 2 },
          ],
        },
        admin,
      );
      expectRejected(res, 'recommendedSemesters');
    });

    it('44. rejects a recommended semester that uses an unselected major', async () => {
      const res = await post(
        {
          ...validCourse,
          majors: [major],
          recommendedSemesters: [{ major: otherMajor, semester: 5 }],
        },
        admin,
      );
      expectRejected(res, 'selected majors');
    });

    it('45. rejects duplicate offering seasons', async () => {
      expectRejected(
        await post({ ...validCourse, offeringSeasons: [season, season] }, admin),
        'offeringSeasons',
      );
    });

    it('46. rejects an invalid offering season', async () => {
      expectRejected(
        await post({ ...validCourse, offeringSeasons: ['Fall'] }, admin),
        'offeringSeasons',
      );
    });

    it('47. rejects an empty offeringSeasons list', async () => {
      expectRejected(await post({ ...validCourse, offeringSeasons: [] }, admin), 'offeringSeasons');
    });

    it('48. rejects a course that uses itself as a prerequisite', async () => {
      expectRejected(
        await post({ ...validCourse, prerequisites: [validCourse.code] }, admin),
        'own prerequisite',
      );
    });

    it('49. rejects a prerequisite that does not exist', async () => {
      const res = await post({ ...validCourse, prerequisites: ['CSEN 9002'] }, admin);
      expectRejected(res, 'not found');
      expect(JSON.stringify(res.body)).toContain('CSEN 9002');
    });

    it('50. rejects duplicate prerequisites', async () => {
      expectRejected(
        await post({ ...validCourse, prerequisites: ['CSEN 9002', 'CSEN 9002'] }, admin),
        'prerequisites',
      );
    });
  });

  describe('codes are compared without regard to case', () => {
    it('51. looks codes up with a case-insensitive collation', async () => {
      await post(validCourse, admin);
      expect(Course.find.mock.calls[0][2]).toEqual(IGNORE_CASE);
    });

    it('52. rejects a code that differs from an existing one only in case (409)', async () => {
      Course.find.mockReturnValue({
        select: vi.fn().mockResolvedValue([{ _id: 'x', code: 'CSEN 9001' }]),
      });
      const res = await post({ ...validCourse, code: 'csen 9001' }, admin);
      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('A course with code csen 9001 already exists (as CSEN 9001)');
      expect(Course.create).not.toHaveBeenCalled();
    });

    it('53. saves a prerequisite typed in another case under its stored spelling', async () => {
      storedCourses('CSEN 9002');
      const res = await post({ ...validCourse, prerequisites: ['csen 9002'] }, admin);
      expect(res.status).toBe(201);
      expect(Course.create.mock.calls[0][0].prerequisites).toEqual(['CSEN 9002']);
    });

    it('54. saves one prerequisite when the same code is listed in two cases', async () => {
      storedCourses('CSEN 9002');
      const res = await post({ ...validCourse, prerequisites: ['CSEN 9002', 'csen 9002'] }, admin);
      expect(res.status).toBe(201);
      expect(Course.create.mock.calls[0][0].prerequisites).toEqual(['CSEN 9002']);
    });

    it('55. rejects a course that is its own prerequisite written in another case', async () => {
      expectRejected(
        await post({ ...validCourse, prerequisites: ['csen 9001'] }, admin),
        'own prerequisite',
      );
    });

    it('56. names the prerequisite as typed when it exists in no case', async () => {
      const res = await post({ ...validCourse, prerequisites: ['csen 9999'] }, admin);
      expectRejected(res, 'csen 9999');
    });
  });

  describe('credit hours are at least 1', () => {
    it('57. rejects credit hours of 0', async () => {
      expectRejected(await post({ ...validCourse, creditHours: 0 }, admin), 'creditHours');
    });

    it('58. rejects credit hours between 0 and 1', async () => {
      expectRejected(await post({ ...validCourse, creditHours: 0.5 }, admin), 'creditHours');
    });

    it('59. accepts credit hours of exactly 1', async () => {
      const res = await post(
        { ...validCourse, creditHours: 1, lectureHours: 1, tutorialHours: 0, labHours: 0 },
        admin,
      );
      expect(res.status).toBe(201);
      expect(Course.create.mock.calls[0][0].creditHours).toBe(1);
    });
  });
});
