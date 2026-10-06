import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';
import Schedule from '../src/models/Schedule.js';
import Offering from '../src/models/Offering.js';
import Course from '../src/models/Course.js';
import { signToken } from '../src/utils/jwt.js';
import { ROLES } from '../src/config/constants.js';
import { getScheduleSessions } from '../src/services/scheduleSessions.service.js';

// REQ-030: assign or reassign normal students to a standard schedule group.
// A standard schedule stores only its template (entries stay empty); seats follow the template picks.
// The models are mocked so these tests need no database. The mocks keep a small in-memory world
// (terms, offerings with seat counts, templates, students, schedules) and apply the filters and
// updates the service sends, so seat counts and saved documents can be checked after each request.

vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({
  default: { find: vi.fn(), findById: vi.fn(), findOne: vi.fn(), updateOne: vi.fn() },
}));
vi.mock('../src/models/Term.js', () => ({ default: { find: vi.fn(), exists: vi.fn() } }));
vi.mock('../src/models/ScheduleTemplate.js', () => ({
  default: { find: vi.fn(), findOne: vi.fn(), findById: vi.fn() },
}));
vi.mock('../src/models/Schedule.js', () => ({
  default: {
    aggregate: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    updateOne: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn(), updateOne: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { modelName: 'Course' } }));

const BASE = '/api/schedule-assignments';
const CONCURRENT = 'This student was assigned by someone else meanwhile. Reload and try again';
const NOT_NORMAL = 'Only active normal students can be assigned to a standard group';

// Fixed ids in separate numeric ranges so failures are easy to read.
const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const same = (a, b) => String(a) === String(b);

const TERM = id(0x101);
const OTHER_TERM = id(0x102);
const O1 = id(0x201);
const O2 = id(0x202);
const L1 = id(0x301);
const L2 = id(0x302);
const T1 = id(0x303);
const T2 = id(0x304);
const LM = id(0x305);
const TA = id(0x306);
const G1 = id(0x401);
const G2 = id(0x402);
const G3 = id(0x403);
const GX = id(0x404);
const G4 = id(0x405);
const COORDINATOR_ID = id(0x901);
const SLOT_NAMES = { L1, L2, T1, T2, LM, TA };

let world;

const slot = (_id, type, day, startTime, endTime, maxCapacity = 30) => ({
  _id,
  type,
  groupNumber: 1,
  day,
  startTime,
  endTime,
  room: 'C7.201',
  maxCapacity,
  assignedCount: 0,
});

const makeStudent = (n, studentId, fullName, extra = {}) => {
  const { role = ROLES.NORMAL_STUDENT, isActive = true, ...profile } = extra;
  return {
    _id: id(0x500 + n),
    studentId,
    major: 'CS',
    currentSemester: 1,
    ...profile,
    user: {
      _id: id(0x600 + n),
      fullName,
      email: `${fullName.toLowerCase().replace(' ', '.')}@student.guc.edu.eg`,
      role,
      isActive,
    },
  };
};

function buildWorld() {
  const s = {
    carol: makeStudent(3, '66-90003', 'Carol Adel'),
    adam: makeStudent(1, '66-90001', 'Adam Samir'),
    bella: makeStudent(2, '66-90002', 'Bella Nabil'),
    inactive: makeStudent(4, '66-90004', 'Ina Off', { isActive: false }),
    advising: makeStudent(5, '66-90005', 'Ava Advising', { role: ROLES.ADVISING_STUDENT }),
    sem2: makeStudent(6, '66-90006', 'Sam Second', { currentSemester: 2 }),
    dmet: makeStudent(7, '66-90007', 'Dina Dmet', { major: 'DMET' }),
  };
  return {
    s,
    terms: [
      {
        _id: OTHER_TERM,
        academicYear: '2025/2026',
        season: 'Spring',
        termStart: new Date('2026-02-01'),
      },
      { _id: TERM, academicYear: '2026/2027', season: 'Winter', termStart: new Date('2026-09-20') },
    ],
    offerings: [
      {
        _id: O1,
        course: { _id: id(0x801), code: 'CSEN 101' },
        isPublished: true,
        slots: [
          slot(L1, 'lecture', 'Sunday', '08:30', '10:00'),
          slot(L2, 'lecture', 'Monday', '10:15', '11:45'),
          slot(T1, 'tutorial', 'Tuesday', '08:30', '10:00'),
          slot(T2, 'tutorial', 'Wednesday', '08:30', '10:00'),
        ],
      },
      {
        _id: O2,
        course: { _id: id(0x802), code: 'MATH 101' },
        isPublished: true,
        slots: [
          slot(LM, 'lecture', 'Thursday', '08:30', '10:00'),
          slot(TA, 'tutorial', 'Saturday', '11:45', '13:15'),
        ],
      },
    ],
    // Stored out of order on purpose: the service must ask for groupNumber order.
    templates: [
      {
        _id: G2,
        term: TERM,
        major: 'CS',
        semester: 1,
        groupNumber: 2,
        status: 'published',
        courses: [
          {
            offering: O1,
            slots: [
              { slotId: L2, week: null },
              { slotId: T2, week: null },
            ],
          },
          {
            offering: O2,
            slots: [
              { slotId: LM, week: null },
              { slotId: TA, week: 'A' },
            ],
          },
        ],
      },
      {
        _id: G3,
        term: TERM,
        major: 'CS',
        semester: 1,
        groupNumber: 3,
        status: 'draft',
        courses: [{ offering: O2, slots: [{ slotId: TA }] }],
      },
      {
        _id: G1,
        term: TERM,
        major: 'CS',
        semester: 1,
        groupNumber: 1,
        status: 'published',
        courses: [
          { offering: O1, slots: [{ slotId: L1 }, { slotId: T1 }] },
          { offering: O2, slots: [{ slotId: LM }] },
        ],
      },
      {
        _id: GX,
        term: OTHER_TERM,
        major: 'CS',
        semester: 1,
        groupNumber: 1,
        status: 'published',
        courses: [],
      },
    ],
    students: Object.values(s),
    schedules: [],
  };
}

const slotOf = (slotId) =>
  world.offerings.flatMap((o) => o.slots).find((candidate) => same(candidate._id, slotId));
const offeringOf = (offeringId) => world.offerings.find((o) => same(o._id, offeringId));
const templateOf = (templateId) => world.templates.find((t) => same(t._id, templateId));
const seats = () =>
  Object.fromEntries(
    Object.entries(SLOT_NAMES).map(([name, slotId]) => [name, slotOf(slotId).assignedCount]),
  );
const NO_SEATS = { L1: 0, L2: 0, T1: 0, T2: 0, LM: 0, TA: 0 };

// Puts an existing schedule in the world and takes its template's seats, as an earlier assignment
// would. Standard schedules keep no entries.
function giveSchedule(student, templateId, { term = TERM, kind = 'standard' } = {}) {
  const template = templateId ? templateOf(templateId) : null;
  const schedule = {
    _id: id(0x700 + world.schedules.length + 1),
    student: student._id,
    term,
    kind,
    status: 'processed',
    groupNumber: template?.groupNumber,
    template: template?._id,
    entries: [],
  };
  world.schedules.push(schedule);
  (template?.courses ?? []).forEach((course) =>
    course.slots.forEach((pick) => {
      slotOf(pick.slotId).assignedCount += 1;
    }),
  );
  return schedule;
}

const addStudent = (n, studentId, fullName, extra) => {
  const student = makeStudent(n, studentId, fullName, extra);
  world.students.push(student);
  return student;
};

// Returns a copy with only the selected fields (plus _id), like a lean populate with select.
const pick = (obj, select) =>
  Object.fromEntries(['_id', ...select.split(' ')].map((field) => [field, obj[field]]));
const matches = (obj, match = {}) => Object.entries(match).every(([k, v]) => obj[k] === v);
const leanSchedule = (schedule) => ({
  ...schedule,
  entries: schedule.entries.map((e) => ({ ...e })),
});

function installModelFakes() {
  RevokedToken.exists.mockResolvedValue(null);
  User.findById.mockResolvedValue({
    _id: COORDINATOR_ID,
    email: 'coordinator@guc.edu.eg',
    fullName: 'Karim Coordinator',
    role: ROLES.COORDINATOR,
    isActive: true,
  });

  Term.exists.mockImplementation(async (filter) =>
    world.terms.some((t) => same(t._id, filter._id)) ? { _id: filter._id } : null,
  );
  Term.find.mockImplementation(() => {
    const chain = { spec: null };
    chain.sort = vi.fn((spec) => {
      chain.spec = spec;
      return chain;
    });
    chain.lean = vi.fn(async () => {
      const terms = world.terms.map((t) => ({ ...t }));
      if (chain.spec?.termStart === -1) terms.sort((a, b) => b.termStart - a.termStart);
      return terms;
    });
    return chain;
  });

  const templateMatches = (t, filter) =>
    same(t.term, filter.term) &&
    t.major === filter.major &&
    t.semester === filter.semester &&
    t.status === filter.status &&
    (filter.groupNumber === undefined || t.groupNumber === filter.groupNumber);
  ScheduleTemplate.find.mockImplementation((filter) => {
    const chain = { spec: null };
    chain.sort = vi.fn((spec) => {
      chain.spec = spec;
      return chain;
    });
    chain.lean = vi.fn(async () => {
      const found = world.templates.filter((t) => templateMatches(t, filter));
      if (chain.spec?.groupNumber === 1) found.sort((a, b) => a.groupNumber - b.groupNumber);
      return found;
    });
    return chain;
  });
  ScheduleTemplate.findOne.mockImplementation((filter) => ({
    lean: vi.fn(async () => world.templates.find((t) => templateMatches(t, filter)) ?? null),
  }));
  ScheduleTemplate.findById.mockImplementation((templateId) => ({
    lean: vi.fn(async () => templateOf(templateId) ?? null),
  }));

  Student.find.mockImplementation((filter) => {
    const chain = { options: null, spec: null };
    chain.populate = vi.fn((options) => {
      chain.options = options;
      return chain;
    });
    chain.sort = vi.fn((spec) => {
      chain.spec = spec;
      return chain;
    });
    chain.lean = vi.fn(async () => {
      const found = world.students
        .filter((s) => s.major === filter.major && s.currentSemester === filter.currentSemester)
        .map((s) => ({
          ...s,
          user: matches(s.user, chain.options?.match) ? pick(s.user, chain.options.select) : null,
        }));
      if (chain.spec?.studentId === 1) found.sort((a, b) => a.studentId.localeCompare(b.studentId));
      return found;
    });
    return chain;
  });
  Student.findById.mockImplementation((studentId) => {
    const chain = { options: null };
    chain.populate = vi.fn((options) => {
      chain.options = options;
      return chain;
    });
    chain.lean = vi.fn(async () => {
      const found = world.students.find((s) => same(s._id, studentId));
      if (!found) return null;
      return { ...found, user: found.user && pick(found.user, chain.options.select) };
    });
    return chain;
  });
  Student.updateOne.mockImplementation(async (filter, update) => {
    const found = world.students.find((s) => same(s._id, filter._id));
    if (!found) return { matchedCount: 0, modifiedCount: 0 };
    Object.assign(found, update.$set);
    return { matchedCount: 1, modifiedCount: 1 };
  });

  Offering.find.mockImplementation((filter) => {
    const chain = {};
    chain.populate = vi.fn(() => chain);
    chain.lean = vi.fn(async () =>
      world.offerings
        .filter((o) => filter._id.$in.some((wanted) => same(wanted, o._id)))
        .map((o) => ({ ...o, slots: o.slots.map((s) => ({ ...s })) })),
    );
    return chain;
  });
  // Applies the two update shapes the service sends: take a seat ($expr capacity check +
  // arrayFilters) and give a seat back ($elemMatch assignedCount > 0). Their exact shape is
  // asserted separately in "atomic seat updates".
  Offering.updateOne.mockImplementation(async (filter, update, options) => {
    const offering = offeringOf(filter._id);
    const none = { matchedCount: 0, modifiedCount: 0 };
    if (!offering) return none;
    if (filter.$expr) {
      const target = slotOf(options.arrayFilters[0]['seat._id']);
      if (!target || !offering.slots.includes(target)) return none;
      if (target.assignedCount >= target.maxCapacity) return none;
      target.assignedCount += update.$inc['slots.$[seat].assignedCount'];
      return { matchedCount: 1, modifiedCount: 1 };
    }
    const { _id: slotId, assignedCount } = filter.slots.$elemMatch;
    const target = offering.slots.find(
      (s) => same(s._id, slotId) && s.assignedCount > assignedCount.$gt,
    );
    if (!target) return none;
    target.assignedCount += update.$inc['slots.$.assignedCount'];
    return { matchedCount: 1, modifiedCount: 1 };
  });

  Schedule.aggregate.mockImplementation(async (pipeline) => {
    const { term, template } = pipeline[0].$match;
    const counts = new Map();
    world.schedules
      .filter((s) => same(s.term, term) && template.$in.some((t) => same(t, s.template)))
      .forEach((s) => counts.set(String(s.template), (counts.get(String(s.template)) ?? 0) + 1));
    return [...counts.entries()].map(([templateId, count]) => ({
      _id: id(parseInt(templateId, 16)),
      count,
    }));
  });
  Schedule.find.mockImplementation((filter) => ({
    lean: vi.fn(async () =>
      world.schedules
        .filter(
          (s) =>
            same(s.term, filter.term) && filter.student.$in.some((sid) => same(sid, s.student)),
        )
        .map((s) => ({ _id: s._id, student: s.student, groupNumber: s.groupNumber })),
    ),
  }));
  Schedule.findOne.mockImplementation((filter) => ({
    lean: vi.fn(async () => {
      const found = world.schedules.find(
        (s) => same(s.student, filter.student) && same(s.term, filter.term),
      );
      return found ? leanSchedule(found) : null;
    }),
  }));
  Schedule.updateOne.mockImplementation(async (filter, update) => {
    const found = world.schedules.find(
      (s) => same(s._id, filter._id) && same(s.template, filter.template),
    );
    if (!found) return { matchedCount: 0, modifiedCount: 0 };
    Object.assign(found, update.$set);
    return { matchedCount: 1, modifiedCount: 1 };
  });
  Schedule.create.mockImplementation(async (doc) => {
    if (world.schedules.some((s) => same(s.student, doc.student) && same(s.term, doc.term))) {
      throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    }
    const created = { _id: id(0x780 + world.schedules.length), ...doc };
    world.schedules.push(created);
    return created;
  });
}

const tokenFor = (role) =>
  signToken({ _id: COORDINATOR_ID, email: 'someone@guc.edu.eg', fullName: 'Someone', role });
const call = (method, url, role = ROLES.COORDINATOR) =>
  request(app)
    [method](url)
    .set('Authorization', `Bearer ${tokenFor(role)}`);
const cohortUrl = (query = 'term=' + TERM + '&major=CS&semester=1') => `${BASE}/cohort?${query}`;
const putStudent = (student, body) =>
  call('put', `${BASE}/students/${student._id ?? student}`).send(body);
const assignBody = (groupNumber, term = TERM) => ({ term: String(term), groupNumber });
const autoBody = { term: String(TERM), major: 'CS', semester: 1 };

const expectNoWrites = () => {
  expect(Offering.updateOne).not.toHaveBeenCalled();
  expect(Schedule.create).not.toHaveBeenCalled();
  expect(Schedule.updateOne).not.toHaveBeenCalled();
  expect(Student.updateOne).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.resetAllMocks();
  world = buildWorld();
  installModelFakes();
});

const ROUTES = [
  ['get', `${BASE}/terms`],
  ['get', `${BASE}/cohort?term=${TERM}&major=CS&semester=1`],
  ['post', `${BASE}/auto`],
  ['put', `${BASE}/students/${id(0x501)}`],
];
const OTHER_ROLES = [
  ROLES.NORMAL_STUDENT,
  ROLES.ADVISING_STUDENT,
  ROLES.ADVISOR,
  ROLES.ADMINISTRATOR,
];

describe('REQ-030 schedule assignments: authentication and roles', () => {
  it.each(ROUTES)('%s %s without a token is 401', async (method, url) => {
    const res = await request(app)[method](url).send(autoBody);
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(Term.find).not.toHaveBeenCalled();
    expect(Term.exists).not.toHaveBeenCalled();
    expect(Student.findById).not.toHaveBeenCalled();
  });

  it.each(ROUTES)('%s %s with an inactive coordinator account is 401', async (method, url) => {
    User.findById.mockResolvedValue({
      _id: COORDINATOR_ID,
      role: ROLES.COORDINATOR,
      isActive: false,
    });
    const res = await call(method, url).send(autoBody);
    expect(res.status).toBe(401);
  });

  it.each(ROUTES.flatMap(([method, url]) => OTHER_ROLES.map((role) => [method, url, role])))(
    '%s %s as %s is 403',
    async (method, url, role) => {
      User.findById.mockResolvedValue({ _id: COORDINATOR_ID, role, isActive: true });
      const res = await call(method, url, role).send({ ...assignBody(1), ...autoBody });
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(Term.exists).not.toHaveBeenCalled();
      expectNoWrites();
    },
  );
});

describe('GET /api/schedule-assignments/terms', () => {
  it('lists terms newest first with only id, academic year and season', async () => {
    const res = await call('get', `${BASE}/terms`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: [
        { _id: String(TERM), academicYear: '2026/2027', season: 'Winter' },
        { _id: String(OTHER_TERM), academicYear: '2025/2026', season: 'Spring' },
      ],
    });
    expect(Term.find).toHaveBeenCalledWith({}, 'academicYear season');
  });
});

describe('REQ-030 validation (Joi)', () => {
  it('GET /cohort with nothing gives 400 with each required message and no database read', async () => {
    const res = await call('get', `${BASE}/cohort`);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
    expect(res.body.details).toEqual([
      { path: 'term', message: 'Term is required' },
      { path: 'major', message: 'Major is required' },
      { path: 'semester', message: 'Semester is required' },
    ]);
    expect(Term.exists).not.toHaveBeenCalled();
  });

  it.each(['abc', '12345', 'g'.repeat(24), 'a'.repeat(25)])(
    'GET /cohort with term=%s gives exactly one "Term is not a valid id" message',
    async (term) => {
      const res = await call('get', cohortUrl(`term=${term}&major=CS&semester=1`));
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([{ path: 'term', message: 'Term is not a valid id' }]);
    },
  );

  it.each(['ME', 'cs', 'X'])('GET /cohort with major=%s gives 400', async (major) => {
    const res = await call('get', cohortUrl(`term=${TERM}&major=${major}&semester=1`));
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ path: 'major', message: 'Major must be one of CS, DMET' }]);
  });

  it.each(['0', '13', '1.5', 'abc', '-1'])(
    'GET /cohort with semester=%s gives 400',
    async (semester) => {
      const res = await call('get', cohortUrl(`term=${TERM}&major=CS&semester=${semester}`));
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([
        { path: 'semester', message: 'Semester must be a whole number from 1 to 12' },
      ]);
    },
  );

  it.each([1, 12])('GET /cohort accepts the boundary semester %s', async (semester) => {
    const res = await call('get', cohortUrl(`term=${TERM}&major=DMET&semester=${semester}`));
    expect(res.status).toBe(200);
  });

  it('POST /auto with an empty body gives 400 with each required message', async () => {
    const res = await call('post', `${BASE}/auto`).send({});
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.message)).toEqual([
      'Term is required',
      'Major is required',
      'Semester is required',
    ]);
    expectNoWrites();
  });

  it('POST /auto with a bad term, major and semester reports all three', async () => {
    const res = await call('post', `${BASE}/auto`).send({ term: 7, major: 'ME', semester: 13 });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.message)).toEqual([
      'Term is not a valid id',
      'Major must be one of CS, DMET',
      'Semester must be a whole number from 1 to 12',
    ]);
  });

  it.each(['zzz', '123', 'a'.repeat(23), 'a'.repeat(25)])(
    'PUT /students/%s gives exactly one "Student is not a valid id" message',
    async (studentId) => {
      const res = await call('put', `${BASE}/students/${studentId}`).send(assignBody(1));
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual([
        { path: 'studentId', message: 'Student is not a valid id' },
      ]);
      expect(Student.findById).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ groupNumber: 1 }, 'Term is required'],
    [{ term: '', groupNumber: 1 }, 'Term is required'],
    [{ term: 123, groupNumber: 1 }, 'Term is not a valid id'],
    [{ term: 'nope', groupNumber: 1 }, 'Term is not a valid id'],
    [{ term: String(TERM) }, 'Group number is required'],
    [{ term: String(TERM), groupNumber: 0 }, 'Group number must be a whole number of at least 1'],
    [{ term: String(TERM), groupNumber: -2 }, 'Group number must be a whole number of at least 1'],
    [{ term: String(TERM), groupNumber: 1.5 }, 'Group number must be a whole number of at least 1'],
    [
      { term: String(TERM), groupNumber: 'two' },
      'Group number must be a whole number of at least 1',
    ],
  ])('PUT body %j gives 400 "%s"', async (body, message) => {
    const res = await putStudent(world.s.adam, body);
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ message })]);
    expect(Student.findById).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it('PUT accepts the boundary groupNumber 1 sent as a string and strips unknown fields', async () => {
    const res = await putStudent(world.s.adam, {
      term: String(TERM),
      groupNumber: '1',
      status: 'draft',
    });
    expect(res.status).toBe(200);
    expect(ScheduleTemplate.findOne).toHaveBeenCalledWith({
      term: String(TERM),
      major: 'CS',
      semester: 1,
      groupNumber: 1,
      status: 'published',
    });
  });
});

describe('GET /api/schedule-assignments/cohort', () => {
  it('answers 404 when the term does not exist', async () => {
    const res = await call('get', cohortUrl(`term=${id(0x1ff)}&major=CS&semester=1`));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Term not found');
    expect(ScheduleTemplate.find).not.toHaveBeenCalled();
  });

  it('returns only published groups of this term in group order, with studentCount and seatsLeft', async () => {
    giveSchedule(world.s.adam, G2);
    slotOf(L1).assignedCount = 25; // G1: min(30-25, 30-0, 30-1) = 5
    slotOf(TA).maxCapacity = 2; // G2: TA has 2-1 = 1 left
    const res = await call('get', cohortUrl());
    expect(res.status).toBe(200);
    expect(res.body.data.groups).toEqual([
      { templateId: String(G1), groupNumber: 1, studentCount: 0, seatsLeft: 5 },
      { templateId: String(G2), groupNumber: 2, studentCount: 1, seatsLeft: 1 },
    ]);
    expect(ScheduleTemplate.find).toHaveBeenCalledWith({
      term: String(TERM),
      major: 'CS',
      semester: 1,
      status: 'published',
    });
    const [pipeline] = Schedule.aggregate.mock.calls[0];
    expect(pipeline[0].$match.term).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(String(pipeline[0].$match.term)).toBe(String(TERM));
  });

  it('gives seatsLeft null for a published group without slots and 0 for a full one', async () => {
    world.templates.push({
      _id: G4,
      term: TERM,
      major: 'CS',
      semester: 1,
      groupNumber: 4,
      status: 'published',
      courses: [],
    });
    slotOf(T1).maxCapacity = 3;
    slotOf(T1).assignedCount = 3;
    const res = await call('get', cohortUrl());
    expect(res.body.data.groups.map((g) => [g.groupNumber, g.seatsLeft])).toEqual([
      [1, 0],
      [2, 30],
      [4, null],
    ]);
  });

  it('ignores a picked slot that no longer exists when computing seatsLeft', async () => {
    templateOf(G1).courses[0].slots.push({ slotId: id(0x3ff) });
    slotOf(L1).assignedCount = 10;
    const res = await call('get', cohortUrl());
    expect(res.status).toBe(200);
    expect(res.body.data.groups[0]).toMatchObject({ groupNumber: 1, seatsLeft: 20 });
  });

  it("lists only active normal students of the cohort, sorted by student ID, with this term's group", async () => {
    giveSchedule(world.s.adam, G2);
    giveSchedule(world.s.bella, GX, { term: OTHER_TERM }); // other term: not this term's group
    world.s.bella.groupNumber = 7; // Student.groupNumber must not be used
    const res = await call('get', cohortUrl());
    expect(res.body.data.students).toEqual([
      {
        _id: String(world.s.adam._id),
        studentId: '66-90001',
        fullName: 'Adam Samir',
        email: 'adam.samir@student.guc.edu.eg',
        groupNumber: 2,
        assigned: true,
      },
      {
        _id: String(world.s.bella._id),
        studentId: '66-90002',
        fullName: 'Bella Nabil',
        email: 'bella.nabil@student.guc.edu.eg',
        groupNumber: null,
        assigned: false,
      },
      {
        _id: String(world.s.carol._id),
        studentId: '66-90003',
        fullName: 'Carol Adel',
        email: 'carol.adel@student.guc.edu.eg',
        groupNumber: null,
        assigned: false,
      },
    ]);
    expect(Student.find).toHaveBeenCalledWith({ major: 'CS', currentSemester: 1 });
    const chain = Student.find.mock.results[0].value;
    expect(chain.populate).toHaveBeenCalledWith({
      path: 'user',
      model: User,
      select: 'fullName email',
      match: { role: ROLES.NORMAL_STUDENT, isActive: true },
    });
    expect(chain.sort).toHaveBeenCalledWith({ studentId: 1 });
  });

  it('returns empty lists for a cohort with no groups and no students', async () => {
    const res = await call('get', cohortUrl(`term=${TERM}&major=DMET&semester=5`));
    expect(res.body).toEqual({ success: true, data: { groups: [], students: [] } });
  });
});

describe('POST /api/schedule-assignments/auto', () => {
  it('answers 404 when the term does not exist', async () => {
    const res = await call('post', `${BASE}/auto`).send({ ...autoBody, term: String(id(0x1ff)) });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Term not found');
    expectNoWrites();
  });

  it('answers 400 when the cohort has no published templates and writes nothing', async () => {
    templateOf(G1).status = 'draft';
    templateOf(G2).status = 'draft';
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(
      'There are no published templates for CS semester 1 in this term',
    );
    expect(Student.find).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it('spreads unassigned students evenly over two groups, ties going to the lowest group', async () => {
    addStudent(8, '66-90008', 'Hana Eight');
    addStudent(9, '66-90009', 'Ihab Nine');
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.status).toBe(200);
    const { assigned, failed, groups } = res.body.data;
    expect(assigned.map((a) => [a.student.studentId, a.groupNumber])).toEqual([
      ['66-90001', 1],
      ['66-90002', 2],
      ['66-90003', 1],
      ['66-90008', 2],
      ['66-90009', 1],
    ]);
    expect(assigned[0].student).toEqual({
      _id: String(world.s.adam._id),
      studentId: '66-90001',
      fullName: 'Adam Samir',
    });
    expect(failed).toEqual([]);
    expect(groups.map((g) => [g.groupNumber, g.studentCount, g.seatsLeft])).toEqual([
      [1, 3, 25], // LM is shared by both groups and has 30 - 5 seats left
      [2, 2, 25],
    ]);
    expect(seats()).toEqual({ L1: 3, L2: 2, T1: 3, T2: 2, LM: 5, TA: 2 });
    // Inactive, advising, other-semester and other-major students are never touched.
    for (const key of ['inactive', 'advising', 'sem2', 'dmet']) {
      expect(world.schedules.some((s) => same(s.student, world.s[key]._id))).toBe(false);
    }
  });

  it('spreads over three groups', async () => {
    templateOf(G3).status = 'published';
    addStudent(8, '66-90008', 'Hana Eight');
    addStudent(9, '66-90009', 'Ihab Nine');
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.body.data.assigned.map((a) => a.groupNumber)).toEqual([1, 2, 3, 1, 2]);
    expect(res.body.data.groups.map((g) => g.studentCount)).toEqual([2, 2, 1]);
  });

  it('counts existing schedules as load and never moves already assigned students', async () => {
    giveSchedule(world.s.adam, G1);
    const outsider = addStudent(10, '66-90010', 'Out Sider', { currentSemester: 3 });
    giveSchedule(outsider, G1); // still counts towards group 1's load
    addStudent(8, '66-90008', 'Hana Eight');
    const before = leanSchedule(world.schedules[0]);
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    const { assigned, failed, groups } = res.body.data;
    expect(assigned.map((a) => [a.student.studentId, a.groupNumber])).toEqual([
      ['66-90002', 2],
      ['66-90003', 2],
      ['66-90008', 1],
    ]);
    expect(failed).toEqual([]);
    expect(groups.map((g) => g.studentCount)).toEqual([3, 2]);
    expect(world.schedules[0]).toEqual(before);
    expect(Schedule.updateOne).not.toHaveBeenCalled();
    expect(Student.updateOne).not.toHaveBeenCalledWith(
      { _id: world.s.adam._id },
      expect.anything(),
    );
  });

  it('falls back to the next group when a slot of the least-loaded group is full', async () => {
    slotOf(T1).maxCapacity = 1;
    slotOf(T1).assignedCount = 1; // group 1 is full on its second pick
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.body.data.assigned.map((a) => a.groupNumber)).toEqual([2, 2, 2]);
    expect(res.body.data.failed).toEqual([]);
    // The group 1 lecture taken before the tutorial was found full is given back each time.
    expect(seats()).toEqual({ L1: 0, L2: 3, T1: 1, T2: 3, LM: 3, TA: 3 });
  });

  it("lists every group's reason when no group can take a student and leaks no seat", async () => {
    slotOf(T1).maxCapacity = 1;
    slotOf(T1).assignedCount = 1;
    slotOf(TA).maxCapacity = 1;
    slotOf(TA).assignedCount = 1;
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.status).toBe(200);
    expect(res.body.data.assigned).toEqual([]);
    expect(res.body.data.failed).toHaveLength(3);
    expect(res.body.data.failed[0]).toEqual({
      student: { _id: String(world.s.adam._id), studentId: '66-90001', fullName: 'Adam Samir' },
      reason:
        'Group 1: CSEN 101 tutorial (Tuesday 08:30-10:00) is full; ' +
        'Group 2: MATH 101 tutorial (Saturday 11:45-13:15) is full',
    });
    expect(seats()).toEqual({ ...NO_SEATS, T1: 1, TA: 1 });
    expect(Schedule.create).not.toHaveBeenCalled();
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('reports an unpublished offering as the reason', async () => {
    offeringOf(O2).isPublished = false;
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.body.data.failed[0].reason).toBe(
      'Group 1: MATH 101 is no longer published; Group 2: MATH 101 is no longer published',
    );
    expect(seats()).toEqual(NO_SEATS);
  });

  it('stops trying other groups for a student assigned concurrently and gives the seats back', async () => {
    Schedule.create.mockImplementationOnce(async () => {
      throw Object.assign(new Error('E11000'), { code: 11000 });
    });
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.status).toBe(200);
    expect(res.body.data.failed).toEqual([
      {
        student: { _id: String(world.s.adam._id), studentId: '66-90001', fullName: 'Adam Samir' },
        reason: CONCURRENT,
      },
    ]);
    // Load is only raised by successes, so Bella and Carol go to group 1 then group 2.
    expect(res.body.data.assigned.map((a) => [a.student.studentId, a.groupNumber])).toEqual([
      ['66-90002', 1],
      ['66-90003', 2],
    ]);
    expect(seats()).toEqual({ L1: 1, L2: 1, T1: 1, T2: 1, LM: 2, TA: 1 });
  });

  it('turns an unexpected database error into a 500', async () => {
    Offering.updateOne.mockRejectedValueOnce(new Error('connection lost'));
    const res = await call('post', `${BASE}/auto`).send(autoBody);
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  it('sets groupNumber and workflowStatus "Schedule Assigned" on each assigned student', async () => {
    await call('post', `${BASE}/auto`).send(autoBody);
    expect(world.s.adam).toMatchObject({ groupNumber: 1, workflowStatus: 'Schedule Assigned' });
    expect(world.s.bella).toMatchObject({ groupNumber: 2, workflowStatus: 'Schedule Assigned' });
    expect(world.s.inactive.workflowStatus).toBeUndefined();
  });
});

describe('PUT /api/schedule-assignments/students/:studentId', () => {
  it('answers 404 for an unknown student and writes nothing', async () => {
    const res = await putStudent(id(0x5ff), assignBody(1));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Student not found');
    expectNoWrites();
  });

  it.each([
    ['an inactive normal student', 'inactive'],
    ['an advising student', 'advising'],
  ])('answers 400 for %s', async (_label, key) => {
    const res = await putStudent(world.s[key], assignBody(1));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(NOT_NORMAL);
    expect(Term.exists).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it('answers 400 when the student profile has no user account', async () => {
    world.s.adam.user = null;
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(NOT_NORMAL);
  });

  it('answers 404 when the term does not exist', async () => {
    const res = await putStudent(world.s.adam, assignBody(1, id(0x1ff)));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Term not found');
    expectNoWrites();
  });

  it.each([
    ['a draft group', 3],
    ['a missing group', 9],
  ])('answers 404 for %s', async (_label, groupNumber) => {
    const res = await putStudent(world.s.adam, assignBody(groupNumber));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe(
      `There is no published template for CS semester 1 group ${groupNumber} in this term`,
    );
    expectNoWrites();
  });

  it("looks the template up by the student's own major and semester (404 for another cohort)", async () => {
    const res = await putStudent(world.s.sem2, assignBody(1));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe(
      'There is no published template for CS semester 2 group 1 in this term',
    );
  });

  it('assigns a new student: schedule created, seats taken, student updated', async () => {
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(200);
    const created = world.schedules[0];
    expect(res.body).toEqual({
      success: true,
      data: {
        student: { _id: String(world.s.adam._id), studentId: '66-90001', fullName: 'Adam Samir' },
        groupNumber: 2,
        previousGroupNumber: null,
        scheduleId: String(created._id),
      },
    });
    expect(Schedule.create).toHaveBeenCalledTimes(1);
    expect(Schedule.create).toHaveBeenCalledWith({
      student: world.s.adam._id,
      term: TERM,
      kind: 'standard',
      status: 'processed',
      groupNumber: 2,
      template: G2,
      entries: [],
    });
    expect(created.template).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(created.term).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(seats()).toEqual({ L1: 0, L2: 1, T1: 0, T2: 1, LM: 1, TA: 1 });
    expect(Student.updateOne).toHaveBeenCalledWith(
      { _id: world.s.adam._id },
      { $set: { groupNumber: 2, workflowStatus: 'Schedule Assigned' } },
    );
    expect(world.s.adam).toMatchObject({ groupNumber: 2, workflowStatus: 'Schedule Assigned' });
  });

  it('stores no entries for a standard schedule: only the template reference', async () => {
    await putStudent(world.s.adam, assignBody(1));
    expect(world.schedules[0]).toMatchObject({ template: G1, groupNumber: 1, entries: [] });
    // Seats still follow every pick of the template.
    expect(seats()).toEqual({ ...NO_SEATS, L1: 1, T1: 1, LM: 1 });
    // A new assignment has no current group to look up.
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
  });

  it('sends atomic seat updates with the exact filter, update and options', async () => {
    slotOf(TA).maxCapacity = 1;
    slotOf(TA).assignedCount = 1;
    await putStudent(world.s.adam, assignBody(2));
    const calls = Offering.updateOne.mock.calls;
    // Take L2 (ok), T2 (ok), LM (ok), TA (full), then release L2, T2, LM.
    expect(calls).toHaveLength(7);
    expect(calls[0]).toEqual([
      {
        _id: O1,
        $expr: {
          $anyElementTrue: [
            {
              $map: {
                input: '$slots',
                as: 'slot',
                in: {
                  $and: [
                    { $eq: ['$$slot._id', L2] },
                    { $lt: ['$$slot.assignedCount', '$$slot.maxCapacity'] },
                  ],
                },
              },
            },
          ],
        },
      },
      { $inc: { 'slots.$[seat].assignedCount': 1 } },
      { arrayFilters: [{ 'seat._id': L2 }] },
    ]);
    // $expr is not cast by Mongoose, so the slot id must already be an ObjectId.
    const eq = calls[0][0].$expr.$anyElementTrue[0].$map.in.$and[0].$eq[1];
    expect(eq).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(calls[3][2]).toEqual({ arrayFilters: [{ 'seat._id': TA }] });
    expect(calls.slice(4).map(([filter, update]) => [filter, update])).toEqual(
      [
        [O1, L2],
        [O1, T2],
        [O2, LM],
      ].map(([offering, slotId]) => [
        { _id: offering, slots: { $elemMatch: { _id: slotId, assignedCount: { $gt: 0 } } } },
        { $inc: { 'slots.$.assignedCount': -1 } },
      ]),
    );
  });

  it('answers 409 naming the full slot and gives back the seats taken in that attempt', async () => {
    slotOf(TA).maxCapacity = 1;
    slotOf(TA).assignedCount = 1;
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('MATH 101 tutorial (Saturday 11:45-13:15) is full');
    expect(seats()).toEqual({ ...NO_SEATS, TA: 1 });
    expect(world.schedules).toEqual([]);
    expect(Schedule.create).not.toHaveBeenCalled();
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('is a 200 no-op when the student is already in that group', async () => {
    const existing = giveSchedule(world.s.adam, G1);
    const before = seats();
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      groupNumber: 1,
      previousGroupNumber: 1,
      scheduleId: String(existing._id),
    });
    expect(seats()).toEqual(before);
    expectNoWrites();
  });

  it('reassigns: takes only the new seats, updates the schedule, releases only the old seats', async () => {
    const existing = giveSchedule(world.s.adam, G1);
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      groupNumber: 2,
      previousGroupNumber: 1,
      scheduleId: String(existing._id),
    });
    // LM is in both groups: the seat is kept (still 1), never taken twice nor released.
    expect(seats()).toEqual({ L1: 0, L2: 1, T1: 0, T2: 1, LM: 1, TA: 1 });
    const touched = Offering.updateOne.mock.calls.map(([filter, , options]) =>
      String(options?.arrayFilters?.[0]['seat._id'] ?? filter.slots.$elemMatch._id),
    );
    expect(touched).not.toContain(String(LM));
    expect(Schedule.updateOne).toHaveBeenCalledWith(
      { _id: existing._id, template: G1 },
      {
        $set: {
          kind: 'standard',
          status: 'processed',
          groupNumber: 2,
          template: G2,
        },
      },
      { runValidators: true },
    );
    // The old seats are found through the old template.
    expect(ScheduleTemplate.findById).toHaveBeenCalledWith(G1);
    expect(Schedule.create).not.toHaveBeenCalled();
    expect(world.schedules).toHaveLength(1);
    expect(world.schedules[0]).toMatchObject({ groupNumber: 2, template: G2 });
    expect(world.s.adam).toMatchObject({ groupNumber: 2, workflowStatus: 'Schedule Assigned' });
  });

  it('reassigns even when the slot shared by both groups is full', async () => {
    giveSchedule(world.s.adam, G1);
    slotOf(LM).maxCapacity = 1; // Adam holds the only LM seat
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(200);
    expect(slotOf(LM).assignedCount).toBe(1);
  });

  it('releases the old seats from the old template, never from stored schedule entries', async () => {
    const existing = giveSchedule(world.s.adam, G1);
    // Stale entries (e.g. written by an older version) must not drive seat counts.
    existing.entries = [
      { offering: O1, courseCode: 'CSEN 101', slotType: 'tutorial', slotId: T2, week: null },
    ];
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(200);
    expect(seats()).toEqual({ L1: 0, L2: 1, T1: 0, T2: 1, LM: 1, TA: 1 });
  });

  it('answers 409 and changes nothing when the current group template no longer exists', async () => {
    giveSchedule(world.s.adam, G1);
    const before = seats();
    world.templates = world.templates.filter((t) => !same(t._id, G1));
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      "The template of this student's current group no longer exists, so the student cannot be moved",
    );
    expect(seats()).toEqual(before);
    expectNoWrites();
  });

  it('rolls back a failed reassign: seat counts and the old schedule are unchanged', async () => {
    const existing = giveSchedule(world.s.adam, G1);
    slotOf(TA).maxCapacity = 1;
    slotOf(TA).assignedCount = 1;
    const before = seats();
    const scheduleBefore = leanSchedule(existing);
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('MATH 101 tutorial (Saturday 11:45-13:15) is full');
    expect(seats()).toEqual(before);
    expect(world.schedules[0]).toEqual(scheduleBefore);
    expect(Schedule.updateOne).not.toHaveBeenCalled();
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('answers 409 "<course> is no longer published" without taking seats', async () => {
    offeringOf(O2).isPublished = false;
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('MATH 101 is no longer published');
    expect(seats()).toEqual(NO_SEATS);
    expectNoWrites();
  });

  it.each([
    [
      'a picked slot was deleted',
      () => templateOf(G1).courses[0].slots.push({ slotId: id(0x3ff) }),
    ],
    ['the offering was deleted', () => world.offerings.splice(1, 1)],
    ["the offering's course was deleted", () => (offeringOf(O2).course = null)],
  ])('answers 409 when %s', async (_label, breakIt) => {
    breakIt();
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'The template for group 1 uses a course or slot that no longer exists',
    );
    expectNoWrites();
  });

  it('answers 409 and changes nothing when the student has an advising schedule in this term', async () => {
    giveSchedule(world.s.adam, null, { kind: 'advising' });
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This student already has an advising schedule in this term');
    expectNoWrites();
  });

  it('answers 409 when another request created the schedule meanwhile and gives the seats back', async () => {
    Schedule.findOne.mockImplementationOnce(() => ({
      lean: vi.fn(async () => {
        // Another coordinator saves a schedule for the same student right after this read.
        world.schedules.push({ _id: id(0x7aa), student: world.s.adam._id, term: TERM });
        return null;
      }),
    }));
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(CONCURRENT);
    expect(seats()).toEqual(NO_SEATS);
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('answers 409 when the schedule was reassigned meanwhile, keeping the old seats', async () => {
    const existing = giveSchedule(world.s.adam, G1);
    Schedule.findOne.mockImplementationOnce(() => ({
      lean: vi.fn(async () => {
        const stale = leanSchedule(existing);
        existing.template = G4; // someone else moved the student after this read
        return stale;
      }),
    }));
    const res = await putStudent(world.s.adam, assignBody(2));
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(CONCURRENT);
    expect(seats()).toEqual({ ...NO_SEATS, L1: 1, T1: 1, LM: 1 });
    expect(Student.updateOne).not.toHaveBeenCalled();
  });

  it('gives the seats back and answers 500 when saving fails for another reason', async () => {
    Schedule.create.mockRejectedValueOnce(new Error('write failed'));
    const res = await putStudent(world.s.adam, assignBody(1));
    expect(res.status).toBe(500);
    expect(seats()).toEqual(NO_SEATS);
  });

  it("looks up this term's schedule of the student", async () => {
    await putStudent(world.s.adam, assignBody(1));
    expect(Schedule.findOne).toHaveBeenCalledWith({
      student: world.s.adam._id,
      term: String(TERM),
    });
  });
});

// Keeps the Course mock referenced so the populate model argument stays the mocked module.
it('passes the Course model to the offering populate', async () => {
  await putStudent(world.s.adam, assignBody(1));
  const chain = Offering.find.mock.results[0].value;
  expect(chain.populate).toHaveBeenCalledWith({ path: 'course', model: Course, select: 'code' });
});

describe('getScheduleSessions (one call for standard and advising schedules)', () => {
  const session = (offering, courseCode, slotType, slotId, week = null) => {
    const { day, startTime, endTime, room } = slotOf(slotId);
    return { offering, courseCode, slotType, slotId, week, day, startTime, endTime, room };
  };

  it('reads a standard schedule from its template picks, with day, time, room and week', async () => {
    const sessions = await getScheduleSessions({ kind: 'standard', template: G2, entries: [] });
    expect(sessions).toEqual([
      session(O1, 'CSEN 101', 'lecture', L2),
      session(O1, 'CSEN 101', 'tutorial', T2),
      session(O2, 'MATH 101', 'lecture', LM),
      session(O2, 'MATH 101', 'tutorial', TA, 'A'),
    ]);
    expect(sessions[0]).toMatchObject({ day: 'Monday', startTime: '10:15', room: 'C7.201' });
    expect(ScheduleTemplate.findById).toHaveBeenCalledWith(G2);
  });

  it('uses ONE Offering query for all offerings, each id once', async () => {
    await getScheduleSessions({ kind: 'standard', template: G2, entries: [] });
    expect(Offering.find).toHaveBeenCalledTimes(1);
    expect(Offering.find.mock.calls[0][0]._id.$in.map(String)).toEqual([String(O1), String(O2)]);
    const chain = Offering.find.mock.results[0].value;
    expect(chain.populate).toHaveBeenCalledWith({ path: 'course', model: Course, select: 'code' });
  });

  it('reads an advising schedule from its entries without loading a template', async () => {
    const sessions = await getScheduleSessions({
      kind: 'advising',
      entries: [
        { offering: O2, courseCode: 'MATH 101', slotType: 'tutorial', slotId: TA, week: 'B' },
        { offering: O1, courseCode: 'CSEN 101', slotType: 'lecture', slotId: L1 },
      ],
    });
    expect(sessions).toEqual([
      session(O2, 'MATH 101', 'tutorial', TA, 'B'),
      session(O1, 'CSEN 101', 'lecture', L1),
    ]);
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
    expect(Offering.find).toHaveBeenCalledTimes(1);
  });

  it('leaves out a pick whose slot or offering no longer exists', async () => {
    templateOf(G1).courses[0].slots.push({ slotId: id(0x3ff) });
    world.offerings.splice(1, 1); // MATH 101 offering deleted
    const sessions = await getScheduleSessions({ kind: 'standard', template: G1, entries: [] });
    expect(sessions).toEqual([
      session(O1, 'CSEN 101', 'lecture', L1),
      session(O1, 'CSEN 101', 'tutorial', T1),
    ]);
  });

  it('returns no sessions, without an Offering query, for a missing template or no entries', async () => {
    expect(
      await getScheduleSessions({ kind: 'standard', template: id(0x4ff), entries: [] }),
    ).toEqual([]);
    expect(await getScheduleSessions({ kind: 'advising', entries: [] })).toEqual([]);
    expect(Offering.find).not.toHaveBeenCalled();
  });
});
