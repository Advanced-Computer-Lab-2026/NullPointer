import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { signToken } from '../src/utils/jwt.js';
import { createOffering, getPublishedOfferingForTerm } from '../src/services/offering.service.js';
import {
  admin, termId, offeringId, courseId, coursePayload, termPayload, slotPayload, offeringPayload,
  validatedDocument, populatedOffering,
} from './feature-fixtures.js';

// Keeps real document validation and serialization while isolating database operations.
beforeEach(() => {
  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Term, 'findById').mockResolvedValue(new Term({ _id: termId, ...termPayload() }));
  vi.spyOn(Term, 'exists').mockResolvedValue({ _id: termId });
  vi.spyOn(Course, 'findById').mockResolvedValue(new Course({ _id: courseId, ...coursePayload() }));
  vi.spyOn(Offering, 'create').mockImplementation(async (data) => {
    return validatedDocument(Offering, data);
  });
});

// Ensures mocks do not leak across independent feature cases.
afterEach(() => vi.restoreAllMocks());

// Executes genuine bearer-token middleware for an administrator request.
function authenticated(method, path) {
  return request(app)[method](path).set('Authorization', `Bearer ${signToken(admin)}`);
}

// Emulates a Mongoose read chain with tracked operations and document results.
function readQuery(value) {
  const query = {
    populate: vi.fn(), sort: vi.fn(), skip: vi.fn(), limit: vi.fn(),
    then: undefined,
  };
  query.populate.mockReturnValue(query);
  query.sort.mockReturnValue(query);
  query.skip.mockReturnValue(query);
  query.limit.mockResolvedValue(value);
  // Makes detail populate chains awaitable without flattening hydrated documents.
  query.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return query;
}

describe('REQ-022 offering creation', () => {
  // Each approved lecture/tutorial/lab configuration is valid without optional types.
  it.each([
    ['lab'], ['tutorial'], ['lecture'], ['lecture', 'tutorial'], ['lecture', 'lab'], ['lecture', 'tutorial', 'lab'],
  ])('creates configuration %j with server counts and calculated capacity', async (...types) => {
    const response = await authenticated('post', '/api/offerings').send(offeringPayload({
      slots: types.map((type) => slotPayload(type)),
    }));
    expect(response.status).toBe(201);
    expect(response.body.data.offering.slots).toHaveLength(types.length);
    for (const slot of response.body.data.offering.slots) {
      expect(slot).toMatchObject({ assignedCount: 0, remainingCapacity: 80, room: 'C1.101' });
      expect(slot._id).toMatch(/^[a-f0-9]{24}$/);
    }
    expect(response.body.data.offering).toMatchObject({
      instructors: ['QA instructor'], isPublished: false,
    });
  });

  // Neither a missing user nor another stakeholder may create offerings.
  it.each(['missing', 'invalid', 'advisor', 'coordinator', 'normal_student', 'advising_student'])(
    'rejects %s access', async (kind) => {
      const operation = request(app).post('/api/offerings');
      if (kind === 'invalid') operation.set('Authorization', 'Bearer invalid');
      if (!['missing', 'invalid'].includes(kind)) {
        User.findById.mockResolvedValue({ ...admin, role: kind });
        operation.set('Authorization', `Bearer ${signToken(admin)}`);
      }
      const response = await operation.send(offeringPayload());
      expect(response.status).toBe(['missing', 'invalid'].includes(kind) ? 401 : 403);
      expect(Offering.create).not.toHaveBeenCalled();
    },
  );

  // Invalid business inputs cannot reach catalogue or offering writes.
  it.each([
    ['empty slots', { slots: [] }], ['missing instructor', { instructors: [] }],
    ['invalid major', { eligibleGroups: [{ major: 'UNKNOWN', semester: 3 }] }],
    ['invalid semester', { eligibleGroups: [{ major: 'CS', semester: 13 }] }],
    ['malformed term', { term: 'invalid' }], ['publication string', { isPublished: 'true' }],
    ['assigned count', { slots: [slotPayload('lecture', { assignedCount: 2 })] }],
    ['remaining capacity', { slots: [slotPayload('lecture', { remainingCapacity: 5 })] }],
    ['end equal start', { slots: [slotPayload('lecture', { endTime: '09:00' })] }],
    ['end before start', { slots: [slotPayload('lecture', { endTime: '08:00' })] }],
    ['invalid time', { slots: [slotPayload('lecture', { startTime: '24:00' })] }],
    ['unsupported day', { slots: [slotPayload('lecture', { day: 'Friday' })] }],
    ['zero capacity', { slots: [slotPayload('lecture', { maxCapacity: 0 })] }],
    ['fractional group', { slots: [slotPayload('lecture', { groupNumber: 1.5 })] }],
    ['empty room', { slots: [slotPayload('lecture', { room: ' ' })] }],
  ])('rejects %s with 400 before persistence', async (_label, changes) => {
    const response = await authenticated('post', '/api/offerings').send(offeringPayload(changes));
    expect(response.status).toBe(400);
    expect(response.body.details.length).toBeGreaterThan(0);
    expect(Course.findById).not.toHaveBeenCalled();
    expect(Offering.create).not.toHaveBeenCalled();
  });

  // A missing academic term cannot create a partial catalogue or offering write.
  it('returns 404 for missing term before the catalogue stub', async () => {
    Term.findById.mockResolvedValue(null);
    const response = await authenticated('post', '/api/offerings').send(offeringPayload());
    expect(response.status).toBe(404);
    expect(Course.findById).not.toHaveBeenCalled();
  });

  // The HTTP error handler exposes course/term identity conflict coherently.
  it('maps duplicate offering to 409', async () => {
    Offering.create.mockRejectedValue({
      code: 11000, keyValue: { course: 'fixture', term: termId },
    });
    const response = await authenticated('post', '/api/offerings').send(offeringPayload());
    expect(response.status).toBe(409);
    expect(response.body.success).toBe(false);
  });

  // Internal callers cannot inject an initial student assignment through the service.
  it('resets supplied service counts and derives remaining capacity', async () => {
    const document = await createOffering(offeringPayload({
      slots: [slotPayload('lecture', { assignedCount: 70, remainingCapacity: 1 })],
    }));
    expect(document.slots[0].assignedCount).toBe(0);
    expect(document.slots[0].remainingCapacity).toBe(80);
  });

  // Model validation must defend capacity independently of HTTP validation.
  it.each([-1, 81, 1.5])('rejects persisted assignment count %s', async (assignedCount) => {
    const document = new Offering({
      ...offeringPayload(), course: courseId,
      slots: [slotPayload('lecture', { assignedCount })],
    });
    await expect(document.validate()).rejects.toMatchObject({ name: 'ValidationError' });
  });
});

describe('REQ-022 catalogue reference and publication coupling', () => {
  // References must resolve to an existing complete catalogue record.
  it('rejects a missing catalogue reference', async () => {
    Course.findById.mockResolvedValue(null);
    const response = await authenticated('post', '/api/offerings').send(offeringPayload());
    expect(response.status).toBe(404);
    expect(Offering.create).not.toHaveBeenCalled();
  });

  // Object-based stub creation is no longer part of the offering contract.
  it('rejects legacy code/name objects before persistence', async () => {
    const response = await authenticated('post', '/api/offerings').send(offeringPayload({
      course: { code: 'CHEMp 102', name: 'Legacy input' },
    }));
    expect(response.status).toBe(400);
    expect(Course.findById).not.toHaveBeenCalled();
  });

  // Scheduling must validate both the selected term and current publication state.
  it.each(['published', 'unpublished', 'missing'])('guards %s offering', async (kind) => {
    const document = kind === 'missing' ? null : { isPublished: kind === 'published' };
    vi.spyOn(Offering, 'findOne').mockResolvedValue(document);
    const operation = getPublishedOfferingForTerm(offeringId, termId);
    if (kind === 'published') await expect(operation).resolves.toBe(document);
    else await expect(operation).rejects.toMatchObject({
      statusCode: kind === 'missing' ? 404 : 403,
    });
    expect(Offering.findOne).toHaveBeenCalledWith({ _id: offeringId, term: termId });
  });
});

describe('REQ-023 offering list and detail', () => {
  let listQuery;
  let document;

  // Hydrated populated records retain all timetable fields and calculated capacity.
  beforeEach(() => {
    document = populatedOffering(Offering, Course, Term, {
      slots: [
        slotPayload('lecture', { assignedCount: 5 }), slotPayload('tutorial'), slotPayload('lab'),
      ],
    });
    listQuery = readQuery([document]);
    vi.spyOn(Offering, 'find').mockReturnValue(listQuery);
    vi.spyOn(Offering, 'countDocuments').mockResolvedValue(1);
    vi.spyOn(Offering, 'findById').mockReturnValue(readQuery(document));
  });

  // Selected-term reads must use validated filters and documented pagination.
  it('returns all offering details including unpublished state and capacities', async () => {
    const response = await authenticated('get', `/api/offerings?term=${termId}`);
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(response.body.data[0]).toMatchObject({
      course: { code: 'CHEMp 102', name: 'QA fixture course' },
      term: { academicYear: '2026/2027', season: 'Winter' },
      instructors: ['QA instructor'],
      eligibleGroups: [{ major: 'CS', semester: 3 }], isPublished: false,
    });
    expect(response.body.data[0].slots.map((slot) => slot.type))
      .toEqual(['lecture', 'tutorial', 'lab']);
    expect(response.body.data[0].slots[0]).toMatchObject({
      groupNumber: 1, day: 'Saturday', startTime: '09:00', endTime: '10:30', room: 'C1.101',
      maxCapacity: 80, assignedCount: 5, remainingCapacity: 75,
    });
    expect(Offering.find).toHaveBeenCalledWith({ term: termId });
    expect(Offering.countDocuments).toHaveBeenCalledWith({ term: termId });
  });

  // Selection must return the same populated metadata in the detail envelope.
  it('returns selected detail with every slot and current remaining seats', async () => {
    const response = await authenticated('get', `/api/offerings/${offeringId}`);
    expect(response.status).toBe(200);
    expect(response.body.data.offering._id).toBe(offeringId);
    expect(response.body.data.offering.slots).toHaveLength(3);
    expect(response.body.data.offering.slots[0].remainingCapacity).toBe(75);
    expect(response.body.data.offering.term.academicYear).toBe('2026/2027');
  });

  // String query values are converted to numeric bounded page arguments.
  it('paginates with stable descending order and correct totals', async () => {
    Offering.countDocuments.mockResolvedValue(5);
    const response = await authenticated('get', `/api/offerings?term=${termId}&page=2&limit=2`);
    expect(response.body.meta).toEqual({ page: 2, limit: 2, total: 5, pages: 3 });
    expect(listQuery.skip).toHaveBeenCalledWith(2);
    expect(listQuery.limit).toHaveBeenCalledWith(2);
    expect(listQuery.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
  });

  // Search covers the whole term by course code or name, with regex characters treated literally.
  it('filters the whole term by course code or name when search is given', async () => {
    const distinct = vi.fn().mockResolvedValue([courseId]);
    vi.spyOn(Course, 'find').mockReturnValue({ distinct });
    const response = await authenticated('get', `/api/offerings?term=${termId}&search=${encodeURIComponent(' CHEMp (102 ')}`);
    expect(response.status).toBe(200);
    const [courseFilter] = Course.find.mock.calls[0];
    const pattern = courseFilter.$or[0].code;
    expect(pattern.test('chemp (102')).toBe(true);
    expect(pattern.test('CHEMp 102')).toBe(false);
    expect(distinct).toHaveBeenCalledWith('_id');
    expect(Offering.find).toHaveBeenCalledWith({ term: termId, course: { $in: [courseId] } });
    expect(Offering.countDocuments).toHaveBeenCalledWith({ term: termId, course: { $in: [courseId] } });
  });

  // An existing empty term is successful, distinct from a missing term.
  it('returns empty list and zero pages for an existing term', async () => {
    Offering.find.mockReturnValue(readQuery([]));
    Offering.countDocuments.mockResolvedValue(0);
    const response = await authenticated('get', `/api/offerings?term=${termId}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    expect(response.body.meta.pages).toBe(0);
  });

  // Untrusted query extras cannot inject database operators or hide unpublished rows.
  it('strips unknown query fields without changing selected-term filter', async () => {
    const response = await authenticated(
      'get', `/api/offerings?term=${termId}&isPublished=true&unexpected=x`,
    );
    expect(response.status).toBe(200);
    expect(Offering.find).toHaveBeenCalledWith({ term: termId });
    expect(response.body.data[0].isPublished).toBe(false);
  });

  // Invalid pagination and identifiers must be rejected before reads.
  it.each([
    '', '?term=bad', `?term=${termId}&page=0`, `?term=${termId}&page=1.5`,
    `?term=${termId}&limit=101`, `?term=${termId}&page=9007199254740991`,
  ])('rejects invalid list query %s', async (query) => {
    const response = await authenticated('get', `/api/offerings${query}`);
    expect(response.status).toBe(400);
    expect(Offering.find).not.toHaveBeenCalled();
  });

  // Missing term records cannot be mistaken for an existing empty term.
  it('returns 404 for missing selected term', async () => {
    Term.exists.mockResolvedValue(null);
    const response = await authenticated('get', `/api/offerings?term=${termId}`);
    expect(response.status).toBe(404);
    expect(Offering.find).not.toHaveBeenCalled();
  });

  // Detail errors preserve invalid-ID and not-found distinctions.
  it.each(['bad', offeringId])('reports detail error for %s', async (id) => {
    Offering.findById.mockReturnValue(readQuery(null));
    const response = await authenticated('get', `/api/offerings/${id}`);
    expect(response.status).toBe(id === 'bad' ? 400 : 404);
  });

  // Each read endpoint requires login and administrator authorization.
  it.each([
    [`/api/offerings?term=${termId}`, 'missing'], [`/api/offerings/${offeringId}`, 'missing'],
    [`/api/offerings?term=${termId}`, 'advisor'], [`/api/offerings/${offeringId}`, 'advisor'],
  ])('protects %s against %s', async (path, kind) => {
    const operation = request(app).get(path);
    if (kind === 'advisor') {
      User.findById.mockResolvedValue({ ...admin, role: 'advisor' });
      operation.set('Authorization', `Bearer ${signToken(admin)}`);
    }
    const response = await operation;
    expect(response.status).toBe(kind === 'missing' ? 401 : 403);
    expect(Offering.find).not.toHaveBeenCalled();
    expect(Offering.findById).not.toHaveBeenCalled();
  });
});
