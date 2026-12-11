import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ExamSchedule from '../src/models/ExamSchedule.js';
import { notifyEvent } from '../src/services/notification.service.js';
import { IDS, asCoordinator, db, installWorld } from './helpers/examScheduleWorld.js';

// Final exam timetable rules checked end to end through /api/exam-schedules (Sprint 3): no shared-student exams in one
// slot, the same-day rule and its report, the exam window, who is counted, and who hears about publishing.
// The endpoint basics (access, validation, moves, export) are in examSchedule.test.js.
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
const PERIODS = [
  { startTime: '09:00', endTime: '11:00' },
  { startTime: '12:30', endTime: '14:30' },
];
const generate = (body) =>
  request(app)
    .post(`${BASE}/generate`)
    .set('Authorization', asCoordinator())
    .send({ term: IDS.term, periods: PERIODS, seed: 7, ...body });
const publish = (id, body = {}) => request(app).post(`${BASE}/${id}/publish`).set('Authorization', asCoordinator()).send(body);

const id24 = (prefix, n) => `${prefix}${String(n).padStart(23, '0')}`;
const EXTRA = 8; // extra courses X 801..X 808, all with a final exam

// A busier term on top of the shared world: 8 more courses and 24 advising students (ready for review), each taking
// four of them in overlapping combinations, so many courses share students.
function addBusyTerm() {
  for (let c = 0; c < EXTRA; c += 1) {
    db.offerings.push({
      _id: id24('f', 100 + c),
      term: IDS.term,
      course: { _id: id24('e', 100 + c), code: `X ${801 + c}`, name: `Extra ${c + 1}`, lectureHours: 2, tutorialHours: 2, labHours: 0 },
    });
  }
  for (let n = 0; n < 24; n += 1) {
    const sid = id24('b', 100 + n);
    db.students.push({
      _id: sid,
      studentId: `61-2${String(n).padStart(4, '0')}`,
      user: { _id: id24('9', 100 + n), fullName: `Busy ${n}`, role: 'advising_student', isActive: true },
    });
    const picks = [n, n + 1, n + 3, n + 5].map((k) => id24('f', 100 + (k % EXTRA)));
    if (n % 4 === 0) picks.push(IDS.offerings.csen701);
    db.advising.push({
      _id: id24('6', 100 + n),
      student: sid,
      term: IDS.term,
      status: 'ready_for_review',
      entries: picks.map((offering) => ({ offering })),
    });
  }
}

// Every counted student's exams in the saved timetable, from the same enrolments the generator read.
function examsPerStudent(schedule) {
  const byOffering = new Map(schedule.exams.map((exam) => [exam.offeringId, exam]));
  const lists = [];
  for (const advising of db.advising.filter((a) => a.status === 'ready_for_review')) {
    lists.push(advising.entries.map((e) => byOffering.get(e.offering)).filter(Boolean));
  }
  const template = db.templates.find((t) => t._id === IDS.templatePublished);
  lists.push(template.courses.map((c) => byOffering.get(c.offering)).filter(Boolean)); // s1
  return lists.map((list) => [...new Map(list.map((exam) => [exam.id, exam])).values()]);
}
const day = (exam) => exam.date.slice(0, 10);

beforeEach(() => {
  vi.clearAllMocks();
  installWorld();
});

describe('generated timetable', () => {
  it('never puts two exams that share a student in the same slot', async () => {
    addBusyTerm();
    const res = await generate({ startDate: '2027-01-09', endDate: '2027-01-28', excludedWeekdays: ['Friday'] });
    expect(res.status).toBe(200);
    const schedule = res.body.data;
    expect(schedule.exams).toHaveLength(3 + EXTRA);
    expect(schedule.summary).toMatchObject({ clashes: 0, feasible: true });
    for (const exams of examsPerStudent(schedule)) {
      const slots = exams.map((exam) => `${day(exam)}|${exam.period}`);
      expect(new Set(slots).size).toBe(slots.length);
    }
  });

  it('gives no student two exams on one day when there are enough days', async () => {
    addBusyTerm();
    const schedule = (await generate({ startDate: '2027-01-09', endDate: '2027-01-28', excludedWeekdays: ['Friday'] })).body
      .data;
    expect(schedule.summary.sameDay).toBe(0);
    for (const exams of examsPerStudent(schedule)) {
      const days = exams.map(day);
      expect(new Set(days).size).toBe(days.length);
    }
    const report = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=sameDay`).set('Authorization', asCoordinator());
    expect(report.body.data.items).toEqual([]);
  });

  it('reports the same-day students when the days run out, in the summary and the conflict list', async () => {
    // One day, two periods, three exams: clash-free only with CSEN 701 alone in one period, so s1 (701 + 702) and
    // s3 (701 + DMET 703) each sit two exams that day.
    const schedule = (await generate({ startDate: '2027-01-09', endDate: '2027-01-09' })).body.data;
    expect(schedule.summary).toMatchObject({ clashes: 0, sameDay: 2, studentsAffected: expect.objectContaining({ sameDay: 2 }) });
    const res = await request(app).get(`${BASE}/${schedule.id}/conflicts?type=sameDay`).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(res.body.data.meta.total).toBe(2);
    expect(res.body.data.items.map((i) => i.studentId)).toEqual(['61-10001', '61-10003']);
    for (const item of res.body.data.items) {
      expect(new Set(item.exams.map((e) => e.date)).size).toBe(1);
      expect(new Set(item.exams.map((e) => e.period)).size).toBe(2);
    }
  });

  it('keeps every exam inside the window and off the days off and the holidays', async () => {
    addBusyTerm();
    const holidays = ['2027-01-11', '2027-01-12'];
    const schedule = (
      await generate({
        startDate: '2027-01-10',
        endDate: '2027-01-24',
        excludedWeekdays: ['Friday', 'Saturday'],
        excludedDates: holidays,
      })
    ).body.data;
    expect(schedule.exams.length).toBeGreaterThan(0);
    for (const exam of schedule.exams) {
      expect(day(exam) >= '2027-01-10' && day(exam) <= '2027-01-24').toBe(true);
      expect([5, 6]).not.toContain(new Date(exam.date).getUTCDay());
      expect(holidays).not.toContain(day(exam));
    }
  });
});

describe('who is counted', () => {
  it('leaves out an inactive student, and counts them once they are active again', async () => {
    const before = (await generate({ startDate: '2027-01-09', endDate: '2027-01-16' })).body.data;
    expect(before.summary.studentsCounted).toBe(2);
    expect(before.exams.find((e) => e.courseCode === 'CSEN 701').studentCount).toBe(2);

    db.students.find((s) => s._id === IDS.s(6)).user.isActive = true; // s6 has the published template
    const after = (await generate({ startDate: '2027-01-09', endDate: '2027-01-16' })).body.data;
    expect(after.summary).toMatchObject({ studentsCounted: 3, normalStudents: 2 });
    expect(after.exams.find((e) => e.courseCode === 'CSEN 701').studentCount).toBe(3);
  });

  it('builds exams only from counted schedules: no exam for a course only an advising draft takes', async () => {
    // CSEN 702 is in s1's published template and s4's advising draft; without s1 only the draft is left.
    db.schedules = db.schedules.filter((s) => s.student !== IDS.s(1));
    const schedule = (await generate({ startDate: '2027-01-09', endDate: '2027-01-16' })).body.data;
    expect(schedule.exams.map((e) => e.courseCode)).not.toContain('CSEN 702');
    expect(schedule.summary.draftsSkipped).toBe(2);
  });
});

describe('publish notification', () => {
  it('notifies exactly the counted students with an exam, after the timetable is saved as published', async () => {
    let statusWhenNotified;
    notifyEvent.mockImplementation(async () => {
      statusWhenNotified = db.examSchedules[0].status;
    });
    const schedule = (await generate({ startDate: '2027-01-09', endDate: '2027-01-16' })).body.data;
    expect((await publish(schedule.id)).status).toBe(200);
    expect(notifyEvent).toHaveBeenCalledTimes(1);
    const [key, payload] = notifyEvent.mock.calls[0];
    expect(key).toBe('examSchedule.published');
    // s1 (published template) and s3 (advising, ready for review); not the inactive s6 or the uncounted students
    expect(payload.users.map(String).sort()).toEqual([IDS.u(1), IDS.u(3)].sort());
    expect(payload).toMatchObject({ actor: IDS.coordinator, requestId: schedule.id });
    expect(statusWhenNotified).toBe('published');
  });

  it('sends nothing while clashes block publishing, and once when they are accepted', async () => {
    const schedule = (await generate({ startDate: '2027-01-09', endDate: '2027-01-09', periods: [PERIODS[0]] })).body.data;
    expect(schedule.summary.clashes).toBeGreaterThan(0);
    expect((await publish(schedule.id)).status).toBe(409);
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(db.examSchedules[0].status).toBe('draft');
    expect((await publish(schedule.id, { acceptClashes: true })).status).toBe(200);
    expect(notifyEvent).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the timetable is unpublished', async () => {
    const schedule = (await generate({ startDate: '2027-01-09', endDate: '2027-01-16' })).body.data;
    await publish(schedule.id);
    notifyEvent.mockClear();
    const res = await request(app).post(`${BASE}/${schedule.id}/unpublish`).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    expect(notifyEvent).not.toHaveBeenCalled();
    expect(ExamSchedule.findOneAndUpdate).toHaveBeenCalled();
  });
});
