import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import ScheduleActivity from '../src/models/ScheduleActivity.js';
import { recordScheduleActivity, EXPORT_ROW_LIMIT, exportScheduleActivity } from '../src/services/scheduleActivity.service.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-081/082 write the log through recordScheduleActivity; REQ-123/124 list it. No database: models are mocked.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findById: vi.fn(), findOne: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/ScheduleActivity.js', () => ({
  default: { countDocuments: vi.fn(), create: vi.fn(), find: vi.fn() },
}));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));

const IDS = {
  student: 'aaaaaaaaaaaaaaaaaaaaaaa1',
  studentUser: 'aaaaaaaaaaaaaaaaaaaaaaa2',
  schedule: 'bbbbbbbbbbbbbbbbbbbbbbb1',
  term: 'ccccccccccccccccccccccc1',
  advisor: 'ddddddddddddddddddddddd1',
  coordinator: 'ddddddddddddddddddddddd2',
  row: 'eeeeeeeeeeeeeeeeeeeeeee1',
};
const LIST = '/api/schedule-activity';
const EXPORT = '/api/schedule-activity/export';

// A query chain: every method returns the chain; awaiting it (or lean()) resolves the value.
const chain = (value) => {
  const query = {};
  for (const method of ['select', 'populate', 'sort', 'skip', 'limit']) query[method] = vi.fn(() => query);
  query.lean = vi.fn(async () => value);
  query.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return query;
};

const tokenFor = (role, _id = IDS.coordinator) => {
  const user = { _id, role, fullName: 'Karim Coordinator', email: 'karim@guc.edu.eg', isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};

const advisor = { _id: IDS.advisor, fullName: 'Hana Adel', email: 'hana.adel@guc.edu.eg', role: 'advisor' };
const schedule = { _id: IDS.schedule, student: IDS.student, term: IDS.term };
const profile = { _id: IDS.student, studentId: '64-10001', user: { _id: IDS.studentUser, fullName: 'Ahmed Hassan' } };
const storedRow = {
  _id: IDS.row,
  student: profile,
  studentId: '64-10001',
  action: 'reopened',
  version: 2,
  staffName: 'Karim Coordinator',
  staffEmail: 'karim@guc.edu.eg',
  staffRole: 'coordinator',
  reason: 'Extra hours changed the load',
  createdAt: '2026-11-01T10:00:00.000Z',
};
const listFilter = () => ScheduleActivity.find.mock.calls.at(-1)[0];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Student.findById.mockReturnValue(chain({ _id: IDS.student, studentId: '64-10001' }));
  Student.findOne.mockImplementation((filter) =>
    chain(filter._id === IDS.student || filter.studentId === '64-10001' ? profile : null),
  );
  ScheduleActivity.countDocuments.mockResolvedValue(0);
  ScheduleActivity.create.mockImplementation(async (doc) => ({ _id: IDS.row, ...doc }));
  ScheduleActivity.find.mockImplementation(() => chain([storedRow]));
});
afterEach(() => vi.restoreAllMocks());

describe('recordScheduleActivity (REQ-081/082)', () => {
  it('snapshots the student ID and the staff member, and writes version 1 for the first processing', async () => {
    const row = await recordScheduleActivity({ schedule, action: 'processed', performedBy: advisor });
    expect(row).toMatchObject({ _id: IDS.row });
    expect(ScheduleActivity.create).toHaveBeenCalledWith({
      student: IDS.student,
      studentId: '64-10001',
      term: IDS.term,
      schedule: IDS.schedule,
      action: 'processed',
      version: 1,
      performedBy: IDS.advisor,
      staffName: 'Hana Adel',
      staffEmail: 'hana.adel@guc.edu.eg',
      staffRole: 'advisor',
    });
    expect(ScheduleActivity.countDocuments).toHaveBeenCalledWith({ schedule: IDS.schedule, action: 'reopened' });
  });

  it('loads the staff fields when only a user id is given', async () => {
    User.findById.mockReturnValue(chain(advisor));
    await recordScheduleActivity({ schedule, action: 'processed', performedBy: IDS.advisor });
    expect(User.findById).toHaveBeenCalledWith(IDS.advisor, 'fullName email role');
    expect(ScheduleActivity.create.mock.calls[0][0]).toMatchObject({ staffName: 'Hana Adel', staffRole: 'advisor' });
  });

  it('numbers versions: a reopening opens the next version, processing keeps the current one', async () => {
    ScheduleActivity.countDocuments.mockResolvedValue(1); // one earlier reopening: the schedule is on version 2
    await recordScheduleActivity({ schedule, action: 'processed', performedBy: advisor });
    expect(ScheduleActivity.create.mock.calls[0][0].version).toBe(2);

    await recordScheduleActivity({ schedule, action: 'reopened', performedBy: advisor, reason: '  New load  ' });
    expect(ScheduleActivity.create.mock.calls[1][0]).toMatchObject({ version: 3, reason: 'New load' });

    ScheduleActivity.countDocuments.mockResolvedValue(0);
    await recordScheduleActivity({ schedule, action: 'reopened', performedBy: advisor, reason: 'First reopening' });
    expect(ScheduleActivity.create.mock.calls[2][0].version).toBe(2);
  });

  it('returns null without throwing when a reopening has no reason', async () => {
    await expect(recordScheduleActivity({ schedule, action: 'reopened', performedBy: advisor })).resolves.toBeNull();
    await expect(
      recordScheduleActivity({ schedule, action: 'reopened', performedBy: advisor, reason: '   ' }),
    ).resolves.toBeNull();
    expect(ScheduleActivity.create).not.toHaveBeenCalled();
  });

  it('never throws on a database error, an unknown action or missing input', async () => {
    ScheduleActivity.create.mockRejectedValue(new Error('connection lost'));
    await expect(recordScheduleActivity({ schedule, action: 'processed', performedBy: advisor })).resolves.toBeNull();
    ScheduleActivity.countDocuments.mockRejectedValue(new Error('timeout'));
    await expect(recordScheduleActivity({ schedule, action: 'processed', performedBy: advisor })).resolves.toBeNull();
    await expect(recordScheduleActivity({ schedule, action: 'deleted', performedBy: advisor })).resolves.toBeNull();
    await expect(recordScheduleActivity()).resolves.toBeNull();
    expect(console.error).toHaveBeenCalled();
  });
});

describe('ScheduleActivity model', () => {
  it('requires a reason for reopened and accepts processed without one', async () => {
    const { default: Model } = await vi.importActual('../src/models/ScheduleActivity.js');
    const base = {
      student: IDS.student,
      studentId: '64-10001',
      schedule: IDS.schedule,
      version: 1,
      performedBy: IDS.advisor,
      staffName: 'Hana Adel',
      staffEmail: 'hana.adel@guc.edu.eg',
      staffRole: 'advisor',
    };
    const errorsOf = (doc) => doc.validate().then(() => ({}), (error) => error.errors);
    expect(await errorsOf(new Model({ ...base, action: 'processed' }))).toEqual({});
    expect((await errorsOf(new Model({ ...base, action: 'reopened' }))).reason).toBeDefined();
    expect((await errorsOf(new Model({ ...base, action: 'reopened', version: 0, reason: 'x' }))).version).toBeDefined();
  });
});

describe('GET /api/schedule-activity (REQ-123/124)', () => {
  it('requires a login (401)', async () => {
    expect((await request(app).get(LIST)).status).toBe(401);
  });

  it.each(['advisor', 'normal_student', 'advising_student'])('forbids the %s role (403)', async (role) => {
    const res = await request(app).get(LIST).set('Authorization', tokenFor(role));
    expect(res.status).toBe(403);
  });

  it.each(['coordinator', 'administrator'])('lets the %s read one page, newest first', async (role) => {
    ScheduleActivity.countDocuments.mockResolvedValue(1);
    const res = await request(app).get(LIST).set('Authorization', tokenFor(role));
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(res.body.data.items).toEqual([
      {
        id: IDS.row,
        student: { id: IDS.student, studentId: '64-10001', fullName: 'Ahmed Hassan' },
        action: 'reopened',
        version: 2,
        staffName: 'Karim Coordinator',
        staffEmail: 'karim@guc.edu.eg',
        staffRole: 'coordinator',
        reason: 'Extra hours changed the load',
        createdAt: '2026-11-01T10:00:00.000Z',
      },
    ]);
    expect(res.body.data.student).toBeUndefined();
    expect(ScheduleActivity.find.mock.results.at(-1).value.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
  });

  it('falls back to null when a row has no reason or its student has no user', async () => {
    ScheduleActivity.find.mockImplementation(() =>
      chain([{ ...storedRow, action: 'processed', reason: undefined, student: { _id: IDS.student, studentId: '64-10001' } }]),
    );
    const res = await request(app).get(LIST).set('Authorization', tokenFor('coordinator'));
    expect(res.body.data.items[0]).toMatchObject({ reason: null, student: { fullName: null } });
  });

  it('pages with ?page and ?limit', async () => {
    ScheduleActivity.countDocuments.mockResolvedValue(45);
    const res = await request(app).get(LIST).query({ page: 3, limit: 20 }).set('Authorization', tokenFor('coordinator'));
    expect(res.body.data.meta).toEqual({ page: 3, limit: 20, total: 45, pages: 3 });
    const query = ScheduleActivity.find.mock.results.at(-1).value;
    expect(query.skip).toHaveBeenCalledWith(40);
    expect(query.limit).toHaveBeenCalledWith(20);
  });

  it('filters by action and by date range', async () => {
    const res = await request(app)
      .get(LIST)
      .query({ action: 'reopened', from: '2026-10-01T00:00:00Z', to: '2026-10-31T23:59:59Z' })
      .set('Authorization', tokenFor('coordinator'));
    expect(res.status).toBe(200);
    expect(listFilter()).toEqual({
      action: 'reopened',
      createdAt: { $gte: new Date('2026-10-01T00:00:00Z'), $lte: new Date('2026-10-31T23:59:59Z') },
    });
  });

  it('accepts only one end of the date range', async () => {
    await request(app).get(LIST).query({ to: '2026-10-31' }).set('Authorization', tokenFor('coordinator'));
    expect(listFilter()).toEqual({ createdAt: { $lte: new Date('2026-10-31') } });
  });

  it('rejects an end date before the start date (400 on "to")', async () => {
    const res = await request(app)
      .get(LIST)
      .query({ from: '2026-10-31', to: '2026-10-01' })
      .set('Authorization', tokenFor('coordinator'));
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: 'to', message: 'End date must be on or after the start date' }]);
  });

  it.each([
    ['student GUC ID', '64-10001', { studentId: '64-10001' }],
    ['student _id', IDS.student, { _id: IDS.student }],
  ])('filters by %s and labels the view', async (_label, value, lookup) => {
    const res = await request(app).get(LIST).query({ student: value }).set('Authorization', tokenFor('coordinator'));
    expect(res.status).toBe(200);
    expect(Student.findOne).toHaveBeenCalledWith(lookup);
    expect(listFilter()).toEqual({ student: IDS.student });
    expect(res.body.data.student).toEqual({ id: IDS.student, studentId: '64-10001', fullName: 'Ahmed Hassan' });
  });

  it('returns no items for a page past the end', async () => {
    ScheduleActivity.countDocuments.mockResolvedValue(1);
    ScheduleActivity.find.mockImplementation(() => chain([]));
    const res = await request(app).get(LIST).query({ page: 9 }).set('Authorization', tokenFor('coordinator'));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ items: [], meta: { page: 9, limit: 20, total: 1, pages: 1 } });
  });

  it('replies 404 for an unknown student', async () => {
    const res = await request(app).get(LIST).query({ student: '99-99999' }).set('Authorization', tokenFor('coordinator'));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Student not found');
    expect(ScheduleActivity.find).not.toHaveBeenCalled();
  });

  it.each([
    { student: 'abc' },
    { action: 'deleted' },
    { from: 'yesterday' },
    { to: 'not-a-date' },
    { limit: 500 },
    { page: 0 },
    { unknownKey: '1' },
  ])('rejects bad query %o (400)', async (query) => {
    const res = await request(app).get(LIST).query(query).set('Authorization', tokenFor('coordinator'));
    expect(res.status).toBe(400);
    expect(ScheduleActivity.find).not.toHaveBeenCalled();
  });
});

describe('GET /api/schedule-activity ?q= (REQ-125)', () => {
  const search = (query) => request(app).get(LIST).query(query).set('Authorization', tokenFor('coordinator'));

  it('matches the student ID, staff name or staff email, case-insensitive and literal', async () => {
    const res = await search({ q: '  a.b  ' });
    expect(res.status).toBe(200);
    const { $or } = listFilter();
    expect($or.map((clause) => Object.keys(clause)[0])).toEqual(['studentId', 'staffName', 'staffEmail']);
    for (const clause of $or) {
      const pattern = Object.values(clause)[0];
      expect(pattern).toBeInstanceOf(RegExp);
      expect(pattern.source).toBe('a\\.b');
      expect(pattern.flags).toBe('i');
      expect(pattern.test('xA.By')).toBe(true);
      expect(pattern.test('axb')).toBe(false);
    }
  });

  it.each(['', '   '])('ignores a blank search (%j)', async (q) => {
    const res = await search({ q });
    expect(res.status).toBe(200);
    expect(listFilter()).toEqual({});
  });

  it('rejects a search longer than 100 characters (400)', async () => {
    const res = await search({ q: 'x'.repeat(101) });
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('q');
    expect(ScheduleActivity.find).not.toHaveBeenCalled();
  });

  it('combines the search with the other filters', async () => {
    await search({ q: 'karim@guc', action: 'processed' });
    expect(listFilter()).toMatchObject({ action: 'processed', $or: expect.any(Array) });
    expect(listFilter().$or[2].staffEmail.test('KARIM@guc.edu.eg')).toBe(true);
  });
});

describe('GET /api/schedule-activity/export (REQ-126)', () => {
  const download = (query = {}, role = 'coordinator') =>
    request(app).get(EXPORT).query(query).set('Authorization', tokenFor(role));
  const lines = (res) => res.text.replace(/^\uFEFF/, '').split('\r\n');

  it('requires a login (401)', async () => {
    expect((await request(app).get(EXPORT)).status).toBe(401);
  });

  it.each(['advisor', 'normal_student', 'advising_student'])('forbids the %s role (403)', async (role) => {
    expect((await download({}, role)).status).toBe(403);
    expect(ScheduleActivity.find).not.toHaveBeenCalled();
  });

  it.each(['coordinator', 'administrator'])('sends the %s a CSV download', async (role) => {
    const res = await download({}, role);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="schedule-activity-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text.startsWith('\uFEFF')).toBe(true);
  });

  it('writes the header row and formats each entry in Cairo time', async () => {
    ScheduleActivity.find.mockImplementation(() =>
      chain([
        storedRow,
        { ...storedRow, action: 'processed', version: 1, staffRole: 'advisor', reason: undefined, student: { _id: IDS.student, studentId: '64-10001' } },
      ]),
    );
    const res = await download();
    expect(lines(res)).toEqual([
      'Date and time,Student ID,Student name,Action,Version,Staff name,Staff email,Staff role,Reason',
      '2026-11-01 12:00,64-10001,Ahmed Hassan,Reopened,2,Karim Coordinator,karim@guc.edu.eg,Coordinator,Extra hours changed the load',
      '2026-11-01 12:00,64-10001,,Processed,1,Karim Coordinator,karim@guc.edu.eg,Advisor,',
      '',
    ]);
  });

  it('exports every match newest first, capped at EXPORT_ROW_LIMIT, with no paging', async () => {
    await download();
    const query = ScheduleActivity.find.mock.results.at(-1).value;
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(query.limit).toHaveBeenCalledWith(EXPORT_ROW_LIMIT);
    expect(EXPORT_ROW_LIMIT).toBe(5000);
    expect(query.skip).not.toHaveBeenCalled();
  });

  it('applies the same filters and search as the list', async () => {
    const res = await download({ student: '64-10001', action: 'reopened', from: '2026-10-01T00:00:00Z', q: 'hana' });
    expect(res.status).toBe(200);
    expect(listFilter()).toMatchObject({
      student: IDS.student,
      action: 'reopened',
      createdAt: { $gte: new Date('2026-10-01T00:00:00Z') },
    });
    expect(listFilter().$or[1].staffName.test('Hana Adel')).toBe(true);
  });

  it.each([{ page: 1 }, { limit: 20 }, { q: 'x'.repeat(101) }, { action: 'deleted' }])('rejects %o (400 JSON)', async (query) => {
    const res = await download(query);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(ScheduleActivity.find).not.toHaveBeenCalled();
  });

  it('rejects an end date before the start date (400)', async () => {
    const res = await download({ from: '2026-10-31', to: '2026-10-01' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: 'to', message: 'End date must be on or after the start date' }]);
  });

  it('replies 404 JSON for an unknown student', async () => {
    const res = await download({ student: '99-99999' });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Student not found');
    expect(ScheduleActivity.find).not.toHaveBeenCalled();
  });
});
describe('REQ-125/126 edge cases (tester)', () => {
  const as = (url, query) => request(app).get(url).query(query).set('Authorization', tokenFor('coordinator'));
  const lines = (res) => res.text.replace(/^\uFEFF/, '').split('\r\n');

  it.each(['.*', '(', '\\', 'a+b?', '[x]'])('treats regex specials in %j literally', async (q) => {
    expect((await as(LIST, { q })).status).toBe(200);
    const pattern = listFilter().$or[1].staffName;
    expect(pattern.test(`x${q}y`)).toBe(true);
    if (q === '.*') expect(pattern.test('anything')).toBe(false);
  });

  it('matches Arabic names and trims surrounding spaces', async () => {
    expect((await as(LIST, { q: '  كريم  ' })).status).toBe(200);
    expect(listFilter().$or[1].staffName.source).toBe('كريم');
    expect(listFilter().$or[1].staffName.test('كريم عادل')).toBe(true);
  });

  it('accepts exactly 100 characters', async () => {
    expect((await as(LIST, { q: 'x'.repeat(100) })).status).toBe(200);
    expect((await as(EXPORT, { q: 'x'.repeat(100) })).status).toBe(200);
  });

  it('ANDs the search with the student param', async () => {
    await as(LIST, { student: '64-10001', q: 'karim' });
    expect(listFilter()).toMatchObject({ student: IDS.student, $or: expect.any(Array) });
  });

  it('exports a header-only CSV (200) when nothing matches', async () => {
    ScheduleActivity.find.mockImplementation(() => chain([]));
    const res = await as(EXPORT, { q: 'nobody' });
    expect(res.status).toBe(200);
    expect(lines(res)).toEqual(['Date and time,Student ID,Student name,Action,Version,Staff name,Staff email,Staff role,Reason', '']);
  });

  it('quotes a multi-line reason and neutralises formula-like staff names, leaving the version a number', async () => {
    ScheduleActivity.find.mockImplementation(() =>
      chain([{ ...storedRow, staffName: '=HYPERLINK("x")', staffEmail: '-5', version: 3, reason: 'Load, "heavy"\nsecond line' }]),
    );
    const res = await as(EXPORT, {});
    const body = res.text.replace(/^\uFEFF/, '');
    expect(body).toContain(`,Reopened,3,"'=HYPERLINK(""x"")",'-5,Coordinator,"Load, ""heavy""\nsecond line"\r\n`);
  });

  it('dates the file name in Cairo time near midnight UTC', async () => {
    const { fileName } = await exportScheduleActivity({}, new Date('2026-11-13T22:30:00Z'));
    expect(fileName).toBe('schedule-activity-2026-11-14.csv');
  });
});
