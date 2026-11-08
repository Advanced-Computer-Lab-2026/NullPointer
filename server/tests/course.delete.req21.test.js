import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import RevokedToken from '../src/models/RevokedToken.js';
import * as constants from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';
import { cannotDeleteMessage } from '../src/services/course.service.js';

// The models are mocked so these tests need no database and no hard-coded tokens.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), deleteOne: vi.fn() },
}));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { aggregate: vi.fn() } }));

const { ROLES } = constants;
// The majors are read from the constants file, so no major name is typed in this test.
const [major] = constants.MAJORSCODE ?? constants.MAJORS;

const makeUser = (role, isActive = true) => ({ _id: '64b000000000000000000001', role, isActive });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);
const coordinator = makeUser(ROLES.COORDINATOR);
const advisor = makeUser(ROLES.ADVISOR);
const inactiveAdmin = makeUser(ROLES.ADMINISTRATOR, false);

const COURSE_ID = '64b0000000000000000000c1';
const CODE = 'CSEN 9001';
// Codes are compared without regard to case: "csen 9001" and "CSEN 9001" are the same course.
const IGNORE_CASE = { collation: { locale: 'en', strength: 2 } };

// The three reasons, exactly as the service words them.
const PREREQUISITE = 'it is a prerequisite of other courses';
const OFFERINGS = 'it is used in course offerings';
const RECORDS = 'it appears in academic records (transcripts)';

// A course document as Mongoose returns it (only the fields the delete reads, plus a few it must ignore).
const makeDoc = (overrides = {}) => ({
  _id: COURSE_ID,
  code: CODE,
  name: 'Course To Delete',
  type: 'core',
  majors: [major],
  prerequisites: [],
  ...overrides,
});

let doc;

// What uses the course. Course.find answers the prerequisite lookup, Offering.find the offerings (with their term
// populated) and AcademicRecord.aggregate the records already grouped per term.
const usedAsPrerequisiteBy = (courses) =>
  Course.find.mockReturnValue({
    select: vi.fn(() => ({ sort: vi.fn().mockResolvedValue(courses) })),
  });
const offeredIn = (terms) =>
  Offering.find.mockReturnValue({
    select: vi.fn(() => ({ populate: vi.fn().mockResolvedValue(terms.map((term) => ({ term }))) })),
  });
const recordedIn = (groups) =>
  AcademicRecord.aggregate.mockResolvedValue(
    groups.map(([academicYear, season, count]) => ({ _id: { academicYear, season }, count })),
  );
const other = (index) => ({ code: `CSEN ${9100 + index}`, name: `Course ${index}` });
const term = (academicYear, season) => ({ academicYear, season });

// DELETE any path as the given user (no user = no Authorization header).
const delAt = (path, user, body) => {
  const req = request(app).delete(path);
  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }
  return body ? req.send(body) : req;
};

// DELETE /api/courses/:id as the given user.
const del = (id, user, body) => delAt(`/api/courses/${id}`, user, body);

// Nothing may be read from or changed in the database.
const expectNothingTouched = () => {
  expect(Course.findById).not.toHaveBeenCalled();
  expect(Course.deleteOne).not.toHaveBeenCalled();
};

const detailsOf = (res, path) =>
  res.body.details.filter((detail) => detail.path === path).map((detail) => detail.message);

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  doc = makeDoc();
  Course.findById.mockResolvedValue(doc);
  Course.deleteOne.mockResolvedValue({ deletedCount: 1 });
  usedAsPrerequisiteBy([]); // nothing uses the course by default
  offeredIn([]);
  recordedIn([]);
});

describe('REQ-21 - DELETE /api/courses/:id (delete a course that is not in use)', () => {
  describe('access control', () => {
    it('1. rejects a request without authentication', async () => {
      const res = await del(COURSE_ID);
      expect(res.status).toBe(401);
      expectNothingTouched();
    });

    it('2. rejects a garbage token', async () => {
      const res = await request(app)
        .delete(`/api/courses/${COURSE_ID}`)
        .set('Authorization', 'Bearer not-a-token');
      expect(res.status).toBe(401);
      expectNothingTouched();
    });

    it('3. rejects a logged-in student', async () => {
      const res = await del(COURSE_ID, student);
      expect(res.status).toBe(403);
      expectNothingTouched();
    });

    it('4. rejects a coordinator (staff, but not an administrator)', async () => {
      const res = await del(COURSE_ID, coordinator);
      expect(res.status).toBe(403);
      expectNothingTouched();
    });

    it('5. rejects an advisor', async () => {
      const res = await del(COURSE_ID, advisor);
      expect(res.status).toBe(403);
      expectNothingTouched();
    });

    it('6. rejects a token that was logged out', async () => {
      RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(401);
      expectNothingTouched();
    });

    it('7. rejects an inactive administrator', async () => {
      const res = await del(COURSE_ID, inactiveAdmin);
      expect(res.status).toBe(401);
      expectNothingTouched();
    });
  });

  describe('a course that is not used is deleted', () => {
    it('8. deletes it (200, success true)', async () => {
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('9. returns only the _id, code and name of the deleted course', async () => {
      const res = await del(COURSE_ID, admin);
      expect(res.body.data).toEqual({ _id: COURSE_ID, code: CODE, name: 'Course To Delete' });
    });

    it('10. calls deleteOne once with the _id', async () => {
      await del(COURSE_ID, admin);
      expect(Course.deleteOne).toHaveBeenCalledTimes(1);
      expect(Course.deleteOne).toHaveBeenCalledWith({ _id: COURSE_ID });
    });

    it('11. looks the course up with the id from the URL', async () => {
      await del(COURSE_ID, admin);
      expect(Course.findById).toHaveBeenCalledWith(COURSE_ID);
    });

    it('12. looks for other courses that list its code as a prerequisite', async () => {
      await del(COURSE_ID, admin);
      expect(Course.find).toHaveBeenCalledWith({ prerequisites: CODE }, null, IGNORE_CASE);
    });

    it('13. looks for offerings of the course and loads only the year and season of their term', async () => {
      await del(COURSE_ID, admin);
      expect(Offering.find).toHaveBeenCalledWith({ course: COURSE_ID });
      const { select } = Offering.find.mock.results[0].value;
      expect(select).toHaveBeenCalledWith('term');
      expect(select.mock.results[0].value.populate).toHaveBeenCalledWith(
        'term',
        'academicYear season',
      );
    });

    it('14. counts the academic records per term with an aggregation, without loading them', async () => {
      await del(COURSE_ID, admin);
      const [pipeline] = AcademicRecord.aggregate.mock.calls[0];
      expect(pipeline[0]).toEqual({ $match: { courseCode: CODE } });
      expect(pipeline[1].$group._id).toEqual({ academicYear: '$academicYear', season: '$season' });
      expect(pipeline[1].$group.count).toEqual({ $sum: 1 });
    });

    it('15. deletes an elective and a huma course too', async () => {
      Course.findById.mockResolvedValue(makeDoc({ type: 'elective' }));
      expect((await del(COURSE_ID, admin)).status).toBe(200);
      Course.findById.mockResolvedValue(makeDoc({ type: 'huma' }));
      expect((await del(COURSE_ID, admin)).status).toBe(200);
      expect(Course.deleteOne).toHaveBeenCalledTimes(2);
    });

    it('16. uses a code with a lowercase letter unchanged', async () => {
      Course.findById.mockResolvedValue(makeDoc({ code: 'CHEMp 102' }));
      const res = await del(COURSE_ID, admin);
      expect(res.body.data.code).toBe('CHEMp 102');
      expect(Course.find).toHaveBeenCalledWith({ prerequisites: 'CHEMp 102' }, null, IGNORE_CASE);
      expect(AcademicRecord.aggregate.mock.calls[0][0][0]).toEqual({
        $match: { courseCode: 'CHEMp 102' },
      });
    });

    it('17. no longer removes the code from other courses and has no removedFromPrerequisites', async () => {
      const res = await del(COURSE_ID, admin);
      expect(res.body.data.removedFromPrerequisites).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('removedFromPrerequisites');
    });
  });

  describe('a course in use is refused (409)', () => {
    it('18. refuses a course that is a prerequisite of another course', async () => {
      usedAsPrerequisiteBy([other(1)]);
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(`Cannot delete ${CODE} because ${PREREQUISITE}.`);
    });

    it('19. refuses a course that has an offering', async () => {
      offeredIn([term('2026/2027', 'Winter')]);
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(`Cannot delete ${CODE} because ${OFFERINGS}.`);
    });

    it('20. refuses a course that is in an academic record', async () => {
      recordedIn([['2026/2027', 'Winter', 2]]);
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(`Cannot delete ${CODE} because ${RECORDS}.`);
    });

    it('21. words the prerequisite + offering pair', async () => {
      usedAsPrerequisiteBy([other(1)]);
      offeredIn([term('2026/2027', 'Winter')]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.message).toBe(
        `Cannot delete ${CODE} because ${PREREQUISITE} and ${OFFERINGS}.`,
      );
    });

    it('22. words the prerequisite + records pair', async () => {
      usedAsPrerequisiteBy([other(1)]);
      recordedIn([['2026/2027', 'Winter', 1]]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.message).toBe(
        `Cannot delete ${CODE} because ${PREREQUISITE} and ${RECORDS}.`,
      );
    });

    it('23. words the offering + records pair', async () => {
      offeredIn([term('2026/2027', 'Winter')]);
      recordedIn([['2026/2027', 'Winter', 1]]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.message).toBe(`Cannot delete ${CODE} because ${OFFERINGS} and ${RECORDS}.`);
    });

    it('24. words all three reasons', async () => {
      usedAsPrerequisiteBy([other(1)]);
      offeredIn([term('2026/2027', 'Winter')]);
      recordedIn([['2026/2027', 'Winter', 1]]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.message).toBe(
        `Cannot delete ${CODE} because ${PREREQUISITE}, ${OFFERINGS} and ${RECORDS}.`,
      );
    });

    it('25. never deletes a course that is in use', async () => {
      usedAsPrerequisiteBy([other(1)]);
      await del(COURSE_ID, admin);
      usedAsPrerequisiteBy([]);
      offeredIn([term('2026/2027', 'Winter')]);
      await del(COURSE_ID, admin);
      offeredIn([]);
      recordedIn([['2026/2027', 'Winter', 1]]);
      await del(COURSE_ID, admin);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('26. a refused delete has details and no data', async () => {
      usedAsPrerequisiteBy([other(1)]);
      const res = await del(COURSE_ID, admin);
      expect(Array.isArray(res.body.details)).toBe(true);
      expect(res.body.data).toBeUndefined();
    });
  });

  describe('what the details list', () => {
    it('27. lists a course that uses it as "<CODE> (<name>)" under prerequisites', async () => {
      usedAsPrerequisiteBy([other(1)]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.details).toEqual([
        { path: 'prerequisites', message: 'CSEN 9101 (Course 1)' },
      ]);
    });

    it('28. lists an offering as "<academicYear> <season>" under offerings', async () => {
      offeredIn([term('2026/2027', 'Winter')]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.details).toEqual([{ path: 'offerings', message: '2026/2027 Winter' }]);
    });

    it('29. lists academic records per term with their count under academicRecords', async () => {
      recordedIn([['2026/2027', 'Winter', 3]]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.details).toEqual([
        { path: 'academicRecords', message: '2026/2027 Winter: 3 record(s)' },
      ]);
    });

    it('30. lists only the sections that apply', async () => {
      offeredIn([term('2026/2027', 'Winter')]);
      recordedIn([['2026/2027', 'Winter', 1]]);
      const res = await del(COURSE_ID, admin);
      expect([...new Set(res.body.details.map((detail) => detail.path))]).toEqual([
        'offerings',
        'academicRecords',
      ]);
    });

    it('31. lists all three sections together', async () => {
      usedAsPrerequisiteBy([other(1)]);
      offeredIn([term('2026/2027', 'Winter')]);
      recordedIn([['2026/2027', 'Winter', 1]]);
      const res = await del(COURSE_ID, admin);
      expect(res.body.details.map((detail) => detail.path)).toEqual([
        'prerequisites',
        'offerings',
        'academicRecords',
      ]);
    });

    it('32. lists all 25 courses that use it as a prerequisite, none dropped', async () => {
      usedAsPrerequisiteBy(Array.from({ length: 25 }, (_, index) => other(index + 1)));
      const res = await del(COURSE_ID, admin);
      const messages = detailsOf(res, 'prerequisites');
      expect(messages).toHaveLength(25);
      expect(messages[0]).toBe('CSEN 9101 (Course 1)');
      expect(messages[24]).toBe('CSEN 9125 (Course 25)');
      expect(new Set(messages).size).toBe(25);
    });

    it('33. groups the academic records into 3 terms with the right counts', async () => {
      recordedIn([
        ['2025/2026', 'Spring', 12],
        ['2026/2027', 'Winter', 1],
        ['2026/2027', 'Summer', 40],
      ]);
      const res = await del(COURSE_ID, admin);
      expect(detailsOf(res, 'academicRecords')).toEqual([
        '2025/2026 Spring: 12 record(s)',
        '2026/2027 Winter: 1 record(s)',
        '2026/2027 Summer: 40 record(s)',
      ]);
    });

    it('34. shows the year and season of every offering, oldest first', async () => {
      offeredIn([
        term('2026/2027', 'Summer'),
        term('2025/2026', 'Spring'),
        term('2026/2027', 'Winter'),
      ]);
      const res = await del(COURSE_ID, admin);
      expect(detailsOf(res, 'offerings')).toEqual([
        '2025/2026 Spring',
        '2026/2027 Winter',
        '2026/2027 Summer',
      ]);
    });

    it('35. an offering whose term no longer exists still blocks the delete', async () => {
      offeredIn([null]);
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(409);
      expect(detailsOf(res, 'offerings')).toEqual(['unknown term']);
    });

    it('36. lists 150 offerings without a limit', async () => {
      offeredIn(
        Array.from({ length: 150 }, (_, index) =>
          term(`${2000 + index}/${2001 + index}`, 'Winter'),
        ),
      );
      const res = await del(COURSE_ID, admin);
      expect(detailsOf(res, 'offerings')).toHaveLength(150);
    });
  });

  describe('ids', () => {
    it('37. an unknown id returns 404 Course not found', async () => {
      Course.findById.mockResolvedValue(null);
      const res = await del('64b0000000000000000000ff', admin);
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Course not found');
    });

    it('38. an unknown id checks nothing and deletes nothing', async () => {
      Course.findById.mockResolvedValue(null);
      await del('64b0000000000000000000ff', admin);
      expect(Course.find).not.toHaveBeenCalled();
      expect(Offering.find).not.toHaveBeenCalled();
      expect(AcademicRecord.aggregate).not.toHaveBeenCalled();
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('39. a malformed id returns 400 (the database reports a cast error)', async () => {
      Course.findById.mockRejectedValue(
        Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError', path: '_id' }),
      );
      const res = await del('abc', admin);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid _id');
    });

    it('40. deleting the same course twice: 200 then 404', async () => {
      Course.findById.mockResolvedValueOnce(doc).mockResolvedValueOnce(null);
      const first = await del(COURSE_ID, admin);
      const second = await del(COURSE_ID, admin);
      expect(first.status).toBe(200);
      expect(second.status).toBe(404);
      expect(Course.deleteOne).toHaveBeenCalledTimes(1);
    });

    it('41. a request body sent with DELETE is ignored', async () => {
      const res = await del(COURSE_ID, admin, { code: 'CSEN 9999', name: 'Ignored' });
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(CODE);
      expect(Course.find).toHaveBeenCalledWith({ prerequisites: CODE }, null, IGNORE_CASE);
    });

    it('42. an uppercase hex id works', async () => {
      const upperId = '64B0000000000000000000C1';
      const res = await del(upperId, admin);
      expect(res.status).toBe(200);
      expect(Course.findById).toHaveBeenCalledWith(upperId);
    });
  });

  describe('failures', () => {
    it('43. a failing delete returns 500', async () => {
      Course.deleteOne.mockRejectedValue(new Error('db down'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it('44. a failing prerequisite lookup returns 500 and deletes nothing', async () => {
      Course.find.mockImplementation(() => {
        throw new Error('db down');
      });
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('45. a failing offering lookup returns 500 and deletes nothing', async () => {
      Offering.find.mockImplementation(() => {
        throw new Error('db down');
      });
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('46. a failing records count returns 500 and deletes nothing', async () => {
      AcademicRecord.aggregate.mockRejectedValue(new Error('db down'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('47. a database failure while looking the course up returns 500', async () => {
      Course.findById.mockRejectedValue(new Error('db down'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });
  });

  describe('routing and the message helper', () => {
    it('48. DELETE /api/courses without an id returns 404', async () => {
      const res = await delAt('/api/courses', admin);
      expect(res.status).toBe(404);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('49. GET /api/courses/:id still works', async () => {
      User.findById.mockResolvedValue(admin);
      const res = await request(app)
        .get(`/api/courses/${COURSE_ID}`)
        .set('Authorization', `Bearer ${signToken(admin)}`);
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(CODE);
    });

    it('50. cannotDeleteMessage words one, two and three reasons', () => {
      expect(cannotDeleteMessage('CSEN 1', ['a'])).toBe('Cannot delete CSEN 1 because a.');
      expect(cannotDeleteMessage('CSEN 1', ['a', 'b'])).toBe(
        'Cannot delete CSEN 1 because a and b.',
      );
      expect(cannotDeleteMessage('CSEN 1', ['a', 'b', 'c'])).toBe(
        'Cannot delete CSEN 1 because a, b and c.',
      );
    });
  });

  describe('codes are compared without regard to case', () => {
    it('51. counts the academic records with a case-insensitive collation', async () => {
      await del(COURSE_ID, admin);
      expect(AcademicRecord.aggregate.mock.calls[0][1]).toEqual(IGNORE_CASE);
    });

    it('52. looks for courses that list the code with a case-insensitive collation', async () => {
      await del(COURSE_ID, admin);
      expect(Course.find.mock.calls[0][2]).toEqual(IGNORE_CASE);
    });

    it('53. refuses a course whose records are stored with the code in another case', async () => {
      recordedIn([['2026/2027', 'Winter', 4]]); // the database matched them through the collation
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(`Cannot delete ${CODE} because ${RECORDS}.`);
    });

    it('54. offerings are found by the course id, so the code case does not matter', async () => {
      offeredIn([term('2026/2027', 'Winter')]);
      const res = await del(COURSE_ID, admin);
      expect(Offering.find).toHaveBeenCalledWith({ course: COURSE_ID });
      expect(res.status).toBe(409);
    });
  });
});
