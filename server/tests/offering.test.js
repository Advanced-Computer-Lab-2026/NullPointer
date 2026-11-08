import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import { signToken } from '../src/utils/jwt.js';
import { createOfferingSchema } from '../src/middleware/offering.validation.js';
import { createOffering, getPublishedOfferingForTerm } from '../src/services/offering.service.js';

const id = '64b000000000000000000001';
const user = { _id: id, role: 'administrator', isActive: true };
// Produce a fresh valid writable payload for each test.
function payload() {
  return {
    course: id,
    term: id,
    instructors: ['Instructor'],
    eligibleGroups: [{ major: 'CS', semester: 7 }],
    isPublished: false,
    slots: [
      {
        type: 'lecture',
        groupNumber: 1,
        day: 'Saturday',
        startTime: '08:00',
        endTime: '10:00',
        room: 'C1',
        maxCapacity: 30,
      },
    ],
  };
}
// Restore mocks so each assertion is independent and no database is needed.
beforeEach(() => {
  vi.restoreAllMocks();
});

// Group checks at this feature integration boundary.
describe('REQ022 validation and model invariants', () => {
  // Exercise the four approved teaching configurations without invented requirements.
  it.each([[[]], [['tutorial']], [['lab']], [['tutorial', 'lab']]])(
    'accepts lecture plus %j',
    (types) => {
      const data = payload();
      // Keep this callback scoped to the current test fixture.
      data.slots.push(...types.map((type) => ({ ...data.slots[0], type })));
      expect(createOfferingSchema.validate(data).error).toBeUndefined();
    },
  );
  // Every invalid mutation targets one documented rule or a server-owned field.
  it.each([
    ['term', 'not-id'],
    ['instructors', []],
    ['eligibleGroups', []],
    ['isPublished', 'true'],
    ['course', { code: ' ', name: 'X' }],
    ['slots', []],
    ['eligibleGroups', [{ major: 'MET', semester: 7 }]],
    ['eligibleGroups', [{ major: 'CS', semester: 13 }]],
    // Keep this callback scoped to the current test fixture.
  ])('rejects invalid %s %j', (field, value) => {
    const data = payload();
    data[field] = value;
    expect(createOfferingSchema.validate(data).error).toBeDefined();
  });
  // Slots enforce positive integers, enums, same-day time ordering and protected counts.
  it.each([
    ['type', 'invalid'],
    ['groupNumber', 0],
    ['groupNumber', 1.5],
    ['day', 'Friday'],
    ['startTime', '24:00'],
    ['startTime', '8:00'],
    ['endTime', '08:00'],
    ['endTime', '07:00'],
    ['room', ' '],
    ['maxCapacity', 0],
    ['maxCapacity', 1.5],
    ['assignedCount', 1],
    ['remainingCapacity', 1],
    ['extra', true],
    // Keep this callback scoped to the current test fixture.
  ])('rejects invalid slot %s %j', (field, value) => {
    const data = payload();
    data.slots[0][field] = value;
    expect(createOfferingSchema.validate(data).error).toBeDefined();
  });
  // Direct model validation independently protects storage even outside the route.
  it('validates metadata, slots, time, capacity and remaining-capacity virtual', () => {
    const data = { ...payload(), course: id };
    const valid = new Offering(data);
    expect(valid.validateSync()).toBeUndefined();
    valid.slots[0].assignedCount = 7;
    expect(valid.toJSON().slots[0].remainingCapacity).toBe(23);
    expect(Offering.schema.indexes()).toContainEqual([{ course: 1, term: 1 }, { unique: true }]);
    for (const patch of [{ instructors: [] }, { eligibleGroups: [] }, { slots: [] }]) {
      expect(new Offering({ ...data, ...patch }).validateSync()).toBeDefined();
    }
    for (const patch of [
      { assignedCount: -1 },
      { assignedCount: 31 },
      { assignedCount: 0.5 },
      { endTime: '08:00' },
      { groupNumber: 1.5 },
      { maxCapacity: 1.5 },
    ]) {
      expect(
        new Offering({ ...data, slots: [{ ...data.slots[0], ...patch }] }).validateSync(),
      ).toBeDefined();
    }
  });
});

// Group checks at this feature integration boundary.
describe('REQ022 real HTTP middleware/controller with isolated database boundary', () => {
  // Supply a real validated Mongoose document while mocking only persistence methods.
  beforeEach(() => {
    vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
    vi.spyOn(User, 'findById').mockResolvedValue(user);
    vi.spyOn(Term, 'findById').mockResolvedValue({ _id: id });
    vi.spyOn(Course, 'findById').mockResolvedValue({ _id: id });
    // Keep this callback scoped to the current test fixture.
    vi.spyOn(Offering, 'create').mockImplementation(async (data) => new Offering(data));
  });
  // Send through the real router, authentication, authorization, validation and controller.
  async function post(data = payload(), token = signToken(user)) {
    return request(app).post('/api/offerings').set('Authorization', `Bearer ${token}`).send(data);
  }
  // Verify the stated behavior with an independent input scenario.
  it('creates a complete offering with authoritative IDs/counts and 201 envelope', async () => {
    const data = payload();
    data.slots.push({ ...data.slots[0], type: 'lab' }, { ...data.slots[0], type: 'tutorial' });
    const res = await post(data);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.offering.slots).toHaveLength(3);
    for (const slot of res.body.data.offering.slots) {
      expect(slot._id).toMatch(/^[a-f\d]{24}$/);
      expect(slot.assignedCount).toBe(0);
      expect(slot.remainingCapacity).toBe(30);
    }
  });
  // Verify the stated behavior with an independent input scenario.
  it('rejects absent and invalid credentials before any writes', async () => {
    expect((await request(app).post('/api/offerings').send(payload())).status).toBe(401);
    expect((await post(payload(), 'bad-token')).status).toBe(401);
    expect(Offering.create).not.toHaveBeenCalled();
  });
  // Verify the stated behavior with an independent input scenario.
  it.each(['coordinator', 'advisor', 'normal_student', 'advising_student'])(
    'forbids %s',
    async (role) => {
      User.findById.mockResolvedValue({ ...user, role });
      expect((await post()).status).toBe(403);
      expect(Offering.create).not.toHaveBeenCalled();
    },
  );
  // Verify the stated behavior with an independent input scenario.
  it('rejects inactive or missing accounts', async () => {
    User.findById.mockResolvedValue({ ...user, isActive: false });
    expect((await post()).status).toBe(401);
    User.findById.mockResolvedValue(null);
    expect((await post()).status).toBe(401);
  });
  // Verify the stated behavior with an independent input scenario.
  it('reports Joi paths without writing when protected counts are supplied', async () => {
    const data = payload();
    data.slots[0].assignedCount = 9;
    const res = await post(data);
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('slots.0.assignedCount');
    expect(Offering.create).not.toHaveBeenCalled();
  });
  // Verify the stated behavior with an independent input scenario.
  it('rejects an absent term before reading the catalogue course', async () => {
    Term.findById.mockResolvedValue(null);
    expect((await post()).status).toBe(404);
    expect(Course.findById).not.toHaveBeenCalled();
  });
  // Verify the stated behavior with an independent input scenario.
  it('reports duplicate course-term and generic persistence errors safely in JSON', async () => {
    Offering.create.mockRejectedValue({ code: 11000, keyValue: { course: id, term: id } });
    expect((await post()).status).toBe(409);
    Offering.create.mockRejectedValue(new Error('Database unavailable'));
    const res = await post();
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.stack).toBeUndefined();
  });
  // Verify the stated behavior with an independent input scenario.
  it('zeros untrusted assignment counts when called directly', async () => {
    const data = payload();
    data.slots[0].assignedCount = 20;
    expect((await createOffering(data)).slots[0].assignedCount).toBe(0);
  });
});

// Group checks at this feature integration boundary.
describe('REQ018 catalogue and publication dependency', () => {
  // Verify the stated behavior with an independent input scenario.
  it('references the existing catalogue course without creating or updating it', async () => {
    vi.spyOn(Term, 'findById').mockResolvedValue({ _id: id });
    const find = vi.spyOn(Course, 'findById').mockResolvedValue({ _id: id });
    const create = vi.spyOn(Course, 'create');
    const update = vi.spyOn(Course, 'findOneAndUpdate');
    vi.spyOn(Offering, 'create').mockResolvedValue({ course: id });
    expect((await createOffering(payload())).course).toBe(id);
    expect(find).toHaveBeenCalledWith(id);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
  // Verify the stated behavior with an independent input scenario.
  it('rejects a missing catalogue course and propagates lookup failures without writing', async () => {
    vi.spyOn(Term, 'findById').mockResolvedValue({ _id: id });
    const find = vi.spyOn(Course, 'findById').mockResolvedValue(null);
    const create = vi.spyOn(Offering, 'create');
    await expect(createOffering(payload())).rejects.toMatchObject({ statusCode: 404 });
    find.mockRejectedValue(new Error('offline'));
    await expect(createOffering(payload())).rejects.toThrow('offline');
    expect(create).not.toHaveBeenCalled();
  });
  // Verify the stated behavior with an independent input scenario.
  it('allows only a published offering in exactly the requested term', async () => {
    const find = vi.spyOn(Offering, 'findOne').mockResolvedValue(null);
    await expect(getPublishedOfferingForTerm(id, id)).rejects.toMatchObject({ statusCode: 404 });
    find.mockResolvedValue({ isPublished: false });
    await expect(getPublishedOfferingForTerm(id, id)).rejects.toMatchObject({ statusCode: 403 });
    find.mockResolvedValue({ isPublished: true });
    expect(await getPublishedOfferingForTerm(id, id)).toEqual({ isPublished: true });
    expect(find).toHaveBeenLastCalledWith({ _id: id, term: id });
  });
});
