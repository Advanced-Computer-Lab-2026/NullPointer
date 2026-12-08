import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ExamSchedule from '../src/models/ExamSchedule.js';
import Term from '../src/models/Term.js';
import { findOpenAdvisingTerm } from '../src/services/termLookup.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { IDS, asAdministrator, asAdvisor, asCoordinator, asStudent, chain, db, installWorld } from './helpers/examScheduleWorld.js';

// Final exam schedule (Sprint 3): /api/exam-schedules. No database: every model is mocked and answered from the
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
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const BASE = '/api/exam-schedules';
const settings = {
  term: IDS.term,
  startDate: '2027-01-08', // Friday: a day off
  endDate: '2027-01-16',
  periods: [
    { startTime: '09:00', endTime: '11:00' },
    { startTime: '12:30', endTime: '14:30' },
  ],
  seed: 42,
};
const generate = (body = settings, token = asCoordinator()) =>
  request(app).post(`${BASE}/generate`).set('Authorization', token).send(body);
const examOf = (schedule, code) => schedule.exams.find((exam) => exam.courseCode === code);

beforeEach(() => {
  vi.clearAllMocks();
  installWorld();
});

describe('access', () => {
  it('needs a login (401)', async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    expect((await request(app).post(`${BASE}/generate`).send(settings)).status).toBe(401);
  });

  it('is closed to students and advisors (403)', async () => {
    for (const token of [asStudent(1), asStudent(3), asAdvisor()]) {
      expect((await request(app).get(BASE).set('Authorization', token)).status).toBe(403);
      expect((await generate(settings, token)).status).toBe(403);
    }
  });

  it('lets an Administrator read and set the period and rooms, but not move or publish (200 / 403)', async () => {
    expect((await request(app).get(BASE).set('Authorization', asAdministrator())).status).toBe(200);
    const generated = await generate(settings, asAdministrator());
    expect(generated.status).toBe(200);
    const { id, exams } = generated.body.data;
    const moved = await request(app)
      .patch(`${BASE}/${id}/exams/${exams[0].id}`)
      .set('Authorization', asAdministrator())
      .send({ date: '2027-01-14', period: 0 });
    expect(moved.status).toBe(403);
    expect((await request(app).post(`${BASE}/${id}/publish`).set('Authorization', asAdministrator()).send({})).status).toBe(403);
  });
});

describe('GET /api/exam-schedules', () => {
  it('without a term uses the current term and suggests the window after teaching', async () => {
    const res = await request(app).get(BASE).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(findOpenAdvisingTerm).toHaveBeenCalled();
    expect(res.body.data).toEqual({
      term: {
        id: IDS.term,
        academicYear: '2026/2027',
        season: 'Winter',
        teachingEnd: '2027-01-07T15:15:00.000Z',
        termEnd: '2027-01-28T15:00:00.000Z',
      },
      defaults: {
        startDate: '2027-01-08T00:00:00.000Z',
        endDate: '2027-01-28T00:00:00.000Z',
        excludedWeekdays: ['Friday'],
        excludedDates: [],
        periods: [
          { startTime: '09:00', endTime: '11:00' },
          { startTime: '12:30', endTime: '14:30' },
          { startTime: '15:30', endTime: '17:30' },
        ],
        seatsPerPeriod: null,
        rooms: [],
      },
      schedule: null,
    });
  });

  it('answers 404 for an unknown term and 400 for a bad id', async () => {
    const unknown = await request(app).get(`${BASE}?term=${'0'.repeat(24)}`).set('Authorization', asCoordinator());
    expect(unknown.status).toBe(404);
    const bad = await request(app).get(`${BASE}?term=abc`).set('Authorization', asCoordinator());
    expect(bad.status).toBe(400);
  });

  it('returns the saved schedule, and flags it stale when enrolments changed', async () => {
    await generate();
    let res = await request(app).get(`${BASE}?term=${IDS.term}`).set('Authorization', asCoordinator());
    expect(res.body.data.schedule).toMatchObject({ status: 'draft', version: 1, stale: false });

    db.schedules.push({ _id: 'x', student: IDS.s(7), term: IDS.term, template: IDS.templatePublished });
    res = await request(app).get(`${BASE}?term=${IDS.term}`).set('Authorization', asCoordinator());
    expect(res.body.data.schedule.stale).toBe(true);
  });
});

describe('POST /api/exam-schedules/generate: validation', () => {
  const cases = [
    ['a missing start date', { startDate: undefined }, 'startDate'],
    ['an end before the start', { endDate: '2027-01-01' }, 'endDate'],
    ['a window over 60 days', { endDate: '2027-03-20' }, 'endDate'],
    ['overlapping periods', { periods: [{ startTime: '09:00', endTime: '11:00' }, { startTime: '10:30', endTime: '12:00' }] }, 'periods'],
    ['a period ending before it starts', { periods: [{ startTime: '11:00', endTime: '09:00' }] }, 'periods'],
    ['five periods', { periods: ['08', '10', '12', '14', '16'].map((h) => ({ startTime: `${h}:00`, endTime: `${h}:30` })) }, 'periods'],
    ['no periods', { periods: [] }, 'periods'],
    ['a bad time', { periods: [{ startTime: '9am', endTime: '11:00' }] }, 'periods.0.startTime'],
    ['zero seats', { seatsPerPeriod: 0 }, 'seatsPerPeriod'],
    ['an unknown weekday', { excludedWeekdays: ['Funday'] }, 'excludedWeekdays.0'],
    ['a bad term id', { term: 'nope' }, 'term'],
  ];
  it.each(cases)('refuses %s (400)', async (_label, change, path) => {
    const res = await generate({ ...settings, ...change });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toContain(path);
    expect(ExamSchedule.create).not.toHaveBeenCalled();
  });

  it('explains plainly what is wrong', async () => {
    const res = await generate({ ...settings, endDate: '2027-03-20' });
    expect(res.body.details[0].message).toBe('The exam window can be at most 60 days long');
    const order = await generate({ ...settings, periods: [{ startTime: '09:00', endTime: '11:00' }, { startTime: '10:30', endTime: '12:00' }] });
    expect(order.body.details[0].message).toBe('Period 2 must start after period 1 ends');
  });

  it('refuses a window where every day is a day off (400)', async () => {
    const res = await generate({ ...settings, startDate: '2027-01-08', endDate: '2027-01-09', excludedDates: ['2027-01-09'] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/No exam days are left/);
  });

  it('answers 404 for an unknown term', async () => {
    expect((await generate({ ...settings, term: '0'.repeat(24) })).status).toBe(404);
  });

  it('answers 400 when no course with a final exam has students', async () => {
    db.schedules = [];
    db.advising = [];
    const res = await generate();
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('No courses with a final exam have students in this term yet');
  });
});

describe('POST /api/exam-schedules/generate', () => {
  it('counts the right students and courses and creates the draft', async () => {
    const res = await generate();
    expect(res.status).toBe(200);
    const schedule = res.body.data;
    expect(ExamSchedule.create).toHaveBeenCalledTimes(1);
    // lab-only CSEN 704 and the bachelor project have no exam; DMET 703 comes from the advising student only
    expect(schedule.exams.map((e) => e.courseCode).sort()).toEqual(['CSEN 701', 'CSEN 702', 'DMET 703']);
    expect(examOf(schedule, 'CSEN 701').studentCount).toBe(2);
    expect(examOf(schedule, 'CSEN 702').studentCount).toBe(1);
    expect(schedule.summary).toMatchObject({
      studentsCounted: 2,
      normalStudents: 1,
      advisingStudents: 1,
      studentsWithoutSchedule: 4, // s2 (draft template), s4 and s5 (advising drafts), s7 (nothing); s6 is inactive
      draftsSkipped: 2,
      examCount: 3,
      clashes: 0,
      sameDay: 0,
      seatOverflow: 0,
      feasible: true,
    });
    expect(schedule).toMatchObject({
      status: 'draft',
      version: 1,
      seed: 42,
      stale: false,
      generatedBy: { name: 'Karim Coordinator', email: 'karim@guc.edu.eg' },
      publishedAt: null,
      settings: {
        startDate: '2027-01-08T00:00:00.000Z',
        endDate: '2027-01-16T00:00:00.000Z',
        excludedWeekdays: ['Friday'],
        excludedDates: [],
        seatsPerPeriod: null,
        rooms: [],
      },
    });
    for (const exam of schedule.exams) {
      expect(exam).toEqual({
        id: expect.stringMatching(/^[a-f\d]{24}$/),
        offeringId: expect.any(String),
        courseCode: expect.any(String),
        courseName: expect.any(String),
        date: expect.stringMatching(/T00:00:00\.000Z$/),
        period: expect.any(Number),
        startTime: settings.periods[exam.period].startTime,
        endTime: settings.periods[exam.period].endTime,
        studentCount: expect.any(Number),
        locked: false,
        rooms: [],
        unseated: 0,
      });
      expect(new Date(exam.date).getUTCDay()).not.toBe(5); // never on a Friday
    }
    const keys = schedule.exams.map((e) => `${e.date}|${e.period}|${e.courseCode}`);
    expect(keys).toEqual([...keys].sort());
  });

  it('accepts weekday numbers (0 = Sunday) and stores names', async () => {
    const res = await generate({ ...settings, excludedWeekdays: [5, 6] });
    expect(res.status).toBe(200);
    expect(res.body.data.settings.excludedWeekdays).toEqual(['Friday', 'Saturday']);
  });

  it('gives the same timetable for the same seed', async () => {
    const first = (await generate()).body.data.exams.map((e) => [e.courseCode, e.date, e.period]);
    db.examSchedules = [];
    const second = (await generate()).body.data.exams.map((e) => [e.courseCode, e.date, e.period]);
    expect(second).toEqual(first);
  });

  it('replaces the draft, bumps the version and keeps locks that still fit', async () => {
    const first = (await generate()).body.data;
    const exam = examOf(first, 'CSEN 702');
    const move = await request(app)
      .patch(`${BASE}/${first.id}/exams/${exam.id}`)
      .set('Authorization', asCoordinator())
      .send({ date: '2027-01-14', period: 1, locked: true });
    expect(move.status).toBe(200);

    const again = (await generate()).body.data;
    expect(again.version).toBe(2);
    expect(again.id).toBe(first.id);
    expect(examOf(again, 'CSEN 702')).toMatchObject({ id: exam.id, date: '2027-01-14T00:00:00.000Z', period: 1, locked: true });

    // a window without that day unlocks it
    const moved = (await generate({ ...settings, startDate: '2027-01-15', endDate: '2027-01-25' })).body.data;
    expect(examOf(moved, 'CSEN 702').locked).toBe(false);
    expect(moved.version).toBe(3);
  });

  it('refuses to replace a published timetable (409)', async () => {
    await generate();
    db.examSchedules[0].status = 'published';
    const res = await generate();
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This exam timetable is published. Unpublish it first.');
  });

  it('reports a timetable with too few slots as not feasible', async () => {
    // one day, one period: CSEN 701 and CSEN 702 (s1) and CSEN 701 and DMET 703 (s3) must clash: one pair each
    const res = await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-09', periods: [settings.periods[0]] });
    expect(res.status).toBe(200);
    expect(res.body.data.summary).toMatchObject({ clashes: 2, feasible: false });
  });
});

describe('PATCH /api/exam-schedules/:id/exams/:examId', () => {
  it('moves one exam and recomputes the summary', async () => {
    const schedule = (await generate()).body.data;
    const a = examOf(schedule, 'CSEN 701');
    const b = examOf(schedule, 'CSEN 702');
    const res = await request(app)
      .patch(`${BASE}/${schedule.id}/exams/${b.id}`)
      .set('Authorization', asCoordinator())
      .send({ date: a.date.slice(0, 10), period: a.period });
    expect(res.status).toBe(200);
    expect(examOf(res.body.data, 'CSEN 702')).toMatchObject({ date: a.date, period: a.period, locked: false });
    expect(res.body.data.summary).toMatchObject({ clashes: 1, feasible: false, studentsAffected: { clashes: 1 } });
    expect(res.body.data.summary.studentsCounted).toBe(2); // the counts of the generation stay
  });

  it('refuses a day off, a date outside the window and an unknown period (400)', async () => {
    const schedule = (await generate()).body.data;
    const url = `${BASE}/${schedule.id}/exams/${schedule.exams[0].id}`;
    const token = asCoordinator();
    for (const body of [
      { date: '2027-01-15', period: 0 }, // Friday
      { date: '2027-02-01', period: 0 },
      { date: '2027-01-10', period: 2 }, // only 2 periods
      { date: 'soon', period: 0 },
      { period: 0 },
    ]) {
      const res = await request(app).patch(url).set('Authorization', token).send(body);
      expect(res.status).toBe(400);
    }
  });

  it('answers 404 for an unknown exam or timetable', async () => {
    const schedule = (await generate()).body.data;
    const token = asCoordinator();
    const body = { date: '2027-01-10', period: 0 };
    expect((await request(app).patch(`${BASE}/${schedule.id}/exams/${'0'.repeat(24)}`).set('Authorization', token).send(body)).status).toBe(404);
    expect((await request(app).patch(`${BASE}/${'0'.repeat(24)}/exams/${schedule.exams[0].id}`).set('Authorization', token).send(body)).status).toBe(404);
  });

  it('refuses to move an exam of a published timetable (409)', async () => {
    const schedule = (await generate()).body.data;
    db.examSchedules[0].status = 'published';
    const res = await request(app)
      .patch(`${BASE}/${schedule.id}/exams/${schedule.exams[0].id}`)
      .set('Authorization', asCoordinator())
      .send({ date: '2027-01-10', period: 0 });
    expect(res.status).toBe(409);
  });
});

describe('publish and unpublish', () => {
  async function clashingSchedule() {
    const res = await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-09', periods: [settings.periods[0]] });
    return res.body.data;
  }

  it('publishes a clash-free timetable', async () => {
    const schedule = (await generate()).body.data;
    const res = await request(app).post(`${BASE}/${schedule.id}/publish`).set('Authorization', asCoordinator()).send({});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'published', publishedBy: { name: 'Karim Coordinator' } });
    expect(res.body.data.publishedAt).toEqual(expect.any(String));
    const twice = await request(app).post(`${BASE}/${schedule.id}/publish`).set('Authorization', asCoordinator()).send({});
    expect(twice.status).toBe(409);
  });

  it('asks for confirmation before publishing clashes', async () => {
    const schedule = await clashingSchedule();
    const refused = await request(app).post(`${BASE}/${schedule.id}/publish`).set('Authorization', asCoordinator()).send({});
    expect(refused.status).toBe(409);
    expect(refused.body.message).toBe('This timetable has 2 clashes. Fix them or confirm publishing anyway.');
    const accepted = await request(app)
      .post(`${BASE}/${schedule.id}/publish`)
      .set('Authorization', asCoordinator())
      .send({ acceptClashes: true });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.status).toBe('published');
  });

  it('unpublishes back to a draft, and refuses a draft (409)', async () => {
    const schedule = (await generate()).body.data;
    const draft = await request(app).post(`${BASE}/${schedule.id}/unpublish`).set('Authorization', asCoordinator());
    expect(draft.status).toBe(409);
    await request(app).post(`${BASE}/${schedule.id}/publish`).set('Authorization', asCoordinator()).send({});
    const res = await request(app).post(`${BASE}/${schedule.id}/unpublish`).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'draft', publishedAt: null, publishedBy: null });
  });

  it('is for the Coordinator only (403 for an Administrator)', async () => {
    const schedule = (await generate()).body.data;
    expect((await request(app).post(`${BASE}/${schedule.id}/publish`).set('Authorization', asAdministrator()).send({})).status).toBe(403);
  });
});

describe('GET /api/exam-schedules/:id/conflicts', () => {
  it('lists the students with a clash and the exams involved, paginated', async () => {
    const schedule = (await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-09', periods: [settings.periods[0]] })).body.data;
    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=clash`).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 });
    expect(res.body.data.items[0]).toEqual({
      studentId: '61-10001',
      studentDbId: IDS.s(1),
      fullName: 'Nour Adel',
      studentType: 'normal_student',
      exams: [
        { courseCode: 'CSEN 701', date: '2027-01-09T00:00:00.000Z', period: 0, startTime: '09:00' },
        { courseCode: 'CSEN 702', date: '2027-01-09T00:00:00.000Z', period: 0, startTime: '09:00' },
      ],
    });
    expect(res.body.data.items[1]).toMatchObject({ studentId: '61-10003', studentType: 'advising_student' });

    const page2 = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=clash&page=2&limit=1`).set('Authorization', asCoordinator());
    expect(page2.body.data.items.map((i) => i.studentId)).toEqual(['61-10003']);
    expect(page2.body.data.meta).toEqual({ page: 2, limit: 1, total: 2, pages: 2 });

    const sameDay = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=sameDay`).set('Authorization', asAdministrator());
    expect(sameDay.status).toBe(200);
    expect(sameDay.body.data.items).toEqual([]);
  });

  it('finds same-day and back-to-back students', async () => {
    const schedule = (await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-10' })).body.data;
    const token = asCoordinator();
    const place = (code, date, period) =>
      request(app).patch(`${BASE}/${schedule.id}/exams/${examOf(schedule, code).id}`).set('Authorization', token).send({ date, period });
    await place('CSEN 701', '2027-01-09', 0);
    await place('CSEN 702', '2027-01-09', 1); // s1: same day
    await place('DMET 703', '2027-01-10', 0); // s3: CSEN 701 then DMET 703 the next day
    const same = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=sameDay`).set('Authorization', token);
    expect(same.body.data.items.map((i) => i.studentId)).toEqual(['61-10001']);
    const next = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=backToBack`).set('Authorization', token);
    expect(next.body.data.items.map((i) => i.studentId)).toEqual(['61-10003']);
    expect(next.body.data.items[0].exams.map((e) => e.courseCode)).toEqual(['CSEN 701', 'DMET 703']);
  });

  it('refuses an unknown type (400)', async () => {
    const schedule = (await generate()).body.data;
    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=everything`).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });
});

describe('GET /api/exam-schedules/:id/export', () => {
  it('downloads the timetable as CSV', async () => {
    const schedule = (await generate()).body.data;
    const res = await request(app).get(`${BASE}/${schedule.id}/export`).set('Authorization', asAdministrator());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe('attachment; filename="exam-schedule-2026-2027-winter.csv"');
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Date,Day,Start,End,Course code,Course name,Students,Rooms');
    expect(lines).toHaveLength(4);
    const first = schedule.exams[0];
    const day = new Date(first.date).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    expect(lines[1]).toBe(
      `${first.date.slice(0, 10)},${day},${first.startTime},${first.endTime},${first.courseCode},${first.courseName},${first.studentCount},`,
    );
  });

  it('answers 404 for an unknown timetable', async () => {
    expect((await request(app).get(`${BASE}/${'0'.repeat(24)}/export`).set('Authorization', asCoordinator())).status).toBe(404);
  });
});

describe('GET /api/exam-schedules/:id/conflicts/export', () => {
  const csvLines = (res) => res.text.replace(/^﻿/, '').trim().split('\r\n');

  it('downloads every kind of conflict as CSV, the same students as the lists', async () => {
    const schedule = (await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-10' })).body.data;
    const token = asCoordinator();
    const place = (code, date, period) =>
      request(app).patch(`${BASE}/${schedule.id}/exams/${examOf(schedule, code).id}`).set('Authorization', token).send({ date, period });
    await place('CSEN 701', '2027-01-09', 0);
    await place('CSEN 702', '2027-01-09', 0); // s1: clash
    await place('DMET 703', '2027-01-10', 0); // s3: CSEN 701 then DMET 703 the next day

    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts/export`).set('Authorization', token);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe('attachment; filename="exam-conflicts-2026-2027-winter.csv"');
    expect(csvLines(res)).toEqual([
      'Conflict,Student ID,Student name,Student type,Exams involved',
      'Clash,61-10001,Nour Adel,Student,CSEN 701 2027-01-09 09:00; CSEN 702 2027-01-09 09:00',
      'Back to back,61-10003,Ahmed Hassan,Advising student,CSEN 701 2027-01-09 09:00; DMET 703 2027-01-10 09:00',
    ]);

    // the rows match what the conflicts lists show
    const clash = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=clash`).set('Authorization', token);
    expect(clash.body.data.items.map((i) => i.studentId)).toEqual(['61-10001']);
    expect(clash.body.data.items[0]).not.toHaveProperty('type');
  });

  it('exports one kind with ?type and names the file after it', async () => {
    const schedule = (await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-09', periods: [settings.periods[0]] })).body.data;
    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts/export?type=clash`).set('Authorization', asAdministrator());
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="exam-conflicts-2026-2027-winter-clash.csv"');
    const lines = csvLines(res);
    expect(lines).toHaveLength(3); // header + s1 + s3
    expect(lines.slice(1).every((line) => line.startsWith('Clash,'))).toBe(true);

    const none = await request(app).get(`${BASE}/${schedule.id}/conflicts/export?type=backToBack`).set('Authorization', asAdministrator());
    expect(csvLines(none)).toEqual(['Conflict,Student ID,Student name,Student type,Exams involved']);
  });

  it('keeps a student name that looks like a formula from running in the CSV', async () => {
    db.students.find((s) => s._id === IDS.s(1)).user.fullName = '=HYPERLINK("x")';
    const schedule = (await generate({ ...settings, startDate: '2027-01-09', endDate: '2027-01-09', periods: [settings.periods[0]] })).body.data;
    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts/export?type=clash`).set('Authorization', asCoordinator());
    expect(csvLines(res)[1]).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('refuses an unknown type (400), an unknown timetable (404), and students and advisors (403)', async () => {
    const schedule = (await generate()).body.data;
    const url = `${BASE}/${schedule.id}/conflicts/export`;
    expect((await request(app).get(`${url}?type=everything`).set('Authorization', asCoordinator())).status).toBe(400);
    expect((await request(app).get(`${BASE}/${'0'.repeat(24)}/conflicts/export`).set('Authorization', asCoordinator())).status).toBe(404);
    expect((await request(app).get(url).set('Authorization', asStudent(1))).status).toBe(403);
    expect((await request(app).get(url).set('Authorization', asAdvisor())).status).toBe(403);
    expect((await request(app).get(url)).status).toBe(401);
  });
});

describe('review edge cases', () => {
  // The draft as another request read it a moment ago (before a concurrent write bumped updatedAt).
  const readStaleOnce = () => {
    db.examSchedules[0].updatedAt = new Date('2026-12-06T10:05:00.000Z');
    const stale = { ...structuredClone(db.examSchedules[0]), updatedAt: new Date('2026-12-06T10:00:00.000Z') };
    ExamSchedule.findById.mockImplementationOnce(() => chain(() => stale));
  };

  it('refuses a move when the draft changed after it was read, so a concurrent move is not lost (409)', async () => {
    const schedule = (await generate()).body.data;
    readStaleOnce();
    const res = await request(app)
      .patch(`${BASE}/${schedule.id}/exams/${schedule.exams[0].id}`)
      .set('Authorization', asCoordinator())
      .send({ date: '2027-01-10', period: 0 });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('The exam timetable changed meanwhile. Reload it and try again.');
  });

  it('refuses to publish a draft that changed after its clash check (409)', async () => {
    const schedule = (await generate()).body.data;
    readStaleOnce();
    const res = await request(app).post(`${BASE}/${schedule.id}/publish`).set('Authorization', asCoordinator()).send({});
    expect(res.status).toBe(409);
    expect(db.examSchedules[0].status).toBe('draft');
  });

  it('refuses to move an exam to an extra day off (400)', async () => {
    const schedule = (await generate({ ...settings, excludedDates: ['2027-01-11'] })).body.data;
    const res = await request(app)
      .patch(`${BASE}/${schedule.id}/exams/${schedule.exams[0].id}`)
      .set('Authorization', asCoordinator())
      .send({ date: '2027-01-11', period: 0 });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('date');
  });

  it('never places an exam on an extra day off, and unlocks a pin that falls on one', async () => {
    const first = (await generate()).body.data;
    const exam = examOf(first, 'CSEN 702');
    await request(app)
      .patch(`${BASE}/${first.id}/exams/${exam.id}`)
      .set('Authorization', asCoordinator())
      .send({ date: '2027-01-11', period: 0, locked: true });
    const again = (await generate({ ...settings, excludedDates: ['2027-01-11'] })).body.data;
    expect(examOf(again, 'CSEN 702').locked).toBe(false);
    expect(again.exams.map((e) => e.date.slice(0, 10))).not.toContain('2027-01-11');
  });

  it('reports seats over the limit as not feasible', async () => {
    const res = await generate({ ...settings, seatsPerPeriod: 1 }); // CSEN 701 alone has 2 students
    expect(res.status).toBe(200);
    expect(res.body.data.summary).toMatchObject({ seatOverflow: 1, feasible: false, clashes: 0 });
  });

  it('refuses a conflicts page size over 100 (400)', async () => {
    const schedule = (await generate()).body.data;
    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts?limit=101`).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });

  it('keeps a course name that looks like a formula from running in the CSV', async () => {
    const schedule = (await generate()).body.data;
    db.examSchedules[0].exams[0].courseName = '=HYPERLINK("http://x","y")';
    const res = await request(app).get(`${BASE}/${schedule.id}/export`).set('Authorization', asCoordinator());
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(res.text).not.toMatch(/,=HYPERLINK/);
  });

  it('is closed to students for every endpoint (403)', async () => {
    const schedule = (await generate()).body.data;
    const token = asStudent(1);
    const id = schedule.id;
    expect((await request(app).get(`${BASE}/${id}/conflicts`).set('Authorization', token)).status).toBe(403);
    expect((await request(app).get(`${BASE}/${id}/export`).set('Authorization', token)).status).toBe(403);
    expect((await request(app).post(`${BASE}/${id}/publish`).set('Authorization', token).send({})).status).toBe(403);
    expect((await request(app).post(`${BASE}/${id}/unpublish`).set('Authorization', token)).status).toBe(403);
    const move = await request(app)
      .patch(`${BASE}/${id}/exams/${schedule.exams[0].id}`)
      .set('Authorization', asAdministrator())
      .send({ date: '2027-01-10', period: 0 });
    expect(move.status).toBe(403);
  });
});

describe('exam rooms', () => {
  beforeEach(() => installWorld());

  it('gives every exam rooms from the list and uses their total capacity as the seats of a period', async () => {
    const res = await generate({ ...settings, rooms: [{ name: 'H12', capacity: 2 }, { name: 'H13', capacity: 1 }] });
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.settings.rooms).toEqual([{ name: 'H12', capacity: 2 }, { name: 'H13', capacity: 1 }]);
    for (const exam of data.exams) {
      const seated = exam.rooms.reduce((sum, r) => sum + r.seats, 0);
      expect(seated + exam.unseated).toBe(exam.studentCount);
      expect(exam.rooms.length).toBeGreaterThan(0);
    }
  });

  it('refuses a room without a capacity or listed twice (400)', async () => {
    expect((await generate({ ...settings, rooms: [{ name: 'H12' }] })).status).toBe(400);
    expect((await generate({ ...settings, rooms: [{ name: 'H12', capacity: 5 }, { name: 'h12', capacity: 3 }] })).status).toBe(400);
  });
});

describe('publish notification', () => {
  beforeEach(() => {
    installWorld();
    notifyEvent.mockClear();
  });

  it('tells the students with an exam that the timetable is published', async () => {
    const schedule = (await generate()).body.data;
    const res = await request(app)
      .post(`${BASE}/${schedule.id}/publish`)
      .set('Authorization', asCoordinator())
      .send({ acceptClashes: true });
    expect(res.status).toBe(200);
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    const [key, payload] = notifyEvent.mock.calls[0];
    expect(key).toBe('examSchedule.published');
    expect(payload.users.length).toBeGreaterThan(0);
    expect(payload.termLabel).toBe('Winter 2026/2027');
  });

  it('sends nothing when publishing is refused', async () => {
    db.examSchedules = [];
    await request(app).post(`${BASE}/${'0'.repeat(24)}/publish`).set('Authorization', asCoordinator()).send({});
    expect(notifyEvent).not.toHaveBeenCalled();
  });
});

describe('GET /api/exam-schedules/terms', () => {
  beforeEach(() => installWorld());

  it('lists every term newest first with its exam timetable status, for both staff roles', async () => {
    Term.find.mockReturnValue(
      chain([
        { _id: 'a'.repeat(24), academicYear: '2026/2027', season: 'Winter' },
        { _id: 'b'.repeat(24), academicYear: '2026/2027', season: 'Spring' },
        { _id: 'c'.repeat(24), academicYear: '2025/2026', season: 'Summer' },
      ]),
    );
    db.examSchedules = [{ _id: 'd'.repeat(24), term: 'a'.repeat(24), status: 'published', exams: [] }];
    for (const token of [asCoordinator(), asAdministrator()]) {
      const res = await request(app).get(`${BASE}/terms`).set('Authorization', token);
      expect(res.status).toBe(200);
      expect(res.body.data.map((t) => [t.season, t.examStatus])).toEqual([
        ['Spring', null],
        ['Winter', 'published'],
        ['Summer', null],
      ]);
    }
    expect((await request(app).get(`${BASE}/terms`).set('Authorization', asStudent(1))).status).toBe(403);
  });
});
