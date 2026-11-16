import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { notifyStudent } from '../src/services/notification.service.js';
import {
  ADVISOR_ID,
  OTHER_ADVISOR_ID,
  STUDENT_ID,
  STUDENT_NUMBER,
  chain,
  id,
} from './helpers/graduationPlan.fixtures.js';

// REQ-109: the Coordinator lists the exit exam requests and approves or rejects each one with a response note. The
// models are mocked (no database); the route, validation, controller and service are the real ones. A small in-memory
// store stands in for the ExitExamRequest collection, so a decision is seen by the next request, like in MongoDB.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    countDocuments: vi.fn(),
  },
}));
vi.mock('../src/models/GraduationPlan.js', () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));

// REQ-117: the decision is told to the student; the lookup and message are tested in notify-event.test.js.
vi.mock('../src/services/notification.service.js', () => ({ notifyStudent: vi.fn() }));

const BASE = '/api/exit-exam-reviews';
const COORDINATOR_ID = id(0x911);
const OTHER_STUDENT_ID = id(0x502);

const login = (role, userId = COORDINATOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const asCoordinator = () => login(ROLES.COORDINATOR);
const patch = (requestId, body, auth = asCoordinator()) =>
  request(app).patch(`${BASE}/${requestId}`).set('Authorization', auth).send(body);
const decide = (requestId, decision, responseNote = 'Reviewed.') =>
  patch(requestId, { decision, responseNote });
const list = (query = '', auth = asCoordinator()) =>
  request(app).get(`${BASE}${query}`).set('Authorization', auth);

// One request of the store, as the list reads it (student and advisor populated).
let store;
let counter;
const makeRequest = ({
  status = 'pending',
  student = STUDENT_ID,
  advisor = ADVISOR_ID,
  courseCode = 'CSEN 803',
  createdAt = new Date(Date.UTC(2026, 10, 1, 10, 0, 0)),
  responseNote = '',
  decidedBy = null,
  decidedAt = null,
} = {}) => {
  counter += 1;
  const doc = {
    _id: id(0xb00 + counter),
    student,
    advisor,
    courseCode,
    reason: 'Failed the course once.',
    status,
    responseNote,
    decidedBy,
    decidedAt,
    createdAt,
    history: [{ status: 'pending', by: advisor, at: createdAt }],
  };
  store.push(doc);
  return doc;
};

// The request as the list shows it: the student, the advisor and the Coordinator carry their names.
const populated = (doc) => ({
  ...doc,
  student: { _id: doc.student, studentId: STUDENT_NUMBER, user: { fullName: 'Ahmed Hassan' } },
  advisor: { _id: doc.advisor, fullName: 'Hana Adel' },
  decidedBy: doc.decidedBy ? { _id: doc.decidedBy, fullName: 'Dr Coordinator' } : null,
});

// Like MongoDB: a status filter is a plain value or { $ne: value }; a student filter compares ids.
const matches = (doc, filter = {}) =>
  Object.entries(filter).every(([key, wanted]) => {
    if (key === 'status' && wanted && typeof wanted === 'object' && '$ne' in wanted) {
      return doc.status !== wanted.$ne;
    }
    return String(doc[key]) === String(wanted);
  });

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  store = [];
  counter = 0;

  ExitExamRequest.findById.mockImplementation((requestId) =>
    chain(store.find((doc) => String(doc._id) === String(requestId)) ?? null),
  );
  ExitExamRequest.findOne.mockImplementation((filter) =>
    chain(store.find((doc) => matches(doc, filter)) ?? null),
  );
  ExitExamRequest.countDocuments.mockImplementation(
    async (filter) => store.filter((doc) => matches(doc, filter)).length,
  );
  ExitExamRequest.find.mockImplementation((filter) => {
    const rows = store
      .filter((doc) => matches(doc, filter))
      .sort((a, b) => b.createdAt - a.createdAt || String(b._id).localeCompare(String(a._id)));
    const window = { skip: 0, limit: Infinity };
    const query = {
      sort: () => query,
      skip: (count) => {
        window.skip = count;
        return query;
      },
      limit: (count) => {
        window.limit = count;
        return query;
      },
      populate: () => query,
      select: () => query,
      lean: async () => rows.slice(window.skip, window.skip + window.limit).map(populated),
    };
    return query;
  });
  ExitExamRequest.findOneAndUpdate.mockImplementation(async (filter, change) => {
    const doc = store.find((item) => matches(item, filter));
    if (!doc) return null;
    Object.assign(doc, change.$set);
    doc.history = [...doc.history, change.$push.history];
    return doc;
  });
});

describe('PATCH /api/exit-exam-reviews/:id (REQ-109)', () => {
  describe('deciding a pending request', () => {
    it('approves it: status, decidedBy, decidedAt and responseNote are set and a history entry is added', async () => {
      const pending = makeRequest();
      const res = await decide(pending._id, 'approved', 'The course cannot be placed.');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        _id: String(pending._id),
        status: 'approved',
        decidedBy: String(COORDINATOR_ID),
        responseNote: 'The course cannot be placed.',
      });
      expect(new Date(res.body.data.decidedAt).getTime()).toBeGreaterThan(0);
      // The first entry (REQ-108) is kept and one is appended, with the note.
      expect(res.body.data.history).toHaveLength(2);
      expect(res.body.data.history[0]).toMatchObject({ status: 'pending' });
      expect(res.body.data.history[1]).toMatchObject({
        status: 'approved',
        by: String(COORDINATOR_ID),
        note: 'The course cannot be placed.',
      });
      expect(pending.status).toBe('approved');
      expect(notifyStudent).toHaveBeenCalledWith('exitExam.decided', pending.student, {
        actor: COORDINATOR_ID,
        requestId: pending._id,
        decision: 'approved',
        courseCode: pending.courseCode,
        note: 'The course cannot be placed.',
      });
    });

    it('rejects it: the same fields with rejected', async () => {
      const pending = makeRequest();
      const res = await decide(pending._id, 'rejected', 'Place the course in a term.');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'rejected',
        decidedBy: String(COORDINATOR_ID),
        responseNote: 'Place the course in a term.',
      });
      expect(new Date(res.body.data.decidedAt).getTime()).toBeGreaterThan(0);
      expect(res.body.data.history).toHaveLength(2);
      expect(res.body.data.history[1]).toMatchObject({
        status: 'rejected',
        by: String(COORDINATOR_ID),
        note: 'Place the course in a term.',
      });
    });

    it('trims the response note', async () => {
      const pending = makeRequest();
      const res = await decide(pending._id, 'approved', '   Done.   ');
      expect(res.status).toBe(200);
      expect(res.body.data.responseNote).toBe('Done.');
    });

    it('is one update that only matches a pending request, so a request decided a moment ago is not changed', async () => {
      const pending = makeRequest();
      await decide(pending._id, 'approved');
      const [filter] = ExitExamRequest.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ _id: pending._id, status: 'pending' });
    });

    it('409 when the request was decided between the check and the update', async () => {
      const pending = makeRequest();
      ExitExamRequest.findOneAndUpdate.mockResolvedValue(null);
      const res = await decide(pending._id, 'approved');
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('This exit exam request was already decided');
    });

    it('lets any coordinator decide any request: there is no ownership check', async () => {
      const pending = makeRequest({ advisor: OTHER_ADVISOR_ID });
      const res = await patch(
        pending._id,
        { decision: 'approved', responseNote: 'Ok.' },
        login(ROLES.COORDINATOR, id(0x912)),
      );
      expect(res.status).toBe(200);
      expect(res.body.data.decidedBy).toBe(String(id(0x912)));
    });
  });

  describe('the body is validated', () => {
    const invalid = async (requestId, body, path) => {
      const res = await patch(requestId, body);
      expect(res.status).toBe(400);
      expect(res.body.details[0].path).toBe(path);
      expect(ExitExamRequest.findOneAndUpdate).not.toHaveBeenCalled();
    };

    it.each(['approved', 'rejected'])(
      '400 without a response note when the decision is %s',
      async (decision) => {
        const pending = makeRequest();
        await invalid(pending._id, { decision }, 'responseNote');
      },
    );

    it.each(['approved', 'rejected'])(
      '400 with an empty response note when the decision is %s',
      async (decision) => {
        const pending = makeRequest();
        await invalid(pending._id, { decision, responseNote: '' }, 'responseNote');
      },
    );

    it.each(['approved', 'rejected'])(
      '400 with a response note of only spaces when the decision is %s',
      async (decision) => {
        const pending = makeRequest();
        await invalid(pending._id, { decision, responseNote: '    ' }, 'responseNote');
      },
    );

    it.each(['maybe', 'pending', 'Approved', ''])('400 for the decision %j', async (decision) => {
      const pending = makeRequest();
      await invalid(pending._id, { decision, responseNote: 'Ok.' }, 'decision');
    });

    it('400 without a decision', async () => {
      const pending = makeRequest();
      await invalid(pending._id, { responseNote: 'Ok.' }, 'decision');
    });

    it('400 for an id that is not valid', async () => {
      const res = await patch('not-an-id', { decision: 'approved', responseNote: 'Ok.' });
      expect(res.status).toBe(400);
      expect(res.body.details[0]).toMatchObject({
        path: 'id',
        message: 'Exit exam request is not a valid id',
      });
      expect(ExitExamRequest.findById).not.toHaveBeenCalled();
    });
  });

  describe('which requests can be decided', () => {
    it('404 for an unknown request', async () => {
      const res = await decide(id(0xfff), 'approved');
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Exit exam request not found');
    });

    it.each([
      ['approved', 'approved'],
      ['approved', 'rejected'],
      ['rejected', 'approved'],
      ['rejected', 'rejected'],
    ])(
      '409 for a request that is already %s, whatever the new decision is (%s)',
      async (status, decision) => {
        const decided = makeRequest({ status, responseNote: 'Before.' });
        const res = await decide(decided._id, decision);
        expect(res.status).toBe(409);
        expect(res.body.message).toBe('This exit exam request was already decided');
        // Nothing changed.
        expect(decided.status).toBe(status);
        expect(decided.responseNote).toBe('Before.');
        expect(ExitExamRequest.findOneAndUpdate).not.toHaveBeenCalled();
      },
    );
  });

  describe('one approved exit exam per student', () => {
    it('409 when the same student already has an approved request, and the request stays pending', async () => {
      // Another advisor, another course: any approved request of the student counts.
      makeRequest({ status: 'approved', advisor: OTHER_ADVISOR_ID, courseCode: 'CSEN 801' });
      const pending = makeRequest();
      const res = await decide(pending._id, 'approved');

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('This student already has an approved exit exam');
      expect(pending.status).toBe('pending');
      expect(pending.history).toHaveLength(1);
      expect(ExitExamRequest.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('asks for the approved request of the student of this request', async () => {
      makeRequest({ status: 'approved', student: OTHER_STUDENT_ID });
      const pending = makeRequest();
      const res = await decide(pending._id, 'approved');

      // The approved request belongs to another student, so it does not block.
      expect(res.status).toBe(200);
      expect(ExitExamRequest.findOne).toHaveBeenCalledWith({
        student: STUDENT_ID,
        status: 'approved',
      });
    });

    it('lets a rejection through when the student already has an approved request', async () => {
      makeRequest({ status: 'approved', advisor: OTHER_ADVISOR_ID });
      const pending = makeRequest();
      const res = await decide(pending._id, 'rejected', 'Cannot approve a second one.');

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('rejected');
      // The approved lookup is skipped for a rejection.
      expect(ExitExamRequest.findOne).not.toHaveBeenCalled();
    });

    it('two pending requests of one student: approve the first, the second cannot be approved but can be rejected', async () => {
      const first = makeRequest({ courseCode: 'CSEN 801' });
      const second = makeRequest({ courseCode: 'CSEN 803', advisor: OTHER_ADVISOR_ID });

      expect((await decide(first._id, 'approved')).status).toBe(200);
      const again = await decide(second._id, 'approved');
      expect(again.status).toBe(409);
      expect(again.body.message).toBe('This student already has an approved exit exam');
      expect(second.status).toBe('pending');
      expect((await decide(second._id, 'rejected', 'Another one was approved.')).status).toBe(200);
      expect(second.status).toBe('rejected');
    });

    it('a rejected request of the student does not block an approval', async () => {
      makeRequest({ status: 'rejected' });
      const pending = makeRequest({ courseCode: 'CSEN 801' });
      expect((await decide(pending._id, 'approved')).status).toBe(200);
    });
  });

  describe('graduation plans', () => {
    it.each(['approved', 'rejected'])(
      'a decision (%s) does not read or change any graduation plan',
      async (decision) => {
        const pending = makeRequest();
        await decide(pending._id, decision);

        for (const method of Object.values(GraduationPlan)) {
          expect(method).not.toHaveBeenCalled();
        }
      },
    );
  });

  describe('who can decide', () => {
    it('401 without a token', async () => {
      const pending = makeRequest();
      const res = await request(app)
        .patch(`${BASE}/${pending._id}`)
        .send({ decision: 'approved', responseNote: 'Ok.' });
      expect(res.status).toBe(401);
    });

    it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
      '403 for the %s role',
      async (role) => {
        const pending = makeRequest();
        const res = await patch(
          pending._id,
          { decision: 'approved', responseNote: 'Ok.' },
          login(role),
        );
        expect(res.status).toBe(403);
        expect(pending.status).toBe('pending');
        expect(ExitExamRequest.findOneAndUpdate).not.toHaveBeenCalled();
      },
    );
  });
});

describe('GET /api/exit-exam-reviews (REQ-109)', () => {
  const day = (n) => new Date(Date.UTC(2026, 10, n, 10, 0, 0));
  const idsOf = (res) => res.body.data.items.map((item) => item.id);

  // Two pending (the 5th and the 2nd of the month) and two decided (the 9th and the 3rd), added in a mixed order.
  const mixedStore = () => ({
    decidedNew: makeRequest({
      status: 'approved',
      createdAt: day(9),
      decidedBy: COORDINATOR_ID,
      decidedAt: day(10),
    }),
    pendingOld: makeRequest({ createdAt: day(2) }),
    decidedOld: makeRequest({
      status: 'rejected',
      createdAt: day(3),
      decidedBy: COORDINATOR_ID,
      decidedAt: day(4),
    }),
    pendingNew: makeRequest({ createdAt: day(5) }),
  });

  it('answers the pending requests first, then the decided ones, newest first inside each group', async () => {
    const { decidedNew, pendingOld, decidedOld, pendingNew } = mixedStore();
    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(idsOf(res)).toEqual(
      [pendingNew, pendingOld, decidedNew, decidedOld].map((doc) => String(doc._id)),
    );
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 4, pages: 1 });
  });

  it('answers the fields of each item, with the student, the advisor and who decided', async () => {
    const decided = makeRequest({
      status: 'approved',
      responseNote: 'Approved.',
      decidedBy: COORDINATOR_ID,
      decidedAt: day(10),
      createdAt: day(9),
    });
    const res = await list();

    expect(res.body.data.items[0]).toEqual({
      id: String(decided._id),
      status: 'approved',
      courseCode: 'CSEN 803',
      reason: 'Failed the course once.',
      responseNote: 'Approved.',
      decidedAt: day(10).toISOString(),
      decidedBy: { id: String(COORDINATOR_ID), fullName: 'Dr Coordinator' },
      createdAt: day(9).toISOString(),
      student: { id: String(STUDENT_ID), studentId: STUDENT_NUMBER, fullName: 'Ahmed Hassan' },
      advisor: { id: String(ADVISOR_ID), fullName: 'Hana Adel' },
    });
  });

  it('answers an empty list when there is no request', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(res.body.data.meta.total).toBe(0);
  });

  it.each([
    ['pending', ['pendingNew', 'pendingOld']],
    ['approved', ['decidedNew']],
    ['rejected', ['decidedOld']],
  ])('?status=%s answers only those requests, newest first', async (status, names) => {
    const docs = mixedStore();
    const res = await list(`?status=${status}`);

    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual(names.map((name) => String(docs[name]._id)));
    expect(res.body.data.meta.total).toBe(names.length);
  });

  it('400 for a status that does not exist', async () => {
    const res = await list('?status=maybe');
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('status');
  });

  it('pages the list: a page can end the pending group and start the decided group', async () => {
    const { decidedNew, pendingOld, decidedOld, pendingNew } = mixedStore();
    const extraPending = makeRequest({ createdAt: day(7) });
    // Pending: the 7th, 5th, 2nd. Decided: the 9th, 3rd. Pages of two.
    const first = await list('?limit=2&page=1');
    const second = await list('?limit=2&page=2');
    const third = await list('?limit=2&page=3');

    expect(idsOf(first)).toEqual([extraPending, pendingNew].map((doc) => String(doc._id)));
    expect(idsOf(second)).toEqual([pendingOld, decidedNew].map((doc) => String(doc._id)));
    expect(idsOf(third)).toEqual([String(decidedOld._id)]);
    expect(second.body.data.meta).toEqual({ page: 2, limit: 2, total: 5, pages: 3 });
  });

  it('pages a group on its own with ?status', async () => {
    mixedStore();
    makeRequest({ createdAt: day(7) });
    const res = await list('?status=pending&limit=2&page=2');
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.meta).toEqual({ page: 2, limit: 2, total: 3, pages: 2 });
  });

  describe('who can list', () => {
    it('401 without a token', async () => {
      expect((await request(app).get(BASE)).status).toBe(401);
    });

    it.each([ROLES.ADVISOR, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])(
      '403 for the %s role',
      async (role) => {
        const res = await list('', login(role));
        expect(res.status).toBe(403);
        expect(ExitExamRequest.find).not.toHaveBeenCalled();
      },
    );
  });
});
