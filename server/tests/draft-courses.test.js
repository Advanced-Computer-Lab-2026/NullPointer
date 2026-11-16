import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Course from '../src/models/Course.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import Offering from '../src/models/Offering.js';
import { findTermById, findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { bachelorTermOf } from '../src/services/bachelorTerm.js';
import { getDraft, validateDraft } from '../src/services/advisingSchedule.service.js';
import { addedCourseIssues } from '../src/services/draftCourseIssues.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-071 (add an eligible non-mandatory course to the draft) and REQ-072 (remove a non-mandatory course from it).
// The models and the term lookup are mocked, so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/MandatoryRemovalRequest.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn(), updateOne: vi.fn() } }));
// REQ-072 gives the seats back inside runInTransaction(): run the function without a database session
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));
vi.mock('../src/services/bachelorTerm.js', async (importOriginal) => ({
  ...(await importOriginal()),
  bachelorTermOf: vi.fn(),
}));
vi.mock('../src/services/advisingSchedule.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getDraft: vi.fn(),
}));

const ADVISOR_ID = '64b000000000000000000011';
const OTHER_ADVISOR_ID = '64b000000000000000000012';
const COORDINATOR_ID = '64b000000000000000000013';
const STUDENT_PROFILE_ID = '64b0000000000000000000b1';
const TERM_ID = '64b0000000000000000000a1';
const SCHEDULE_ID = '64b0000000000000000000c1';
const URL = '/api/advising-courses/students/64-10001/courses';

const chain = (value) => {
  const query = {};
  for (const name of ['populate', 'sort', 'select', 'skip', 'limit']) query[name] = vi.fn(() => query);
  query.lean = vi.fn().mockResolvedValue(value);
  return query;
};
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const advisor = () => tokenFor({ _id: ADVISOR_ID, role: 'advisor', isActive: true });
const coordinator = () => tokenFor({ _id: COORDINATOR_ID, role: 'coordinator', isActive: true });
const advisingStudent = () => tokenFor({ _id: STUDENT_PROFILE_ID, role: 'advising_student', isActive: true });

const day = 24 * 3600 * 1000;
const openTerm = { _id: TERM_ID, academicYear: '2026/2027', season: 'Winter', advisingDeadline: new Date(Date.now() + 7 * day) };
const closedTerm = { ...openTerm, advisingDeadline: new Date(Date.now() - day) };

const ahmed = (overrides = {}) => ({
  _id: STUDENT_PROFILE_ID,
  studentId: '64-10001',
  major: 'CS',
  currentSemester: 5, // 30 allowed hours (REQ-059)
  gpa: 2.1,
  completedHours: 100,
  advisingReasons: [],
  user: { fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', role: 'advising_student' },
  advisor: { _id: ADVISOR_ID, fullName: 'Hana Adel', email: 'advisor1@guc.edu.eg' },
  ...overrides,
});

const course = (code, hours = 6, name = `${code} name`) => ({
  _id: `c-${code}`,
  code,
  name,
  creditHours: hours,
  type: 'core',
  majors: ['CSEN'], // the catalogue code of the student's major CS (MAJOR_TO_CATALOGUE)
  offeringSeasons: ['Winter'],
  prerequisites: [],
  recommendedSemesters: [],
});
const offering = (c) => ({ _id: `o-${c.code}`, term: TERM_ID, isPublished: true, course: c, instructors: [], slots: [] });
const COURSES = [
  course('CSEN 301'), // the student failed it: mandatory
  course('CSEN 401'),
  course('CSEN 402'),
  course('CSEN 403'),
  course('CSEN 404'),
  course('MATH 301', 4),
];
const rec = (courseCode, status, creditHours = 6) => ({
  courseCode,
  courseName: `${courseCode} name`,
  creditHours,
  academicYear: '2025/2026',
  season: 'Winter',
  sitting: 'regular',
  status,
});
const records = [rec('CSEN 301', 'failed'), rec('CSEN 201', 'passed')];

const slot = (code) => ({ offering: `o-${code}`, courseCode: code, slotType: 'lecture', slotId: `s-${code}`, week: null });
const draft = (overrides = {}) => ({
  _id: SCHEDULE_ID,
  student: STUDENT_PROFILE_ID,
  term: TERM_ID,
  status: 'draft',
  entries: [],
  mandatoryCourses: ['CSEN 301'], // the mandatory course is chosen
  addedCourses: [],
  seatsHeld: true, // saved by REQ-076 code: every entry holds its seat
  updatedAt: new Date('2026-11-09T10:00:00Z'),
  ...overrides,
});
const codesOf = (res) => res.body.data.courses.map((c) => c.courseCode);

let updated;
beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(chain(ahmed()));
  AcademicRecord.find.mockReturnValue(chain(records));
  Offering.find.mockReturnValue(chain(COURSES.map(offering)));
  Offering.updateOne.mockResolvedValue({ modifiedCount: 1 });
  Course.find.mockReturnValue(chain([]));
  MandatoryRemovalRequest.find.mockReturnValue(chain([]));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
  AdvisingSchedule.findOne.mockReturnValue(chain(draft()));
  updated = chain(draft({ addedCourses: ['CSEN 402'] }));
  AdvisingSchedule.findOneAndUpdate.mockReturnValue(updated);
  findOpenAdvisingTerm.mockResolvedValue(openTerm);
  findTermById.mockResolvedValue(openTerm);
  bachelorTermOf.mockResolvedValue(null);
  getDraft.mockResolvedValue({ schedule: { id: SCHEDULE_ID, entries: [], version: '2026-11-10T10:00:00.000Z' } });
});

describe('the courses of the draft and what can be added (GET)', () => {
  it('lists the added courses and the courses whose slots were picked, but not the mandatory one', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      chain(draft({ addedCourses: ['CSEN 401'], entries: [slot('CSEN 301'), slot('MATH 301')] })),
    );
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.status).toBe(200);
    expect(res.body.data.courses).toEqual([
      { courseCode: 'CSEN 401', courseName: 'CSEN 401 name', creditHours: 6, slotsPicked: 0, offered: true, added: true },
      { courseCode: 'MATH 301', courseName: 'MATH 301 name', creditHours: 4, slotsPicked: 1, offered: true, added: false },
    ]);
    expect(res.body.data.isEditable).toBe(true);
    expect(res.body.data.term).toMatchObject({ id: TERM_ID, season: 'Winter' });
  });

  it('offers the eligible courses that are not in the draft: not completed, not mandatory, not added', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ addedCourses: ['CSEN 401'] })));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.eligible.map((c) => c.courseCode)).toEqual(['CSEN 402', 'CSEN 403', 'CSEN 404', 'MATH 301']);
    expect(res.body.data.eligible[0]).toMatchObject({ courseCode: 'CSEN 402', creditHours: 6 });
    expect(res.body.data.addBlockedReason).toBeNull();
  });

  it('says other courses wait until the mandatory courses are chosen', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: [] })));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.addBlockedReason).toMatch(/Choose the mandatory courses first: CSEN 301/);
  });

  it('shows only the project courses in the bachelor term, with the bachelor term itself', async () => {
    Offering.find.mockReturnValue(chain([...COURSES, course('CSEN 961')].map(offering)));
    bachelorTermOf.mockResolvedValue({
      projectId: 'p1',
      projectHours: 6,
      courseCodes: ['CSEN 961'],
      requestStatus: 'approved',
      approved: true,
      allowedCodes: ['CSEN 961'],
    });
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.eligible.map((c) => c.courseCode)).toEqual(['CSEN 961']);
    expect(res.body.data.bachelorTerm).toMatchObject({ courseCodes: ['CSEN 961'], approved: true });
  });

  it('is read-only when the schedule is not a draft', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ status: 'ready_for_review' })));
    const res = await request(app).get(URL).set('Authorization', advisor());
    expect(res.body.data.isEditable).toBe(false);
  });

  it('is for the advisor of the student or a coordinator', async () => {
    expect((await request(app).get(URL).set('Authorization', coordinator())).status).toBe(200);
    Student.findOne.mockReturnValue(chain(ahmed({ advisor: { _id: OTHER_ADVISOR_ID } })));
    expect((await request(app).get(URL).set('Authorization', advisor())).status).toBe(403);
    expect((await request(app).get(URL).set('Authorization', advisingStudent())).status).toBe(403);
    expect((await request(app).get(URL)).status).toBe(401);
  });
});

describe('REQ-071 add an eligible non-mandatory course', () => {
  const add = (body, auth = advisor()) => request(app).post(URL).set('Authorization', auth).send(body);

  it('adds the course to the draft without changing the draft version', async () => {
    const res = await add({ courseCode: 'CSEN 402' });
    expect(res.status).toBe(201);
    const [filter, update, options] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'draft' });
    expect(update).toEqual({ $addToSet: { addedCourses: 'CSEN 402' }, $set: { updatedBy: ADVISOR_ID } });
    expect(options).toMatchObject({ returnDocument: 'after', timestamps: false }); // updatedAt is the editor's version
    expect(codesOf(res)).toEqual(['CSEN 402']);
  });

  it('stores the code as it is in the catalogue, however it was typed', async () => {
    await add({ courseCode: 'csen 402' });
    expect(AdvisingSchedule.findOneAndUpdate.mock.calls[0][1].$addToSet).toEqual({ addedCourses: 'CSEN 402' });
  });

  it('refuses a course that is not eligible (400): completed, not offered, or unknown', async () => {
    for (const code of ['CSEN 201', 'CSEN 999']) {
      const res = await add({ courseCode: code });
      expect(res.status, code).toBe(400);
      expect(res.body.message).toMatch(/is not an eligible course/);
    }
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a course whose prerequisite is not passed (400)', async () => {
    Offering.find.mockReturnValue(chain([...COURSES, { ...course('CSEN 501'), prerequisites: ['CSEN 401'] }].map(offering)));
    const res = await add({ courseCode: 'CSEN 501' });
    expect(res.status).toBe(400);
  });

  it('refuses a mandatory course and says where to choose it (400)', async () => {
    const res = await add({ courseCode: 'CSEN 301' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/CSEN 301 is a mandatory course/);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a mandatory course even before it is chosen, though the eligible list shows it (REQ-070)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: [] })));
    const res = await add({ courseCode: 'csen 301' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/is a mandatory course/);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a course that is already in the draft, added or with slots picked (409)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ addedCourses: ['CSEN 402'] })));
    expect((await add({ courseCode: 'CSEN 402' })).status).toBe(409);
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ entries: [slot('CSEN 403')] })));
    const res = await add({ courseCode: 'CSEN 403' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already in the draft/);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses while a mandatory course is not chosen yet (400), REQ-063', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: [] })));
    const res = await add({ courseCode: 'CSEN 402' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Choose the mandatory courses before adding CSEN 402: CSEN 301/);
  });

  it('allows the course once the mandatory courses were taken out by an approved removal', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: [] })));
    MandatoryRemovalRequest.find.mockReturnValue(chain([{ _id: 'r1', courseCode: 'CSEN 301', status: 'approved' }]));
    expect((await add({ courseCode: 'CSEN 402' })).status).toBe(201);
  });

  describe('credit hours (REQ-063): the allowance plus the approved extra hours', () => {
    // semester 5: 30 hours. CSEN 301 (mandatory, 6) + four added courses (24) = 30 hours already
    const full = () =>
      chain(draft({ addedCourses: ['CSEN 401', 'CSEN 402', 'CSEN 403', 'CSEN 404'] }));

    it('refuses a course that would go over the allowed hours (400), with the numbers', async () => {
      AdvisingSchedule.findOne.mockReturnValue(full());
      const res = await add({ courseCode: 'MATH 301' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(
        'Adding MATH 301 (4 hours) would make 34 hours, but 30 are allowed. Request extra hours for it first',
      );
      expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('allows a course that fits exactly in the allowance', async () => {
      AdvisingSchedule.findOne.mockReturnValue(
        chain(draft({ addedCourses: ['CSEN 401', 'CSEN 402', 'CSEN 403'] })),
      );
      expect((await add({ courseCode: 'CSEN 404' })).status).toBe(201);
    });

    it('allows the course once approved extra hours cover it', async () => {
      AdvisingSchedule.findOne.mockReturnValue(full());
      ExtraHoursRequest.find.mockReturnValue(chain([{ totalHours: 4 }]));
      expect((await add({ courseCode: 'MATH 301' })).status).toBe(201);
      // REQ-102: a refunded or cancelled request no longer gives its hours
      expect(ExtraHoursRequest.find.mock.calls[0][0]).toEqual({
        student: STUDENT_PROFILE_ID,
        term: TERM_ID,
        status: 'approved',
        'settlement.status': { $nin: ['refunded', 'cancelled'] },
      });
    });

    it('still refuses when the approved extra hours are not enough, and says what is allowed', async () => {
      AdvisingSchedule.findOne.mockReturnValue(full());
      ExtraHoursRequest.find.mockReturnValue(chain([{ totalHours: 2 }]));
      const res = await add({ courseCode: 'MATH 301' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/but 32 are allowed \(including 2 approved extra hours\)/);
    });

    it('counts a course whose slots were picked, and the mandatory course that has no slots yet', async () => {
      // mandatory (6) + three picked courses (18) + one added (6) = 30
      AdvisingSchedule.findOne.mockReturnValue(
        chain(draft({ addedCourses: ['CSEN 404'], entries: [slot('CSEN 401'), slot('CSEN 402'), slot('CSEN 403')] })),
      );
      expect((await add({ courseCode: 'MATH 301' })).status).toBe(400);
    });

    it('has no limit when the semester has no allowance (REQ-059), the same as the processing check', async () => {
      Student.findOne.mockReturnValue(chain(ahmed({ currentSemester: 1 })));
      AdvisingSchedule.findOne.mockReturnValue(full());
      expect((await add({ courseCode: 'MATH 301' })).status).toBe(201);
    });

    it('does not apply the allowance in the bachelor term: the approved request covers the project courses', async () => {
      Offering.find.mockReturnValue(chain([...COURSES, course('CSEN 961')].map(offering)));
      AdvisingSchedule.findOne.mockReturnValue(full());
      bachelorTermOf.mockResolvedValue({ projectId: 'p1', projectHours: 6, courseCodes: ['CSEN 961'], requestStatus: 'approved', approved: true, allowedCodes: ['CSEN 961'] });
      expect((await add({ courseCode: 'CSEN 961' })).status).toBe(201);
    });
  });

  describe('the bachelor term (REQ-060)', () => {
    const bachelor = (approved) => ({
      projectId: 'p1',
      projectHours: 6,
      courseCodes: ['CSEN 961'],
      requestStatus: approved ? 'approved' : 'pending',
      approved,
      allowedCodes: approved ? ['CSEN 961'] : [],
    });
    beforeEach(() => {
      Offering.find.mockReturnValue(chain([...COURSES, course('CSEN 961')].map(offering)));
    });

    it('refuses a course that is not one of the project courses (400)', async () => {
      bachelorTermOf.mockResolvedValue(bachelor(true));
      const res = await add({ courseCode: 'CSEN 402' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/this is the student's bachelor term/);
    });

    it('refuses a project course until the Coordinator approves the request (400)', async () => {
      bachelorTermOf.mockResolvedValue(bachelor(false));
      const res = await add({ courseCode: 'CSEN 961' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/once the Coordinator approves/);
    });

    it('adds an approved project course', async () => {
      bachelorTermOf.mockResolvedValue(bachelor(true));
      expect((await add({ courseCode: 'CSEN 961' })).status).toBe(201);
    });
  });

  it('refuses a schedule that is not a draft (409) and a change after the deadline (403)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ status: 'processed' })));
    expect((await add({ courseCode: 'CSEN 402' })).status).toBe(409);
    AdvisingSchedule.findOne.mockReturnValue(chain(draft()));
    findOpenAdvisingTerm.mockResolvedValue(closedTerm);
    expect((await add({ courseCode: 'CSEN 402' })).status).toBe(403);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('answers 404 when the student has no schedule yet', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(null));
    const res = await add({ courseCode: 'CSEN 402' });
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/Create a draft first/);
  });

  it('answers 409 when the draft changed status meanwhile', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(chain(null));
    expect((await add({ courseCode: 'CSEN 402' })).status).toBe(409);
  });

  it('validates the body (400)', async () => {
    const res = await add({});
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: 'courseCode', message: 'Choose a course' }]);
  });

  it('is for the advisor of the student or a coordinator', async () => {
    expect((await add({ courseCode: 'CSEN 402' }, coordinator())).status).toBe(201);
    Student.findOne.mockReturnValue(chain(ahmed({ advisor: { _id: OTHER_ADVISOR_ID } })));
    expect((await add({ courseCode: 'CSEN 402' })).status).toBe(403);
    expect((await add({ courseCode: 'CSEN 402' }, advisingStudent())).status).toBe(403);
  });
});

describe('REQ-072 remove a non-mandatory course', () => {
  const remove = (code, auth = advisor()) => request(app).delete(`${URL}/${encodeURIComponent(code)}`).set('Authorization', auth);

  beforeEach(() => {
    AdvisingSchedule.findOne.mockReturnValue(
      chain(draft({ addedCourses: ['CSEN 402'], entries: [slot('CSEN 301'), slot('CSEN 402'), slot('MATH 301')] })),
    );
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(chain(draft({ entries: [slot('CSEN 301'), slot('MATH 301')] })));
  });

  it('takes the course and its slots out of the draft, in one update, and answers with the draft as it is now', async () => {
    const res = await remove('CSEN 402');
    expect(res.status).toBe(200);
    const [filter, pipeline, options] = AdvisingSchedule.findOneAndUpdate.mock.calls[0];
    // the version the seats were read from: a draft saved meanwhile is refused (REQ-076/078)
    expect(filter).toEqual({ _id: SCHEDULE_ID, status: 'draft', updatedAt: draft().updatedAt });
    const $set = pipeline[0].$set;
    expect($set.addedCourses.$filter.cond).toEqual({ $ne: [{ $toLower: '$$added' }, { $literal: 'csen 402' }] });
    expect($set.entries.$filter.cond).toEqual({ $ne: [{ $toLower: '$$entry.courseCode' }, { $literal: 'csen 402' }] });
    expect($set.updatedBy).toBe(ADVISOR_ID);
    expect(options).toMatchObject({ timestamps: false, updatePipeline: true, session: null });
    // the draft the editor shows: its slots and its version changed
    expect(getDraft).toHaveBeenCalledWith(expect.objectContaining({ _id: ADVISOR_ID }), '64-10001', { termId: TERM_ID });
    expect(res.body.data.draft.schedule.version).toBe('2026-11-10T10:00:00.000Z');
    expect(codesOf(res)).toEqual(['MATH 301']);
  });

  it('gives back the seat of every slot of the course, never below 0, in the same transaction (REQ-076/078)', async () => {
    expect((await remove('CSEN 402')).status).toBe(200);
    expect(Offering.updateOne.mock.calls).toEqual([
      [
        { _id: 'o-CSEN 402', slots: { $elemMatch: { _id: 's-CSEN 402', assignedCount: { $gt: 0 } } } },
        { $inc: { 'slots.$.assignedCount': -1 } },
        { session: null },
      ],
    ]);
  });

  it('gives back no seat from a draft saved before REQ-076 (it holds none)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(
      chain(draft({ addedCourses: ['CSEN 402'], entries: [slot('CSEN 402')], seatsHeld: undefined })),
    );
    expect((await remove('CSEN 402')).status).toBe(200);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('gives back no seat for a course without slots', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ addedCourses: ['CSEN 402'] })));
    expect((await remove('CSEN 402')).status).toBe(200);
    expect(Offering.updateOne).not.toHaveBeenCalled();
  });

  it('also removes a course whose slots were picked in the editor without adding it', async () => {
    expect((await remove('MATH 301')).status).toBe(200);
  });

  it('finds the course however its code is typed', async () => {
    expect((await remove('csen 402')).status).toBe(200);
  });

  it('refuses a mandatory course and points to the removal request (409), chosen or not', async () => {
    const res = await remove('CSEN 301');
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/is a mandatory course. To take it out of the schedule, request its removal/);
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: [] })));
    expect((await remove('CSEN 301')).status).toBe(409);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('can remove a course that stopped being mandatory because its removal was approved', async () => {
    MandatoryRemovalRequest.find.mockReturnValue(chain([{ _id: 'r1', courseCode: 'CSEN 301', status: 'approved' }]));
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ mandatoryCourses: [], entries: [slot('CSEN 301')] })));
    expect((await remove('CSEN 301')).status).toBe(200);
  });

  it('answers 404 for a course that is not in the draft', async () => {
    const res = await remove('CSEN 403');
    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/CSEN 403 is not in this draft/);
  });

  it('refuses a schedule that is not a draft (409) and a change after the deadline (403)', async () => {
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ status: 'ready_for_review', addedCourses: ['CSEN 402'] })));
    expect((await remove('CSEN 402')).status).toBe(409);
    AdvisingSchedule.findOne.mockReturnValue(chain(draft({ addedCourses: ['CSEN 402'] })));
    findOpenAdvisingTerm.mockResolvedValue(closedTerm);
    expect((await remove('CSEN 402')).status).toBe(403);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('answers 409 when the draft changed status meanwhile', async () => {
    AdvisingSchedule.findOneAndUpdate.mockReturnValue(chain(null));
    expect((await remove('CSEN 402')).status).toBe(409);
  });

  it('after the deadline, the Coordinator can still remove a course from a reopened draft; the advisor cannot (REQ-082)', async () => {
    const reopened = draft({
      addedCourses: ['CSEN 402'],
      entries: [slot('CSEN 402')],
      reopenedAt: new Date('2026-11-12T10:00:00Z'),
    });
    AdvisingSchedule.findOne.mockReturnValue(chain(reopened));
    findOpenAdvisingTerm.mockResolvedValue(closedTerm);
    const late = await remove('CSEN 402');
    expect(late.status).toBe(403);
    expect(late.body.message).toBe('After the advising deadline, only the Coordinator can edit a reopened schedule');
    expect((await remove('CSEN 402', coordinator())).status).toBe(200);
    expect(Offering.updateOne).toHaveBeenCalledTimes(1); // the seat of its one slot
  });

  it('validates the params and the query (400)', async () => {
    expect((await remove('X'.repeat(21))).status).toBe(400);
    const badStudent = await request(app)
      .delete('/api/advising-courses/students/not-an-id/courses/CSEN%20402')
      .set('Authorization', advisor());
    expect(badStudent.status).toBe(400);
    const badTerm = await request(app)
      .delete(`${URL}/CSEN%20402?termId=nope`)
      .set('Authorization', advisor());
    expect(badTerm.status).toBe(400);
    expect(AdvisingSchedule.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('is for the advisor of the student or a coordinator', async () => {
    expect((await remove('CSEN 402', coordinator())).status).toBe(200);
    Student.findOne.mockReturnValue(chain(ahmed({ advisor: { _id: OTHER_ADVISOR_ID } })));
    expect((await remove('CSEN 402')).status).toBe(403);
    expect((await remove('CSEN 402', advisingStudent())).status).toBe(403);
    expect((await request(app).delete(`${URL}/CSEN%20402`)).status).toBe(401);
  });
});

describe('REQ-079 a course that was added but has no slots yet', () => {
  const catalogue = () => ({
    offeringsById: new Map(COURSES.map((c) => [`o-${c.code}`, offering(c)])),
    coursesById: new Map(COURSES.map((c) => [c._id, c])),
  });

  it('is reported until its slots are picked', () => {
    const schedule = draft({ addedCourses: ['CSEN 401', 'CSEN 402'], entries: [slot('CSEN 402')] });
    expect(addedCourseIssues(schedule, openTerm, catalogue())).toEqual([
      { code: 'ADDED_NO_SLOTS', message: 'CSEN 401 was added to the schedule: pick its slots' },
    ]);
  });

  it('is reported as not offered when the course is no longer published in the term', () => {
    const schedule = draft({ addedCourses: ['CSEN 999'] });
    expect(addedCourseIssues(schedule, openTerm, catalogue())).toEqual([
      { code: 'ADDED_NOT_OFFERED', message: 'CSEN 999 was added to the schedule but is not a published offering in this term: remove it' },
    ]);
  });

  it('is nothing for a schedule without added courses', () => {
    expect(addedCourseIssues(draft(), openTerm, catalogue())).toEqual([]);
    expect(addedCourseIssues({ entries: [] }, openTerm, catalogue())).toEqual([]);
  });

  it('is part of the draft validation, even before any slot is picked', () => {
    // no mandatory course chosen, so only the added course without slots is reported next to EMPTY
    const schedule = draft({ addedCourses: ['CSEN 401'], entries: [], mandatoryCourses: [] });
    const issues = validateDraft(schedule, openTerm, { ...catalogue(), mandatory: [] });
    expect(issues.map((issue) => issue.code)).toEqual(['EMPTY', 'ADDED_NO_SLOTS']);
  });

  it('does not change the validation of a draft that has no added course', () => {
    const issues = validateDraft(draft({ entries: [], mandatoryCourses: [] }), openTerm, { ...catalogue(), mandatory: [] });
    expect(issues.map((issue) => issue.code)).toEqual(['EMPTY']);
  });
});
