import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (work) => work(null) }));

import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Offering from '../src/models/Offering.js';
import Term from '../src/models/Term.js';
import { signToken } from '../src/utils/jwt.js';

const admin = { _id: '64b000000000000000000001', role: 'administrator', isActive: true };
const sourceTermId = '64b000000000000000000011';
const targetTermId = '64b000000000000000000022';
const sourceCourse = '64b000000000000000000031';
const existingCourse = '64b000000000000000000032';

function query(value) {
  const result = { populate: () => result, session: () => result, lean: () => result };
  result.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return result;
}

// A MongoDB transaction session cannot run two commands concurrently. This query double
// makes a regression back to Promise.all fail in the same way the live server would.
function exclusiveQuery(value, tracker) {
  const result = { populate: () => result, session: () => result, lean: () => result };
  result.then = (resolve, reject) => {
    if (tracker.active) return Promise.reject(new Error('Concurrent transaction session use')).then(resolve, reject);
    tracker.active = true;
    return new Promise((done) => setTimeout(done, 0)).then(
      () => {
        tracker.active = false;
        return value;
      },
      (error) => {
        tracker.active = false;
        throw error;
      },
    ).then(resolve, reject);
  };
  return result;
}

function offering({ _id, course, instructors = ['Dr Smith'], room = 'C1.101', startTime = '09:00' }) {
  return {
    _id,
    course: { _id: course, code: `CSEN ${String(course).slice(-3)}`, name: 'Course name' },
    instructors,
    eligibleGroups: [{ major: 'CS', semester: 5 }],
    isPublished: true,
    slots: [{ _id: `${_id}a`, type: 'lecture', groupNumber: 1, day: 'Sunday', startTime, endTime: '11:00', room, maxCapacity: 50, assignedCount: 12 }],
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Term, 'findById').mockImplementation((id) => query(
    String(id) === sourceTermId
      ? { _id: sourceTermId, termStart: new Date('2026-01-01') }
      : String(id) === targetTermId
        ? { _id: targetTermId, termStart: new Date('2026-09-01') }
        : null,
  ));
});

function post(body, token = signToken(admin)) {
  return request(app).post('/api/offering-duplication').set('Authorization', `Bearer ${token}`).send(body);
}

describe('REQ-024 POST /api/offering-duplication', () => {
  it('serializes all database commands using the transaction session', async () => {
    const tracker = { active: false };
    const source = { _id: sourceTermId, termStart: new Date('2026-01-01') };
    const target = { _id: targetTermId, termStart: new Date('2026-09-01') };
    const copy = offering({ _id: 'source1', course: sourceCourse });
    vi.spyOn(Term, 'findById').mockImplementation((id) => exclusiveQuery(
      String(id) === sourceTermId ? source : target,
      tracker,
    ));
    vi.spyOn(Offering, 'find').mockImplementation(({ term }) => exclusiveQuery(
      term === sourceTermId ? [copy] : [],
      tracker,
    ));
    vi.spyOn(Offering, 'insertMany').mockImplementation(async (drafts) =>
      drafts.map((draft, index) => ({ _id: `created${index}`, ...draft })));

    expect((await post({ sourceTermId, targetTermId })).status).toBe(201);
  });

  it('copies only absent courses as unpublished drafts, resets assignments, and reports conflicts', async () => {
    const copy = offering({ _id: 'source1', course: sourceCourse });
    const skipped = offering({ _id: 'source2', course: existingCourse, room: 'C2.200' });
    const target = offering({ _id: 'target1', course: existingCourse, room: 'c1.101', startTime: '10:00' });
    vi.spyOn(Offering, 'find').mockImplementation(({ term }) => query(term === sourceTermId ? [copy, skipped] : [target]));
    const insert = vi.spyOn(Offering, 'insertMany').mockImplementation(async (drafts) =>
      drafts.map((draft, index) => ({ _id: `created${index}`, ...draft })));

    const res = await post({ sourceTermId, targetTermId });
    expect(res.status).toBe(201);
    expect(insert).toHaveBeenCalledWith([{
      course: sourceCourse,
      term: targetTermId,
      instructors: ['Dr Smith'],
      eligibleGroups: [{ major: 'CS', semester: 5 }],
      isPublished: false,
      slots: [{
        type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '09:00', endTime: '11:00',
        room: 'C1.101', maxCapacity: 50, assignedCount: 0,
      }],
    }], { session: null });
    expect(insert.mock.calls[0][0]).toHaveLength(1);
    expect(res.body.data.skipped).toEqual([{
      course: { id: existingCourse, code: 'CSEN 032', name: 'Course name' },
      reason: 'already_exists_in_target',
    }]);
    expect(res.body.data.created[0].course).toEqual({
      id: sourceCourse, code: 'CSEN 031', name: 'Course name',
    });
    expect(res.body.data.conflicts.map((item) => item.type).sort()).toEqual(['instructor', 'room']);
    expect(res.body.data.summary).toEqual({ copied: 1, skipped: 1, conflicts: 2 });
  });

  it('requires an administrator and validates distinct selected terms before reads', async () => {
    expect((await request(app).post('/api/offering-duplication').send({ sourceTermId, targetTermId })).status).toBe(401);
    User.findById.mockResolvedValue({ ...admin, role: 'coordinator' });
    expect((await post({ sourceTermId, targetTermId })).status).toBe(403);
    User.findById.mockResolvedValue(admin);
    const invalid = await post({ sourceTermId, targetTermId: sourceTermId });
    expect(invalid.status).toBe(400);
    expect(Term.findById).not.toHaveBeenCalled();
  });

  it('flags a room and instructor collision between two copied drafts', async () => {
    const first = offering({ _id: 'source1', course: sourceCourse, room: 'C3.303' });
    const second = offering({
      _id: 'source2',
      course: existingCourse,
      instructors: ['dr smith'],
      room: 'c3.303',
      startTime: '10:00',
    });
    vi.spyOn(Offering, 'find').mockImplementation(({ term }) => query(term === sourceTermId ? [first, second] : []));
    vi.spyOn(Offering, 'insertMany').mockImplementation(async (drafts) =>
      drafts.map((draft, index) => ({ _id: `created${index}`, ...draft })));

    const res = await post({ sourceTermId, targetTermId });
    expect(res.status).toBe(201);
    expect(res.body.data.conflicts.map((item) => item.type).sort()).toEqual(['instructor', 'room']);
    expect(res.body.data.conflicts.every((item) => item.againstCourse.id === existingCourse)).toBe(true);
  });

  it('rejects missing or non-previous source terms without copying', async () => {
    const insert = vi.spyOn(Offering, 'insertMany');
    Term.findById.mockImplementation((id) => query(
      String(id) === sourceTermId ? null : { _id: targetTermId, termStart: new Date('2026-09-01') },
    ));
    expect((await post({ sourceTermId, targetTermId })).status).toBe(404);
    Term.findById.mockImplementation((id) => query(
      String(id) === targetTermId ? null : { _id: sourceTermId, termStart: new Date('2026-01-01') },
    ));
    expect((await post({ sourceTermId, targetTermId })).status).toBe(404);
    Term.findById.mockImplementation((id) => query({
      _id: id, termStart: new Date(String(id) === sourceTermId ? '2027-01-01' : '2026-09-01'),
    }));
    expect((await post({ sourceTermId, targetTermId })).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });

  it('reports each overlapping clash once even when two slots overlap the same target slot', async () => {
    const copy = offering({ _id: 'source1', course: sourceCourse });
    copy.slots.push({ ...copy.slots[0], _id: 'source1b', groupNumber: 2 });
    const target = offering({ _id: 'target1', course: existingCourse, room: 'c1.101', startTime: '10:00' });
    vi.spyOn(Offering, 'find').mockImplementation(({ term }) => query(term === sourceTermId ? [copy] : [target]));
    vi.spyOn(Offering, 'insertMany').mockImplementation(async (drafts) =>
      drafts.map((draft, index) => ({ _id: `created${index}`, ...draft })));

    const res = await post({ sourceTermId, targetTermId });
    expect(res.body.data.conflicts.map((item) => item.type).sort()).toEqual(['instructor', 'room']);
  });

  it('answers 409 when the unique course and term index rejects a concurrent copy', async () => {
    const copy = offering({ _id: 'source1', course: sourceCourse });
    vi.spyOn(Offering, 'find').mockImplementation(({ term }) => query(term === sourceTermId ? [copy] : []));
    vi.spyOn(Offering, 'insertMany').mockRejectedValue(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));

    const res = await post({ sourceTermId, targetTermId });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/nothing was copied/i);
  });
});
