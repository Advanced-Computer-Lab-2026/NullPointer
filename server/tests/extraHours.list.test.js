import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Student from '../src/models/Student.js';
import { IDS, world, chain, storedRequest, asAdvisor, asCoordinator, asStudent, tokenFor } from './helpers/extraHoursWorld.js';

// REQ-084 list, REQ-085 search by student ID, REQ-086 filters, REQ-095 who sees which requests and their history.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn(), find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AcademicRecord.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), countDocuments: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({ findTermById: vi.fn(), findOpenAdvisingTerm: vi.fn() }));
vi.mock('../src/services/notification.service.js', () => ({ notifyEvent: vi.fn() }));
vi.mock('../src/services/workflowState.service.js', () => ({ recomputeWorkflowState: vi.fn() }));
vi.mock('../src/utils/transaction.js', () => ({ runInTransaction: (fn) => fn(null) }));

const LIST = '/api/extra-hours';
const listFilter = () => ExtraHoursRequest.find.mock.calls.at(-1)[0];

beforeEach(() => {
  vi.clearAllMocks();
  world({ requests: [storedRequest()] });
});

describe('GET /api/extra-hours (REQ-084)', () => {
  it('returns one page of requests with student, advisor, courses, cost, status, settlement and history', async () => {
    const res = await request(app).get(LIST).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(res.body.data.items[0]).toMatchObject({
      id: IDS.request,
      student: { studentId: '64-10001', fullName: 'Ahmed Hassan' },
      advisor: { id: IDS.advisor, fullName: 'Hana Adel' },
      term: { id: IDS.term, label: 'Winter 2026/2027' },
      courses: [{ courseId: IDS.newCourse, courseCode: 'CSEN 601', hours: 3, isRepeat: false, rate: 800, subtotal: 2400 }],
      totalHours: 3,
      totalCost: 2400,
      status: 'pending',
      settlement: { status: null, option: null, method: null },
      history: [{ status: 'pending', by: { fullName: 'Hana Adel', role: 'advisor' }, note: '' }],
      canDecide: true,
      canWithdraw: false,
    });
  });

  it('pages with parsePage (?page, ?limit) and sorts newest first', async () => {
    ExtraHoursRequest.countDocuments.mockResolvedValue(45);
    const res = await request(app).get(LIST).query({ page: 2, limit: 20 }).set('Authorization', asCoordinator());
    expect(res.body.data.meta).toEqual({ page: 2, limit: 20, total: 45, pages: 3 });
    const query = ExtraHoursRequest.find.mock.results.at(-1).value;
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(query.skip).toHaveBeenCalledWith(20);
    expect(query.limit).toHaveBeenCalledWith(20);
  });

  it('rejects a bad page or limit (400)', async () => {
    const res = await request(app).get(LIST).query({ limit: 500 }).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });
});

describe('search and filters (REQ-085, REQ-086)', () => {
  it('searches by a full or partial student ID', async () => {
    const res = await request(app).get(LIST).query({ studentId: '64-100' }).set('Authorization', asCoordinator());
    expect(res.status).toBe(200);
    const regex = Student.find.mock.calls.at(-1)[0].studentId;
    expect(regex.test('64-10001')).toBe(true);
    expect(regex.test('55-12345')).toBe(false);
    expect(listFilter().$and).toEqual([{ student: { $in: [IDS.student] } }]);
  });

  it('returns an empty page when no student has that ID', async () => {
    const res = await request(app).get(LIST).query({ studentId: '99-9' }).set('Authorization', asCoordinator());
    expect(res.body.data).toEqual({ items: [], meta: { page: 1, limit: 20, total: 0, pages: 0 } });
    expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
  });

  it('rejects a student ID with letters or symbols (400)', async () => {
    const res = await request(app).get(LIST).query({ studentId: '64-1.*' }).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });

  it('filters by requesting advisor, decision, settlement option, settlement status and term, all together', async () => {
    await request(app)
      .get(LIST)
      .query({
        advisorId: IDS.advisor,
        status: 'approved',
        settlementOption: 'pay_now',
        settlementStatus: 'paid',
        termId: IDS.term,
      })
      .set('Authorization', asCoordinator());
    expect(listFilter()).toEqual({
      requestedBy: IDS.advisor,
      status: 'approved',
      'settlement.option': 'pay_now',
      'settlement.status': 'paid',
      term: IDS.term,
    });
  });

  it('finds requests whose settlement has not started', async () => {
    await request(app).get(LIST).query({ settlementStatus: 'not_started' }).set('Authorization', asCoordinator());
    expect(listFilter()).toEqual({ 'settlement.status': null });
  });

  it.each([{ status: 'maybe' }, { settlementOption: 'cash' }, { settlementStatus: 'settled' }, { advisorId: 'x' }])(
    'rejects an unknown filter value %o (400)',
    async (query) => {
      const res = await request(app).get(LIST).query(query).set('Authorization', asCoordinator());
      expect(res.status).toBe(400);
    },
  );
});

describe('who sees which requests (REQ-095)', () => {
  it("shows an Advisor their assigned students' requests and the ones they made", async () => {
    const res = await request(app).get(LIST).set('Authorization', asAdvisor());
    expect(res.status).toBe(200);
    expect(listFilter()).toEqual({ $or: [{ student: { $in: [IDS.student] } }, { requestedBy: IDS.advisor }] });
    expect(res.body.data.items[0]).toMatchObject({ canDecide: false, canWithdraw: true });
  });

  it('shows an advising student only their own requests, ignoring a student ID search', async () => {
    const res = await request(app).get(LIST).query({ studentId: '64-10002' }).set('Authorization', asStudent());
    expect(res.status).toBe(200);
    expect(listFilter()).toEqual({ student: IDS.student });
    expect(res.body.data.items[0]).toMatchObject({ canDecide: false, canWithdraw: false });
  });

  it('shows nothing to an advising student without a student profile', async () => {
    Student.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(LIST).set('Authorization', asStudent());
    expect(res.body.data.items).toEqual([]);
  });

  it('refuses normal students and administrators (403)', async () => {
    for (const role of ['normal_student', 'administrator']) {
      const res = await request(app).get(LIST).set('Authorization', tokenFor(role, '64b000000000000000000099'));
      expect(res.status).toBe(403);
    }
  });
});

describe('GET /api/extra-hours/:id (REQ-095)', () => {
  it('returns one request with its history oldest first', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(
      chain(
        storedRequest({
          status: 'approved',
          responseNote: 'OK',
          settlement: { status: 'paid', option: 'pay_now', method: 'wallet' },
          history: [
            { status: 'paid', by: { fullName: 'Ahmed Hassan', role: 'advising_student' }, at: new Date('2026-11-03') },
            { status: 'pending', by: { fullName: 'Hana Adel', role: 'advisor' }, at: new Date('2026-11-01') },
            { status: 'approved', by: { fullName: 'Karim', role: 'coordinator' }, at: new Date('2026-11-02'), note: 'OK' },
            { status: 'awaiting_payment_choice', at: new Date('2026-11-02') },
          ],
        }),
      ),
    );
    const res = await request(app).get(`${LIST}/${IDS.request}`).set('Authorization', asCoordinator());

    expect(res.status).toBe(200);
    expect(res.body.data.history.map((h) => h.status)).toEqual(['pending', 'approved', 'awaiting_payment_choice', 'paid']);
    expect(res.body.data.history[2].by).toBeNull();
    expect(res.body.data.settlement).toEqual({ status: 'paid', option: 'pay_now', method: 'wallet' });
  });

  it('names each course from the catalogue on the details page only', async () => {
    const query = chain(
      storedRequest({
        courses: [
          {
            course: { _id: IDS.newCourse, name: 'Computer Graphics' },
            courseCode: 'CSEN 601',
            hours: 3,
            isRepeat: false,
            rate: 800,
            subtotal: 2400,
          },
        ],
      }),
    );
    ExtraHoursRequest.findOne.mockReturnValue(query);
    const res = await request(app)
      .get(`${LIST}/${IDS.request}`)
      .set('Authorization', asCoordinator());

    expect(res.body.data.courses).toEqual([
      {
        courseId: IDS.newCourse,
        courseCode: 'CSEN 601',
        courseName: 'Computer Graphics',
        hours: 3,
        isRepeat: false,
        rate: 800,
        subtotal: 2400,
      },
    ]);
    expect(query.populate).toHaveBeenCalledWith(
      expect.arrayContaining([{ path: 'courses.course', select: 'name' }]),
    );
  });

  it('keeps the list light: no catalogue names on list rows', async () => {
    const res = await request(app).get(LIST).set('Authorization', asCoordinator());
    expect(res.body.data.items[0].courses[0].courseName).toBeNull();
    const query = ExtraHoursRequest.find.mock.results.at(-1).value;
    expect(query.populate.mock.calls.flat(2)).not.toContainEqual({
      path: 'courses.course',
      select: 'name',
    });
  });

  it('looks the request up inside the viewer scope, so others get 404', async () => {
    ExtraHoursRequest.findOne.mockReturnValue(chain(null));
    const res = await request(app).get(`${LIST}/${IDS.request}`).set('Authorization', asStudent());
    expect(res.status).toBe(404);
    expect(ExtraHoursRequest.findOne).toHaveBeenCalledWith({ student: IDS.student, _id: IDS.request });
  });

  it('returns 400 for an id that is not an id', async () => {
    const res = await request(app).get(`${LIST}/abc`).set('Authorization', asCoordinator());
    expect(res.status).toBe(400);
  });
});
