import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Offering from '../src/models/Offering.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import { ROLES } from '../src/config/constants.js';
import { signToken } from '../src/utils/jwt.js';
import { notifyEvent } from '../src/services/notification.service.js';

// REQ-043: advisors list only their assigned advising students' slot-change requests; coordinators list all.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findById: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findById: vi.fn(), findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/SlotChangeRequest.js', () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    updateOne: vi.fn(),
    countDocuments: vi.fn(),
    distinct: vi.fn(),
  },
}));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const BASE = '/api/slot-change-reviews';
const id = (number) => new mongoose.Types.ObjectId(number.toString(16).padStart(24, '0'));
const VIEWER_ID = id(0x901);
const ASSIGNED_STUDENT_ID = id(0x501);
const OTHER_STUDENT_ID = id(0x502);
const ASSIGNED_USER_ID = id(0x801);
const OTHER_USER_ID = id(0x802);
const OFFERING_ID = id(0x201);
const OTHER_OFFERING_ID = id(0x202);
const SLOT_ID = id(0x301);
const OTHER_SLOT_ID = id(0x302);
const REQUEST_ID = id(0x701);

// Creates a lightweight Mongoose query mock with the methods used by the list service.
const chain = (value) => {
  const query = {
    select: () => query,
    session: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    lean: async () => value,
  };
  return query;
};

// Authenticates one active staff account for a request.
const loginAs = (role) => {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({ _id: VIEWER_ID, role, isActive: true });
  return `Bearer ${signToken({ _id: VIEWER_ID, email: 'staff@guc.edu.eg', fullName: 'Staff', role })}`;
};

const assignedStudent = {
  _id: ASSIGNED_STUDENT_ID,
  user: ASSIGNED_USER_ID,
  studentId: '64-10001',
  advisor: VIEWER_ID,
};
const otherStudent = {
  _id: OTHER_STUDENT_ID,
  user: OTHER_USER_ID,
  studentId: '64-10002',
  advisor: VIEWER_ID,
};
const storedRequest = (student = ASSIGNED_STUDENT_ID) => ({
  _id: REQUEST_ID,
  student,
  offering: OFFERING_ID,
  advisingSchedule: id(0x601),
  courseCode: 'CSEN 704',
  slotType: 'lab',
  currentSlotId: SLOT_ID,
  preferenceNote: 'Tuesday afternoon',
  status: 'pending',
  createdAt: new Date('2026-11-09T10:00:00.000Z'),
});

beforeEach(() => {
  vi.clearAllMocks();
  Student.find.mockImplementation((filter) =>
    chain(filter.advisor ? [assignedStudent] : [assignedStudent, otherStudent]),
  );
  Student.findById.mockReturnValue(chain(assignedStudent));
  SlotChangeRequest.find.mockReturnValue(chain([storedRequest()]));
  SlotChangeRequest.findOne.mockReturnValue(chain(storedRequest()));
  SlotChangeRequest.countDocuments.mockResolvedValue(1);
  SlotChangeRequest.distinct.mockResolvedValue(['DMET 704', 'CSEN 704']);
  User.find.mockImplementation((filter) =>
    chain(
      filter.fullName
        ? [
            { _id: ASSIGNED_USER_ID, fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' },
            { _id: OTHER_USER_ID, fullName: 'Mona Adel', email: 'mona@student.guc.edu.eg' },
          ]
        : [
            { _id: ASSIGNED_USER_ID, fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg' },
            { _id: OTHER_USER_ID, fullName: 'Mona Adel', email: 'mona@student.guc.edu.eg' },
            { _id: VIEWER_ID, fullName: 'Staff Advisor', email: 'staff@guc.edu.eg' },
          ],
    ),
  );
  Offering.find.mockReturnValue(
    chain([
      {
        _id: OFFERING_ID,
        slots: [
          {
            _id: SLOT_ID,
            groupNumber: 2,
            day: 'Tuesday',
            startTime: '12:00',
            endTime: '13:30',
            room: 'C5.201',
          },
        ],
      },
    ]),
  );
  AdvisingSchedule.findById.mockReturnValue(chain({ entries: [] }));
  AdvisingSchedule.findOne.mockReturnValue(chain({ entries: [] }));
  AdvisingSchedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
  SlotChangeRequest.findOneAndUpdate.mockReturnValue(chain(storedRequest()));
  Offering.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe('GET /api/slot-change-reviews (REQ-043)', () => {
  it('returns only the Advisor-visible course codes for the Course dropdown', async () => {
    const response = await request(app)
      .get(`${BASE}/filter-options`)
      .set('Authorization', loginAs(ROLES.ADVISOR));

    expect(response.status).toBe(200);
    expect(SlotChangeRequest.distinct).toHaveBeenCalledWith('courseCode', {
      student: { $in: [ASSIGNED_STUDENT_ID] },
    });
    expect(response.body.data.courses).toEqual(['CSEN 704', 'DMET 704']);
  });

  it('lets an advisor view only requests from students assigned to them', async () => {
    const response = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISOR));

    expect(response.status).toBe(200);
    expect(Student.find).toHaveBeenNthCalledWith(1, { advisor: VIEWER_ID });
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({ student: { $in: [ASSIGNED_STUDENT_ID] } });
    expect(response.body.data).toMatchObject({
      meta: { page: 1, limit: 20, total: 1, pages: 1 },
      items: [
        {
          courseCode: 'CSEN 704',
          slotType: 'lab',
          status: 'pending',
          preferenceNote: 'Tuesday afternoon',
          student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
          advisor: { fullName: 'Staff Advisor', email: 'staff@guc.edu.eg' },
          currentSlot: { day: 'Tuesday', startTime: '12:00', room: 'C5.201', groupNumber: 2 },
        },
      ],
    });
  });

  it('lets a coordinator view every advising-student request', async () => {
    SlotChangeRequest.find.mockReturnValue(chain([storedRequest(OTHER_STUDENT_ID)]));
    const response = await request(app).get(BASE).set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(response.status).toBe(200);
    // No student filter for a coordinator, and only the students on the page are read afterwards.
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({});
    expect(Student.find).toHaveBeenCalledTimes(1);
    expect(Student.find).toHaveBeenCalledWith({ _id: { $in: [OTHER_STUDENT_ID] } });
    expect(response.body.data.items[0].student).toMatchObject({
      studentId: '64-10002',
      fullName: 'Mona Adel',
    });
    expect(response.body.data.items[0].advisor).toMatchObject({
      fullName: 'Staff Advisor',
      email: 'staff@guc.edu.eg',
    });
  });

  it('returns an empty paginated list when the advisor has no assigned advising students', async () => {
    Student.find.mockReturnValue(chain([]));
    SlotChangeRequest.find.mockReturnValue(chain([]));
    SlotChangeRequest.countDocuments.mockResolvedValue(0);
    const response = await request(app).get(BASE).set('Authorization', loginAs(ROLES.ADVISOR));

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      items: [],
      meta: { page: 1, limit: 20, total: 0, pages: 0 },
    });
  });

  it('paginates the staff list and rejects invalid page input', async () => {
    SlotChangeRequest.countDocuments.mockResolvedValue(7);
    const paged = await request(app)
      .get(BASE)
      .query({ page: 2, limit: 5 })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    const invalid = await request(app)
      .get(BASE)
      .query({ page: 0 })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(paged.status).toBe(200);
    expect(paged.body.data.meta).toEqual({ page: 2, limit: 5, total: 7, pages: 2 });
    expect(invalid.status).toBe(400);
  });

  it('searches by a course code without widening an advisor\'s assigned-student boundary', async () => {
    const response = await request(app)
      .get(BASE)
      .query({ q: 'csen 704' })
      .set('Authorization', loginAs(ROLES.ADVISOR));

    expect(response.status).toBe(200);
    expect(User.find).toHaveBeenCalledWith({ fullName: /csen 704/i });
    expect(Student.find).toHaveBeenNthCalledWith(2, {
      _id: { $in: [ASSIGNED_STUDENT_ID] },
      $or: [{ studentId: /csen 704/i }, { user: { $in: [ASSIGNED_USER_ID, OTHER_USER_ID] } }],
    });
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({
      student: { $in: [ASSIGNED_STUDENT_ID] },
      $or: [
        { courseCode: /csen 704/i },
        { student: { $in: [ASSIGNED_STUDENT_ID, OTHER_STUDENT_ID] } },
      ],
    });
  });

  it('searches case-insensitively by student ID or full name for a coordinator', async () => {
    const byId = await request(app)
      .get(BASE)
      .query({ q: '64-10002' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    const byName = await request(app)
      .get(BASE)
      .query({ q: 'mona' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(byId.status).toBe(200);
    expect(byName.status).toBe(200);
    expect(User.find).toHaveBeenCalledWith({ fullName: /mona/i });
    expect(SlotChangeRequest.find).toHaveBeenLastCalledWith({
      $or: [
        { courseCode: /mona/i },
        { student: { $in: [ASSIGNED_STUDENT_ID, OTHER_STUDENT_ID] } },
      ],
    });
  });

  it('combines status, Advisor, course and submitted-date range filters for a coordinator', async () => {
    const response = await request(app)
      .get(BASE)
      .query({
        status: 'approved',
        advisorId: VIEWER_ID.toString(),
        courseCode: 'csen 704',
        submittedFrom: '2026-11-08',
        submittedTo: '2026-11-09',
      })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(response.status).toBe(200);
    expect(Student.find).toHaveBeenNthCalledWith(1, { advisor: VIEWER_ID.toString() });
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({
      student: { $in: [ASSIGNED_STUDENT_ID] },
      status: 'approved',
      courseCode: 'csen 704',
      createdAt: {
        $gte: new Date('2026-11-08T00:00:00.000Z'),
        $lt: new Date('2026-11-10T00:00:00.000Z'),
      },
    });
  });

  it('does not let an Advisor widen their assigned-student boundary with an Advisor filter', async () => {
    const response = await request(app)
      .get(BASE)
      .query({ advisorId: OTHER_USER_ID.toString() })
      .set('Authorization', loginAs(ROLES.ADVISOR));

    expect(response.status).toBe(200);
    expect(SlotChangeRequest.find).toHaveBeenCalledWith({ student: { $in: [] } });
  });

  it('rejects search text longer than 100 characters', async () => {
    const response = await request(app)
      .get(BASE)
      .query({ q: 'a'.repeat(101) })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(response.status).toBe(400);
  });

  it('rejects invalid filter values', async () => {
    const invalidStatus = await request(app)
      .get(BASE)
      .query({ status: 'open' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));
    const invalidDate = await request(app)
      .get(BASE)
      .query({ submittedFrom: 'not-a-date' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(invalidStatus.status).toBe(400);
    expect(invalidDate.status).toBe(400);

    const backwardsRange = await request(app)
      .get(BASE)
      .query({ submittedFrom: '2026-11-10', submittedTo: '2026-11-09' })
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(backwardsRange.status).toBe(400);
  });

  it('requires authentication and denies every role other than advisor or coordinator', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    for (const role of [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR]) {
      expect((await request(app).get(BASE).set('Authorization', loginAs(role))).status).toBe(403);
    }
  });

  it('opens a coordinator-visible request with its slots, response and history', async () => {
    SlotChangeRequest.findOne.mockReturnValue(
      chain({
        ...storedRequest(),
        replacementSlotId: SLOT_ID,
        responseNote: 'Approved for the available group.',
        decidedAt: new Date('2026-11-10T10:00:00.000Z'),
        decidedBy: ASSIGNED_USER_ID,
        history: [{ status: 'pending', at: new Date('2026-11-09T10:00:00.000Z') }],
      }),
    );

    const response = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(response.status).toBe(200);
    expect(SlotChangeRequest.findOne).toHaveBeenCalledWith({ _id: String(REQUEST_ID) });
    expect(response.body.data).toMatchObject({
      courseCode: 'CSEN 704',
      student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
      advisor: { fullName: 'Staff Advisor', email: 'staff@guc.edu.eg' },
      currentSlot: { day: 'Tuesday', startTime: '12:00', room: 'C5.201' },
      response: {
        note: 'Approved for the available group.',
        decidedBy: { fullName: 'Ahmed Hassan' },
        replacementSlot: { day: 'Tuesday', groupNumber: 2 },
      },
      history: [{ status: 'pending' }],
    });
  });

  it('compares the current slot with same-component alternatives, seats and timetable clashes', async () => {
    AdvisingSchedule.findById.mockReturnValue(
      chain({
        entries: [
          { offering: OFFERING_ID, courseCode: 'CSEN 704', slotType: 'lab', slotId: SLOT_ID },
          {
            offering: OTHER_OFFERING_ID,
            courseCode: 'DMET 502',
            slotType: 'lecture',
            slotId: OTHER_SLOT_ID,
          },
        ],
      }),
    );
    Offering.find.mockReturnValue(
      chain([
        {
          _id: OFFERING_ID,
          slots: [
            {
              _id: SLOT_ID,
              type: 'lab',
              groupNumber: 2,
              day: 'Tuesday',
              startTime: '12:00',
              endTime: '13:30',
              room: 'C5.201',
              maxCapacity: 20,
              assignedCount: 19,
            },
            {
              _id: id(0x303),
              type: 'lab',
              groupNumber: 3,
              day: 'Tuesday',
              startTime: '12:30',
              endTime: '14:00',
              room: 'C5.202',
              maxCapacity: 20,
              assignedCount: 18,
            },
            {
              _id: id(0x304),
              type: 'lab',
              groupNumber: 4,
              day: 'Thursday',
              startTime: '10:00',
              endTime: '11:30',
              room: 'C5.203',
              maxCapacity: 20,
              assignedCount: 20,
            },
          ],
        },
        {
          _id: OTHER_OFFERING_ID,
          slots: [
            {
              _id: OTHER_SLOT_ID,
              day: 'Tuesday',
              startTime: '13:00',
              endTime: '14:30',
            },
          ],
        },
      ]),
    );

    const response = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(response.status).toBe(200);
    expect(response.body.data.comparison).toMatchObject({
      currentSlot: { remainingSeats: 1, hasAvailableSeat: true, hasTimetableClash: true },
      alternatives: [
        {
          groupNumber: 3,
          remainingSeats: 2,
          hasAvailableSeat: true,
          hasTimetableClash: true,
          clashesWith: [{ courseCode: 'DMET 502', slotType: 'lecture' }],
        },
        { groupNumber: 4, remainingSeats: 0, hasAvailableSeat: false, hasTimetableClash: false },
      ],
    });
  });

  it('does not disclose another advisor\'s request and rejects an invalid request id', async () => {
    SlotChangeRequest.findOne.mockReturnValueOnce(chain(null));
    const hidden = await request(app)
      .get(`${BASE}/${REQUEST_ID}`)
      .set('Authorization', loginAs(ROLES.ADVISOR));
    const invalid = await request(app)
      .get(`${BASE}/not-an-id`)
      .set('Authorization', loginAs(ROLES.COORDINATOR));

    expect(hidden.status).toBe(404);
    expect(SlotChangeRequest.findOne).toHaveBeenCalledWith({
      _id: String(REQUEST_ID),
      student: { $in: [ASSIGNED_STUDENT_ID] },
    });
    expect(invalid.status).toBe(400);
  });

  it('approves an exact available replacement slot and atomically moves the schedule seat', async () => {
    const replacementSlotId = id(0x303);
    const schedule = {
      _id: id(0x601),
      entries: [
        { offering: OFFERING_ID, slotId: SLOT_ID, slotType: 'lab', courseCode: 'CSEN 704', week: null },
      ],
    };
    const offering = {
      _id: OFFERING_ID,
      slots: [
        {
          _id: SLOT_ID,
          type: 'lab',
          groupNumber: 2,
          day: 'Tuesday',
          startTime: '10:00',
          endTime: '11:30',
          room: 'C5.201',
          maxCapacity: 20,
          assignedCount: 5,
        },
        {
          _id: replacementSlotId,
          type: 'lab',
          groupNumber: 3,
          day: 'Thursday',
          startTime: '12:00',
          endTime: '13:30',
          room: 'C5.202',
          maxCapacity: 20,
          assignedCount: 19,
        },
      ],
    };
    SlotChangeRequest.findOne
      .mockReturnValueOnce(chain(storedRequest()))
      .mockReturnValueOnce(
        chain({
          ...storedRequest(),
          status: 'approved',
          replacementSlotId,
          responseNote: 'Group 3 has a seat.',
          decidedBy: VIEWER_ID,
          decidedAt: new Date(),
        }),
      );
    AdvisingSchedule.findOne.mockReturnValue(chain(schedule));
    AdvisingSchedule.findById.mockReturnValue(chain(schedule));
    Offering.find.mockReturnValue(chain([offering]));
    Offering.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 1 });
    SlotChangeRequest.findOneAndUpdate.mockReturnValue(
      chain({ ...storedRequest(), status: 'approved', replacementSlotId }),
    );

    const response = await request(app)
      .post(`${BASE}/${REQUEST_ID}/decision`)
      .set('Authorization', loginAs(ROLES.ADVISOR))
      .send({
        decision: 'approved',
        replacementSlotId: String(replacementSlotId),
        responseNote: 'Group 3 has a seat.',
      });

    expect(response.status).toBe(200);
    expect(Offering.updateOne).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ _id: OFFERING_ID }),
      { $inc: { 'slots.$[seat].assignedCount': 1 } },
      expect.objectContaining({ arrayFilters: [{ 'seat._id': replacementSlotId }] }),
    );
    expect(Offering.updateOne).toHaveBeenNthCalledWith(
      2,
      { _id: OFFERING_ID, slots: { $elemMatch: { _id: SLOT_ID, assignedCount: { $gt: 0 } } } },
      { $inc: { 'slots.$.assignedCount': -1 } },
      expect.any(Object),
    );
    expect(AdvisingSchedule.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: schedule._id, status: 'ready_for_review' }),
      { $set: { 'entries.$[entry].slotId': replacementSlotId, updatedBy: VIEWER_ID } },
      expect.any(Object),
    );
    expect(SlotChangeRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'pending' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'approved',
          replacementSlotId: String(replacementSlotId),
          responseNote: 'Group 3 has a seat.',
        }),
      }),
      expect.any(Object),
    );
  });

  it('rejects without changing the schedule or either slot capacity', async () => {
    SlotChangeRequest.findOne
      .mockReturnValueOnce(chain(storedRequest()))
      .mockReturnValueOnce(chain({ ...storedRequest(), status: 'rejected', responseNote: 'No suitable option.' }));
    SlotChangeRequest.findOneAndUpdate.mockReturnValue(chain({ ...storedRequest(), status: 'rejected' }));

    const response = await request(app)
      .post(`${BASE}/${REQUEST_ID}/decision`)
      .set('Authorization', loginAs(ROLES.COORDINATOR))
      .send({ decision: 'rejected', responseNote: 'No suitable option.' });

    expect(response.status).toBe(200);
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(SlotChangeRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: REQUEST_ID, status: 'pending' },
      expect.objectContaining({ $set: expect.objectContaining({ replacementSlotId: null }) }),
      expect.any(Object),
    );
    // REQ-117: only the student whose request it is hears the decision, with the note.
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    expect(notifyEvent).toHaveBeenCalledWith('slotChange.decided', {
      users: [ASSIGNED_USER_ID],
      actor: VIEWER_ID,
      requestId: REQUEST_ID,
      decision: 'rejected',
      courseCode: 'CSEN 704',
      note: 'No suitable option.',
    });
  });

  it('refuses a full replacement slot before changing the schedule or deciding the request', async () => {
    const replacementSlotId = id(0x303);
    SlotChangeRequest.findOne.mockReturnValue(chain(storedRequest()));
    AdvisingSchedule.findOne.mockReturnValue(
      chain({
        _id: id(0x601),
        entries: [{ offering: OFFERING_ID, slotId: SLOT_ID, slotType: 'lab', week: null }],
      }),
    );
    Offering.find.mockReturnValue(
      chain([
        {
          _id: OFFERING_ID,
          slots: [
            { _id: SLOT_ID, type: 'lab', day: 'Tuesday', startTime: '10:00', endTime: '11:30' },
            {
              _id: replacementSlotId,
              type: 'lab',
              day: 'Thursday',
              startTime: '12:00',
              endTime: '13:30',
              maxCapacity: 20,
              assignedCount: 20,
            },
          ],
        },
      ]),
    );
    Offering.updateOne.mockResolvedValue({ modifiedCount: 0 });

    const response = await request(app)
      .post(`${BASE}/${REQUEST_ID}/decision`)
      .set('Authorization', loginAs(ROLES.COORDINATOR))
      .send({ decision: 'approved', replacementSlotId: String(replacementSlotId) });

    expect(response.status).toBe(409);
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(SlotChangeRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled(); // nothing was decided, so nobody is told
  });

  it('refuses a replacement slot that now clashes with another scheduled session', async () => {
    const replacementSlotId = id(0x303);
    SlotChangeRequest.findOne.mockReturnValue(chain(storedRequest()));
    AdvisingSchedule.findOne.mockReturnValue(
      chain({
        _id: id(0x601),
        entries: [
          { offering: OFFERING_ID, slotId: SLOT_ID, slotType: 'lab', week: null },
          { offering: OTHER_OFFERING_ID, slotId: OTHER_SLOT_ID, slotType: 'lecture', week: null },
        ],
      }),
    );
    Offering.find.mockReturnValue(
      chain([
        {
          _id: OFFERING_ID,
          slots: [
            { _id: SLOT_ID, type: 'lab', day: 'Tuesday', startTime: '10:00', endTime: '11:30' },
            {
              _id: replacementSlotId,
              type: 'lab',
              day: 'Tuesday',
              startTime: '12:00',
              endTime: '13:30',
              maxCapacity: 20,
              assignedCount: 1,
            },
          ],
        },
        {
          _id: OTHER_OFFERING_ID,
          slots: [{ _id: OTHER_SLOT_ID, day: 'Tuesday', startTime: '12:30', endTime: '14:00' }],
        },
      ]),
    );

    const response = await request(app)
      .post(`${BASE}/${REQUEST_ID}/decision`)
      .set('Authorization', loginAs(ROLES.COORDINATOR))
      .send({ decision: 'approved', replacementSlotId: String(replacementSlotId) });

    expect(response.status).toBe(409);
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(SlotChangeRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('keeps another advisor from deciding a request and validates decision input', async () => {
    Student.findById.mockReturnValue(chain({ ...assignedStudent, advisor: OTHER_USER_ID }));
    const hidden = await request(app)
      .post(`${BASE}/${REQUEST_ID}/decision`)
      .set('Authorization', loginAs(ROLES.ADVISOR))
      .send({ decision: 'rejected' });
    const invalid = await request(app)
      .post(`${BASE}/${REQUEST_ID}/decision`)
      .set('Authorization', loginAs(ROLES.COORDINATOR))
      .send({ decision: 'approved' });

    expect(hidden.status).toBe(404);
    expect(invalid.status).toBe(400);
    expect(SlotChangeRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
