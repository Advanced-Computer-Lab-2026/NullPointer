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
  default: {
    find: vi.fn(),
    findById: vi.fn(),
    exists: vi.fn(),
    updateMany: vi.fn(),
    startSession: vi.fn(),
  },
}));

const { ROLES, SEASONS } = constants;
const MAJOR_LIST = constants.MAJORSCODE ?? constants.MAJORS;
const [major, otherMajor] = MAJOR_LIST;

const makeUser = (role, isActive = true) => ({ _id: '64b000000000000000000001', role, isActive });
const admin = makeUser(ROLES.ADMINISTRATOR);
const student = makeUser(ROLES.ADVISING_STUDENT);
const coordinator = makeUser(ROLES.COORDINATOR);

const COURSE_ID = '64b0000000000000000000c1';
// How the service asks MongoDB for codes: "CSEN 100" and "csen 100" are the same course.
const IGNORE_CASE = { collation: { locale: 'en', strength: 2 } };

// A course document as Mongoose returns it: plain fields plus set() and save().
// set() applies the changes to the document, save() returns the document, like the real ones do.
const makeDoc = (overrides = {}) => {
  const doc = {
    _id: COURSE_ID,
    code: 'CSEN 9001',
    name: 'Original Name',
    creditHours: 4,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 0,
    type: 'core',
    majors: [major, otherMajor],
    recommendedSemesters: [
      { major, semester: 5 },
      { major: otherMajor, semester: 6 },
    ],
    offeringSeasons: [SEASONS[0]],
    prerequisites: [],
    ...overrides,
  };
  doc.set = vi.fn((changes) => Object.assign(doc, changes));
  doc.save = vi.fn(async () => doc);
  return doc;
};

let doc;
let session; // the fake database session used by a rename

// PATCH /api/courses/:id as the given user (no user = no Authorization header).
const patch = (body, user, id = COURSE_ID) => {
  const req = request(app).patch(`/api/courses/${id}`);
  if (user) {
    User.findById.mockResolvedValue(user);
    req.set('Authorization', `Bearer ${signToken(user)}`);
  }
  return req.send(body);
};

// Checks a rejected update: 400, an error body, the text is named, and nothing is saved.
const expectRejected = (res, text) => {
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
  if (text) expect(JSON.stringify(res.body)).toContain(text);
  expect(doc.save).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  doc = makeDoc();
  Course.findById.mockResolvedValue(doc);
  Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([]) }); // no other courses by default
  Course.updateMany.mockResolvedValue({ modifiedCount: 0 });
  session = { withTransaction: vi.fn(async (fn) => fn()), endSession: vi.fn() };
  Course.startSession.mockResolvedValue(session);
});

describe('REQ-20 - PATCH /api/courses/:id (update a course)', () => {
  describe('access control', () => {
    it('1. rejects a request without authentication', async () => {
      const res = await patch({ name: 'New Name' });
      expect(res.status).toBe(401);
      expect(Course.findById).not.toHaveBeenCalled();
    });

    it('2. rejects a logged-in student', async () => {
      const res = await patch({ name: 'New Name' }, student);
      expect(res.status).toBe(403);
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('3. rejects a coordinator (staff, but not an administrator)', async () => {
      const res = await patch({ name: 'New Name' }, coordinator);
      expect(res.status).toBe(403);
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('4. rejects a token that was logged out', async () => {
      RevokedToken.exists.mockResolvedValue({ _id: 'revoked' });
      const res = await patch({ name: 'New Name' }, admin);
      expect(res.status).toBe(401);
      expect(doc.save).not.toHaveBeenCalled();
    });
  });

  describe('valid updates', () => {
    it('5. changes only the name and leaves the other fields alone', async () => {
      const res = await patch({ name: 'New Name' }, admin);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('New Name');
      expect(res.body.data.creditHours).toBe(4);
      expect(res.body.data.majors).toEqual([major, otherMajor]);
      expect(doc.set).toHaveBeenCalledWith({ name: 'New Name' });
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('6. changes the credit hours and matching hours', async () => {
      const res = await patch(
        { creditHours: 6, lectureHours: 2, tutorialHours: 2, labHours: 2 },
        admin,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.creditHours).toBe(6);
    });

    it('7. sending the same code again changes nothing', async () => {
      const res = await patch({ code: 'CSEN 9001' }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe('CSEN 9001');
      expect(Course.find).not.toHaveBeenCalled();
      expect(Course.updateMany).not.toHaveBeenCalled();
      expect(Course.startSession).not.toHaveBeenCalled();
    });

    it('8. changes the lecture hours when the complete hour breakdown is sent', async () => {
      const res = await patch(
        { creditHours: 4, lectureHours: 3, tutorialHours: 1, labHours: 0 },
        admin,
      );
      expect(res.status).toBe(200);
      expect(doc.set).toHaveBeenCalledWith({
        creditHours: 4,
        lectureHours: 3,
        tutorialHours: 1,
        labHours: 0,
      });
      expect(res.body.data.tutorialHours).toBe(1);
      expect(res.body.data.labHours).toBe(0);
    });

    it('9. changes an elective into a core course (it keeps its semesters)', async () => {
      doc = makeDoc({ type: 'elective' });
      Course.findById.mockResolvedValue(doc);
      const res = await patch({ type: 'core' }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.type).toBe('core');
      expect(res.body.data.recommendedSemesters).toHaveLength(2);
    });

    it('10. rejects adding a major without adding its recommended semester', async () => {
      doc = makeDoc({ majors: [major], recommendedSemesters: [{ major, semester: 9 }] });
      Course.findById.mockResolvedValue(doc);
      const res = await patch({ majors: [major, otherMajor] }, admin);
      expectRejected(res, 'Every selected major needs a recommended semester');
    });

    it('11. changes the majors and the semesters together', async () => {
      const res = await patch(
        { majors: [major], recommendedSemesters: [{ major, semester: 7 }] },
        admin,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.majors).toEqual([major]);
      expect(res.body.data.recommendedSemesters).toEqual([{ major, semester: 7 }]);
    });

    it('12. replaces the recommended semesters', async () => {
      const res = await patch(
        {
          recommendedSemesters: [
            { major, semester: 8 },
            { major: otherMajor, semester: 9 },
          ],
        },
        admin,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.recommendedSemesters).toEqual([
        { major, semester: 8 },
        { major: otherMajor, semester: 9 },
      ]);
    });

    it('13. rejects removing the recommended semester of a selected major', async () => {
      const res = await patch({ recommendedSemesters: [{ major, semester: 10 }] }, admin);
      expectRejected(res, 'Every selected major needs a recommended semester');
    });

    it('14. changes the offering seasons', async () => {
      const res = await patch({ offeringSeasons: [...SEASONS] }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.offeringSeasons).toEqual(SEASONS);
    });

    it('15. adds one existing prerequisite', async () => {
      Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([{ code: 'CSEN 9002' }]) });
      const res = await patch({ prerequisites: ['CSEN 9002'] }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.prerequisites).toEqual(['CSEN 9002']);
      expect(Course.find).toHaveBeenCalledWith({ code: { $in: ['CSEN 9002'] } }, null, IGNORE_CASE);
    });

    it('16. adds several existing prerequisites', async () => {
      Course.find.mockReturnValue({
        select: vi.fn().mockResolvedValue([{ code: 'CSEN 9002' }, { code: 'CSEN 9003' }]),
      });
      const res = await patch({ prerequisites: ['CSEN 9002', 'CSEN 9003'] }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.prerequisites).toEqual(['CSEN 9002', 'CSEN 9003']);
    });

    it('17. clears all prerequisites without looking anything up', async () => {
      doc = makeDoc({ prerequisites: ['CSEN 9002'] });
      Course.findById.mockResolvedValue(doc);
      const res = await patch({ prerequisites: [] }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.prerequisites).toEqual([]);
      expect(Course.find).not.toHaveBeenCalled();
    });

    it('18. changes several fields at once', async () => {
      const res = await patch(
        {
          name: 'Several',
          creditHours: 5,
          lectureHours: 2,
          tutorialHours: 2,
          labHours: 1,
          offeringSeasons: [SEASONS[1]],
        },
        admin,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Several');
      expect(res.body.data.creditHours).toBe(5);
      expect(res.body.data.offeringSeasons).toEqual([SEASONS[1]]);
    });

    it('19. converts numeric strings to numbers', async () => {
      const res = await patch(
        { creditHours: '6', lectureHours: '2', tutorialHours: '2', labHours: '2' },
        admin,
      );
      expect(res.status).toBe(200);
      expect(doc.set).toHaveBeenCalledWith({
        creditHours: 6,
        lectureHours: 2,
        tutorialHours: 2,
        labHours: 2,
      });
    });

    it('20. rejects a new code with an invalid format', async () => {
      const res = await patch({ code: 'csen9005' }, admin);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(JSON.stringify(res.body)).toContain('code');
      expect(Course.findById).not.toHaveBeenCalled();
    });

    it('21. strips unknown fields before updating', async () => {
      const res = await patch({ name: 'Clean', somethingRandom: 'should disappear' }, admin);
      expect(res.status).toBe(200);
      expect(doc.set).toHaveBeenCalledWith({ name: 'Clean' });
      expect(res.body.data.somethingRandom).toBeUndefined();
    });

    it('22. renames together with another field', async () => {
      const res = await patch({ code: 'CSEN 9005', name: 'Renamed' }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe('CSEN 9005');
      expect(res.body.data.name).toBe('Renamed');
      expect(doc.set).toHaveBeenCalledWith({ name: 'Renamed', code: 'CSEN 9005' });
      expect(Course.updateMany).toHaveBeenCalledTimes(1);
    });

    it('23. adds a major together with its recommended semester', async () => {
      doc = makeDoc({ majors: [major], recommendedSemesters: [{ major, semester: 5 }] });
      Course.findById.mockResolvedValue(doc);
      const res = await patch(
        {
          majors: [major, otherMajor],
          recommendedSemesters: [
            { major, semester: 5 },
            { major: otherMajor, semester: 6 },
          ],
        },
        admin,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.majors).toEqual([major, otherMajor]);
      expect(res.body.data.recommendedSemesters).toEqual([
        { major, semester: 5 },
        { major: otherMajor, semester: 6 },
      ]);
    });
  });

  describe('rejected updates', () => {
    it('24. renames a course and updates the prerequisites of other courses', async () => {
      const res = await patch({ code: 'CSEN 9005' }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe('CSEN 9005');
      expect(Course.find).toHaveBeenCalledWith({ code: { $in: ['CSEN 9005'] } }, null, IGNORE_CASE);
      expect(Course.updateMany).toHaveBeenCalledWith(
        { prerequisites: 'CSEN 9001', _id: { $ne: COURSE_ID } },
        { $set: { 'prerequisites.$': 'CSEN 9005' } },
        { session },
      );
      expect(doc.save).toHaveBeenCalledTimes(1);
      expect(doc.save).toHaveBeenCalledWith({ session });
      expect(session.endSession).toHaveBeenCalled();
    });

    it('25. rejects a new code that another course already has (409)', async () => {
      Course.find.mockReturnValue({
        select: vi.fn().mockResolvedValue([{ _id: 'other', code: 'CSEN 9005' }]),
      });
      const res = await patch({ code: 'CSEN 9005' }, admin);
      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('A course with code CSEN 9005 already exists');
      expect(doc.save).not.toHaveBeenCalled();
      expect(Course.updateMany).not.toHaveBeenCalled();
    });

    it('26. rejects an empty body', async () => {
      const res = await patch({}, admin);
      expectRejected(res, 'Send at least one field to update');
    });

    it('27. rejects an empty name', async () => {
      expectRejected(await patch({ name: '' }, admin), 'name');
    });

    it('28. rejects negative credit hours', async () => {
      expectRejected(await patch({ creditHours: -1 }, admin), 'creditHours');
    });

    it('29. rejects credit hours that are not a number', async () => {
      expectRejected(await patch({ creditHours: 'abc' }, admin), 'creditHours');
    });

    it('30. rejects negative lecture hours', async () => {
      expectRejected(await patch({ lectureHours: -2 }, admin), 'lectureHours');
    });

    it('31. rejects an invalid course type', async () => {
      expectRejected(await patch({ type: 'invalid-type' }, admin), 'type');
    });

    it('32. a failure while updating other courses returns an error', async () => {
      Course.updateMany.mockRejectedValue(new Error('db down'));
      const res = await patch({ code: 'CSEN 9005' }, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(session.endSession).toHaveBeenCalled();
    });

    it('33. rejects an empty majors list', async () => {
      expectRejected(await patch({ majors: [] }, admin), 'majors');
    });

    it('34. rejects an invalid major', async () => {
      expectRejected(await patch({ majors: ['INVALID_MAJOR'] }, admin), 'majors');
    });

    it('35. rejects duplicate majors', async () => {
      expectRejected(await patch({ majors: [major, major] }, admin), 'majors');
    });

    it('36. rejects an empty recommendedSemesters list on a core course', async () => {
      expectRejected(await patch({ recommendedSemesters: [] }, admin), 'recommendedSemesters');
    });

    it('37. rejects an empty recommendedSemesters list on a huma course (every type needs one)', async () => {
      doc = makeDoc({ type: 'huma' });
      Course.findById.mockResolvedValue(doc);
      expectRejected(await patch({ recommendedSemesters: [] }, admin), 'recommendedSemesters');
    });

    it('38. rejects recommendedSemesters set to null', async () => {
      expectRejected(await patch({ recommendedSemesters: null }, admin), 'recommendedSemesters');
    });

    it('39. rejects semester 0', async () => {
      expectRejected(
        await patch({ recommendedSemesters: [{ major, semester: 0 }] }, admin),
        'recommendedSemesters',
      );
    });

    it('40. rejects a recommended semester greater than 10', async () => {
      expectRejected(
        await patch({ recommendedSemesters: [{ major, semester: 11 }] }, admin),
        'recommendedSemesters',
      );
    });

    it('41. rejects the same major twice in recommendedSemesters', async () => {
      const res = await patch(
        {
          recommendedSemesters: [
            { major, semester: 1 },
            { major, semester: 2 },
          ],
        },
        admin,
      );
      expectRejected(res, 'recommendedSemesters');
    });

    it('42. rejects removing a major that still has a semester entry', async () => {
      const res = await patch({ majors: [major] }, admin);
      expectRejected(res, 'selected majors');
    });

    it('43. rejects a semester entry for a major that is not selected', async () => {
      doc = makeDoc({ majors: [major], recommendedSemesters: [{ major, semester: 5 }] });
      Course.findById.mockResolvedValue(doc);
      const res = await patch(
        { recommendedSemesters: [{ major: otherMajor, semester: 5 }] },
        admin,
      );
      expectRejected(res, 'selected majors');
    });

    it('44. rejects an empty offeringSeasons list', async () => {
      expectRejected(await patch({ offeringSeasons: [] }, admin), 'offeringSeasons');
    });

    it('45. rejects a prerequisite that does not exist', async () => {
      const res = await patch({ prerequisites: ['CSEN 9002'] }, admin);
      expectRejected(res, 'not found');
      expect(JSON.stringify(res.body)).toContain('CSEN 9002');
    });

    it('46. rejects a course that uses itself as a prerequisite', async () => {
      const res = await patch({ prerequisites: ['CSEN 9001'] }, admin);
      expectRejected(res, 'own prerequisite');
    });

    it('47. rejects duplicate prerequisites', async () => {
      expectRejected(
        await patch({ prerequisites: ['CSEN 9002', 'CSEN 9002'] }, admin),
        'prerequisites',
      );
    });
  });

  describe('ids', () => {
    it('48. an unknown id returns 404 Course not found', async () => {
      Course.findById.mockResolvedValue(null);
      const res = await patch({ name: 'Ghost' }, admin, '64b0000000000000000000ff');
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Course not found');
    });

    it('49. a malformed id returns 400 (the database reports a cast error)', async () => {
      Course.findById.mockRejectedValue(
        Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError', path: '_id' }),
      );
      const res = await patch({ name: 'Ghost' }, admin, 'abc');
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid _id');
    });

    it('50. an invalid body is rejected before the course is looked up', async () => {
      const res = await patch({ type: 'invalid-type' }, admin, '64b0000000000000000000ff');
      expect(res.status).toBe(400);
      expect(Course.findById).not.toHaveBeenCalled();
    });
    it('51. rejects a name change on a course that already has no offering season', async () => {
      doc = makeDoc({ offeringSeasons: [] });
      Course.findById.mockResolvedValue(doc);
      const res = await patch({ name: 'New Name' }, admin);
      expectRejected(res, 'offering season');
    });
  });

  describe('codes are compared without regard to case', () => {
    it('52. rejects a new code that differs from another course only in case (409)', async () => {
      Course.find.mockReturnValue({
        select: vi.fn().mockResolvedValue([{ _id: 'other', code: 'CSEN 9005' }]),
      });
      const res = await patch({ code: 'csen 9005' }, admin);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A course with code csen 9005 already exists (as CSEN 9005)');
      expect(doc.save).not.toHaveBeenCalled();
      expect(Course.updateMany).not.toHaveBeenCalled();
    });

    it('53. lets a course change only the case of its own code', async () => {
      Course.find.mockReturnValue({
        select: vi.fn().mockResolvedValue([{ _id: COURSE_ID, code: 'CSEN 9001' }]),
      });
      const res = await patch({ code: 'csen 9001' }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe('csen 9001');
      expect(Course.updateMany).toHaveBeenCalledTimes(1);
    });

    it('54. saves a prerequisite typed in another case under its stored spelling', async () => {
      Course.find.mockReturnValue({ select: vi.fn().mockResolvedValue([{ code: 'CSEN 9002' }]) });
      const res = await patch({ prerequisites: ['csen 9002'] }, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.prerequisites).toEqual(['CSEN 9002']);
    });

    it('55. rejects a course that becomes its own prerequisite written in another case', async () => {
      const res = await patch({ prerequisites: ['csen 9001'] }, admin);
      expectRejected(res, 'own prerequisite');
    });

    it('56. names a prerequisite as typed when it exists in no case', async () => {
      const res = await patch({ prerequisites: ['csen 9999'] }, admin);
      expectRejected(res, 'csen 9999');
    });
  });

  describe('credit hours are at least 1', () => {
    it('57. rejects credit hours of 0', async () => {
      expectRejected(await patch({ creditHours: 0 }, admin), 'creditHours');
    });

    it('58. rejects credit hours between 0 and 1', async () => {
      expectRejected(await patch({ creditHours: 0.5 }, admin), 'creditHours');
    });

    it('59. accepts credit hours of exactly 1 with a matching breakdown', async () => {
      const res = await patch(
        { creditHours: 1, lectureHours: 1, tutorialHours: 0, labHours: 0 },
        admin,
      );
      expect(res.status).toBe(200);
      expect(res.body.data.creditHours).toBe(1);
    });
  });
});
