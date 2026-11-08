import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Offering from '../src/models/Offering.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-025: adding one slot to an existing offering. No database: Offering reads and writes are mocked.

const admin = { _id: '64b000000000000000000001', role: 'administrator', isActive: true };
const O = '64b000000000000000000101';
const S = '64b000000000000000000102';
const MISSING = 'aaaaaaaaaaaaaaaaaaaaaaaa';

const existing = {
  _id: S,
  type: 'lab',
  groupNumber: 1,
  day: 'Saturday',
  startTime: '21:00',
  endTime: '22:00',
  room: '205',
  maxCapacity: 30,
  assignedCount: 0,
};
const newSlot = {
  type: 'tutorial',
  groupNumber: 4,
  day: 'Monday',
  startTime: '10:00',
  endTime: '11:30',
  room: 'C3.201',
  maxCapacity: 25,
};

let store;

function query(value) {
  const q = {
    populate: () => q,
    lean: () => q,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return q;
}

const sameSlot = (a, b) =>
  ['type', 'groupNumber', 'day', 'startTime', 'endTime', 'room'].every((f) => a[f] === b[f]);

beforeEach(() => {
  vi.restoreAllMocks();
  store = {
    [O]: {
      _id: O,
      term: 't',
      instructors: ['X'],
      eligibleGroups: [],
      isPublished: false,
      slots: [existing],
    },
  };

  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Offering, 'findById').mockImplementation((id) =>
    query(store[String(id)] ? structuredClone(store[String(id)]) : null),
  );
  vi.spyOn(Offering, 'exists').mockImplementation(async ({ _id }) => Boolean(store[String(_id)]));
  // Applies the $push only when no stored slot matches the $not $elemMatch filter, like MongoDB would.
  vi.spyOn(Offering, 'updateOne').mockImplementation(async (filter, update) => {
    const saved = store[String(filter._id)];
    const forbidden = filter.slots.$not.$elemMatch;
    if (!saved || saved.slots.some((s) => sameSlot(s, forbidden)))
      return { matchedCount: 0, modifiedCount: 0 };
    saved.slots.push({ _id: `new${saved.slots.length}`, ...update.$push.slots });
    return { matchedCount: 1, modifiedCount: 1 };
  });
});

function post(url, body, token = signToken(admin)) {
  return request(app)
    .post(`/api/offerings${url}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

describe('REQ-025 POST /api/offerings/:offeringId/slots', () => {
  it('requires a login and the administrator role', async () => {
    expect((await request(app).post(`/api/offerings/${O}/slots`).send(newSlot)).status).toBe(401);
    for (const role of ['coordinator', 'advisor', 'normal_student', 'advising_student']) {
      User.findById.mockResolvedValue({ ...admin, role });
      expect((await post(`/${O}/slots`, newSlot)).status).toBe(403);
    }
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('adds the slot with no students and returns the updated offering', async () => {
    const res = await post(`/${O}/slots`, newSlot);
    expect(res.status).toBe(201);
    expect(res.body.data.offering.slots).toHaveLength(2);
    expect(store[O].slots[1]).toMatchObject({ ...newSlot, assignedCount: 0 });
  });

  it('refuses a copy of an existing slot (same type, group, day, times and room)', async () => {
    const { _id, assignedCount, ...copy } = existing;
    const res = await post(`/${O}/slots`, { ...copy, maxCapacity: 99 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Slots must be distinct');
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(store[O].slots).toHaveLength(1);
  });

  it('accepts a slot that differs from an existing one in a single field', async () => {
    const { _id, assignedCount, ...copy } = existing;
    expect((await post(`/${O}/slots`, { ...copy, room: '206' })).status).toBe(201);
    expect(store[O].slots).toHaveLength(2);
  });

  it('refuses the duplicate when the same slot was added meanwhile', async () => {
    const beforeAdd = structuredClone(store[O]);
    Offering.findById.mockImplementationOnce(() => query(beforeAdd));
    store[O].slots.push({ _id: 'other', ...newSlot, assignedCount: 0 }); // added after the read
    const res = await post(`/${O}/slots`, newSlot);
    expect(res.status).toBe(400);
    expect(store[O].slots).toHaveLength(2);
  });

  it('validates the slot like creation does', async () => {
    expect((await post(`/${O}/slots`, { ...newSlot, endTime: '09:00' })).status).toBe(400);
    expect((await post(`/${O}/slots`, { ...newSlot, assignedCount: 3 })).status).toBe(400);
    expect((await post(`/${O}/slots`, { ...newSlot, remainingCapacity: 3 })).status).toBe(400);
    const { room, ...noRoom } = newSlot;
    expect((await post(`/${O}/slots`, noRoom)).status).toBe(400);
    expect((await post('/not-an-id/slots', newSlot)).status).toBe(400);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown offering', async () => {
    expect((await post(`/${MISSING}/slots`, newSlot)).status).toBe(404);
  });
});
