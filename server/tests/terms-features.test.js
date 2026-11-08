import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';
import { assertDeadlineOpen } from '../src/utils/deadline.js';
import { admin, termId, termPayload, validatedDocument } from './feature-fixtures.js';

// Isolates persistence while executing real auth, route, service, and model validation.
beforeEach(async () => {
  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Term, 'create').mockImplementation(async (data) => {
    return validatedDocument(Term, data);
  });
  const existing = {
    ...termPayload(),
    _id: termId,
    updatedAt: new Date('2026-10-03T09:00:00Z'),
  };
  vi.spyOn(Term, 'findById').mockReturnValue({
    lean: vi.fn().mockResolvedValue(existing),
  });
  vi.spyOn(Term, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
    return validatedDocument(Term, { _id: termId, ...termPayload(), ...update.$set });
  });
});

// Restores model methods and clocks so feature tests cannot affect other suites.
afterEach(() => vi.restoreAllMocks());

// Sends a request through genuine JWT authentication.
function authenticated(method, path) {
  return request(app)
    [method](path)
    .set('Authorization', `Bearer ${signToken(admin)}`);
}

describe('REQ-016 academic term creation', () => {
  // Exercises each supported season through the complete HTTP stack.
  it.each(['Winter', 'Spring', 'Summer'])('creates %s with UTC dates', async (season) => {
    const response = await authenticated('post', '/api/terms').send(termPayload({ season }));
    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.term).toMatchObject({
      academicYear: '2026/2027',
      season,
      termStart: '2026-08-31T21:00:00.000Z',
    });
    expect(response.body.data.term._id).toMatch(/^[a-f0-9]{24}$/);
    expect(response.body.data.term.createdAt).toBeDefined();
  });

  // Authentication must run before persistence or validation.
  it.each(['missing', 'invalid', 'inactive'])('rejects %s authentication', async (kind) => {
    const operation = request(app).post('/api/terms');
    if (kind === 'invalid') operation.set('Authorization', 'Bearer invalid');
    if (kind === 'inactive') {
      User.findById.mockResolvedValue({ ...admin, isActive: false });
      operation.set('Authorization', `Bearer ${signToken(admin)}`);
    }
    const response = await operation.send(termPayload());
    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
    expect(Term.create).not.toHaveBeenCalled();
  });

  // Every other existing stakeholder is excluded from administrator writes.
  it.each(['advisor', 'coordinator', 'normal_student', 'advising_student'])(
    'rejects role %s',
    async (role) => {
      User.findById.mockResolvedValue({ ...admin, role });
      const response = await authenticated('post', '/api/terms').send(termPayload());
      expect(response.status).toBe(403);
      expect(Term.create).not.toHaveBeenCalled();
    },
  );

  // Invalid dates and identities must fail before any accepted database write.
  it.each([
    ['missing date', { swapDeadline: undefined }],
    ['timezone missing', { termStart: '2026-09-01T00:00:00' }],
    ['date only', { termStart: '2026-09-01' }],
    ['invalid date', { termStart: 'not-a-date' }],
    ['year format', { academicYear: '2026-2027' }],
    ['nonconsecutive years', { academicYear: '2026/2028' }],
    ['invalid season', { season: 'Autumn' }],
  ])('rejects %s with a validation envelope', async (_name, changes) => {
    const response = await authenticated('post', '/api/terms').send(termPayload(changes));
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ success: false, message: 'Validation failed' });
    expect(response.body.details.length).toBeGreaterThan(0);
  });

  // Unknown fields are still stripped while invalid chronology is rejected.
  it('rejects reversed date chronology and strips unknown fields', async () => {
    const response = await authenticated('post', '/api/terms').send(
      termPayload({
        termStart: '2029-01-01T00:00:00Z',
        termEnd: '2020-01-01T00:00:00Z',
        injected: true,
      }),
    );
    expect(response.status).toBe(400);
    expect(response.body.details).toContainEqual(expect.objectContaining({ path: 'termEnd' }));
    expect(Term.create).not.toHaveBeenCalled();
  });

  // MongoDB uniqueness errors must expose the documented conflict status.
  it('maps duplicate year/season to 409', async () => {
    Term.create.mockRejectedValue({
      code: 11000,
      keyValue: { academicYear: '2026/2027', season: 'Winter' },
    });
    const response = await authenticated('post', '/api/terms').send(termPayload());
    expect(response.status).toBe(409);
    expect(response.body.success).toBe(false);
  });
});

describe('REQ-017 academic term update', () => {
  // A partial patch must preserve all unspecified fields and return the final record.
  it('updates only the selected fields with atomic validated persistence', async () => {
    const response = await authenticated('patch', `/api/terms/${termId}`).send({
      season: 'Spring',
    });
    expect(response.status).toBe(200);
    expect(response.body.data.term).toMatchObject({ season: 'Spring', academicYear: '2026/2027' });
    expect(response.body.data.term.swapDeadline).toBe('2026-09-20T20:59:59.000Z');
    expect(Term.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: termId, updatedAt: expect.any(Date) },
      { $set: { season: 'Spring' } },
      { returnDocument: 'after', runValidators: true },
    );
  });

  // Administration is permitted to extend an expired deadline without workflow mutation.
  it('changes an expired deadline and the guard uses the returned stored date', async () => {
    const now = new Date('2026-10-03T12:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now.getTime());
    expect(() => assertDeadlineOpen(new Date(termPayload().advisingDeadline))).toThrow();
    const response = await authenticated('patch', `/api/terms/${termId}`).send({
      advisingDeadline: '2026-10-04T12:00:00Z',
    });
    expect(response.status).toBe(200);
    const storedDeadline = new Date(response.body.data.term.advisingDeadline);
    expect(() => assertDeadlineOpen(storedDeadline)).not.toThrow();
  });

  // All documented term fields remain administratively editable.
  it('updates identity and all dates together', async () => {
    const response = await authenticated('patch', `/api/terms/${termId}`).send(
      termPayload({
        academicYear: '2027/2028',
        season: 'Summer',
      }),
    );
    expect(response.status).toBe(200);
    expect(response.body.data.term.academicYear).toBe('2027/2028');
  });

  // Empty or invalid patches must not become silent successful no-ops.
  it.each([
    ['empty', {}],
    ['unknown only', { injected: true }],
    ['timezone missing', { swapDeadline: '2026-10-03T12:00:00' }],
    ['nonconsecutive', { academicYear: '2027/2029' }],
  ])('rejects %s patch', async (_name, changes) => {
    const response = await authenticated('patch', `/api/terms/${termId}`).send(changes);
    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  // Identifier and missing-record errors are distinct.
  it('rejects malformed ID before persistence', async () => {
    const response = await authenticated('patch', '/api/terms/bad').send({ season: 'Spring' });
    expect(response.status).toBe(400);
    expect(Term.findOneAndUpdate).not.toHaveBeenCalled();
  });

  // A deleted or unavailable term must return the documented not-found envelope.
  it('returns 404 for a missing term', async () => {
    Term.findById.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });
    const response = await authenticated('patch', `/api/terms/${termId}`).send({
      season: 'Spring',
    });
    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
  });

  // Database conflicts remain distinguishable from other server failures.
  it('returns 409 for duplicate updated identity', async () => {
    Term.findOneAndUpdate.mockRejectedValue({
      code: 11000,
      keyValue: { academicYear: '2026/2027' },
    });
    const response = await authenticated('patch', `/api/terms/${termId}`).send({
      season: 'Spring',
    });
    expect(response.status).toBe(409);
  });

  // Update authorization must protect existing records from non-admin edits.
  it.each(['missing', 'advisor'])('rejects %s access before update', async (kind) => {
    const operation = request(app).patch(`/api/terms/${termId}`);
    if (kind === 'advisor') {
      User.findById.mockResolvedValue({ ...admin, role: 'advisor' });
      operation.set('Authorization', `Bearer ${signToken(admin)}`);
    }
    const response = await operation.send({ season: 'Spring' });
    expect(response.status).toBe(kind === 'missing' ? 401 : 403);
    expect(Term.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('REQ-016 strict deadline boundary', () => {
  // The action is open one millisecond before and exactly at its stored deadline.
  it.each([-1, 0, 1])('checks current time at deadline offset %s milliseconds', (offset) => {
    const deadline = new Date('2026-10-03T12:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(deadline.getTime() + offset);
    if (offset > 0) {
      expect(() => assertDeadlineOpen(deadline)).toThrow(
        expect.objectContaining({ statusCode: 403 }),
      );
    } else {
      expect(() => assertDeadlineOpen(deadline)).not.toThrow();
    }
  });

  // Missing and invalid stored dates fail closed instead of permitting actions.
  it.each([undefined, '2026-10-03', new Date('invalid')])('fails closed for %s', (deadline) => {
    expect(() => assertDeadlineOpen(deadline)).toThrow(TypeError);
  });
});
