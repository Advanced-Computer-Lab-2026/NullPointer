import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Course from '../src/models/Course.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import Offering from '../src/models/Offering.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import Student from '../src/models/Student.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { NOTIFICATION_EVENTS } from '../src/config/notificationEvents.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-068 (open one removal request) and REQ-069 (approve or reject it with a response note).
// The models and the helpers are mocked, so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { updateMany: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
// REQ-076/078: the removed slots give their seats back
vi.mock('../src/models/Offering.js', () => ({ default: { updateOne: vi.fn(async () => ({ modifiedCount: 1 })) } }));

const COORDINATOR_ID = '64b000000000000000000013';
const ADVISOR_ID = '64b000000000000000000011';
const STUDENT_PROFILE_ID = '64b0000000000000000000b1';
const TERM_ID = '64b0000000000000000000a1';
const REQUEST_ID = '64b0000000000000000000d1';
const URL = `/api/mandatory-removals/${REQUEST_ID}`;
const DECISION_URL = `${URL}/decision`;
const SCHEDULE_ID = '64b0000000000000000000e1';
const STUDENT_USER_ID = '64b0000000000000000000f1';

const chain = (value) => {
  const query = {};
  for (const name of ['populate', 'sort', 'select']) query[name] = vi.fn(() => query);
  query.lean = vi.fn().mockResolvedValue(value);
  return query;
};
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const coordinator = () => tokenFor({ _id: COORDINATOR_ID, role: 'coordinator', isActive: true });
const advisor = () => tokenFor({ _id: ADVISOR_ID, role: 'advisor', isActive: true });
const advisingStudent = () => tokenFor({ _id: STUDENT_PROFILE_ID, role: 'advising_student', isActive: true });

const requestedAt = new Date('2026-11-09T10:00:00Z');
const stored = (overrides = {}) => ({
  _id: REQUEST_ID,
  student: {
    _id: STUDENT_PROFILE_ID,
    studentId: '64-10003',
    major: 'CS',
    currentSemester: 5,
    gpa: 2.1,
    completedHours: 120,
    user: { fullName: 'Mariam Khaled', email: 'mariam.khaled@student.guc.edu.eg' },
  },
  term: { _id: TERM_ID, season: 'Winter', academicYear: '2026/2027' },
  requestedBy: { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
  courseCode: 'CSEN 301',
  reason: 'makeup_eligibility',
  note: 'The first makeup is still open.',
  status: 'pending',
  createdAt: requestedAt,
  history: [{ action: 'requested', by: { fullName: 'Hana Adel', role: 'advisor' }, at: requestedAt, note: 'The first makeup is still open.' }],
  ...overrides,
});
const rec = (courseCode, status, extra = {}) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours: 6,
  academicYear: '2025/2026',
  season: 'Winter',
  sitting: 'regular',
  status,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  MandatoryRemovalRequest.findOne.mockReturnValue(chain(stored()));
  MandatoryRemovalRequest.findOneAndUpdate.mockReturnValue(
    chain({ _id: REQUEST_ID, student: STUDENT_PROFILE_ID, term: TERM_ID, requestedBy: ADVISOR_ID, courseCode: 'CSEN 301', status: 'approved' }),
  );
  AcademicRecord.find.mockReturnValue(chain([rec('CSEN 301', 'failed', { sitting: 'first_makeup' }), rec('MATH 201', 'failed'), rec('PHYS 101', 'failed')]));
  // a draft with the course chosen as mandatory and its slots picked (code stored in another spelling than the request)
  AdvisingSchedule.findOne.mockReturnValue(
    chain({
      _id: SCHEDULE_ID,
      status: 'draft',
      mandatoryCourses: ['csen 301', 'MATH 201'],
      entries: [{ courseCode: 'csen 301' }, { courseCode: 'csen 301' }, { courseCode: 'MATH 201' }],
    }),
  );
  AdvisingSchedule.updateOne.mockResolvedValue({ modifiedCount: 1 });
  SlotChangeRequest.updateMany.mockResolvedValue({ modifiedCount: 0 });
  Student.findById.mockReturnValue(chain({ _id: STUDENT_PROFILE_ID, user: STUDENT_USER_ID }));
  Course.findOne.mockReturnValue(chain({ name: 'Operating Systems' }));
});

describe('REQ-068 open a removal request', () => {
  it('shows the request with the student, course, advisor, term and history', async () => {
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: REQUEST_ID,
      status: 'pending',
      reason: 'makeup_eligibility',
      note: 'The first makeup is still open.',
      decisionNote: null,
      courseCode: 'CSEN 301',
      courseName: 'Operating Systems',
      student: { studentId: '64-10003', fullName: 'Mariam Khaled', email: 'mariam.khaled@student.guc.edu.eg', major: 'CS', currentSemester: 5 },
      advisor: { id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
      term: { id: TERM_ID, label: 'Winter 2026/2027' },
      decidedAt: null,
      decidedBy: null,
      canDecide: true,
    });
    expect(res.body.data.history).toEqual([
      { action: 'requested', at: '2026-11-09T10:00:00.000Z', note: 'The first makeup is still open.', by: { fullName: 'Hana Adel', role: 'advisor' } },
    ]);
  });

  it("shows what the student's record says, counting every failed course", async () => {
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.body.data.checks).toEqual({
      completedHours: 120,
      deferralHoursThreshold: 157,
      failedCourses: 3,
      courseReason: 'failed',
      courseSitting: 'first_makeup',
    });
  });

  it('counts a failed course that an approved removal took out, because it is still a failed course', async () => {
    // the removal state does not change the student's record: the same three failed courses are counted
    MandatoryRemovalRequest.findOne.mockReturnValue(chain(stored({ courseCode: 'MATH 201', status: 'approved' })));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.body.data.checks.failedCourses).toBe(3);
  });

  it('knows an unattended course', async () => {
    AcademicRecord.find.mockReturnValue(chain([rec('CSEN 301', 'unattended')]));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.body.data.checks).toMatchObject({ failedCourses: 0, courseReason: 'unattended' });
  });

  it('shows who decided a decided request and cannot be decided again', async () => {
    MandatoryRemovalRequest.findOne.mockReturnValue(
      chain(stored({ status: 'rejected', decisionNote: 'Not a restricted pair', decidedAt: new Date('2026-11-10T09:00:00Z'), decidedBy: { _id: COORDINATOR_ID, fullName: 'Coordinator One' } })),
    );
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.body.data).toMatchObject({
      status: 'rejected',
      decisionNote: 'Not a restricted pair',
      decidedBy: { id: COORDINATOR_ID, fullName: 'Coordinator One' },
      canDecide: false,
    });
  });

  it('still opens a request whose course is not in the catalogue', async () => {
    Course.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.courseName).toBeNull();
  });

  it('answers 404 for a request that does not exist and 400 for a bad id', async () => {
    MandatoryRemovalRequest.findOne.mockReturnValue(chain(null));
    expect((await request(app).get(URL).set('Authorization', coordinator())).status).toBe(404);
    expect((await request(app).get('/api/mandatory-removals/nope').set('Authorization', coordinator())).status).toBe(400);
  });

  it('is for the Coordinator only', async () => {
    expect((await request(app).get(URL).set('Authorization', advisor())).status).toBe(403);
    expect((await request(app).get(URL).set('Authorization', advisingStudent())).status).toBe(403);
    expect((await request(app).get(URL)).status).toBe(401);
  });
});

describe('REQ-069 approve or reject a removal request', () => {
  const decide = (body, auth = coordinator()) => request(app).post(DECISION_URL).set('Authorization', auth).send(body);

  it('approves: saves the decision with the note and history, then takes the course out of the unprocessed schedule', async () => {
    const res = await decide({ decision: 'approved', note: ' Approved: the first makeup applies. ' });
    expect(res.status).toBe(200);

    const [filter, update, options] = MandatoryRemovalRequest.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: REQUEST_ID, status: 'pending' }); // only while it is still pending
    expect(update.$set).toMatchObject({
      status: 'approved',
      decidedBy: COORDINATOR_ID,
      decisionNote: 'Approved: the first makeup applies.',
    });
    expect(update.$set.decidedAt).toBeInstanceOf(Date);
    expect(update.$push.history).toMatchObject({ action: 'approved', by: COORDINATOR_ID, note: 'Approved: the first makeup applies.' });
    expect(options).toMatchObject({ returnDocument: 'after' });

    // a draft or a ready-for-review schedule of that student and term; a processed one is final and stays as it is
    expect(AdvisingSchedule.findOne.mock.calls[0][0]).toEqual({
      student: STUDENT_PROFILE_ID,
      term: TERM_ID,
      status: { $in: ['draft', 'ready_for_review'] },
    });
    const [scheduleFilter, scheduleUpdate] = AdvisingSchedule.updateOne.mock.calls[0];
    expect(scheduleFilter).toEqual({ _id: SCHEDULE_ID, status: 'draft' }); // the schedule as it was read
    // the stored spellings, whatever case the request used; the other course stays
    expect(scheduleUpdate).toEqual({
      $pull: { mandatoryCourses: { $in: ['csen 301'] }, entries: { courseCode: { $in: ['csen 301'] } } },
      $set: { updatedBy: COORDINATOR_ID },
    });
    // a draft is not shown to the student: no slot-change requests to close and no message to the student
    expect(SlotChangeRequest.updateMany).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalledWith('mandatoryRemoval.scheduleChanged', expect.anything());

    expect(res.body.data.id).toBe(REQUEST_ID); // the answer is the request as the details page shows it
  });

  it("approving gives back the seats of the course's slots, in the same transaction (REQ-076/078)", async () => {
    const held = (courseCode, n) => ({ courseCode, offering: `o-${n}`, slotId: `s-${n}`, slotType: 'lecture' });
    AdvisingSchedule.findOne.mockReturnValue(
      chain({
        _id: SCHEDULE_ID,
        status: 'draft',
        seatsHeld: true,
        mandatoryCourses: ['CSEN 301'],
        entries: [held('CSEN 301', 1), held('csen 301', 2), held('MATH 201', 3)],
      }),
    );
    expect((await decide({ decision: 'approved', note: 'Approved: the first makeup applies.' })).status).toBe(200);
    expect(Offering.updateOne.mock.calls.map(([filter]) => filter)).toEqual([
      { _id: 'o-1', slots: { $elemMatch: { _id: 's-1', assignedCount: { $gt: 0 } } } },
      { _id: 'o-2', slots: { $elemMatch: { _id: 's-2', assignedCount: { $gt: 0 } } } },
    ]);
  });

  it('gives back no seat for a schedule saved before REQ-076 (it holds none)', async () => {
    expect((await decide({ decision: 'approved', note: 'Approved: the first makeup applies.' })).status).toBe(200);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('rejects: saves the decision and leaves the schedule alone, so the course stays mandatory', async () => {
    const res = await decide({ decision: 'rejected', note: 'It is not a restricted pair.' });
    expect(res.status).toBe(200);
    expect(MandatoryRemovalRequest.findOneAndUpdate.mock.calls[0][1].$set).toMatchObject({
      status: 'rejected',
      decisionNote: 'It is not a restricted pair.',
    });
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
  });

  it('takes a course out of the mandatory choice only when its slots were not picked yet', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain({ _id: SCHEDULE_ID, status: 'draft', mandatoryCourses: ['CSEN 301'], entries: [] }));
    await decide({ decision: 'approved', note: 'ok' });
    expect(AdvisingSchedule.updateOne.mock.calls[0][1].$pull).toEqual({ mandatoryCourses: { $in: ['CSEN 301'] } });
  });

  it('changes no schedule when there is none, or when the course is not in it', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(null));
    expect((await decide({ decision: 'approved', note: 'ok' })).status).toBe(200);
    AdvisingSchedule.findOne.mockReturnValue(
      chain({ _id: SCHEDULE_ID, status: 'draft', mandatoryCourses: ['MATH 201'], entries: [{ courseCode: 'MATH 201' }] }),
    );
    expect((await decide({ decision: 'approved', note: 'ok' })).status).toBe(200);
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
  });

  it('answers 409 when the schedule changed while deciding, so nothing is saved half', async () => {
    AdvisingSchedule.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/schedule changed/);
    expect(notifyEvent).not.toHaveBeenCalled(); // the transaction is undone, so nobody is told
  });

  it('on a ready-for-review schedule: closes the slot-change requests for the course and tells the student', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      chain({
        _id: SCHEDULE_ID,
        status: 'ready_for_review',
        mandatoryCourses: [],
        entries: [{ courseCode: 'CSEN 301' }, { courseCode: 'MATH 201' }],
      }),
    );
    SlotChangeRequest.updateMany.mockResolvedValue({ modifiedCount: 1 });
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(200);

    expect(AdvisingSchedule.updateOne.mock.calls[0][0]).toEqual({ _id: SCHEDULE_ID, status: 'ready_for_review' });
    const [filter, update] = SlotChangeRequest.updateMany.mock.calls[0];
    expect(filter).toEqual({ advisingSchedule: SCHEDULE_ID, status: 'pending', courseCode: { $in: ['CSEN 301'] } });
    expect(update.$set).toEqual({ status: 'withdrawn' });
    expect(update.$push.history).toMatchObject({
      status: 'withdrawn',
      by: COORDINATOR_ID,
      note: expect.stringMatching(/removed from the schedule/),
    });
    expect(update.$push.history.at).toBeInstanceOf(Date);

    expect(notifyEvent).toHaveBeenCalledWith('mandatoryRemoval.scheduleChanged', {
      users: [STUDENT_USER_ID],
      actor: COORDINATOR_ID,
      requestId: SCHEDULE_ID,
      courseCode: 'CSEN 301',
      closedSlotChanges: 1,
    });
  });

  it('leaves the schedule and the student alone on a rejection', async () => {
    await decide({ decision: 'rejected', note: 'No' });
    expect(AdvisingSchedule.findOne).not.toHaveBeenCalled();
    expect(SlotChangeRequest.updateMany).not.toHaveBeenCalled();
    expect(notifyEvent).toHaveBeenCalledTimes(1); // only the advisor
  });

  it('updates the student status and tells the advisor', async () => {
    await decide({ decision: 'approved', note: 'ok' });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_PROFILE_ID);
    expect(notifyEvent).toHaveBeenCalledWith('mandatoryRemoval.decided', {
      users: [ADVISOR_ID],
      actor: COORDINATOR_ID,
      requestId: REQUEST_ID,
      decision: 'approved',
      courseCode: 'CSEN 301',
      note: 'ok',
    });
  });

  it('needs a response note and a decision (400)', async () => {
    for (const body of [{ decision: 'approved' }, { decision: 'approved', note: '' }, { decision: 'rejected', note: '   ' }, { note: 'ok' }, { decision: 'maybe', note: 'ok' }, { decision: 'pending', note: 'ok' }, { decision: 'approved', note: 'x'.repeat(501) }]) {
      const res = await decide(body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect(MandatoryRemovalRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('says what is missing under the field', async () => {
    const res = await decide({ decision: 'approved' });
    expect(res.body.details).toEqual([{ path: 'note', message: 'Write a response note for the advisor' }]);
  });

  it('cannot decide a request that was already decided (409)', async () => {
    MandatoryRemovalRequest.findOne.mockReturnValue(chain(stored({ status: 'rejected' })));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already rejected/);
    expect(MandatoryRemovalRequest.findOneAndUpdate).not.toHaveBeenCalled();
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('answers 409 when another Coordinator decided it at the same moment', async () => {
    MandatoryRemovalRequest.findOneAndUpdate.mockReturnValue(chain(null));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.updateOne).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('answers 404 for a request that does not exist', async () => {
    MandatoryRemovalRequest.findOne.mockReturnValue(chain(null));
    expect((await decide({ decision: 'approved', note: 'ok' })).status).toBe(404);
  });

  it('still succeeds when the status update fails (the decision is saved)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    recomputeWorkflowState.mockRejectedValue(new Error('boom'));
    const res = await decide({ decision: 'approved', note: 'ok' });
    expect(res.status).toBe(200);
    expect(notifyEvent).toHaveBeenCalled();
    log.mockRestore();
  });

  it('is for the Coordinator only', async () => {
    expect((await decide({ decision: 'approved', note: 'ok' }, advisor())).status).toBe(403);
    expect((await decide({ decision: 'approved', note: 'ok' }, advisingStudent())).status).toBe(403);
    expect((await request(app).post(DECISION_URL).send({ decision: 'approved', note: 'ok' })).status).toBe(401);
    expect(MandatoryRemovalRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('the decision notification', () => {
  it('is in the catalogue, goes to the advisor and carries the decision and the note', () => {
    const event = NOTIFICATION_EVENTS['mandatoryRemoval.decided'];
    expect(event.type).toBe('request');
    const payload = { decision: 'rejected', courseCode: 'CSEN 301', note: 'Not a restricted pair' };
    expect(event.title(payload)).toBe('Mandatory-course removal rejected');
    expect(event.message(payload)).toBe(
      'Your request to remove a mandatory course for CSEN 301 was rejected. Note: Not a restricted pair',
    );
    expect(event.ref({ requestId: REQUEST_ID })).toEqual({ kind: 'MandatoryRemovalRequest', id: REQUEST_ID });
  });

  it('tells the student which course left the schedule they are reviewing, and about closed slot changes', () => {
    const event = NOTIFICATION_EVENTS['mandatoryRemoval.scheduleChanged'];
    expect(event.type).toBe('advising');
    expect(event.title({ courseCode: 'CSEN 301' })).toBe('CSEN 301 was removed from your schedule');
    expect(event.message({ courseCode: 'CSEN 301', closedSlotChanges: 0 })).not.toMatch(/slot-change/);
    expect(event.message({ courseCode: 'CSEN 301', closedSlotChanges: 1 })).toMatch(/Your open slot-change request for it was closed\./);
    expect(event.message({ courseCode: 'CSEN 301', closedSlotChanges: 2 })).toMatch(/requests for it were closed\./);
    expect(event.ref({ requestId: SCHEDULE_ID })).toEqual({ kind: 'AdvisingSchedule', id: SCHEDULE_ID });
  });
});
