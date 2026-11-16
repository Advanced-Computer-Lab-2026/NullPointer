import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import {
  ADVISOR_ID,
  EXIT_EXAM_ID,
  OTHER_ADVISOR_ID,
  SPRING_TERM,
  STUDENT_ID,
  STUDENT_NUMBER,
  TERM_DOCS,
  WINTER_TERM,
  chain,
  draftPlan,
  extraHoursRequest,
  extraHoursStore,
  student,
  termLookup,
} from './helpers/graduationPlan.fixtures.js';

// REQ-106: a draft graduation plan is private. Only the advisor who created it gets it back; every other advisor sees
// no plan for the student. The same file tests the other reads of the plan page (REQ-103 and REQ-104): the remaining
// terms with their limits and the approved exit exam. Any advisor can read these for any advising student.
// Like the other route tests, the models are mocked, so no database is needed.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/GraduationPlan.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExitExamRequest.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({ default: { find: vi.fn() } }));

const BASE = '/api/graduation-plans';

const login = (role, userId = ADVISOR_ID) => {
  RevokedToken.exists.mockResolvedValue(null);
  const user = { _id: userId, role, isActive: true };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken({ ...user, email: 'x@guc.edu.eg', fullName: 'X' })}`;
};

const get = (path, auth) => {
  const call = request(app).get(`${BASE}${path}`);
  return auth ? call.set('Authorization', auth) : call;
};

// The draft of the test: GraduationPlan.findOne answers it only when the filter asks for it, like MongoDB.
let stored;

beforeEach(() => {
  vi.resetAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Student.findOne.mockReturnValue(chain(student));
  Term.findOne.mockReturnValue(chain(SPRING_TERM));
  ExitExamRequest.findOne.mockReturnValue(chain(null));
  ExtraHoursRequest.find.mockReturnValue(chain([]));
  stored = { ...draftPlan };
  GraduationPlan.findOne.mockImplementation((filter) =>
    chain(
      stored &&
        String(stored.student) === String(filter.student) &&
        String(stored.advisor) === String(filter.advisor) &&
        stored.status === filter.status
        ? stored
        : null,
    ),
  );
});

// Every read has the same access rules.
const accessRules = (path) => {
  it('401 without a login', async () => {
    const res = await get(path());
    expect(res.status).toBe(401);
  });

  it.each([ROLES.COORDINATOR, ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT])(
    '403 for a %s',
    async (role) => {
      const res = await get(path(), login(role));
      expect(res.status).toBe(403);
    },
  );

  it('404 for an unknown student', async () => {
    Student.findOne.mockReturnValue(chain(null));
    const res = await get(path('64-99999'), login(ROLES.ADVISOR));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Student not found');
  });

  it('400 for a student that is not an ID', async () => {
    const res = await get(path('not-a-student'), login(ROLES.ADVISOR));
    expect(res.status).toBe(400);
    expect(res.body.details[0].path).toBe('studentId');
  });

  it('403 for a user that is not an advising student', async () => {
    Student.findOne.mockReturnValue(
      chain({ ...student, user: { ...student.user, role: 'normal_student' } }),
    );
    const res = await get(path(), login(ROLES.ADVISOR));
    expect(res.status).toBe(403);
  });

  it('lets any advisor read, even for a student assigned to another advisor', async () => {
    const res = await get(path(), login(ROLES.ADVISOR, OTHER_ADVISOR_ID));
    expect(res.status).toBe(200);
  });
};

describe('GET /api/graduation-plans/draft/:studentId (REQ-106)', () => {
  const path = (studentId = STUDENT_NUMBER) => `/draft/${studentId}`;

  it('answers the draft this advisor saved for the student, so it can be edited', async () => {
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.plan).toMatchObject({ status: 'draft' });
    expect(res.body.data.plan.terms).toHaveLength(3);
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'draft',
    });
  });

  it('answers null to another advisor: a draft is private to its creator', async () => {
    const res = await get(path(), login(ROLES.ADVISOR, OTHER_ADVISOR_ID));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ plan: null });
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      advisor: OTHER_ADVISOR_ID,
      status: 'draft',
    });
  });

  it('answers null when there is no draft yet', async () => {
    stored = null;
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ plan: null });
  });

  it('answers the plan this advisor submitted when there is no draft, so it can be seen read-only (REQ-107)', async () => {
    stored = { ...draftPlan, status: 'submitted' };
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.data.plan).toMatchObject({ status: 'submitted' });
  });

  it('does not answer the submitted plan of another advisor', async () => {
    stored = { ...draftPlan, status: 'submitted' };
    const res = await get(path(), login(ROLES.ADVISOR, OTHER_ADVISOR_ID));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ plan: null });
  });

  it('answers the accepted plan to its owner, with its terms', async () => {
    stored = { ...draftPlan, status: 'accepted' };
    GraduationPlan.findOne.mockImplementation((filter) =>
      chain(filter.status === 'accepted' ? stored : null),
    );
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.data.plan).toMatchObject({ status: 'accepted' });
    expect(res.body.data.plan.terms).toHaveLength(3);
    expect(res.body.data.plan.hidden).toBeUndefined();
  });

  it('tells another advisor only that the student is closed: the accepted plan stays private', async () => {
    stored = { ...draftPlan, status: 'accepted', advisor: OTHER_ADVISOR_ID };
    GraduationPlan.findOne.mockImplementation((filter) =>
      chain(filter.status === 'accepted' ? stored : null),
    );
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.data.plan).toEqual({
      _id: String(draftPlan._id),
      status: 'accepted',
      terms: [],
      hidden: true,
    });
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'accepted',
    });
  });

  it('accepts a Student _id as well as a student ID', async () => {
    const res = await get(path(String(STUDENT_ID)), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(Student.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: String(STUDENT_ID) }),
    );
  });

  accessRules(path);
});

describe('GET /api/graduation-plans/terms/:studentId (REQ-103 and REQ-104)', () => {
  const path = (studentId = STUDENT_NUMBER) => `/terms/${studentId}`;
  const labels = (res) => res.body.data.terms.map((t) => `${t.season} ${t.semester}: ${t.limit}`);

  it('answers the remaining terms in order, each with its credit-hour limit', async () => {
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    // Spring is the latest term, so this year's Summer 8 is still ahead. Only the next 3 terms are offered.
    expect(labels(res)).toEqual(['Summer 8: 12', 'Winter 9: 24', 'Spring 10: 24']);
  });

  it("leaves out this year's Summer when the latest academic term is a Winter", async () => {
    Term.findOne.mockReturnValue(chain(WINTER_TERM));
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(labels(res)).toEqual(['Winter 9: 24', 'Spring 10: 24', 'Summer 10: 12']);
  });

  it('gives a student on probation the lower Winter and Spring limits', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, gpa: 3.9 }));
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(labels(res)).toEqual(['Summer 8: 12', 'Winter 9: 18', 'Spring 10: 18']);
  });

  describe('the extra hours of each term', () => {
    // The student is in Spring: the plan terms Summer 8, Winter 9 and Spring 10 are Summer 2026/2027, Winter 2027/2028
    // and Spring 2027/2028 (walking forward from the latest term). Their Term documents come from the fixtures.
    const withRequests = (requests, docs) => {
      Term.findOne.mockImplementation(termLookup(docs ? { docs } : {}));
      ExtraHoursRequest.find.mockImplementation(extraHoursStore(requests));
    };
    const limitsOf = async () => labels(await get(path(), login(ROLES.ADVISOR)));

    it('without a request every term keeps its own limit', async () => {
      withRequests([]);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('one request: its hours above the allowance are added to its own term', async () => {
      withRequests([extraHoursRequest({ term: TERM_DOCS.winter9, hoursAboveAllowance: 3 })]);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 27', 'Spring 10: 24']);
    });

    it('a deferred request counts like a paid one', async () => {
      withRequests([
        extraHoursRequest({
          term: TERM_DOCS.summer8,
          hoursAboveAllowance: 4,
          settlementStatus: 'deferred_to_next_installment',
        }),
      ]);
      expect(await limitsOf()).toEqual(['Summer 8: 16', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('two requests for one term: the largest hours above the allowance win, not their sum', async () => {
      withRequests([
        extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 2 }),
        extraHoursRequest({
          term: TERM_DOCS.summer8,
          hoursAboveAllowance: 5,
          settlementStatus: 'deferred_to_next_installment',
        }),
      ]);
      expect(await limitsOf()).toEqual(['Summer 8: 17', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('requests for different terms are added to their own terms', async () => {
      withRequests([
        extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 1 }),
        extraHoursRequest({ term: TERM_DOCS.spring10, hoursAboveAllowance: 6 }),
      ]);
      expect(await limitsOf()).toEqual(['Summer 8: 13', 'Winter 9: 24', 'Spring 10: 30']);
    });

    it.each([
      ['pending', null],
      ['approved', 'awaiting_payment_choice'],
      ['approved', 'failed'],
      ['approved', 'cancelled'],
      ['approved', 'refunded'],
      ['approved', null],
      ['rejected', null],
      ['withdrawn', null],
    ])('a %s request with settlement %s is not counted', async (status, settlementStatus) => {
      withRequests([
        extraHoursRequest({
          term: TERM_DOCS.summer8,
          hoursAboveAllowance: 9,
          status,
          settlementStatus,
        }),
      ]);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('a counted request that has no hours above the allowance recorded adds 0', async () => {
      withRequests([
        {
          ...extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 5 }),
          eligibility: undefined,
        },
      ]);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('a request of another student is not counted', async () => {
      withRequests([
        {
          ...extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 9 }),
          student: 'other',
        },
      ]);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('a plan term with no Term document has 0 extra hours, whatever requests exist', async () => {
      const requests = [
        extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 5 }),
        extraHoursRequest({ term: TERM_DOCS.winter9, hoursAboveAllowance: 5 }),
      ];
      // Only the Winter 9 document exists: Summer 8 and Spring 10 have none.
      withRequests(requests, [TERM_DOCS.winter9]);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 29', 'Spring 10: 24']);
    });

    it('no Term document at all: every term has 0 extra hours', async () => {
      withRequests([extraHoursRequest({ term: TERM_DOCS.summer8, hoursAboveAllowance: 5 })], []);
      expect(await limitsOf()).toEqual(['Summer 8: 12', 'Winter 9: 24', 'Spring 10: 24']);
    });

    it('names the academic term of each plan term by walking forward from the latest term', async () => {
      withRequests([]);
      await limitsOf();

      expect(Term.findOne.mock.calls.slice(1).map(([filter]) => filter)).toEqual([
        { academicYear: '2026/2027', season: 'Summer' },
        { academicYear: '2027/2028', season: 'Winter' },
        { academicYear: '2027/2028', season: 'Spring' },
      ]);
    });

    it('a student in Winter walks Spring, Summer, then the Winter of the next academic year', async () => {
      Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 7 }));
      Term.findOne.mockImplementation(termLookup({ latest: WINTER_TERM, docs: [] }));
      ExtraHoursRequest.find.mockImplementation(extraHoursStore([]));
      await limitsOf();

      expect(Term.findOne.mock.calls.slice(1).map(([filter]) => filter)).toEqual([
        { academicYear: '2026/2027', season: 'Spring' },
        { academicYear: '2026/2027', season: 'Summer' },
        { academicYear: '2027/2028', season: 'Winter' },
      ]);
    });

    it('no latest term at all: no Term document is looked up and every term has 0 extra hours', async () => {
      Term.findOne.mockImplementation(termLookup({ latest: null }));
      expect(await limitsOf()).toEqual(['Winter 9: 24', 'Spring 10: 24', 'Summer 10: 12']);
      expect(Term.findOne).toHaveBeenCalledTimes(1);
      expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
    });
  });

  it('gives the maximum of 34 hours to a term whose semester has no allowance in the workbook', async () => {
    // Semester 2 has no allowance (the table starts at semester 3): the absolute maximum is used instead.
    Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 1 }));
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(labels(res)).toEqual(['Spring 2: 34', 'Summer 2: 12', 'Winter 3: 34']);
  });

  it('treats the student as in no season when there is no academic term at all', async () => {
    // Without a latest term the season is unknown, so this year\'s Summer is not offered.
    Term.findOne.mockReturnValue(chain(null));
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(labels(res)).toEqual(['Winter 9: 24', 'Spring 10: 24', 'Summer 10: 12']);
  });

  it('goes on past semester 10: there is no last semester', async () => {
    Student.findOne.mockReturnValue(chain({ ...student, currentSemester: 10 }));

    // Winter: the next terms are Winter 11, Spring 12 and Summer 12 (12 hours: every Summer).
    Term.findOne.mockReturnValue(chain(WINTER_TERM));
    const winter = await get(path(), login(ROLES.ADVISOR));
    expect(winter.status).toBe(200);
    expect(labels(winter)).toEqual(['Winter 11: 24', 'Spring 12: 24', 'Summer 12: 12']);

    // Spring: this year's Summer 10 comes first.
    Term.findOne.mockReturnValue(chain(SPRING_TERM));
    const spring = await get(path(), login(ROLES.ADVISOR));
    expect(labels(spring)).toEqual(['Summer 10: 12', 'Winter 11: 24', 'Spring 12: 24']);
  });

  accessRules(path);
});

describe('GET /api/graduation-plans/exit-exam/:studentId (REQ-103)', () => {
  const path = (studentId = STUDENT_NUMBER) => `/exit-exam/${studentId}`;

  it('answers the approved exit exam of the student, without its history', async () => {
    ExitExamRequest.findOne.mockReturnValue(
      chain({
        _id: EXIT_EXAM_ID,
        courseCode: 'CSEN 803',
        reason: 'Failed twice',
        decidedAt: new Date('2026-05-01T00:00:00.000Z'),
        responseNote: 'Approved',
        status: 'approved',
        history: [{ status: 'approved' }],
      }),
    );
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.data.exitExam).toEqual({
      _id: String(EXIT_EXAM_ID),
      courseCode: 'CSEN 803',
      reason: 'Failed twice',
      decidedAt: '2026-05-01T00:00:00.000Z',
      responseNote: 'Approved',
    });
    expect(ExitExamRequest.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'approved',
    });
  });

  it('answers null when the student has no approved exit exam', async () => {
    const res = await get(path(), login(ROLES.ADVISOR));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ exitExam: null });
  });

  accessRules(path);
});
