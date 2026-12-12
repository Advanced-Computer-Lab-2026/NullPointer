import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { IDS, asAdvisor, asCoordinator, asStudent, db, installWorld } from './helpers/examScheduleWorld.js';
import { findOpenAdvisingTerm } from '../src/services/termLookup.js';

// A student's own final exams (Sprint 3): GET /api/my-exams. No database: every model is mocked and answered from the
// fake world in helpers/examScheduleWorld.js.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/Schedule.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/ScheduleTemplate.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn(), findOne: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExamSchedule.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), findById: vi.fn(), create: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const URL = '/api/my-exams';
const PERIODS = [
  { startTime: '09:00', endTime: '11:00' },
  { startTime: '12:30', endTime: '14:30' },
];
const exam = (key, code, name, date, period) => ({
  _id: `${key.padEnd(24, '0')}`.slice(0, 24),
  offering: IDS.offerings[key],
  course: IDS.courses[key],
  courseCode: code,
  courseName: name,
  date: new Date(`${date}T00:00:00.000Z`),
  period,
  studentCount: 1,
  locked: false,
});

function storeTimetable(status) {
  db.examSchedules.push({
    _id: '5'.repeat(24),
    term: IDS.term,
    status,
    settings: { startDate: new Date('2027-01-09'), endDate: new Date('2027-01-20'), periods: PERIODS },
    exams: [
      exam('dmet703', 'DMET 703', 'Video Processing', '2027-01-12', 0),
      exam('csen702', 'CSEN 702', 'Microprocessors', '2027-01-10', 1),
      exam('csen701', 'CSEN 701', 'Embedded Systems', '2027-01-10', 0),
    ],
    publishedAt: status === 'published' ? new Date('2027-01-01T10:00:00.000Z') : undefined,
  });
}
const get = (n, query = '') => request(app).get(`${URL}${query}`).set('Authorization', asStudent(n));

beforeEach(() => {
  vi.clearAllMocks();
  installWorld();
});

describe('GET /api/my-exams', () => {
  it('needs a login (401) and a student role (403)', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
    expect((await request(app).get(URL).set('Authorization', asCoordinator())).status).toBe(403);
    expect((await request(app).get(URL).set('Authorization', asAdvisor())).status).toBe(403);
  });

  it('shows nothing while there is no timetable', async () => {
    const res = await get(1);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      published: false,
      term: { id: IDS.term, academicYear: '2026/2027', season: 'Winter' },
      exams: [],
    });
  });

  it('shows nothing while the timetable is a draft', async () => {
    storeTimetable('draft');
    const res = await get(1, `?term=${IDS.term}`);
    expect(res.body.data).toMatchObject({ published: false, exams: [] });
  });

  it("shows a normal student their template's exams, in timetable order", async () => {
    storeTimetable('published');
    const res = await get(1);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      published: true,
      term: { id: IDS.term, academicYear: '2026/2027', season: 'Winter' },
      publishedAt: '2027-01-01T10:00:00.000Z',
      counted: true,
      exams: [
        { courseCode: 'CSEN 701', courseName: 'Embedded Systems', date: '2027-01-10T00:00:00.000Z', period: 0, startTime: '09:00', endTime: '11:00', rooms: [], offeringId: expect.any(String) },
        { courseCode: 'CSEN 702', courseName: 'Microprocessors', date: '2027-01-10T00:00:00.000Z', period: 1, startTime: '12:30', endTime: '14:30', rooms: [], offeringId: expect.any(String) },
      ],
    });
  });

  it("shows an advising student the exams of their counted advising schedule", async () => {
    storeTimetable('published');
    const res = await get(3);
    expect(res.body.data.exams.map((e) => e.courseCode)).toEqual(['CSEN 701', 'DMET 703']);
  });

  it('shows no exams to a student who is not counted (advising draft, unpublished template)', async () => {
    storeTimetable('published');
    for (const n of [4, 5, 2, 7]) {
      const res = await get(n);
      expect(res.body.data).toMatchObject({ published: true, counted: false, exams: [] });
    }
  });

  it('answers 404 for an unknown term and 400 for a bad id', async () => {
    expect((await get(1, `?term=${'0'.repeat(24)}`)).status).toBe(404);
    expect((await get(1, '?term=nope')).status).toBe(400);
  });

  it('answers 404 when the student has no profile', async () => {
    db.students = db.students.filter((s) => s._id !== IDS.s(1));
    expect((await get(1)).status).toBe(404);
  });

  it('counts a processed advising schedule too', async () => {
    storeTimetable('published');
    db.advising.find((a) => a.student === IDS.s(4)).status = 'processed';
    const res = await get(4);
    expect(res.body.data.exams.map((e) => e.courseCode)).toEqual(['CSEN 702']);
  });

  it('hides the exams again once the timetable is unpublished', async () => {
    storeTimetable('published');
    expect((await get(1)).body.data.exams).toHaveLength(2);
    db.examSchedules[0].status = 'draft';
    expect((await get(1)).body.data).toMatchObject({ published: false, exams: [] });
  });

  it("never shows another term's timetable", async () => {
    storeTimetable('published');
    const res = await get(1, `?term=${IDS.otherTerm}`);
    expect(res.body.data).toMatchObject({ published: false, exams: [] });
  });

  it('falls back to the latest published timetable with the student\'s exams when the current term has none', async () => {
    storeTimetable('published'); // in IDS.term
    findOpenAdvisingTerm.mockImplementation(async () => structuredClone(db.terms[1])); // current term: Spring, no timetable
    const res = await get(1);
    expect(res.status).toBe(200);
    expect(res.body.data.published).toBe(true);
    expect(res.body.data.term.id).toBe(IDS.term);
    expect(res.body.data.exams.map((e) => e.courseCode)).toEqual(['CSEN 701', 'CSEN 702']);
    // asking for the Spring term explicitly gives Spring
    const spring = await get(1, `?term=${IDS.otherTerm}`);
    expect(spring.body.data).toMatchObject({ published: false, exams: [] });
  });
});
