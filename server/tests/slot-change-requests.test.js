import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Offering from '../src/models/Offering.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import {
  isPastDeadline,
  pendingSlotChangeBlockers,
} from '../src/services/slotChangeRequest.service.js';

// REQ-040 to 042: an advising student requests a slot change, views their requests and withdraws a pending one.
// The models and helpers are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn(), exists: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/SlotChangeRequest.js', () => ({
  default: {
    find: vi.fn(),
    findById: vi.fn(),
    exists: vi.fn(),
    create: vi.fn(),
    updateOne: vi.fn(),
    countDocuments: vi.fn(),
  },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const BASE = '/api/slot-change-requests';
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const USER_ID = id(0x901);
const ADVISOR_ID = id(0x902);
const STUDENT_ID = id(0x501);
const TERM_ID = id(0x101);
const SCHEDULE_ID = id(0x601);
const OFFERING_ID = id(0x201);
const SLOT_LEC = id(0x301);
const SLOT_TUT = id(0x302);
const SLOT_NEW = id(0x303);
const REQUEST_ID = id(0x701);
const DECIDER_ID = id(0x903);
const HOUR = 60 * 60 * 1000;

// A query chain whose select/sort/skip/limit return itself and whose lean() resolves to `value`.
const chain = (value) => {
  const query = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    lean: async () => value,
  };
  return query;
};

const schedule = (status = 'ready_for_review') => ({
  _id: SCHEDULE_ID,
  term: TERM_ID,
  status,
  entries: [
    {
      offering: OFFERING_ID,
      courseCode: 'CSEN 701',
      slotType: 'lecture',
      slotId: SLOT_LEC,
      week: null,
    },
    {
      offering: OFFERING_ID,
      courseCode: 'CSEN 701',
      slotType: 'tutorial',
      slotId: SLOT_TUT,
      week: null,
    },
  ],
});
const term = (offsetMs) => ({
  _id: TERM_ID,
  academicYear: '2026/2027',
  season: 'Winter',
  advisingDeadline: new Date(Date.now() + offsetMs),
});
const offering = {
  _id: OFFERING_ID,
  slots: [
    {
      _id: SLOT_LEC,
      groupNumber: 1,
      day: 'Sunday',
      startTime: '08:15',
      endTime: '09:45',
      room: 'H5',
    },
    {
      _id: SLOT_TUT,
      groupNumber: 1,
      day: 'Monday',
      startTime: '10:00',
      endTime: '11:30',
      room: 'C5.201',
    },
    {
      _id: SLOT_NEW,
      groupNumber: 2,
      day: 'Tuesday',
      startTime: '10:00',
      endTime: '11:30',
      room: 'C5.202',
    },
  ],
};

// The logged-in user (authenticate awaits User.findById directly); notifications read the student's name with select().
const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockImplementation(() => {
    const found = Promise.resolve({ _id: USER_ID, role, isActive: true });
    found.select = () => ({ lean: async () => ({ fullName: 'Ahmed Hassan' }) });
    return found;
  });
  return `Bearer ${signToken({ _id: USER_ID, email: 'x@student.guc.edu.eg', fullName: 'X', role })}`;
};
const student = () => loginAs(ROLES.ADVISING_STUDENT);

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID, advisor: ADVISOR_ID }));
  AdvisingSchedule.find.mockReturnValue(chain([schedule()]));
  AdvisingSchedule.exists.mockResolvedValue({ _id: SCHEDULE_ID });
  Term.findById.mockReturnValue(chain(term(24 * HOUR)));
  Offering.find.mockReturnValue(chain([offering]));
  SlotChangeRequest.find.mockReturnValue(chain([]));
  SlotChangeRequest.exists.mockResolvedValue(null);
  SlotChangeRequest.create.mockImplementation(async (doc) => ({ _id: REQUEST_ID, ...doc }));
  SlotChangeRequest.updateOne.mockResolvedValue({ modifiedCount: 1 });
  User.find.mockReturnValue(chain([]));
});

describe('GET /api/slot-change-requests/options (REQ-040)', () => {
  it('lists the schedule slots with day, time and room, and says a request can be made', async () => {
    SlotChangeRequest.find.mockReturnValue(chain([{ currentSlotId: SLOT_TUT }]));
    const res = await request(app).get(`${BASE}/options`).set('Authorization', student());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ canRequest: true, reason: '' });
    expect(res.body.data.slots).toEqual([
      expect.objectContaining({
        courseCode: 'CSEN 701',
        slotType: 'lecture',
        day: 'Sunday',
        room: 'H5',
        hasPendingRequest: false,
      }),
      expect.objectContaining({ slotType: 'tutorial', day: 'Monday', hasPendingRequest: true }),
    ]);
  });

  it.each([
    [
      'the schedule is not ready for review',
      () => AdvisingSchedule.find.mockReturnValue(chain([schedule('draft')])),
      'Slot changes can be requested only while your schedule is ready for your review',
    ],
    [
      'the schedule is processed',
      () => AdvisingSchedule.find.mockReturnValue(chain([schedule('processed')])),
      'Slot changes can be requested only while your schedule is ready for your review',
    ],
    [
      'the advising deadline passed',
      () => Term.findById.mockReturnValue(chain(term(-HOUR))),
      'The advising deadline for Winter 2026/2027 has passed',
    ],
    [
      'there is no schedule',
      () => AdvisingSchedule.find.mockReturnValue(chain([])),
      'You do not have an advising schedule yet',
    ],
  ])('says no request can be made when %s', async (_label, arrange, reason) => {
    arrange();
    const res = await request(app).get(`${BASE}/options`).set('Authorization', student());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ canRequest: false, reason });
  });
});

describe('POST /api/slot-change-requests (REQ-040)', () => {
  const submit = (auth, body) => request(app).post(BASE).set('Authorization', auth).send(body);
  const VALID = {
    offeringId: String(OFFERING_ID),
    slotId: String(SLOT_LEC),
    preferenceNote: 'Group 2 on Tuesday',
  };

  it('creates a pending request copied from the schedule entry, then updates status and notifies the advisor', async () => {
    const res = await submit(student(), { ...VALID, slotType: 'lab', courseCode: 'FAKE 100' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'pending',
      courseCode: 'CSEN 701',
      slotType: 'lecture',
    });
    expect(SlotChangeRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        student: STUDENT_ID,
        advisingSchedule: SCHEDULE_ID,
        term: TERM_ID,
        offering: OFFERING_ID,
        courseCode: 'CSEN 701',
        slotType: 'lecture',
        currentSlotId: SLOT_LEC,
        preferenceNote: 'Group 2 on Tuesday',
        status: 'pending',
        history: [expect.objectContaining({ status: 'pending', by: USER_ID })],
      }),
    );
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'slotChange.submitted',
      expect.objectContaining({
        users: [ADVISOR_ID],
        actor: USER_ID,
        requestId: REQUEST_ID,
        studentName: 'Ahmed Hassan',
        courseCode: 'CSEN 701',
      }),
    );
  });

  it('never changes the schedule or the offering itself', async () => {
    expect((await submit(student(), VALID)).status).toBe(201);
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('accepts a request without a note', async () => {
    const res = await submit(student(), {
      offeringId: String(OFFERING_ID),
      slotId: String(SLOT_LEC),
    });
    expect(res.status).toBe(201);
    expect(SlotChangeRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({ preferenceNote: '' }),
    );
  });

  it('does not notify anyone when the student has no advisor', async () => {
    Student.findOne.mockReturnValue(chain({ _id: STUDENT_ID, user: USER_ID, advisor: null }));
    expect((await submit(student(), VALID)).status).toBe(201);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a schedule that is not ready for review',
      () => AdvisingSchedule.find.mockReturnValue(chain([schedule('draft')])),
      409,
    ],
    [
      'a processed schedule',
      () => AdvisingSchedule.find.mockReturnValue(chain([schedule('processed')])),
      409,
    ],
    [
      'a schedule processed right before saving',
      () => AdvisingSchedule.exists.mockResolvedValue(null),
      409,
    ],
    ['a passed advising deadline', () => Term.findById.mockReturnValue(chain(term(-HOUR))), 403],
    ['no advising schedule', () => AdvisingSchedule.find.mockReturnValue(chain([])), 404],
    [
      'a second pending request for the same slot',
      () => SlotChangeRequest.exists.mockResolvedValue({ _id: REQUEST_ID }),
      409,
    ],
    [
      'a lost race on the unique pending index',
      () =>
        SlotChangeRequest.create.mockRejectedValue(
          Object.assign(new Error('E11000'), { code: 11000 }),
        ),
      409,
    ],
  ])('refuses %s', async (_label, arrange, status) => {
    arrange();
    const res = await submit(student(), VALID);
    expect(res.status).toBe(status);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('refuses a slot that is not in the schedule (400 with a field message)', async () => {
    const res = await submit(student(), { ...VALID, slotId: String(SLOT_NEW) });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'slotId', message: 'This slot is not in your schedule' },
    ]);
    expect(SlotChangeRequest.create).not.toHaveBeenCalled();
  });

  it('reads the deadline again right before saving', async () => {
    Term.findById
      .mockReturnValueOnce(chain(term(24 * HOUR)))
      .mockReturnValueOnce(chain(term(-HOUR)));
    const res = await submit(student(), VALID);
    expect(res.status).toBe(403);
    expect(SlotChangeRequest.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ slotId: String(SLOT_LEC) }, 'offeringId'],
    [{ offeringId: 'abc', slotId: String(SLOT_LEC) }, 'offeringId'],
    [{ offeringId: String(OFFERING_ID) }, 'slotId'],
    [{ ...VALID, preferenceNote: 'x'.repeat(501) }, 'preferenceNote'],
  ])('validates the body (400): %j', async (body, path) => {
    const res = await submit(student(), body);
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toContain(path);
  });

  it('needs a login (401) and is only for advising students (403)', async () => {
    expect((await request(app).post(BASE).send(VALID)).status).toBe(401);
    for (const role of [
      ROLES.NORMAL_STUDENT,
      ROLES.ADVISOR,
      ROLES.COORDINATOR,
      ROLES.ADMINISTRATOR,
    ]) {
      expect((await submit(loginAs(role), VALID)).status).toBe(403);
    }
  });
});

describe('GET /api/slot-change-requests (REQ-041)', () => {
  const stored = (over = {}) => ({
    _id: REQUEST_ID,
    offering: OFFERING_ID,
    courseCode: 'CSEN 701',
    slotType: 'tutorial',
    currentSlotId: SLOT_TUT,
    preferenceNote: 'Group 2',
    status: 'pending',
    createdAt: new Date('2026-11-01T10:00:00Z'),
    replacementSlotId: null,
    decidedBy: null,
    decidedAt: null,
    responseNote: '',
    ...over,
  });

  it('lists my requests with the current slot, status and an empty response while pending', async () => {
    SlotChangeRequest.find.mockReturnValue(chain([stored()]));
    SlotChangeRequest.countDocuments.mockResolvedValue(1);
    const res = await request(app).get(BASE).set('Authorization', student());
    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(res.body.data.items[0]).toMatchObject({
      courseCode: 'CSEN 701',
      slotType: 'tutorial',
      status: 'pending',
      currentSlot: { day: 'Monday', startTime: '10:00', room: 'C5.201' },
      response: { note: '', decidedBy: null, replacementSlot: null },
    });
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({ student: STUDENT_ID });
  });

  it('shows the response and the approved replacement slot', async () => {
    SlotChangeRequest.find.mockReturnValue(
      chain([
        stored({
          status: 'approved',
          replacementSlotId: SLOT_NEW,
          decidedBy: DECIDER_ID,
          decidedAt: new Date(),
          responseNote: 'Moved to group 2',
        }),
      ]),
    );
    SlotChangeRequest.countDocuments.mockResolvedValue(1);
    User.find.mockReturnValue(chain([{ _id: DECIDER_ID, fullName: 'Hana Adel', role: 'advisor' }]));
    const res = await request(app).get(BASE).set('Authorization', student());
    expect(res.body.data.items[0]).toMatchObject({
      status: 'approved',
      response: {
        note: 'Moved to group 2',
        decidedBy: { fullName: 'Hana Adel', role: 'advisor' },
        replacementSlot: { day: 'Tuesday', startTime: '10:00', room: 'C5.202', groupNumber: 2 },
      },
    });
  });

  it('pages through parsePage and validates the page (400)', async () => {
    SlotChangeRequest.countDocuments.mockResolvedValue(7);
    const paged = await request(app)
      .get(BASE)
      .query({ page: 2, limit: 5 })
      .set('Authorization', student());
    expect(paged.body.data.meta).toEqual({ page: 2, limit: 5, total: 7, pages: 2 });
    const bad = await request(app).get(BASE).query({ page: 0 }).set('Authorization', student());
    expect(bad.status).toBe(400);
  });

  it('is only for advising students (403)', async () => {
    expect((await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISOR))).status).toBe(
      403,
    );
  });
});

describe('POST /api/slot-change-requests/:id/withdraw (REQ-042)', () => {
  const withdraw = (auth, requestId = String(REQUEST_ID)) =>
    request(app).post(`${BASE}/${requestId}/withdraw`).set('Authorization', auth);

  beforeEach(() => {
    SlotChangeRequest.findById.mockReturnValue(
      chain({ _id: REQUEST_ID, student: STUDENT_ID, status: 'pending', courseCode: 'CSEN 701' }),
    );
  });

  it('withdraws my pending request, updates the status and notifies the advisor', async () => {
    const res = await withdraw(student());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'withdrawn' });
    expect(SlotChangeRequest.updateOne).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'pending' },
      {
        $set: { status: 'withdrawn' },
        $push: { history: expect.objectContaining({ status: 'withdrawn', by: USER_ID }) },
      },
    );
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_ID);
    expect(notifyEvent).toHaveBeenCalledWith(
      'slotChange.withdrawn',
      expect.objectContaining({ users: [ADVISOR_ID], courseCode: 'CSEN 701' }),
    );
  });

  it.each(['approved', 'rejected', 'withdrawn'])(
    'refuses a %s request (409) and changes nothing',
    async (status) => {
      SlotChangeRequest.findById.mockReturnValue(
        chain({ _id: REQUEST_ID, student: STUDENT_ID, status }),
      );
      const res = await withdraw(student());
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(`This request is ${status} and cannot be withdrawn`);
      expect(SlotChangeRequest.updateOne).not.toHaveBeenCalled();
    },
  );

  it('answers 409 when the request is decided at the same moment', async () => {
    SlotChangeRequest.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await withdraw(student());
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This request is no longer pending and cannot be withdrawn');
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it("answers 404 for another student's request or an unknown one", async () => {
    SlotChangeRequest.findById.mockReturnValue(
      chain({ _id: REQUEST_ID, student: id(0x599), status: 'pending' }),
    );
    expect((await withdraw(student())).status).toBe(404);
    SlotChangeRequest.findById.mockReturnValue(chain(null));
    expect((await withdraw(student())).status).toBe(404);
  });

  it('validates the id (400) and the role (403)', async () => {
    expect((await withdraw(student(), 'abc')).status).toBe(400);
    expect((await withdraw(loginAs(ROLES.NORMAL_STUDENT))).status).toBe(403);
  });
});

describe('isPastDeadline', () => {
  it('allows the exact deadline and blocks after it', () => {
    const deadline = new Date('2026-11-10T12:00:00.000Z');
    expect(isPastDeadline(deadline, new Date('2026-11-10T12:00:00.000Z'))).toBe(false);
    expect(isPastDeadline(deadline, new Date('2026-11-10T12:00:00.001Z'))).toBe(true);
  });
});

describe('pendingSlotChangeBlockers (blocks processing)', () => {
  it('returns an issue while a request is pending and none otherwise', async () => {
    SlotChangeRequest.exists.mockResolvedValue({ _id: REQUEST_ID });
    expect(await pendingSlotChangeBlockers(SCHEDULE_ID)).toEqual([
      expect.objectContaining({ code: 'pendingSlotChange' }),
    ]);
    expect(SlotChangeRequest.exists).toHaveBeenCalledWith({
      advisingSchedule: SCHEDULE_ID,
      status: 'pending',
    });
    SlotChangeRequest.exists.mockResolvedValue(null);
    expect(await pendingSlotChangeBlockers(SCHEDULE_ID)).toEqual([]);
  });
});
