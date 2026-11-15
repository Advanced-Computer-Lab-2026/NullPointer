import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Preference from '../src/models/Preference.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Offering from '../src/models/Offering.js';
import Course from '../src/models/Course.js';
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
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/SlotChangeRequest.js', () => ({ default: { exists: vi.fn(async () => null) } })); // REQ-040: nothing pending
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
vi.mock('../src/services/scheduleActivity.service.js', () => ({ recordScheduleActivity: vi.fn(async () => ({})) }));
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
    expect(res.body.data.schedule).toMatchObject({ status: 'draft', entryCount: 0 });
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
  updatedAt: UPDATED_AT,
});
const pick = (slotId, week = null) => ({ offeringId: OFFERING_ID, slotId, week });

describe('REQ-074 continue editing a draft', () => {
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
    expect(update.$set).toEqual({ status: 'ready_for_review', updatedBy: ADVISOR_ID });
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
    await request(app).post(PROCESS_URL).set('Authorization', coordinator()).send({ version: VERSION });
    AdvisingSchedule.findOneAndUpdate.mockReturnValueOnce(lean(null)); // lost the race
    await request(app).post(PROCESS_URL).set('Authorization', coordinator()).send({ version: VERSION });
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
    expect(res.body.data.readiness).toEqual({ canMarkReady: false, canProcess: true, issues: [] });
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
    expect(res.body.details.map((d) => d.path)).toEqual(['EXTRA_HOURS_PENDING', 'EXTRA_HOURS_PAYMENT']);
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
    ExtraHoursRequest.find.mockReturnValue({ lean: async () => [{ status: 'pending', totalHours: 2 }] });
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
// REQ-006: the actions record the student's workflow status and blocking step (read by REQ-050/052/004)
// ---------------------------------------------------------------------------
describe('REQ-062/074/080/081 record the workflow status on the student', () => {
  const entry = (slotId, slotType, week = null) => ({
    offering: OFFERING_ID,
    courseCode: 'CSEN 301',
    slotType,
    slotId,
    week,
  });
  const complete = () => [entry(LECTURE, 'lecture'), entry(LAB, 'lab')];
  const lastStudentUpdate = () => Student.updateOne.mock.calls.at(-1);

  beforeEach(() => {
    Offering.find.mockReturnValue(lean([csen301]));
    Course.find.mockReturnValue(
      lean([{ _id: 'c1', code: 'CSEN 301', name: 'Data Structures', creditHours: 6 }]),
    );
  });

  it('creating a draft sets the student to Draft, waiting on the advisor', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(null));
    AdvisingSchedule.create.mockResolvedValue({ _id: 'new', status: 'draft', entries: [] });
    const res = await request(app).post(URL).set('Authorization', advisor()).send({});
    expect(res.status).toBe(201);
    expect(lastStudentUpdate()).toEqual([
      { _id: STUDENT_PROFILE_ID },
      {
        $set: {
          workflowStatus: 'Draft',
          blockingStep: 'Advisor to complete the draft',
        },
      },
    ]);
  });

  it('saving a draft keeps it Draft and moves the last update', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft()));
    AdvisingSchedule.findOneAndUpdate.mockImplementation((_f, update) =>
      lean(draft(update.$set.entries)),
    );
    const res = await request(app)
      .put(DRAFT_URL)
      .set('Authorization', advisor())
      .send({ entries: [], version: VERSION });
    expect(res.status).toBe(200);
    expect(lastStudentUpdate()[1].$set.workflowStatus).toBe('Draft');
  });

  it('marking ready sets Ready for Student Review', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete())));
    AdvisingSchedule.findOneAndUpdate.mockImplementation((_f, update) =>
      lean({ ...draft(complete()), status: update.$set.status }),
    );
    const res = await request(app)
      .post(`${DRAFT_URL}/ready`)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
    expect(lastStudentUpdate()[1]).toEqual({
      $set: {
        workflowStatus: 'Ready for Student Review',
        blockingStep: 'Student review or slot-change request',
      },
    });
  });

  it('processing sets Processed and clears the blocking step', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft(complete(), 'ready_for_review')));
    AdvisingSchedule.findOneAndUpdate.mockImplementation((_f, update) =>
      lean({ ...draft(complete()), ...update.$set }),
    );
    const res = await request(app)
      .post(`${DRAFT_URL}/process`)
      .set('Authorization', coordinator())
      .send({ version: VERSION });
    expect(res.status).toBe(200);
    expect(lastStudentUpdate()[1]).toEqual({
      $set: { workflowStatus: 'Processed' },
      $unset: { blockingStep: '' },
    });
  });

  it('only uses the blocking steps the team defined (BLOCKING_STEPS)', async () => {
    const { BLOCKING_STEPS } = await import('../src/config/constants.js');
    expect(BLOCKING_STEPS).toContain('Advisor to complete the draft');
    expect(BLOCKING_STEPS).toContain('Student review or slot-change request');
  });

  it('does not touch the student when the action is refused', async () => {
    AdvisingSchedule.findOne.mockReturnValue(lean(draft([])));
    const res = await request(app)
      .post(`${DRAFT_URL}/ready`)
      .set('Authorization', advisor())
      .send({ version: VERSION });
    expect(res.status).toBe(400);
    expect(Student.updateOne).not.toHaveBeenCalled();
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
    expect(res.body.message).toMatch(/CSEN 301 cannot be added: this is the student's bachelor term/);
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
      message: expect.stringMatching(/^CSEN 301 is not one of the bachelor project's courses \(CSEN 701\)/),
    });
  });
});
