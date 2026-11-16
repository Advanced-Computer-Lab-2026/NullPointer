import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Preference from '../src/models/Preference.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Offering from '../src/models/Offering.js';
import Course from '../src/models/Course.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { notifyEvent } from '../src/services/notification.service.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { findTermById, findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { recordScheduleActivity } from '../src/services/scheduleActivity.service.js';
import { bachelorTermOf } from '../src/services/bachelorTerm.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-060: no student has a bachelor term unless a test says so (bachelorTerm.js reads BachelorProject)
vi.mock('../src/services/bachelorTerm.js', async (importOriginal) => ({
  ...(await importOriginal()),
  bachelorTermOf: vi.fn(async () => null),
}));
// Models and the term lookup are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } })); // REQ-003: no token is logged out
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Preference.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/Offering.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), updateOne: vi.fn() },
}));
// REQ-076/077/078: the seat changes run in one transaction; here it simply runs the function
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
// The workflow status is derived by recomputeWorkflowState (tested in workflow-state.test.js)
vi.mock('../src/services/workflowState.service.js', () => ({
  recomputeWorkflowState: vi.fn(async () => ({ changed: true })),
}));
vi.mock('../src/services/notification.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  notifyEvent: vi.fn(async () => ({ sent: 1 })),
}));
vi.mock('../src/models/SlotChangeRequest.js', () => ({
  default: { exists: vi.fn(async () => null) },
})); // REQ-040: nothing pending
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
// REQ-063: the mandatory-course checks read the academic history and removal requests; none unless a test says so
vi.mock('../src/models/AcademicRecord.js', () => ({
  default: { find: vi.fn(() => ({ populate: () => ({ lean: async () => [] }) })) },
}));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({
  default: { find: vi.fn(() => ({ sort: () => ({ lean: async () => [] }) })) },
}));
// REQ-081/083: processingBlockers() asks for open extra-hours requests; none unless a test says so
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(() => ({ lean: async () => [] })) },
}));
// REQ-123: processing writes a schedule-activity entry (tested in schedule-activity.test.js); here only the call is checked
vi.mock('../src/services/scheduleActivity.service.js', () => ({
  recordScheduleActivity: vi.fn(async () => ({})),
}));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));

const ADVISOR_ID = '64b000000000000000000011';
const OTHER_ADVISOR_ID = '64b000000000000000000012';
const COORDINATOR_ID = '64b000000000000000000013';
const STUDENT_PROFILE_ID = '64b0000000000000000000b1';
const TERM_ID = '64b0000000000000000000a1';
const URL = '/api/advising-schedules/students/64-10001';

// Model.findOne(...).lean(), or .findOne(...).sort(...).lean()
const lean = (value) => {
  const chain = { sort: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(value) };
  return chain;
};
// AcademicRecord.find(...).populate(...).lean()
const records = (value) => ({
  populate: vi.fn(() => ({ lean: vi.fn().mockResolvedValue(value) })),
});
// Student.findOne(...).populate(...).populate(...).lean()
const populated = (value) => {
  const chain = { populate: vi.fn(() => chain), lean: vi.fn().mockResolvedValue(value) };
  return chain;
};
const staff = (_id, role) => ({ _id, role, isActive: true });
const tokenFor = (u) => {
  User.findById.mockResolvedValue(u);
  return `Bearer ${signToken(u)}`;
};
const advisor = () => tokenFor(staff(ADVISOR_ID, 'advisor'));
const coordinator = () => tokenFor(staff(COORDINATOR_ID, 'coordinator'));

const day = 24 * 3600 * 1000;
const openTerm = {
  _id: TERM_ID,
  academicYear: '2026/2027',
  season: 'Winter',
  advisingDeadline: new Date(Date.now() + 7 * day),
};
const closedTerm = { ...openTerm, advisingDeadline: new Date(Date.now() - day) };
const ahmed = {
  _id: STUDENT_PROFILE_ID,
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 3,
  advisingReasons: ['probation'],
  user: {
    _id: '64b0000000000000000000f1',
    fullName: 'Ahmed Hassan',
    email: 'ahmed.hassan@student.guc.edu.eg',
    role: 'advising_student',
  },
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Advisor One', email: 'advisor1@guc.edu.eg' },
};
const preference = {
  items: [{ priority: 1, type: 'desiredDayOff', day: 'Tuesday' }],
  note: 'I work on Tuesdays',
  submittedAt: new Date('2026-10-01T10:00:00Z'),
  updatedAt: new Date('2026-10-02T10:00:00Z'),
  revision: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(populated(ahmed));
  Preference.findOne.mockReturnValue(lean(preference));
  AdvisingSchedule.findOne.mockReturnValue(lean(null));
  AdvisingSchedule.create.mockImplementation(async (doc) => ({
    _id: '64b0000000000000000000c1',
    ...doc,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  findOpenAdvisingTerm.mockResolvedValue(openTerm);
  findTermById.mockResolvedValue(openTerm);
  AcademicRecord.find.mockReturnValue(records([]));
  Offering.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe('REQ-062 draft setup (GET)', () => {
  it('shows the assigned advisor the student, the open term and the submitted preferences', async () => {
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.student).toMatchObject({
      studentId: '64-10001',
      fullName: 'Ahmed Hassan',
    });
    expect(res.body.data.term).toMatchObject({ id: TERM_ID, season: 'Winter' });
    expect(res.body.data.isOpen).toBe(true);
    expect(res.body.data.preferences.items).toHaveLength(1);
    expect(res.body.data.preferences.note).toBe('I work on Tuesdays');
    expect(res.body.data.schedule).toBeNull();
  });

  it('works when the student submitted no preferences', async () => {
    Preference.findOne.mockReturnValue(lean(null));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.preferences).toBeNull();
  });

  it('shows an existing draft', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean({ _id: '64b0000000000000000000c1', status: 'draft', entries: [] }),
    );
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.schedule).toMatchObject({
      status: 'draft',
      entryCount: 0,
      reopened: false,
    });
  });

  it('marks a reopened draft as reopened (REQ-082), but not once it is processed again', async () => {
    const reopened = {
      _id: '64b0000000000000000000c1',
      status: 'draft',
      entries: [],
      reopenedAt: new Date('2026-11-09T10:00:00Z'),
    };
    AdvisingSchedule.findOne.mockReturnValue(lean(reopened));
    let res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.schedule).toMatchObject({ status: 'draft', reopened: true });

    AdvisingSchedule.findOne.mockReturnValue(lean({ ...reopened, status: 'processed' }));
    res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.schedule).toMatchObject({ status: 'processed', reopened: false });
  });

  it('returns no term when no term is open for advising', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.term).toBeNull();
    expect(res.body.data.isOpen).toBe(false);
  });

  it("after the deadline, shows the student's latest schedule and its term", async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    findTermById.mockResolvedValue(closedTerm);
    const latest = lean({
      _id: '64b0000000000000000000c1',
      term: TERM_ID,
      status: 'ready_for_review',
      entries: [],
    });
    AdvisingSchedule.findOne.mockReturnValue(latest);
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.term).toMatchObject({ id: TERM_ID, season: 'Winter' });
    expect(res.body.data.isOpen).toBe(false);
    expect(res.body.data.schedule).toMatchObject({ status: 'ready_for_review' });
    expect(AdvisingSchedule.findOne).toHaveBeenCalledWith({ student: STUDENT_PROFILE_ID });
    expect(latest.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(findTermById).toHaveBeenCalledWith(TERM_ID);
  });
});

describe('REQ-062 create a draft (POST)', () => {
  it('creates an empty draft for the assigned advisor', async () => {
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(201);
    expect(AdvisingSchedule.create).toHaveBeenCalledWith({
      student: STUDENT_PROFILE_ID,
      term: TERM_ID,
      status: 'draft',
      entries: [],
      seatsHeld: true,
      createdBy: ADVISOR_ID,
      updatedBy: ADVISOR_ID,
    });
    expect(res.body.data.schedule).toMatchObject({ status: 'draft', entryCount: 0 });
    expect(res.body.data.preferences.items).toHaveLength(1); // still shown after creating
  });

  it('lets a coordinator create a draft for any advising student', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).post(URL).set('Authorization', coordinator()).send({});
    expect(res.status).toBe(201);
  });

  it('does not need submitted preferences', async () => {
    Preference.findOne.mockReturnValue(lean(null));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(201);
    expect(res.body.data.preferences).toBeNull();
  });

  it('uses the requested term', async () => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', advisor())
      .send({ termId: TERM_ID });
    expect(res.status).toBe(201);
    expect(findTermById).toHaveBeenCalledWith(TERM_ID);
  });

  it('refuses a second schedule for the same term (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean({ _id: 'x', status: 'draft', entries: [] }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });

  it('refuses when another user created it at the same moment (409)', async () => {
    AdvisingSchedule.create.mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(409);
  });

  it('refuses after the advising deadline (403)', async () => {
    findTermById.mockResolvedValue(closedTerm);
    const res = await request(app)
      .post(URL)
      .set('Authorization', advisor())
      .send({ termId: TERM_ID });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/deadline/);
  });

  it('refuses when no term is open for advising (404)', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(404);
  });
});

describe('REQ-062 who may build a schedule', () => {
  it('an advisor cannot build a schedule for a student assigned to another advisor', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(403);
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });

  it('refuses a normal student (400)', async () => {
    Student.findOne.mockReturnValue(
      populated({ ...ahmed, user: { ...ahmed.user, role: 'normal_student' } }),
    );
    const res = await request(app).post(URL).set('Authorization', coordinator()).send({});
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown student ID', async () => {
    Student.findOne.mockReturnValue(populated(null));
    const res = await request(app).get(URL).set('Authorization', coordinator());
    expect(res.status).toBe(404);
  });

  it('rejects a malformed student ID (400)', async () => {
    const res = await request(app)
      .get('/api/advising-schedules/students/abc')
      .set('Authorization', coordinator());
    expect(res.status).toBe(400);
  });

  it.each(['advising_student', 'normal_student', 'administrator'])(
    'denies the %s role (403)',
    async (role) => {
      const res = await request(app)
        .post(URL)
        .set('Authorization', tokenFor(staff(ADVISOR_ID, role)))
        .send({});
      expect(res.status).toBe(403);
    },
  );

  it('requires a login (401)', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// REQ-074: save an incomplete draft and continue editing it later
// ---------------------------------------------------------------------------
const DRAFT_URL = `${URL}/draft`;
const SCHEDULE_ID = '64b0000000000000000000c1';
const OFFERING_ID = '64b0000000000000000000d1';
const OTHER_TERM_OFFERING_ID = '64b0000000000000000000d2';
const LECTURE = '64b0000000000000000000e1';
const LAB = '64b0000000000000000000e2';
const UPDATED_AT = new Date('2026-10-06T22:00:00.000Z');
const VERSION = UPDATED_AT.toISOString();
const slotOf = (_id, type, day, startTime, endTime) => ({
  _id,
  type,
  groupNumber: 1,
  day,
  startTime,
  endTime,
  room: 'H13',
  maxCapacity: 30,
  assignedCount: 4,
});
const csen301 = {
  _id: OFFERING_ID,
  course: 'c1',
  term: TERM_ID,
  isPublished: true,
  instructors: ['Dr. Mervat'],
  slots: [
    slotOf(LECTURE, 'lecture', 'Saturday', '08:15', '09:45'),
    slotOf(LAB, 'lab', 'Monday', '10:00', '11:30'),
  ],
};
const otherTerm = { ...csen301, _id: OTHER_TERM_OFFERING_ID, term: '64b0000000000000000000a9' };
const draft = (entries = [], status = 'draft') => ({
  _id: SCHEDULE_ID,
  student: STUDENT_PROFILE_ID,
  term: TERM_ID,
  status,
  entries,
  seatsHeld: true, // saved by REQ-076 code: every entry holds its seat
  updatedAt: UPDATED_AT,
});
const pick = (slotId, week = null) => ({ offeringId: OFFERING_ID, slotId, week });

describe('REQ-074 continue editing a draft', () => {
  beforeEach(() => {
    // CSEN 301 was added (REQ-071), so its slots can be picked (REQ-075)
    AdvisingSchedule.findOne.mockReturnValue(lean({ ...draft(), addedCourses: ['CSEN 301'] }));
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean(draft(update.$set.entries)),
    );
  });

  it('opens the saved draft with the courses that can be picked', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([{ offering: OFFERING_ID, slotId: LECTURE, courseCode: 'CSEN 301' }])),
    );
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.schedule).toMatchObject({
      status: 'draft',
      isEditable: true,
      version: UPDATED_AT.toISOString(),
      entries: [{ offeringId: OFFERING_ID, slotId: LECTURE, week: null }],
    });
    expect(res.body.data.offerings[0]).toMatchObject({ code: 'CSEN 301', creditHours: 6 });
    expect(res.body.data.offerings[0].slots[0]).toMatchObject({
      type: 'lecture',
      remainingCapacity: 26,
    });
    expect(res.body.data.registered.totalCreditHours).toBe(6);
    expect(res.body.data.summary.totalSessions).toBe(1);
  });

  it('asks to create a draft first when there is none (404)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(null));
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/Create a draft first/);
  });

  it('says when the student has no advising schedule at all (404)', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    AdvisingSchedule.findOne.mockReturnValue(lean(null));
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('64-10001 has no advising schedule yet. Create a draft first');
  });

  it('says when the student has no schedule for the requested term (404)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(null));
    const res = await request(app)
      .get(`${DRAFT_URL}?termId=${TERM_ID}`)
      .set('Authorization', advisor());
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/has no schedule for Winter 2026\/2027/);
  });

  it.each([
    ['put', DRAFT_URL, { entries: [] }],
    ['post', `${DRAFT_URL}/ready`, {}],
    ['post', `${DRAFT_URL}/process`, {}],
  ])('requires the version the editor loaded: %s %s (400)', async (method, url, body) => {
    const res = await request(app)[method](url).set('Authorization', advisor()).send(body);
    expect(res.status).toBe(400);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('saves an incomplete draft, taking course code and slot type from the database', async () => {
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [pick(LAB, 'A')], version: VERSION });
    expect(res.status).toBe(200);
    const [filter, update] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'draft', updatedAt: UPDATED_AT });
    expect(update.$set.updatedBy).toBe(ADVISOR_ID);
    expect(update.$set.entries).toEqual([
      { offering: OFFERING_ID, courseCode: 'CSEN 301', slotType: 'lab', slotId: LAB, week: 'A' },
    ]);
    expect(res.body.data.schedule.entries).toHaveLength(1);
  });

  it('saves an empty draft', async () => {
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [], version: VERSION });
    expect(res.status).toBe(200);
  });

  it('refuses when someone else saved the draft in the meantime (409)', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [pick(LECTURE)], version: '2026-10-01T00:00:00.000Z' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/changed by someone else/);
  });

  it('refuses a slot that does not belong to the course (400)', async () => {
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [pick('64b0000000000000000000ff')], version: VERSION });
    expect(res.status).toBe(400);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses the same slot twice (400)', async () => {
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [pick(LECTURE), pick(LECTURE)], version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/listed twice/);
  });

  it('refuses an offering from another term (400)', async () => {
    Offering.find.mockReturnValueOnce(lean([csen301])).mockReturnValueOnce(lean([otherTerm]));
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({
        entries: [{ offeringId: OTHER_TERM_OFFERING_ID, slotId: LECTURE }],
        version: VERSION,
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/not a published offering in this term/);
  });

  it('refuses an unpublished offering (400)', async () => {
    Offering.find.mockReturnValue(lean([{ ...csen301, isPublished: false }]));
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [pick(LECTURE)], version: VERSION });
    expect(res.status).toBe(400);
  });

  it('only edits drafts (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([], 'ready_for_review')));
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [], version: VERSION });
    expect(res.status).toBe(409);
  });

  it('refuses after the advising deadline (403)', async () => {
    findTermById.mockResolvedValue(closedTerm);
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ termId: TERM_ID, entries: [], version: VERSION });
    expect(res.status).toBe(403);
  });

  it('rejects a malformed body (400)', async () => {
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [{ offeringId: 'x', slotId: LAB, week: 'C' }], version: VERSION });
    expect(res.status).toBe(400);
  });

  it("an advisor cannot edit another advisor's student (403)", async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [], version: VERSION });
    expect(res.status).toBe(403);
  });

  it('administrators cannot edit drafts (403)', async () => {
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', tokenFor(staff(ADVISOR_ID, 'administrator')))
      .send({ entries: [], version: VERSION });
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// REQ-080: mark a complete and valid draft as Ready for Student Review
// ---------------------------------------------------------------------------
describe('REQ-080 mark ready for review', () => {
  const READY_URL = `${DRAFT_URL}/ready`;
  const entry = (slotId, slotType, week = null) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week,
  });
  const complete = () => [entry(LECTURE, 'lecture'), entry(LAB, 'lab')];

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete())));
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean({ ...draft(complete()), status: update.$set.status }),
    );
  });

  it('marks a complete draft ready, atomically and only if it was not changed meanwhile', async () => {
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
    const [filter, update] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'draft', updatedAt: UPDATED_AT });
    expect(update.$set).toEqual({
      status: 'ready_for_review',
      seatsHeld: true,
      updatedBy: ADVISOR_ID,
    });
    expect(Offering.updateOne).not.toHaveBeenCalled(); // its seats were taken when it was saved
    expect(res.body.data.schedule).toMatchObject({ status: 'ready_for_review', isEditable: false });
  });

  it('shows on the draft whether it can be marked ready, and why not', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([entry(LECTURE, 'lecture')])));
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.body.data.readiness.canMarkReady).toBe(false);
    expect(res.body.data.readiness.issues).toEqual([
      { code: 'MISSING_SLOT', message: 'CSEN 301 has no lab assigned' },
    ]);
  });

  it('refuses an empty draft (400)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([])));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('EMPTY');
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a course with a missing lecture, tutorial or lab (400)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([entry(LAB, 'lab')])));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'MISSING_SLOT', message: 'CSEN 301 has no lecture assigned' },
    ]);
  });

  // 2 hours = 1 weekly session; a leftover odd hour = 1 session every other week (week A or B)
  const courseWithHours = (lectureHours, tutorialHours, labHours) =>
    lean([{ _id: 'c1', code: 'CSEN 301', creditHours: 6, lectureHours, tutorialHours, labHours }]);

  it('checks how many weekly and every-other-week sessions each course needs', async () => {
    Course.find.mockReturnValue(courseWithHours(2, 0, 1));
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.body.data.readiness.canMarkReady).toBe(false);
    expect(res.body.data.readiness.issues).toEqual([
      { code: 'TOO_MANY_SLOTS', message: 'CSEN 301: 1 weekly lab assigned but 0 needed' },
      { code: 'MISSING_SLOT', message: 'CSEN 301: 1 every-other-week lab still needed' },
    ]);
  });

  it('accepts a lab held every other week when the course has one odd lab hour', async () => {
    Course.find.mockReturnValue(courseWithHours(2, 0, 1));
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([entry(LECTURE, 'lecture'), entry(LAB, 'lab', 'A')])),
    );
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.body.data.readiness).toMatchObject({ canMarkReady: true, issues: [] });
  });

  it('refuses a course that still needs another lecture (400)', async () => {
    Course.find.mockReturnValue(courseWithHours(4, 0, 0));
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([entry(LECTURE, 'lecture')])));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      { path: 'MISSING_SLOT', message: 'CSEN 301: 1 weekly lecture still needed' },
    ]);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses clashing slots (400)', async () => {
    const clashing = {
      ...csen301,
      slots: [
        slotOf(LECTURE, 'lecture', 'Saturday', '08:15', '09:45'),
        slotOf(LAB, 'lab', 'Saturday', '08:15', '09:45'),
      ],
    };
    Offering.find.mockReturnValue(lean([clashing]));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toEqual(['CLASH']);
  });

  it('does not count week A against week B as a clash', async () => {
    const alternating = {
      ...csen301,
      slots: [
        slotOf(LECTURE, 'lecture', 'Saturday', '08:15', '09:45'),
        slotOf(LAB, 'lab', 'Saturday', '08:15', '09:45'),
      ],
    };
    Offering.find.mockReturnValue(lean([alternating]));
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([entry(LECTURE, 'lecture', 'A'), entry(LAB, 'lab', 'B')])),
    );
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
  });

  it('refuses an unpublished offering (400)', async () => {
    Offering.find.mockReturnValue(lean([{ ...csen301, isPublished: false }]));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('UNPUBLISHED');
  });

  it('refuses when the draft changed since the editor loaded it (409)', async () => {
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: '2026-10-01T00:00:00.000Z' });
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses when someone saved it at the same moment (409)', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(409);
  });

  it('refuses a schedule that is not a draft (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'ready_for_review')));
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(409);
  });

  it('refuses after the advising deadline (403)', async () => {
    findTermById.mockResolvedValue(closedTerm);
    const res = await request(app)
      .post(READY_URL)
      .set('Authorization', advisor())
      .send({ termId: TERM_ID, version: VERSION });
    expect(res.status).toBe(403);
  });

  it('only the assigned advisor or a coordinator may do it (403)', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    expect(
      (
        await request(app)
          .post(READY_URL)
          .set('Authorization', advisor())
          .send({ version: VERSION })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(READY_URL)
          .set('Authorization', coordinator())
          .send({ version: VERSION })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(READY_URL)
          .set('Authorization', tokenFor(staff(ADVISOR_ID, 'advising_student')))
          .send({ version: VERSION })
      ).status,
    ).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// REQ-081: process a schedule that is ready for the student's review
// ---------------------------------------------------------------------------
describe('REQ-081 process the schedule', () => {
  const PROCESS_URL = `${DRAFT_URL}/process`;
  const entry = (slotId, slotType) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week: null,
  });
  const complete = () => [entry(LECTURE, 'lecture'), entry(LAB, 'lab')];

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'ready_for_review')));
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean({ ...draft(complete()), ...update.$set }),
    );
  });

  it('refuses to process while a slot-change request is pending (REQ-040)', async () => {
    SlotChangeRequest.exists.mockResolvedValueOnce({ _id: 'r1' });
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toContain('pendingSlotChange');
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('makes a reviewed schedule final, recording who processed it and when', async () => {
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
    const [filter, update] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'ready_for_review', updatedAt: UPDATED_AT });
    expect(update.$set).toMatchObject({
      status: 'processed',
      processedBy: COORDINATOR_ID,
      updatedBy: COORDINATOR_ID,
    });
    expect(update.$set.processedAt).toBeInstanceOf(Date);
    expect(res.body.data.schedule).toMatchObject({ status: 'processed', isEditable: false });
    expect(res.body.data.schedule.processedAt).toBeTruthy();
  });

  it('records the processing in the schedule activity history after saving (REQ-123)', async () => {
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
    expect(recordScheduleActivity).toHaveBeenCalledTimes(1);
    const [entry] = recordScheduleActivity.mock.calls[0];
    expect(entry.action).toBe('processed');
    expect(entry.schedule).toMatchObject({ _id: SCHEDULE_ID, status: 'processed' });
    expect(String(entry.performedBy._id)).toBe(COORDINATOR_ID);
    expect(AdvisingSchedule.findOneAndUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      recordScheduleActivity.mock.invocationCallOrder[0],
    );
  });

  it('does not record anything when processing is refused', async () => {
    SlotChangeRequest.exists.mockResolvedValueOnce({ _id: 'r1' });
    await request(app)
      .post(PROCESS_URL)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    AdvisingSchedule.findOneAndUpdate.mockReturnValueOnce(lean(null)); // lost the race
    await request(app)
      .post(PROCESS_URL)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(recordScheduleActivity).not.toHaveBeenCalled();
  });

  it('after the advising deadline, opens the latest schedule and still lets it be processed', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    findTermById.mockResolvedValue(closedTerm);
    const opened = await request(app).get(DRAFT_URL).set('Authorization', coordinator());
    expect(opened.status).toBe(200);
    expect(opened.body.data.isOpen).toBe(false);
    expect(opened.body.data.schedule.status).toBe('ready_for_review');
    expect(opened.body.data.readiness).toMatchObject({ canProcess: true, issues: [] });

    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
    expect(res.body.data.schedule.status).toBe('processed');
  });

  it('shows on the schedule whether it can be processed', async () => {
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.body.data.readiness).toMatchObject({
      canMarkReady: false,
      canProcess: true,
      issues: [],
    });
  });

  it('refuses a draft that was not marked ready yet (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'draft')));
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/ready for student review/);
  });

  it('refuses a schedule that is already processed (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'processed')));
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already processed/);
  });

  it('checks the schedule again before processing (400)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([entry(LECTURE, 'lecture')], 'ready_for_review')),
    );
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('MISSING_SLOT');
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  // REQ-081 + REQ-083 to 092: open extra-hours requests must be settled first
  it('refuses while an extra-hours request waits for a decision or a payment choice (400)', async () => {
    ExtraHoursRequest.find.mockReturnValueOnce({
      lean: async () => [
        { status: 'pending', totalHours: 2 },
        { status: 'approved', totalHours: 3, settlement: { status: 'awaiting_payment_choice' } },
      ],
    });
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });

    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toEqual([
      'EXTRA_HOURS_PENDING',
      'EXTRA_HOURS_PAYMENT',
    ]);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
    // only the requests of this student and term, still pending or awaiting the payment choice
    expect(ExtraHoursRequest.find.mock.calls[0][0]).toEqual({
      student: STUDENT_PROFILE_ID,
      term: TERM_ID,
      $or: [
        { status: 'pending' },
        { status: 'approved', 'settlement.status': 'awaiting_payment_choice' },
      ],
    });
  });

  it('shows the extra-hours blockers on a reviewed schedule but still lets a draft be marked ready', async () => {
    ExtraHoursRequest.find.mockReturnValue({
      lean: async () => [{ status: 'pending', totalHours: 2 }],
    });
    const reviewed = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(reviewed.body.data.readiness.canProcess).toBe(false);
    expect(reviewed.body.data.readiness.issues[0].code).toBe('EXTRA_HOURS_PENDING');

    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'draft')));
    const drafted = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(drafted.body.data.readiness).toMatchObject({ canMarkReady: true, issues: [] });
    ExtraHoursRequest.find.mockReturnValue({ lean: async () => [] });
  });

  it('refuses when the schedule changed since it was opened (409)', async () => {
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', advisor())
      .send({ version: '2026-10-01T00:00:00.000Z' });
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('only one of two people processing at the same moment succeeds (409)', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await request(app)
      .post(PROCESS_URL)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(409);
  });

  it('only the assigned advisor or a coordinator may process (403)', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    expect(
      (
        await request(app)
          .post(PROCESS_URL)
          .set('Authorization', advisor())
          .send({ version: VERSION })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(PROCESS_URL)
          .set('Authorization', tokenFor(staff(ADVISOR_ID, 'administrator')))
          .send({ version: VERSION })
      ).status,
    ).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// REQ-076/077/078: assign, change and remove slots; saving takes and gives back the seats
// ---------------------------------------------------------------------------
describe('REQ-076/077/078 assign, change and remove slots (seats)', () => {
  const LECTURE_2 = '64b0000000000000000000e3';
  const withSecondLecture = {
    ...csen301,
    slots: [...csen301.slots, slotOf(LECTURE_2, 'lecture', 'Sunday', '08:15', '09:45')],
  };
  const saved = (slotId, slotType, week = null) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week,
  });
  const save = (entries, term = undefined) =>
    request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries, version: VERSION, ...(term ? { termId: term } : {}) });
  const seatCalls = () => Offering.updateOne.mock.calls;

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(lean({ ...draft(), addedCourses: ['CSEN 301'] })); // added (REQ-071)
    Offering.find.mockReturnValue(lean([withSecondLecture]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean(draft(update.$set.entries)),
    );
  });

  it('assigning a slot takes one seat atomically, only while a seat is left (REQ-076)', async () => {
    const res = await save([pick(LECTURE)]);
    expect(res.status).toBe(200);
    expect(seatCalls()).toHaveLength(1);
    const [filter, update, options] = seatCalls()[0];
    expect(filter).toMatchObject({ _id: OFFERING_ID, isPublished: true });
    expect(JSON.stringify(filter.$expr)).toContain('$$slot.maxCapacity');
    expect(update).toEqual({ $inc: { 'slots.$[seat].assignedCount': 1 } });
    expect(options).toEqual({ arrayFilters: [{ 'seat._id': LECTURE }], session: null });
  });

  it('removing a slot gives its seat back, never below zero (REQ-078)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([saved(LECTURE, 'lecture')])));
    const res = await save([]);
    expect(res.status).toBe(200);
    expect(seatCalls()).toEqual([
      [
        { _id: OFFERING_ID, slots: { $elemMatch: { _id: LECTURE, assignedCount: { $gt: 0 } } } },
        { $inc: { 'slots.$.assignedCount': -1 } },
        { session: null },
      ],
    ]);
  });

  it('changing a slot gives the old seat back and takes the new one (REQ-077)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([saved(LECTURE, 'lecture')])));
    const res = await save([pick(LECTURE_2)]);
    expect(res.status).toBe(200);
    expect(seatCalls()).toHaveLength(2);
    expect(seatCalls()[0][1]).toEqual({ $inc: { 'slots.$.assignedCount': -1 } });
    expect(seatCalls()[1][2].arrayFilters).toEqual([{ 'seat._id': LECTURE_2 }]);
  });

  it('a draft saved before REQ-076 takes a seat for every slot and gives none back', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean({ ...draft([saved(LECTURE, 'lecture'), saved(LAB, 'lab')]), seatsHeld: undefined }),
    );
    const res = await save([pick(LECTURE)]);
    expect(res.status).toBe(200);
    expect(seatCalls()).toHaveLength(1); // LECTURE taken now; LAB held nothing, so nothing is given back
    expect(seatCalls()[0][1]).toEqual({ $inc: { 'slots.$[seat].assignedCount': 1 } });
    expect(AdvisingSchedule.findOneAndUpdate.mock.calls[0][1].$set.seatsHeld).toBe(true);
  });

  it('marking ready a draft saved before REQ-076 takes its seats first, and refuses a full slot (409)', async () => {
    const legacy = { ...draft([saved(LECTURE, 'lecture'), saved(LAB, 'lab')]), seatsHeld: undefined };
    AdvisingSchedule.findOne.mockReturnValue(lean(legacy));
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean({ ...legacy, status: 'ready_for_review', seatsHeld: true }));
    const ready = () =>
      request(app).post(`${DRAFT_URL}/ready`).set('Authorization', advisor()).send({ version: VERSION });
    const res = await ready();
    expect(res.status).toBe(200);
    expect(seatCalls()).toHaveLength(2);
    expect(AdvisingSchedule.findOneAndUpdate.mock.calls[0][1].$set).toMatchObject({ seatsHeld: true });

    vi.clearAllMocks();
    AdvisingSchedule.findOne.mockReturnValue(lean(legacy));
    Offering.find.mockReturnValue(lean([withSecondLecture]));
    Offering.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const full = await ready();
    expect(full.status).toBe(409);
    expect(full.body.message).toMatch(/has no seats left/);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('a slot that stays (even with another week) keeps its seat', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([saved(LAB, 'lab')])));
    const res = await save([pick(LAB, 'B')]);
    expect(res.status).toBe(200);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('refuses a full slot and saves nothing (409)', async () => {
    Offering.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await save([pick(LECTURE)]);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'CSEN 301 lecture 1 (Saturday 08:15) has no seats left. Pick another slot and save again',
    );
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
  });

  it('refuses overlapping slots and takes no seat (400)', async () => {
    const clashing = {
      ...csen301,
      slots: [
        slotOf(LECTURE, 'lecture', 'Saturday', '08:15', '09:45'),
        slotOf(LAB, 'lab', 'Saturday', '09:00', '10:30'),
      ],
    };
    Offering.find.mockReturnValue(lean([clashing]));
    const res = await save([pick(LECTURE), pick(LAB)]);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(
      /^Overlapping slots on Saturday: CSEN 301 lecture 08:15-09:45/,
    );
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows week A and week B slots at the same time', async () => {
    const sameTime = {
      ...csen301,
      slots: [
        slotOf(LECTURE, 'lecture', 'Saturday', '08:15', '09:45'),
        slotOf(LAB, 'lab', 'Saturday', '08:15', '09:45'),
      ],
    };
    Offering.find.mockReturnValue(lean([sameTime]));
    const res = await save([pick(LECTURE, 'A'), pick(LAB, 'B')]);
    expect(res.status).toBe(200);
  });

  it('shows the remaining seats read again after the save', async () => {
    const res = await save([pick(LECTURE)]);
    expect(Offering.find).toHaveBeenCalledTimes(2);
    expect(res.body.data.offerings[0].slots[0]).toHaveProperty('remainingCapacity');
  });
});

// ---------------------------------------------------------------------------
// REQ-071/075: slots are assigned only for a chosen course of the draft
// ---------------------------------------------------------------------------
describe('REQ-071/075 only the chosen courses of the draft get slots', () => {
  const save = (entries) =>
    request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries, version: VERSION });
  const savedLecture = {
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType: 'lecture',
    slotId: LECTURE,
    week: null,
  };

  beforeEach(() => {
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean({ ...draft(update.$set.entries), addedCourses: ['CSEN 301'] }),
    );
  });

  it('refuses the slots of a course that was neither chosen as mandatory nor added (400), taking no seat', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft()));
    const res = await save([pick(LECTURE)]);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(
      'CSEN 301 is not a course of this draft. Choose it as a mandatory course or add it under Other courses first, then pick its slots',
    );
    expect(Offering.updateOne).not.toHaveBeenCalled();
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('accepts a course added under Other courses (REQ-071)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean({ ...draft(), addedCourses: ['csen 301'] }));
    expect((await save([pick(LECTURE)])).status).toBe(200);
  });

  it('accepts a mandatory course chosen for the draft (REQ-063)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean({ ...draft(), mandatoryCourses: ['CSEN 301'] }));
    expect((await save([pick(LECTURE)])).status).toBe(200);
  });

  it('keeps accepting a course the saved draft already holds (saved before REQ-071)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([savedLecture])));
    expect((await save([pick(LECTURE), pick(LAB)])).status).toBe(200);
  });

  it('tells the editor which courses are chosen', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean({ ...draft([savedLecture]), mandatoryCourses: ['MATH 301'], addedCourses: ['CSEN 401'] }),
    );
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.schedule.chosenCourses).toEqual(['MATH 301', 'CSEN 401', 'CSEN 301']);
  });
});

// ---------------------------------------------------------------------------
// REQ-075: select a course and view its slots with remaining capacities
// ---------------------------------------------------------------------------
describe('REQ-075 view a course slots with remaining capacities', () => {
  const SLOTS_URL = `${DRAFT_URL}/offerings/${OFFERING_ID}`;
  const fullLab = { ...slotOf(LAB, 'lab', 'Monday', '10:00', '11:30'), assignedCount: 30 };

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(
        draft([
          {
            offering: OFFERING_ID,
            courseCode: 'CSEN 301',
            slotType: 'lecture',
            slotId: LECTURE,
            week: null,
          },
        ]),
      ),
    );
    Offering.findOne.mockReturnValue(lean({ ...csen301, slots: [fullLab, csen301.slots[0]] }));
    Course.find.mockReturnValue(
      lean([
        {
          _id: 'c1',
          code: 'CSEN 301',
          name: 'Data Structures',
          creditHours: 6,
          lectureHours: 2,
          tutorialHours: 0,
          labHours: 2,
        },
      ]),
    );
  });

  it('lists every slot (lectures first) with its seats left and whether the draft holds it', async () => {
    const res = await request(app).get(SLOTS_URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(Offering.findOne).toHaveBeenCalledWith({ _id: OFFERING_ID, term: TERM_ID });
    expect(res.body.data.offering).toMatchObject({ code: 'CSEN 301', creditHours: 6 });
    expect(res.body.data.needs.lecture).toEqual({ weekly: 1, alternating: 0 });
    expect(res.body.data.slots).toEqual([
      expect.objectContaining({
        id: LECTURE,
        type: 'lecture',
        remainingCapacity: 26,
        isFull: false,
        isAssigned: true,
      }),
      expect.objectContaining({ id: LAB, type: 'lab', remainingCapacity: 0, isFull: true }),
    ]);
  });

  it('refuses a course that is not offered in the draft term (404)', async () => {
    Offering.findOne.mockReturnValue(lean(null));
    const res = await request(app).get(SLOTS_URL).set('Authorization', advisor());
    expect(res.status).toBe(404);
  });

  it('refuses an unpublished course the draft does not use (404)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft()));
    Offering.findOne.mockReturnValue(lean({ ...csen301, isPublished: false }));
    const res = await request(app).get(SLOTS_URL).set('Authorization', advisor());
    expect(res.status).toBe(404);
  });

  it('rejects a malformed offering id (400)', async () => {
    const res = await request(app)
      .get(`${DRAFT_URL}/offerings/abc`)
      .set('Authorization', advisor());
    expect(res.status).toBe(400);
  });

  it("an advisor cannot view another advisor's student (403)", async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    const res = await request(app).get(SLOTS_URL).set('Authorization', advisor());
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// REQ-079: view all validation issues in a draft before processing it
// ---------------------------------------------------------------------------
describe('REQ-079 validation issues', () => {
  const VALIDATION_URL = `${DRAFT_URL}/validation`;
  const MATH_OFFERING = '64b0000000000000000000d3';
  const entry = (slotId, slotType) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week: null,
  });
  const record = (courseCode, status) => ({
    courseCode,
    courseName: courseCode,
    creditHours: 6,
    academicYear: '2025/2026',
    season: 'Spring',
    sitting: 'regular',
    status,
  });
  const math301 = { _id: MATH_OFFERING, course: 'c2', term: TERM_ID, isPublished: true, slots: [] };

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([entry(LECTURE, 'lecture'), entry(LAB, 'lab')])),
    );
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
  });

  it('a complete draft with no problems has no issues', async () => {
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ canMarkReady: true, issues: [] });
    expect(res.body.data.checkedAt).toBeTruthy();
  });

  it('lists the prerequisites not passed and a slot over capacity', async () => {
    const overFull = {
      ...csen301,
      slots: [{ ...csen301.slots[0], assignedCount: 31 }, csen301.slots[1]],
    };
    Offering.find.mockReturnValue(lean([overFull]));
    Course.find.mockReturnValue(
      lean([
        {
          _id: 'c1',
          code: 'CSEN 301',
          name: 'Data Structures',
          creditHours: 6,
          prerequisites: ['CSEN 202'],
        },
      ]),
    );
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.canMarkReady).toBe(false);
    expect(res.body.data.issues.map((i) => i.code)).toEqual(['PREREQUISITE', 'CAPACITY']);
    expect(res.body.data.issues[0].message).toBe(
      'CSEN 301 needs CSEN 202, which the student has not passed',
    );
  });

  it('counts a prerequisite the student is taking now as done', async () => {
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', creditHours: 6, prerequisites: ['CSEN 202'] }]),
    );
    AcademicRecord.find.mockReturnValue(records([record('CSEN 202', 'current')]));
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.issues).toEqual([]);
  });

  it('notes a mandatory course with no offering this term without blocking the schedule (REQ-061/079)', async () => {
    AcademicRecord.find.mockReturnValue(records([record('MATH 501', 'failed')]));
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data).toMatchObject({ canMarkReady: true, issues: [] });
    expect(res.body.data.notes).toEqual([
      {
        code: 'MANDATORY_NOT_OFFERED',
        message: 'MATH 501 is mandatory but has no published offering in this term, so it cannot be taken now',
      },
    ]);
  });

  it('flags a mandatory course that is offered this term but left out, next to the other courses (REQ-063/079)', async () => {
    // MATH 301 was failed and has a published offering this term; the draft holds only CSEN 301
    Offering.find.mockReturnValue(lean([csen301, math301]));
    Course.find.mockReturnValue(
      lean([
        { _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 },
        { _id: 'c2', code: 'MATH 301', name: 'Numerics', creditHours: 4 },
      ]),
    );
    AcademicRecord.find.mockReturnValue(records([record('MATH 301', 'failed')]));
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.canMarkReady).toBe(false);
    expect(res.body.data.issues).toEqual([
      {
        code: 'MANDATORY_LEFT_OUT',
        message: 'MATH 301 is mandatory: include it in the schedule or request its removal',
      },
    ]);
    expect(res.body.data.notes).toEqual([]);
    const ready = await request(app)
      .post(`${DRAFT_URL}/ready`)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(ready.status).toBe(400);
  });

  it('lists the mandatory courses still to add even while the draft is empty', async () => {
    Offering.find.mockReturnValue(lean([csen301]));
    AcademicRecord.find.mockReturnValue(records([record('CSEN 301', 'failed')]));
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([])));
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.issues.map((i) => i.code)).toEqual(['EMPTY', 'MANDATORY_LEFT_OUT']);
  });

  it('lists a course the student already passed (REQ-070 rule, checked again)', async () => {
    AcademicRecord.find.mockReturnValue(records([record('CSEN 301', 'passed')]));
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.canMarkReady).toBe(false);
    expect(res.body.data.issues).toEqual([
      { code: 'ALREADY_PASSED', message: 'CSEN 301 was already passed by the student: remove it' },
    ]);
  });

  it("does not list a course of the term being advised that the records mark as current", async () => {
    AcademicRecord.find.mockReturnValue(records([record('CSEN 301', 'current')]));
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.issues).toEqual([]);
  });

  it("lists a course that is not offered in the term's season", async () => {
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', creditHours: 6, offeringSeasons: ['Spring'] }]),
    );
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.issues).toEqual([
      {
        code: 'NOT_IN_SEASON',
        message: 'CSEN 301 is not offered in Winter (only Spring): remove it',
      },
    ]);
  });

  it("lists a course that is not of the student's major (REQ-070 rule, checked again)", async () => {
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', creditHours: 6, majors: ['DMET'] }]),
    );
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.issues).toEqual([
      {
        code: 'NOT_FOR_MAJOR',
        message: "CSEN 301 is not a course of the student's major (CS): remove it",
      },
    ]);
  });

  describe('credit hours above the allowance (REQ-063/073)', () => {
    // 40 hours: above any allowance, and no approved extra hours
    const heavy = () =>
      Course.find.mockReturnValue(lean([{ _id: 'c1', code: 'CSEN 301', creditHours: 40 }]));

    it('are listed while the schedule is still a draft', async () => {
      heavy();
      const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
      expect(res.body.data.canMarkReady).toBe(false);
      expect(res.body.data.issues).toEqual([
        expect.objectContaining({ code: 'CREDIT_HOURS_OVER', message: expect.stringMatching(/^The schedule has 40 hours/) }),
      ]);
    });

    it('block marking the draft ready for review (400)', async () => {
      heavy();
      const res = await request(app)
        .post(`${DRAFT_URL}/ready`)
        .set('Authorization', advisor())
        .send({ version: VERSION });
      expect(res.status).toBe(400);
      expect(res.body.details.map((d) => d.path)).toEqual(['CREDIT_HOURS_OVER']);
      expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  it('lists a pending slot-change request of a ready schedule, so it cannot be processed yet (REQ-040/081)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([entry(LECTURE, 'lecture'), entry(LAB, 'lab')], 'ready_for_review')),
    );
    SlotChangeRequest.exists.mockResolvedValueOnce({ _id: 'r1' });
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data.canProcess).toBe(false);
    expect(res.body.data.issues.map((i) => i.code)).toEqual(['pendingSlotChange']);
  });

  it('a pending slot-change request does not stop marking a draft ready (it only stops processing)', async () => {
    SlotChangeRequest.exists.mockResolvedValueOnce({ _id: 'r1' });
    const res = await request(app).get(VALIDATION_URL).set('Authorization', advisor());
    expect(res.body.data).toMatchObject({ canMarkReady: true, issues: [] });
  });

  it('marking ready is refused while an issue remains (400)', async () => {
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', creditHours: 6, prerequisites: ['CSEN 202'] }]),
    );
    const res = await request(app)
      .post(`${DRAFT_URL}/ready`)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([
      {
        path: 'PREREQUISITE',
        message: 'CSEN 301 needs CSEN 202, which the student has not passed',
      },
    ]);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('only advisors and coordinators may see the issues (403)', async () => {
    const res = await request(app)
      .get(VALIDATION_URL)
      .set('Authorization', tokenFor(staff(ADVISOR_ID, 'administrator')));
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// REQ-082: reopen a processed schedule and give a reason
// ---------------------------------------------------------------------------
describe('REQ-082 reopen a processed schedule', () => {
  const REOPEN_URL = `${DRAFT_URL}/reopen`;
  const REASON = 'The student passed the makeup exam';
  const entry = (slotId, slotType) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week: null,
  });
  const complete = () => [entry(LECTURE, 'lecture'), entry(LAB, 'lab')];
  const processed = () => ({ ...draft(complete(), 'processed'), processedAt: new Date() });
  // after the deadline only the Coordinator can reopen (team decision), so the default caller is the Coordinator
  const reopen = (body, token = coordinator()) =>
    request(app).post(REOPEN_URL).set('Authorization', token).send(body);

  beforeEach(() => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    findTermById.mockResolvedValue(closedTerm);
    AdvisingSchedule.findOne.mockReturnValue(lean(processed()));
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean({ ...draft(complete()), ...update.$set, version: 2 }),
    );
  });

  it('the Coordinator returns the schedule to Draft with the reason, even after the advising deadline', async () => {
    const res = await reopen({ version: VERSION, reason: `  ${REASON}  ` });
    expect(res.status).toBe(200);
    const [filter, update] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'processed', updatedAt: UPDATED_AT });
    expect(update.$set).toMatchObject({
      status: 'draft',
      reopenedBy: COORDINATOR_ID,
      reopenReason: REASON,
      updatedBy: COORDINATOR_ID,
    });
    expect(update.$set.reopenedAt).toBeInstanceOf(Date);
    expect(update.$set.version).toBe(2); // a schedule without a version counts as version 1
    expect(update.$unset).toEqual({ processedAt: '', processedBy: '' });
    expect(update.$push.reopenings).toMatchObject({ reason: REASON, by: COORDINATOR_ID });
    expect(res.body.data.schedule).toMatchObject({
      status: 'draft',
      isEditable: true,
      revision: 2,
      reopened: { reason: REASON },
    });
  });

  it('updates the workflow status, logs the reopening and tells the student, with the reason', async () => {
    await reopen({ version: VERSION, reason: REASON });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_PROFILE_ID);
    expect(recordScheduleActivity).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reopened', reason: REASON }),
    );
    expect(notifyEvent).toHaveBeenCalledWith('schedule.reopened', {
      users: [ahmed.user._id],
      actor: COORDINATOR_ID,
      requestId: SCHEDULE_ID,
      note: REASON,
    });
  });

  it.each([
    [{ version: VERSION }, 'Give a reason for reopening the schedule'],
    [{ version: VERSION, reason: '   ' }, 'Give a reason for reopening the schedule'],
    [{ version: VERSION, reason: 'no' }, 'The reason must be at least 5 characters'],
  ])('requires a reason: %o (400)', async (body, message) => {
    const res = await reopen(body);
    expect(res.status).toBe(400);
    expect(res.body.details[0].message).toBe(message);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each(['draft', 'ready_for_review'])('refuses a %s schedule (409)', async (status) => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), status)));
    const res = await reopen({ version: VERSION, reason: REASON });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Only a processed schedule can be reopened');
  });

  it('refuses when the schedule changed since it was opened (409)', async () => {
    const res = await reopen({ version: '2026-10-01T00:00:00.000Z', reason: REASON });
    expect(res.status).toBe(409);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('only one of two people reopening at the same moment succeeds (409)', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await reopen({ version: VERSION, reason: REASON });
    expect(res.status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
  });

  it('after the deadline an advisor cannot reopen (403) and is told so', async () => {
    const res = await reopen({ version: VERSION, reason: REASON }, advisor());
    expect(res.status).toBe(403);
    expect(res.body.message).toBe(
      'After the advising deadline, only the Coordinator can reopen a schedule',
    );
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('before the deadline the assigned advisor can reopen', async () => {
    findOpenAdvisingTerm.mockResolvedValue(openTerm);
    findTermById.mockResolvedValue(openTerm);
    const res = await reopen({ version: VERSION, reason: REASON }, advisor());
    expect(res.status).toBe(200);
    expect(AdvisingSchedule.findOneAndUpdate.mock.calls[0][1].$set.reopenedBy).toBe(ADVISOR_ID);
  });

  it('tells the editor who can reopen: canReopen is false for an advisor after the deadline', async () => {
    const asAdvisor = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(asAdvisor.body.data.schedule.canReopen).toBe(false);
    const asCoordinator = await request(app).get(DRAFT_URL).set('Authorization', coordinator());
    expect(asCoordinator.body.data.schedule.canReopen).toBe(true);
  });

  describe('a reopened schedule after the deadline', () => {
    const reopened = () => ({ ...draft(complete()), reopenedAt: new Date(), reopenReason: REASON });
    beforeEach(() => {
      AdvisingSchedule.findOne.mockReturnValue(lean(reopened()));
      AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
        lean({ ...reopened(), ...update.$set }),
      );
    });

    it('the Coordinator can edit it and mark it ready again', async () => {
      const saved = await request(app)
        .put(DRAFT_URL)
        .set('Authorization', coordinator())
        .send({ entries: [pick(LECTURE), pick(LAB)], version: VERSION });
      expect(saved.status).toBe(200);
      expect(saved.body.data.schedule.isEditable).toBe(true);
      const ready = await request(app)
        .post(`${DRAFT_URL}/ready`)
        .set('Authorization', coordinator())
        .send({ version: VERSION });
      expect(ready.status).toBe(200);
      expect(ready.body.data.schedule.status).toBe('ready_for_review');
    });

    it('an advisor can only view it: saving and marking ready are refused (403)', async () => {
      const view = await request(app).get(DRAFT_URL).set('Authorization', advisor());
      expect(view.body.data.schedule.isEditable).toBe(false);
      const saved = await request(app)
        .put(DRAFT_URL)
        .set('Authorization', advisor())
        .send({ entries: [pick(LECTURE), pick(LAB)], version: VERSION });
      expect(saved.status).toBe(403);
      expect(saved.body.message).toBe(
        'After the advising deadline, only the Coordinator can edit a reopened schedule',
      );
      const ready = await request(app)
        .post(`${DRAFT_URL}/ready`)
        .set('Authorization', advisor())
        .send({ version: VERSION });
      expect(ready.status).toBe(403);
      expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  it('only the assigned advisor or a coordinator may reopen (403)', async () => {
    Student.findOne.mockReturnValue(populated({ ...ahmed, advisor: { _id: OTHER_ADVISOR_ID } }));
    expect((await reopen({ version: VERSION, reason: REASON }, advisor())).status).toBe(403);
    const admin = await request(app)
      .post(REOPEN_URL)
      .set('Authorization', tokenFor(staff(ADVISOR_ID, 'administrator')))
      .send({ version: VERSION, reason: REASON });
    expect(admin.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Workflow status (decision 17): every action recomputes it; ready, process and reopen notify the student
// ---------------------------------------------------------------------------
describe('REQ-062/074/080/081/082 workflow status and notifications', () => {
  const entry = (slotId, slotType) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week: null,
  });
  const complete = () => [entry(LECTURE, 'lecture'), entry(LAB, 'lab')];

  beforeEach(() => {
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
  });

  it('creating and saving a draft recompute the student status', async () => {
    AdvisingSchedule.create.mockResolvedValue({ _id: 'new', status: 'draft', entries: [] });
    expect((await request(app).post(URL).set('Authorization', advisor()).send({})).status).toBe(
      201,
    );
    AdvisingSchedule.findOne.mockReturnValue(lean(draft()));
    AdvisingSchedule.findOneAndUpdate.mockImplementation((_f, update) =>
      lean(draft(update.$set.entries)),
    );
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [], version: VERSION });
    expect(res.status).toBe(200);
    expect(recomputeWorkflowState).toHaveBeenCalledTimes(2);
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_PROFILE_ID);
    expect(Student.updateOne).not.toHaveBeenCalled(); // never written by hand
  });

  it('marking ready recomputes the status and tells the student', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete())));
    AdvisingSchedule.findOneAndUpdate.mockImplementation((_f, update) =>
      lean({ ...draft(complete()), status: update.$set.status }),
    );
    await request(app)
      .post(`${DRAFT_URL}/ready`)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_PROFILE_ID);
    expect(notifyEvent).toHaveBeenCalledWith('advising.readyForReview', {
      users: [ahmed.user._id],
      actor: ADVISOR_ID,
      requestId: SCHEDULE_ID,
    });
  });

  it('processing recomputes the status and tells the student', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'ready_for_review')));
    AdvisingSchedule.findOneAndUpdate.mockImplementation((_f, update) =>
      lean({ ...draft(complete()), ...update.$set }),
    );
    await request(app)
      .post(`${DRAFT_URL}/process`)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(recomputeWorkflowState).toHaveBeenCalledWith(STUDENT_PROFILE_ID);
    expect(notifyEvent).toHaveBeenCalledWith('schedule.processed', {
      users: [ahmed.user._id],
      actor: COORDINATOR_ID,
      requestId: SCHEDULE_ID,
    });
  });

  it('does nothing to the student when the action is refused', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([])));
    const res = await request(app)
      .post(`${DRAFT_URL}/ready`)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(recomputeWorkflowState).not.toHaveBeenCalled();
    expect(notifyEvent).not.toHaveBeenCalled();
  });
});

// REQ-060: in the student's bachelor term the draft holds only the bachelor project's approved courses
// (docs/schema.md, "Bachelor term"). CSEN 301 is the offering these tests pick.
describe('REQ-060 the bachelor term in the draft (REQ-074 save, REQ-080 readiness)', () => {
  const bachelorTerm = ({ courseCodes = ['CSEN 301'], approved = true } = {}) => ({
    projectId: 'p1',
    projectHours: 20,
    courseCodes,
    requestStatus: approved ? 'approved' : 'pending',
    approved,
    allowedCodes: approved ? courseCodes : [],
  });
  const save = (entries) =>
    request(app).put(DRAFT_URL).set('Authorization', advisor()).send({ entries, version: VERSION });

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft()));
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
    AdvisingSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
      lean(draft(update.$set.entries)),
    );
  });
  afterEach(() => bachelorTermOf.mockResolvedValue(null));

  it('refuses a course that is not one of the project courses, and saves nothing', async () => {
    bachelorTermOf.mockResolvedValue(bachelorTerm({ courseCodes: ['CSEN 701'] }));
    const res = await save([pick(LAB, 'A')]);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(
      /CSEN 301 cannot be added: this is the student's bachelor term/,
    );
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a project course until the Coordinator approves its extra-hours request', async () => {
    bachelorTermOf.mockResolvedValue(bachelorTerm({ approved: false }));
    const res = await save([pick(LAB, 'A')]);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/once the Coordinator approves/);
  });

  it('adds an approved project course', async () => {
    bachelorTermOf.mockResolvedValue(bachelorTerm());
    const res = await save([pick(LAB, 'A')]);
    expect(res.status).toBe(200);
    expect(AdvisingSchedule.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('lists a course outside the project as a BACHELOR_TERM issue, so the draft cannot be marked ready', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      lean(draft([{ offering: OFFERING_ID, slotId: LECTURE, courseCode: 'CSEN 301' }])),
    );
    bachelorTermOf.mockResolvedValue(bachelorTerm({ courseCodes: ['CSEN 701'] }));
    const res = await request(app).get(DRAFT_URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.readiness.canMarkReady).toBe(false);
    expect(res.body.data.readiness.issues).toContainEqual({
      code: 'BACHELOR_TERM',
      message: expect.stringMatching(
        /^CSEN 301 is not one of the bachelor project's courses \(CSEN 701\)/,
      ),
    });
  });
});
