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
  default: { find: vi.fn(), findById: vi.fn(), deleteOne: vi.fn(), updateMany: vi.fn(), startSession: vi.fn() },
}));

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
let session; // the fake database session used by the transaction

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
  expect(Course.startSession).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  doc = makeDoc();
  Course.findById.mockResolvedValue(doc);
  Course.deleteOne.mockResolvedValue({ deletedCount: 1 });
  Course.updateMany.mockResolvedValue({ modifiedCount: 2 });
  session = { withTransaction: vi.fn(async (fn) => fn()), endSession: vi.fn() };
  Course.startSession.mockResolvedValue(session);
});

describe('REQ-21 - DELETE /api/courses/:id (delete a course)', () => {
  describe('access control', () => {
    it('1. rejects a request without authentication', async () => {
      const res = await del(COURSE_ID);
      expect(res.status).toBe(401);
      expectNothingTouched();
    });

    it('2. rejects a garbage token', async () => {
      const res = await request(app).delete(`/api/courses/${COURSE_ID}`).set('Authorization', 'Bearer not-a-token');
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

  describe('successful delete', () => {
    it('8. administrator can delete a course (200, success true)', async () => {
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('9. returns the _id, code and name of the deleted course', async () => {
      const res = await del(COURSE_ID, admin);
      expect(res.body.data._id).toBe(COURSE_ID);
      expect(res.body.data.code).toBe(CODE);
      expect(res.body.data.name).toBe('Course To Delete');
    });

    it('10. returns removedFromPrerequisites as a number', async () => {
      const res = await del(COURSE_ID, admin);
      expect(typeof res.body.data.removedFromPrerequisites).toBe('number');
    });

    it('11. looks the course up with the id from the URL', async () => {
      await del(COURSE_ID, admin);
      expect(Course.findById).toHaveBeenCalledWith(COURSE_ID);
    });

    it('12. deletes the course inside the session', async () => {
      await del(COURSE_ID, admin);
      expect(Course.deleteOne).toHaveBeenCalledTimes(1);
      expect(Course.deleteOne).toHaveBeenCalledWith({ _id: COURSE_ID }, { session });
    });

    it('13. looks for courses that list the deleted code as a prerequisite', async () => {
      await del(COURSE_ID, admin);
      expect(Course.updateMany).toHaveBeenCalledTimes(1);
      expect(Course.updateMany.mock.calls[0][0]).toEqual({ prerequisites: CODE });
    });

    it('14. removes the code with $pull', async () => {
      await del(COURSE_ID, admin);
      expect(Course.updateMany.mock.calls[0][1]).toEqual({ $pull: { prerequisites: CODE } });
    });

    it('15. the cleanup uses the same session as the delete', async () => {
      await del(COURSE_ID, admin);
      expect(Course.updateMany.mock.calls[0][2]).toEqual({ session });
    });

    it('16. reports how many courses were cleaned up', async () => {
      Course.updateMany.mockResolvedValue({ modifiedCount: 3 });
      const res = await del(COURSE_ID, admin);
      expect(res.body.data.removedFromPrerequisites).toBe(3);
    });

    it('17. reports 0 when no course lists it', async () => {
      Course.updateMany.mockResolvedValue({ modifiedCount: 0 });
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.removedFromPrerequisites).toBe(0);
    });

    it('18. deletes an elective', async () => {
      Course.findById.mockResolvedValue(makeDoc({ type: 'elective' }));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(Course.deleteOne).toHaveBeenCalledTimes(1);
    });

    it('19. deletes a huma course', async () => {
      Course.findById.mockResolvedValue(makeDoc({ type: 'huma' }));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(Course.deleteOne).toHaveBeenCalledTimes(1);
    });

    it('20. uses a code with a lowercase letter unchanged', async () => {
      Course.findById.mockResolvedValue(makeDoc({ code: 'CHEMp 102' }));
      const res = await del(COURSE_ID, admin);
      expect(res.body.data.code).toBe('CHEMp 102');
      expect(Course.updateMany.mock.calls[0][0]).toEqual({ prerequisites: 'CHEMp 102' });
      expect(Course.updateMany.mock.calls[0][1]).toEqual({ $pull: { prerequisites: 'CHEMp 102' } });
    });

    it('21. starts one session and one transaction', async () => {
      await del(COURSE_ID, admin);
      expect(Course.startSession).toHaveBeenCalledTimes(1);
      expect(session.withTransaction).toHaveBeenCalledTimes(1);
    });

    it('22. ends the session once after a successful delete', async () => {
      await del(COURSE_ID, admin);
      expect(session.endSession).toHaveBeenCalledTimes(1);
    });

    it('23. deletes the course before it cleans up the prerequisites', async () => {
      await del(COURSE_ID, admin);
      const deleteOrder = Course.deleteOne.mock.invocationCallOrder[0];
      const cleanupOrder = Course.updateMany.mock.invocationCallOrder[0];
      expect(deleteOrder).toBeLessThan(cleanupOrder);
    });
  });

  describe('ids', () => {
    it('24. an unknown id returns 404 Course not found', async () => {
      Course.findById.mockResolvedValue(null);
      const res = await del('64b0000000000000000000ff', admin);
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Course not found');
    });

    it('25. an unknown id deletes nothing', async () => {
      Course.findById.mockResolvedValue(null);
      await del('64b0000000000000000000ff', admin);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('26. an unknown id does not start a transaction', async () => {
      Course.findById.mockResolvedValue(null);
      await del('64b0000000000000000000ff', admin);
      expect(Course.startSession).not.toHaveBeenCalled();
    });

    it('27. a malformed id returns 400 (the database reports a cast error)', async () => {
      Course.findById.mockRejectedValue(
        Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError', path: '_id' }),
      );
      const res = await del('abc', admin);
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid _id');
    });

    it('28. deleting the same course twice: 200 then 404', async () => {
      Course.findById.mockResolvedValueOnce(doc).mockResolvedValueOnce(null);
      const first = await del(COURSE_ID, admin);
      const second = await del(COURSE_ID, admin);
      expect(first.status).toBe(200);
      expect(second.status).toBe(404);
      expect(Course.deleteOne).toHaveBeenCalledTimes(1);
    });

    it('29. a request body sent with DELETE is ignored', async () => {
      const res = await del(COURSE_ID, admin, { code: 'CSEN 9999', name: 'Ignored' });
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(CODE);
      expect(Course.updateMany.mock.calls[0][0]).toEqual({ prerequisites: CODE });
    });
  });

  describe('failures', () => {
    it('30. a failing delete returns 500', async () => {
      Course.deleteOne.mockRejectedValue(new Error('db down'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it('31. a failing delete does not clean up the prerequisites', async () => {
      Course.deleteOne.mockRejectedValue(new Error('db down'));
      await del(COURSE_ID, admin);
      expect(Course.updateMany).not.toHaveBeenCalled();
    });

    it('32. a failing cleanup returns 500', async () => {
      Course.updateMany.mockRejectedValue(new Error('db down'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it('33. a failing cleanup still ends the session', async () => {
      Course.updateMany.mockRejectedValue(new Error('db down'));
      await del(COURSE_ID, admin);
      expect(session.endSession).toHaveBeenCalledTimes(1);
    });

    it('34. a session that cannot start returns 500', async () => {
      Course.startSession.mockRejectedValue(new Error('no sessions'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('35. a transaction that fails returns 500', async () => {
      session.withTransaction.mockRejectedValue(new Error('transaction aborted'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it('36. a database failure while looking the course up returns 500', async () => {
      Course.findById.mockRejectedValue(new Error('db down'));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('37. a failing delete still ends the session', async () => {
      Course.deleteOne.mockRejectedValue(new Error('db down'));
      await del(COURSE_ID, admin);
      expect(session.endSession).toHaveBeenCalledTimes(1);
    });
  });

  describe('routing and extra checks', () => {
    it('38. DELETE /api/courses without an id returns 404', async () => {
      const res = await delAt('/api/courses', admin);
      expect(res.status).toBe(404);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('39. DELETE /api/courses/abc/extra returns 404', async () => {
      const res = await delAt('/api/courses/abc/extra', admin);
      expect(res.status).toBe(404);
      expect(Course.deleteOne).not.toHaveBeenCalled();
    });

    it('40. GET /api/courses/:id still works', async () => {
      User.findById.mockResolvedValue(admin);
      const res = await request(app)
        .get(`/api/courses/${COURSE_ID}`)
        .set('Authorization', `Bearer ${signToken(admin)}`);
      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(CODE);
    });

    it('41. reports 0 when the cleanup result has no modifiedCount', async () => {
      Course.updateMany.mockResolvedValue({});
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(res.body.data.removedFromPrerequisites).toBe(0);
    });

    it('42. reports 5 when five courses were cleaned up', async () => {
      Course.updateMany.mockResolvedValue({ modifiedCount: 5 });
      const res = await del(COURSE_ID, admin);
      expect(res.body.data.removedFromPrerequisites).toBe(5);
    });

    it('43. deletes a course that has no prerequisites of its own', async () => {
      Course.findById.mockResolvedValue(makeDoc({ prerequisites: [] }));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
    });

    it('44. a course with three prerequisites is cleaned up by its OWN code', async () => {
      Course.findById.mockResolvedValue(makeDoc({ prerequisites: ['CSEN 9002', 'CSEN 9003', 'CSEN 9004'] }));
      const res = await del(COURSE_ID, admin);
      expect(res.status).toBe(200);
      expect(Course.updateMany.mock.calls[0][0]).toEqual({ prerequisites: CODE });
      expect(Course.updateMany.mock.calls[0][1]).toEqual({ $pull: { prerequisites: CODE } });
    });

    it('45. an uppercase hex id works', async () => {
      const upperId = '64B0000000000000000000C1';
      const res = await del(upperId, admin);
      expect(res.status).toBe(200);
      expect(Course.findById).toHaveBeenCalledWith(upperId);
    });

    it('46. the cleanup filter has only the prerequisites key', async () => {
      await del(COURSE_ID, admin);
      expect(Object.keys(Course.updateMany.mock.calls[0][0])).toEqual(['prerequisites']);
    });

    it('47. no list query is made', async () => {
      await del(COURSE_ID, admin);
      expect(Course.find).not.toHaveBeenCalled();
    });

    it('48. the response is JSON', async () => {
      const res = await del(COURSE_ID, admin);
      expect(res.headers['content-type']).toMatch(/json/);
    });

    it('49. the delete filter contains only the _id', async () => {
      await del(COURSE_ID, admin);
      expect(Object.keys(Course.deleteOne.mock.calls[0][0])).toEqual(['_id']);
    });

    it('50. the response never contains the prerequisites of the deleted course', async () => {
      Course.findById.mockResolvedValue(makeDoc({ prerequisites: ['CSEN 9002'] }));
      const res = await del(COURSE_ID, admin);
      expect(res.body.data.prerequisites).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('CSEN 9002');
    });
  });
});
