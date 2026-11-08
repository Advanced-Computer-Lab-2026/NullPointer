import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Offering from '../src/models/Offering.js';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-025: offering and slot updates. No database: Offering and ScheduleTemplate reads/writes are mocked
// with the same data as the manual checklist (CSEN 801 lab, MATH 203 lecture, CSEN 202 lab, templates T1/T2).

const adminId = '64b000000000000000000001';
const admin = { _id: adminId, role: 'administrator', isActive: true };
const TERM = '64b0000000000000000000aa';
const O = '64b000000000000000000101'; // CSEN 801, the offering being edited
const S = '64b000000000000000000102'; // its only slot
const M = '64b000000000000000000201'; // MATH 203
const M1 = '64b000000000000000000202';
const C = '64b000000000000000000301'; // CSEN 202
const C1 = '64b000000000000000000302';
const MISSING = 'aaaaaaaaaaaaaaaaaaaaaaaa';

let store; // offerings by id, as the database would hold them
let templates; // schedule templates of the term

// A query stand-in: chainable populate/lean, awaitable like a Mongoose query.
function query(value) {
  const q = {
    populate: () => q,
    lean: () => q,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return q;
}

function offering(_id, code, slot) {
  return {
    _id,
    course: { code },
    term: TERM,
    instructors: ['Test Instructor'],
    eligibleGroups: [{ major: 'CS', semester: 1 }],
    isPublished: false,
    slots: [slot],
  };
}

function load(id) {
  const saved = store[String(id)];
  if (!saved) return null;
  const doc = structuredClone(saved);
  doc.save = async function save() {
    const { save: _save, ...data } = this;
    store[String(id)] = structuredClone(data);
  };
  return doc;
}

// T1 (group 1) picks the CSEN 801 lab and the MATH 203 lecture; T2 (group 2) picks the CSEN 202 lab in week B.
function addTemplates({ ownWeek = null } = {}) {
  templates = [
    {
      _id: 't1',
      term: TERM,
      major: 'CS',
      semester: 9,
      groupNumber: 1,
      status: 'draft',
      courses: [
        { offering: O, slots: [{ slotId: S, week: ownWeek }] },
        { offering: M, slots: [{ slotId: M1, week: null }] },
      ],
    },
    {
      _id: 't2',
      term: TERM,
      major: 'CS',
      semester: 9,
      groupNumber: 2,
      status: 'draft',
      courses: [{ offering: C, slots: [{ slotId: C1, week: 'B' }] }],
    },
  ];
}

beforeEach(() => {
  vi.restoreAllMocks();
  store = {
    [O]: offering(O, 'CSEN 801', {
      _id: S,
      type: 'lab',
      groupNumber: 1,
      day: 'Saturday',
      startTime: '21:00',
      endTime: '22:00',
      room: '205',
      maxCapacity: 30,
      assignedCount: 0,
    }),
    [M]: offering(M, 'MATH 203', {
      _id: M1,
      type: 'lecture',
      groupNumber: 1,
      day: 'Saturday',
      startTime: '10:45',
      endTime: '12:45',
      room: 'H1',
      maxCapacity: 100,
      assignedCount: 0,
    }),
    [C]: offering(C, 'CSEN 202', {
      _id: C1,
      type: 'lab',
      groupNumber: 2,
      day: 'Wednesday',
      startTime: '08:30',
      endTime: '10:30',
      room: 'C6.12',
      maxCapacity: 25,
      assignedCount: 0,
    }),
  };
  templates = [];

  vi.spyOn(RevokedToken, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findById').mockResolvedValue(admin);
  vi.spyOn(Offering, 'findById').mockImplementation((id) => query(load(id)));
  vi.spyOn(Offering, 'find').mockImplementation((filter) =>
    query(filter._id.$in.map(load).filter(Boolean)),
  );
  vi.spyOn(ScheduleTemplate, 'find').mockImplementation(() => query(structuredClone(templates)));
  // Applies the $set to the stored slot when the filter's capacity condition holds, like MongoDB would.
  vi.spyOn(Offering, 'updateOne').mockImplementation(async (filter, update) => {
    const saved = store[String(filter._id)];
    const { _id: slotId, assignedCount } = filter.slots.$elemMatch;
    const slot = saved?.slots.find((s) => String(s._id) === String(slotId));
    if (!slot || slot.assignedCount > assignedCount.$lte)
      return { matchedCount: 0, modifiedCount: 0 };
    for (const [path, value] of Object.entries(update.$set))
      slot[path.replace('slots.$.', '')] = value;
    return { matchedCount: 1, modifiedCount: 1 };
  });
});

function patch(url, body, token = signToken(admin)) {
  return request(app)
    .patch(`/api/offerings${url}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}
const slotOf = (res) => res.body.data.offering.slots[0];

describe('REQ-025 access', () => {
  it('requires a login and the administrator role for both endpoints', async () => {
    expect(
      (
        await request(app)
          .patch(`/api/offerings/${O}`)
          .send({ instructors: ['X'] })
      ).status,
    ).toBe(401);
    expect(
      (await request(app).patch(`/api/offerings/${O}/slots/${S}`).send({ room: 'X' })).status,
    ).toBe(401);
    for (const role of ['coordinator', 'advisor', 'normal_student', 'advising_student']) {
      User.findById.mockResolvedValue({ ...admin, role });
      expect((await patch(`/${O}`, { instructors: ['X'] })).status).toBe(403);
      expect((await patch(`/${O}/slots/${S}`, { room: 'X' })).status).toBe(403);
    }
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(store[O].instructors).toEqual(['Test Instructor']);
  });
});

describe('REQ-025 PATCH /api/offerings/:offeringId', () => {
  it.each([
    ['#1 malformed id', '/abc', { instructors: ['X'] }, 400],
    ['#2 unknown offering', `/${MISSING}`, { instructors: ['X'] }, 404],
    ['#3 empty body', `/${O}`, {}, 400],
    ['#4 term is forbidden', `/${O}`, { term: TERM }, 400],
    ['course is forbidden', `/${O}`, { course: O }, 400],
    ['isPublished is forbidden', `/${O}`, { isPublished: true }, 400],
    ['slots are forbidden', `/${O}`, { slots: [] }, 400],
    ['#5 empty instructors', `/${O}`, { instructors: [] }, 400],
    ['blank instructor name', `/${O}`, { instructors: ['  '] }, 400],
    ['#6 unknown major', `/${O}`, { eligibleGroups: [{ major: 'XYZ', semester: 3 }] }, 400],
    ['semester above 12', `/${O}`, { eligibleGroups: [{ major: 'CS', semester: 13 }] }, 400],
    ['empty eligible groups', `/${O}`, { eligibleGroups: [] }, 400],
  ])('%s', async (_name, url, body, status) => {
    const res = await patch(url, body);
    expect(res.status).toBe(status);
    expect(res.body.success).toBe(false);
    expect(store[O].instructors).toEqual(['Test Instructor']);
  });

  it('#2 names the missing offering', async () => {
    expect((await patch(`/${MISSING}`, { instructors: ['X'] })).body.message).toBe(
      'Course offering not found',
    );
  });

  it('#7 and #8 change only the fields sent', async () => {
    let res = await patch(`/${O}`, { instructors: ['Dr. Slim', 'Dr. Nada'] });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.offering.instructors).toEqual(['Dr. Slim', 'Dr. Nada']);
    expect(res.body.data.offering.eligibleGroups).toEqual([{ major: 'CS', semester: 1 }]);

    res = await patch(`/${O}`, { eligibleGroups: [{ major: 'CS', semester: 9 }] });
    expect(res.status).toBe(200);
    expect(res.body.data.offering.eligibleGroups).toEqual([{ major: 'CS', semester: 9 }]);
    expect(res.body.data.offering.instructors).toEqual(['Dr. Slim', 'Dr. Nada']);
    expect(store[O].slots[0].room).toBe('205');
  });
});

describe('REQ-025 PATCH /api/offerings/:offeringId/slots/:slotId', () => {
  it.each([
    ['#9 malformed slot id', `/${O}/slots/abc`, { room: 'X' }, 400],
    ['#10 unknown slot', `/${O}/slots/${MISSING}`, { room: 'X' }, 404],
    ['unknown offering', `/${MISSING}/slots/${S}`, { room: 'X' }, 404],
    ['#11 empty body', `/${O}/slots/${S}`, {}, 400],
    ['#12 assignedCount is forbidden', `/${O}/slots/${S}`, { assignedCount: 5 }, 400],
    ['remainingCapacity is forbidden', `/${O}/slots/${S}`, { remainingCapacity: 5 }, 400],
    ['#13 time without leading zero', `/${O}/slots/${S}`, { startTime: '9:00' }, 400],
    ['unknown type', `/${O}/slots/${S}`, { type: 'seminar' }, 400],
    ['Friday', `/${O}/slots/${S}`, { day: 'Friday' }, 400],
    ['capacity 0', `/${O}/slots/${S}`, { maxCapacity: 0 }, 400],
  ])('%s', async (_name, url, body, status) => {
    expect((await patch(url, body)).status).toBe(status);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('drops unknown fields and saves only the known ones', async () => {
    const res = await patch(`/${O}/slots/${S}`, { room: 'C7.01', color: 'red' });
    expect(res.status).toBe(200);
    expect(Offering.updateOne.mock.calls[0][1]).toEqual({ $set: { 'slots.$.room': 'C7.01' } });
    expect((await patch(`/${O}/slots/${S}`, { color: 'red' })).status).toBe(400);
    expect((await patch(`/${O}`, { color: 'red' })).status).toBe(400);
  });

  it('#10 names the missing slot', async () => {
    expect((await patch(`/${O}/slots/${MISSING}`, { room: 'X' })).body.message).toBe(
      'Slot not found',
    );
  });

  it('#14 checks start before end after merging with the saved times', async () => {
    const res = await patch(`/${O}/slots/${S}`, { startTime: '22:30' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('endTime must be after startTime');
    expect((await patch(`/${O}/slots/${S}`, { endTime: '21:00' })).status).toBe(400);
  });

  it('#15 saves only the fields sent and keeps the rest', async () => {
    const res = await patch(`/${O}/slots/${S}`, { room: 'C7.01', maxCapacity: 25 });
    expect(res.status).toBe(200);
    expect(Offering.updateOne.mock.calls[0][1]).toEqual({
      $set: { 'slots.$.room': 'C7.01', 'slots.$.maxCapacity': 25 },
    });
    expect(slotOf(res)).toMatchObject({
      type: 'lab',
      groupNumber: 1,
      day: 'Saturday',
      startTime: '21:00',
      endTime: '22:00',
      room: 'C7.01',
      maxCapacity: 25,
      assignedCount: 0,
    });
  });

  it('#16 and #17 never lower capacity below the assigned students', async () => {
    store[O].slots[0].assignedCount = 20;
    expect((await patch(`/${O}/slots/${S}`, { maxCapacity: 10 })).status).toBe(409);
    expect(Offering.updateOne).not.toHaveBeenCalled();

    const res = await patch(`/${O}/slots/${S}`, { maxCapacity: 20 });
    expect(res.status).toBe(200);
    expect(slotOf(res).maxCapacity).toBe(20);
    // The capacity rule is repeated in the update filter.
    expect(Offering.updateOne.mock.calls[0][0]).toEqual({
      _id: O,
      slots: { $elemMatch: { _id: S, assignedCount: { $lte: 20 } } },
    });
  });

  it('answers 409 when students were assigned between the check and the save', async () => {
    Offering.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
    const res = await patch(`/${O}/slots/${S}`, { maxCapacity: 10 });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('The slot changed meanwhile. Reload and try again');
  });

  it('#18 lets an unused slot change type and group number', async () => {
    const res = await patch(`/${O}/slots/${S}`, { type: 'tutorial', groupNumber: 2 });
    expect(res.status).toBe(200);
    expect(slotOf(res)).toMatchObject({ type: 'tutorial', groupNumber: 2 });
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it("lets an unused slot move onto a picked slot's room and time (like create)", async () => {
    addTemplates();
    templates = templates.slice(1); // only T2, which does not pick S
    const res = await patch(`/${O}/slots/${S}`, {
      day: 'Wednesday',
      startTime: '09:00',
      endTime: '10:00',
      room: 'C6.12',
    });
    expect(res.status).toBe(200);
  });

  it("only reads the templates of the offering's term", async () => {
    await patch(`/${O}/slots/${S}`, { room: 'X1' });
    expect(ScheduleTemplate.find).toHaveBeenCalledWith({ term: TERM });
  });
});

describe('REQ-025 slots picked by schedule templates', () => {
  beforeEach(() => addTemplates());

  it.each([
    ['#19 type', { type: 'tutorial' }],
    ['group number', { groupNumber: 2 }],
  ])('#19 locks the %s', async (_name, body) => {
    const res = await patch(`/${O}/slots/${S}`, body);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/type and group number can't change/);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('#20 refuses a time that clashes with another session of the template', async () => {
    const res = await patch(`/${O}/slots/${S}`, { startTime: '11:00', endTime: '12:00' });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'This time clashes with MATH 203 lecture group 1 (Saturday 10:45-12:45) ' +
        'in the schedule template of CS semester 9 group 1',
    );
  });

  it('allows touching times (ending when the other starts)', async () => {
    expect((await patch(`/${O}/slots/${S}`, { startTime: '09:45', endTime: '10:45' })).status).toBe(
      200,
    );
  });

  it.each([
    ['#21', 'C6.12'],
    ['#22 room normalisation', 'c6. 12'],
  ])('%s refuses a room another template uses at that time', async (_name, room) => {
    const res = await patch(`/${O}/slots/${S}`, {
      day: 'Wednesday',
      startTime: '09:00',
      endTime: '10:00',
      room,
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      `Room ${room} is already used by CSEN 202 lab group 2 (Wednesday 08:30-10:30)`,
    );
  });

  it('#23 allows a move that clashes with nothing', async () => {
    const res = await patch(`/${O}/slots/${S}`, {
      day: 'Sunday',
      startTime: '17:30',
      endTime: '18:30',
    });
    expect(res.status).toBe(200);
    expect(slotOf(res)).toMatchObject({
      day: 'Sunday',
      startTime: '17:30',
      endTime: '18:30',
      room: '205',
    });
  });

  it('#24 runs no clash check for a capacity-only change', async () => {
    expect((await patch(`/${O}/slots/${S}`, { maxCapacity: 28 })).status).toBe(200);
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it('#25 allows sharing a room in opposite weeks (A vs B)', async () => {
    addTemplates({ ownWeek: 'A' });
    const res = await patch(`/${O}/slots/${S}`, {
      day: 'Wednesday',
      startTime: '09:00',
      endTime: '10:00',
      room: 'C6.12',
    });
    expect(res.status).toBe(200);
  });

  it('allows two every-other-week sessions of the same type in different weeks of one template', async () => {
    addTemplates({ ownWeek: 'A' });
    templates[0].courses.push({ offering: C, slots: [{ slotId: C1, week: 'B' }] });
    const body = { day: 'Wednesday', startTime: '09:00', endTime: '10:00' };
    expect((await patch(`/${O}/slots/${S}`, body)).status).toBe(200);
  });

  it('refuses the same overlap when one of the two is weekly', async () => {
    templates[0].courses.push({ offering: C, slots: [{ slotId: C1, week: 'B' }] });
    const res = await patch(`/${O}/slots/${S}`, {
      day: 'Wednesday',
      startTime: '09:00',
      endTime: '10:00',
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/clashes with CSEN 202 lab group 2/);
  });

  it('checks every template that picked the slot, including published ones', async () => {
    // T1 no longer clashes; a second, published template that also picks S has MATH 203 in it.
    templates[0].courses = templates[0].courses.slice(0, 1);
    templates.push({
      _id: 't3',
      term: TERM,
      major: 'DMET',
      semester: 9,
      groupNumber: 1,
      status: 'published',
      courses: [
        { offering: O, slots: [{ slotId: S, week: null }] },
        { offering: M, slots: [{ slotId: M1, week: null }] },
      ],
    });
    const res = await patch(`/${O}/slots/${S}`, { startTime: '11:00', endTime: '12:00' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/template of DMET semester 9 group 1$/);
  });

  it('checks a move that changes only endTime', async () => {
    const res = await patch(`/${O}/slots/${S}`, {
      day: 'Saturday',
      startTime: '09:00',
      endTime: '10:00',
    });
    expect(res.status).toBe(200);
    expect((await patch(`/${O}/slots/${S}`, { endTime: '11:00' })).status).toBe(409);
  });

  it('accepts the current values unchanged (type and group sent as they are)', async () => {
    const res = await patch(`/${O}/slots/${S}`, {
      type: 'lab',
      groupNumber: 1,
      day: 'Saturday',
      startTime: '21:00',
      endTime: '22:00',
      room: '205',
      maxCapacity: 30,
    });
    expect(res.status).toBe(200);
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it('reads old templates that only stored slotIds as weekly picks', async () => {
    templates[0].courses = templates[0].courses.map(({ offering: id, slots }) => ({
      offering: id,
      slotIds: slots.map((pick) => pick.slotId),
    }));
    expect((await patch(`/${O}/slots/${S}`, { type: 'tutorial' })).status).toBe(409);
    expect((await patch(`/${O}/slots/${S}`, { startTime: '11:00', endTime: '12:00' })).status).toBe(
      409,
    );
  });
});
