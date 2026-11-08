import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Offering from '../src/models/Offering.js';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-026 (delete) and REQ-027 (unpublish): refused while a schedule template, draft or published,
// picked the offering or slot. No database: Offering and ScheduleTemplate are mocked.

const admin = { _id: '64b000000000000000000001', role: 'administrator', isActive: true };
const O = '64b000000000000000000101';
const S1 = '64b000000000000000000102';
const S2 = '64b000000000000000000103';

let store;
let templates; // what ScheduleTemplate.find returns

const slot = (_id, assignedCount = 0) => ({
  _id,
  type: 'lab',
  groupNumber: 1,
  day: 'Saturday',
  startTime: '08:30',
  endTime: '10:30',
  room: 'C6.1',
  maxCapacity: 20,
  assignedCount,
});

// A query stand-in: chainable populate/select/lean, awaitable like a Mongoose query.
function query(value) {
  const q = {
    populate: () => q,
    select: () => q,
    lean: () => q,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return q;
}

function load(id) {
  const saved = store[String(id)];
  if (!saved) return null;
  const doc = structuredClone(saved);
  doc.slots.id = (slotId) => doc.slots.find((s) => String(s._id) === String(slotId)) ?? null;
  return doc;
}

const template = (status) => ({ major: 'CS', semester: 6, groupNumber: 1, status });

beforeEach(() => {
  vi.restoreAllMocks();
  store = {
    [O]: {
      _id: O,
      course: { code: 'CSEN 603' },
      term: 't',
      instructors: ['X'],
      eligibleGroups: [],
      isPublished: true,
      slots: [slot(S1), slot(S2)],
    },
  };
  templates = [];
  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Offering, 'findById').mockImplementation((id) => query(load(id)));
  vi.spyOn(ScheduleTemplate, 'find').mockImplementation(() => query(templates));
  vi.spyOn(Offering, 'updateOne').mockImplementation(async (filter, update) => {
    const saved = store[String(filter._id)];
    if (update.$set) Object.assign(saved, update.$set);
    if (update.$pull)
      saved.slots = saved.slots.filter((s) => String(s._id) !== String(update.$pull.slots._id));
    return { matchedCount: 1, modifiedCount: 1 };
  });
  vi.spyOn(Offering, 'deleteOne').mockImplementation(async ({ _id }) => {
    delete store[String(_id)];
    return { deletedCount: 1 };
  });
});

const auth = (req) => req.set('Authorization', `Bearer ${signToken(admin)}`);
const setPublication = (isPublished) =>
  auth(request(app).patch(`/api/offerings/${O}/publication`)).send({ isPublished });

describe('REQ-027 unpublishing an offering used by a schedule template', () => {
  it.each(['draft', 'published'])('is refused while a %s template picked it', async (status) => {
    templates = [template(status)];
    const res = await setPublication(false);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      `This offering is used by schedule template CS semester 6 group 1 (${status}). Remove it from the template first`,
    );
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(store[O].isPublished).toBe(true);
  });

  it('looks the templates up by the offering', async () => {
    await setPublication(false);
    expect(ScheduleTemplate.find).toHaveBeenCalledWith({ 'courses.offering': store[O]._id });
  });

  it('is allowed when no template picked it', async () => {
    const res = await setPublication(false);
    expect(res.status).toBe(200);
    expect(store[O].isPublished).toBe(false);
  });

  it('still refuses first because of assigned students', async () => {
    store[O].slots[0].assignedCount = 1;
    templates = [template('published')];
    const res = await setPublication(false);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Students are scheduled/);
  });

  it('publishing is always allowed, even when a template picked it', async () => {
    store[O].isPublished = false;
    templates = [template('draft')];
    const res = await setPublication(true);
    expect(res.status).toBe(200);
    expect(store[O].isPublished).toBe(true);
    expect(ScheduleTemplate.find).not.toHaveBeenCalled();
  });
});

describe('REQ-026 deleting what a schedule template uses', () => {
  it('refuses deleting a slot a template picked, and allows another slot', async () => {
    templates = [template('draft')];
    const refused = await auth(request(app).delete(`/api/offerings/${O}/slots/${S1}`));
    expect(refused.status).toBe(409);
    expect(refused.body.message).toMatch(
      /^This slot is used by schedule template CS semester 6 group 1 \(draft\)/,
    );
    expect(store[O].slots).toHaveLength(2);

    templates = [];
    const allowed = await auth(request(app).delete(`/api/offerings/${O}/slots/${S2}`));
    expect(allowed.status).toBe(200);
    expect(store[O].slots.map((s) => s._id)).toEqual([S1]);
  });

  it('refuses deleting an offering a template picked', async () => {
    templates = [template('published')];
    const res = await auth(request(app).delete(`/api/offerings/${O}`));
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/^This offering is used by schedule template/);
    expect(Offering.deleteOne).not.toHaveBeenCalled();
  });
});
