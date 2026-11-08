import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';
import { assertDeadlineOpen } from '../src/utils/deadline.js';

const termId = '64b000000000000000000016';
const admin = { _id: termId, role: 'administrator', isActive: true };
const payload = {
  academicYear: '2026/2027',
  season: 'Winter',
  termStart: '2026-09-01T00:00:00+03:00',
  termEnd: '2027-01-31T23:59:59+02:00',
  teachingStart: '2026-09-15T00:00:00Z',
  teachingEnd: '2027-01-15T23:59:59Z',
  advisingDeadline: '2026-09-10T23:59:59.123+03:00',
  swapDeadline: '2026-09-20T23:59:59Z',
};

// Exercise real HTTP middleware/controller/service while replacing only database IO.
beforeEach(() => {
  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Term, 'create').mockResolvedValue(new Term({ ...payload, _id: termId }));
  const existing = {
    ...payload,
    _id: termId,
    updatedAt: new Date('2026-10-03T09:00:00Z'),
  };
  vi.spyOn(Term, 'findById').mockReturnValue({
    lean: vi.fn().mockResolvedValue(existing),
  });
  vi.spyOn(Term, 'findOneAndUpdate').mockResolvedValue(new Term({ ...payload, _id: termId }));
  const query = {
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([new Term({ ...payload, _id: termId })]),
  };
  vi.spyOn(Term, 'find').mockReturnValue(query);
  vi.spyOn(Term, 'countDocuments').mockResolvedValue(1);
});
// Restore database methods and clock between independent test cases.
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// Attach an actual signed administrator JWT to the selected mutation.
function mutation(method, body, id = termId) {
  return request(app)
    [method](method === 'post' ? '/api/terms' : `/api/terms/${id}`)
    .set('Authorization', `Bearer ${signToken(admin)}`)
    .send(body);
}

describe('administrator term selection list', () => {
  // The browser receives complete term fields and IDs in the existing list envelope.
  it('lists stored terms with default pagination and stable ordering', async () => {
    const response = await request(app)
      .get('/api/terms')
      .set('Authorization', `Bearer ${signToken(admin)}`);
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      _id: termId,
      academicYear: payload.academicYear,
    });
    expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    const query = Term.find.mock.results[0].value;
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(query.skip).toHaveBeenCalledWith(0);
    expect(query.limit).toHaveBeenCalledWith(20);
  });
  // Fetching later pages lets the selector include terms beyond the first hundred.
  it('applies requested pagination and returns an empty list without inventing terms', async () => {
    Term.countDocuments.mockResolvedValue(0);
    const query = Term.find();
    Term.find.mockClear();
    query.limit.mockResolvedValue([]);
    const response = await request(app)
      .get('/api/terms?page=2&limit=100')
      .set('Authorization', `Bearer ${signToken(admin)}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    expect(response.body.meta).toEqual({ page: 2, limit: 100, total: 0, pages: 0 });
    expect(query.skip).toHaveBeenCalledWith(100);
  });
  // Invalid or unsafe pagination is rejected before database reads.
  it.each(['page=0', 'page=1.5', 'limit=101', 'limit=0', 'page=9007199254740991'])(
    'rejects invalid pagination %s',
    async (query) => {
      const response = await request(app)
        .get(`/api/terms?${query}`)
        .set('Authorization', `Bearer ${signToken(admin)}`);
      expect(response.status).toBe(400);
      expect(Term.find).not.toHaveBeenCalled();
    },
  );
  // Term discovery uses the same authentication and administrator restrictions as editing.
  it('denies unauthenticated requests and non-administrator roles', async () => {
    expect((await request(app).get('/api/terms')).status).toBe(401);
    for (const role of ['advisor', 'coordinator', 'normal_student', 'advising_student']) {
      User.findById.mockResolvedValue({ ...admin, role });
      const response = await request(app)
        .get('/api/terms')
        .set('Authorization', `Bearer ${signToken(admin)}`);
      expect(response.status).toBe(403);
    }
    expect(Term.find).not.toHaveBeenCalled();
  });
});

describe('academic term HTTP contracts (mocked database IO)', () => {
  // Re-evaluate the historical creation case for every supported season.
  it.each(['Winter', 'Spring', 'Summer'])('creates supported season %s', async (season) => {
    expect((await mutation('post', { ...payload, season })).status).toBe(201);
    expect(Term.create).toHaveBeenCalledWith({ ...payload, season });
  });
  // Re-evaluate complete and identity-only updates without adding fields or chronology rules.
  it.each([{ ...payload, season: 'Spring' }, { season: 'Summer' }])(
    'updates recognized identity and dates %j',
    async (changes) => {
      expect((await mutation('patch', changes)).status).toBe(200);
      expect(Term.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: termId, updatedAt: expect.any(Date) },
        { $set: changes },
        { returnDocument: 'after', runValidators: true },
      );
    },
  );
  // Verify unauthenticated and malformed bearer tokens cannot mutate either endpoint.
  it.each(['post', 'patch'])('%s requires valid authentication', async (method) => {
    const url = method === 'post' ? '/api/terms' : `/api/terms/${termId}`;
    for (const token of ['', 'Bearer garbage']) {
      const response = await request(app)[method](url).set('Authorization', token).send(payload);
      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    }
    expect(Term.create).not.toHaveBeenCalled();
    expect(Term.findOneAndUpdate).not.toHaveBeenCalled();
  });
  // Every other stakeholder must be denied by the backend regardless of UI navigation.
  it.each(['advisor', 'coordinator', 'normal_student', 'advising_student'])(
    'denies %s',
    async (role) => {
      User.findById.mockResolvedValue({ ...admin, role });
      expect((await mutation('post', payload)).status).toBe(403);
      expect((await mutation('patch', { season: 'Summer' })).status).toBe(403);
    },
  );
  // Inactive and removed accounts must lose access even with a correctly signed JWT.
  it.each([null, { ...admin, isActive: false }])('rejects unavailable account %j', async (user) => {
    User.findById.mockResolvedValue(user);
    expect((await mutation('post', payload)).status).toBe(401);
  });
  // Ensure all dates reach persistence and the envelope serializes timezone instants exactly.
  it('creates the complete term and returns UTC milliseconds', async () => {
    const response = await mutation('post', { ...payload, untrusted: 'removed' });
    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.term._id).toBe(termId);
    expect(response.body.data.term.advisingDeadline).toBe('2026-09-10T20:59:59.123Z');
    expect(Term.create).toHaveBeenCalledWith(payload);
  });
  it.each([
    ['termEnd', '2026-08-31T21:00:00Z'],
    ['teachingEnd', '2026-09-15T00:00:00Z'],
    ['teachingStart', '2026-08-31T20:59:59Z'],
    ['advisingDeadline', '2027-01-16T00:00:00Z'],
    ['swapDeadline', '2027-01-16T00:00:00Z'],
  ])('rejects inconsistent %s during creation', async (field, value) => {
    const response = await mutation('post', { ...payload, [field]: value });
    expect(response.status).toBe(400);
    expect(response.body.details).toContainEqual(expect.objectContaining({ path: field }));
    expect(Term.create).not.toHaveBeenCalled();
  });
  it('rejects teachingEnd after termEnd during creation', async () => {
    const response = await mutation('post', {
      ...payload,
      teachingEnd: '2027-02-01T00:00:00Z',
    });
    expect(response.status).toBe(400);
    expect(response.body.details).toContainEqual(expect.objectContaining({ path: 'teachingEnd' }));
    expect(Term.create).not.toHaveBeenCalled();
  });
  // Invalid creation fields must be stopped before any database call.
  it.each([
    {},
    { ...payload, season: 'Autumn' },
    { ...payload, termStart: '2026-09-01' },
    { ...payload, termStart: '2026-09-01T12:00:00' },
    { ...payload, termEnd: null },
    { ...payload, termStart: '2026-02-29T12:00:00Z' },
    { ...payload, termStart: '2026-04-31T12:00:00Z' },
    { ...payload, termStart: '+002026-02-29T12:00:00Z' },
  ])('rejects invalid creation %j', async (input) => {
    const response = await mutation('post', input);
    expect(response.status).toBe(400);
    expect(response.body.details.length).toBeGreaterThan(0);
    expect(Term.create).not.toHaveBeenCalled();
  });
  // Prove partial writes use only supplied fields and enable atomic update validators.
  it('updates an expired deadline atomically and preserves omitted values', async () => {
    const changes = { advisingDeadline: '2001-01-01T00:00:00Z' };
    Term.findOneAndUpdate.mockResolvedValue(new Term({ ...payload, ...changes, _id: termId }));
    const response = await mutation('patch', {
      ...changes,
      _id: 'injected',
      $set: { season: 'Summer' },
    });
    expect(response.status).toBe(200);
    expect(response.body.data.term.season).toBe(payload.season);
    expect(response.body.data.term._id).toBe(termId);
    expect(Term.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: termId, updatedAt: expect.any(Date) },
      { $set: changes },
      { returnDocument: 'after', runValidators: true },
    );
  });
  it('checks a partial date update against stored dates', async () => {
    const response = await mutation('patch', { termEnd: '2026-08-31T20:00:00Z' });
    expect(response.status).toBe(400);
    expect(response.body.details).toContainEqual(expect.objectContaining({ path: 'termEnd' }));
    expect(Term.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('fixes an inconsistent stored term when the corrected date is sent', async () => {
    const existing = {
      ...payload,
      teachingStart: '2026-08-31T00:00:00Z',
      _id: termId,
      updatedAt: new Date('2026-10-03T09:00:00Z'),
    };
    Term.findById.mockReturnValue({ lean: vi.fn().mockResolvedValue(existing) });
    const response = await mutation('patch', { teachingStart: payload.teachingStart });
    expect(response.status).toBe(200);
    expect(Term.findOneAndUpdate).toHaveBeenCalled();
  });
  // Future action checks consume the updated deadline returned by storage.
  it('permits extending an expired deadline and evaluating its latest stored value', async () => {
    const changes = { advisingDeadline: '2001-01-01T00:00:00Z' };
    const stored = new Term({ ...payload, ...changes, _id: termId });
    Term.findOneAndUpdate.mockResolvedValue(stored);
    expect((await mutation('patch', changes)).status).toBe(200);
    expect(() => assertDeadlineOpen(stored.advisingDeadline)).toThrow();
  });
  // Ensure malformed IDs, empty/unknown bodies and bad field values never reach persistence.
  it.each([
    [{}, termId],
    [{ unknown: 'x' }, termId],
    [{ season: 'Autumn' }, termId],
    [{ swapDeadline: '' }, termId],
    [{ advisingDeadline: '2026-02-29T12:00:00+03:00' }, termId],
    [{ swapDeadline: '2026-04-31T12:00:00Z' }, termId],
    [{ season: 'Summer' }, 'bad-id'],
  ])('rejects invalid patch %j', async (body, id) => {
    expect((await mutation('patch', body, id)).status).toBe(400);
    expect(Term.findOneAndUpdate).not.toHaveBeenCalled();
  });
  // Missing term IDs must retain the documented 404 error envelope.
  it('reports a missing stored term', async () => {
    Term.findById.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });
    const response = await mutation('patch', { season: 'Summer' });
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ success: false, message: 'Academic term not found' });
  });
  it('returns 409 when the term was changed concurrently', async () => {
    Term.findOneAndUpdate.mockResolvedValue(null);
    const response = await mutation('patch', { season: 'Summer' });
    expect(response.status).toBe(409);
    expect(response.body.message).toBe(
      'This term was changed by someone else. Reload it and try again.',
    );
  });
  // Check duplicate-key translation for both mutations without claiming a live index write.
  it.each(['post', 'patch'])('maps %s database duplicate error to 409', async (method) => {
    const duplicate = { code: 11000, keyValue: { academicYear: '2026/2027', season: 'Winter' } };
    (method === 'post' ? Term.create : Term.findOneAndUpdate).mockRejectedValue(duplicate);
    expect((await mutation(method, payload)).status).toBe(409);
  });
});

describe('Term schema and exact deadline boundaries', () => {
  // Keep timezone-qualified ISO leap-year dates accepted by the existing backend contract.
  it.each([
    '2024-02-29T12:00:00Z',
    '2000-02-29T12:00:00Z',
    '+002026-02-28T12:00:00Z',
    '-000004-02-29T12:00:00Z',
  ])('accepts valid calendar date %s', async (termStart) => {
    expect((await mutation('post', { ...payload, termStart })).status).toBe(201);
  });
  // Direct model validation enforces year semantics not delegated to HTTP regex validation.
  it.each(['2026/2028', 'bad'])('rejects nonconsecutive academic year %s', (academicYear) => {
    expect(new Term({ ...payload, academicYear }).validateSync().errors.academicYear).toBeDefined();
  });
  // Approved unrestricted chronology must survive model validation and schema metadata.
  it('preserves all field types, required dates, timestamps and unique identity index', () => {
    expect(
      new Term({ ...payload, termEnd: '2000-01-01T00:00:00Z' }).validateSync(),
    ).toBeUndefined();
    for (const name of Object.keys(payload).slice(2)) {
      expect(Term.schema.path(name).instance).toBe('Date');
      expect(Term.schema.path(name).isRequired).toBe(true);
    }
    expect(Term.schema.options.timestamps).toBe(true);
    expect(Term.schema.indexes()).toContainEqual([
      { academicYear: 1, season: 1 },
      { unique: true },
    ]);
  });
  // Deadlines permit the exact millisecond and reject the first subsequent millisecond.
  it.each([-1, 0, 1])('evaluates relative deadline offset %d milliseconds', (offset) => {
    vi.useFakeTimers();
    const deadline = new Date('2026-10-04T20:59:59.123Z');
    vi.setSystemTime(deadline.getTime() + offset);
    if (offset > 0) {
      try {
        assertDeadlineOpen(deadline);
        throw new Error('guard did not block');
      } catch (error) {
        expect(error.statusCode).toBe(403);
      }
    } else expect(() => assertDeadlineOpen(deadline)).not.toThrow();
  });
  // Invalid stored values must fail closed rather than authorize an affected action.
  it.each([undefined, null, '2026-10-04T20:00:00Z', new Date('invalid')])(
    'fails closed for %j',
    (value) => {
      expect(() => assertDeadlineOpen(value)).toThrow(TypeError);
    },
  );
});
