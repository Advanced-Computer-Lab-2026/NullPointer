import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Offering from '../src/models/Offering.js';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';
import { findTemplatesInUse } from '../src/services/templateUsage.js';
import { signToken } from '../src/utils/jwt.js';

// REQ-029: GET /:id and PATCH /:id of schedule templates. Models are mocked, so no database is needed.
// templateUsage is mocked too: with no connection Mongoose would buffer its raw query for 10 seconds.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { exists: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ScheduleTemplate.js', () => ({
  default: { exists: vi.fn(), create: vi.fn(), find: vi.fn(), findById: vi.fn() },
}));
vi.mock('../src/services/templateUsage.js', () => ({ findTemplatesInUse: vi.fn() }));

const id = (n) => n.toString(16).padStart(24, '0');
const TERM = id(1);
const TEMPLATE = id(900);
const OTHER_TERM = id(2);

const slot = (n, type, day, startTime, endTime) => ({
  _id: id(n),
  type,
  groupNumber: 1,
  day,
  startTime,
  endTime,
  room: 'R1',
  maxCapacity: 25,
  assignedCount: 5,
});

// Same fixtures as schedule-templates.test.js (curriculum sheet hours).
const phys = {
  _id: id(10),
  course: { code: 'PHYS 101', name: 'Physics', lectureHours: 3, tutorialHours: 2, labHours: 0 },
  slots: [
    slot(11, 'lecture', 'Saturday', '13:00', '15:00'),
    slot(12, 'lecture', 'Thursday', '08:30', '10:30'),
    slot(13, 'tutorial', 'Sunday', '13:00', '15:00'),
  ],
};
const edpt = {
  _id: id(20),
  course: {
    code: 'EDPT 201',
    name: 'Production Technology',
    lectureHours: 1,
    tutorialHours: 2,
    labHours: 0,
  },
  slots: [
    slot(21, 'lecture', 'Thursday', '08:30', '10:30'),
    slot(22, 'tutorial', 'Monday', '13:00', '15:00'),
  ],
};
const offerings = [phys, edpt];

const completePicks = () => [
  {
    offering: phys._id,
    slots: [{ slotId: id(11) }, { slotId: id(12), week: 'A' }, { slotId: id(13) }],
  },
  { offering: edpt._id, slots: [{ slotId: id(21), week: 'B' }, { slotId: id(22) }] },
];
const partialPicks = () => [{ offering: phys._id, slots: [{ slotId: id(11) }] }];

const coordinator = { _id: id(500), role: 'coordinator', isActive: true };
const advisor = { _id: id(501), role: 'advisor', isActive: true };
const administrator = { _id: id(502), role: 'administrator', isActive: true };
const student = { _id: id(503), role: 'normal_student', isActive: true };
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};

const offeringsReturn = (list) =>
  Offering.find.mockReturnValue({
    populate: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(list) }),
  });

// A stored template as Mongoose would hand it back. `doc` is what findById() resolves to (with save);
// `.populate().populate().lean()` resolves a plain snapshot of the document at that moment.
let doc;
const makeDoc = (overrides = {}) => ({
  _id: TEMPLATE,
  term: TERM,
  major: 'CS',
  semester: 1,
  groupNumber: 1,
  status: 'draft',
  courses: [{ offering: phys._id, slots: [{ slotId: id(11) }], slotIds: [id(11)] }],
  createdBy: coordinator._id,
  updatedAt: '2026-10-01T10:00:00.000Z',
  save: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});
const snapshot = (d) => ({
  _id: d._id,
  term: { _id: d.term, academicYear: '2026/2027', season: 'Winter' },
  major: d.major,
  semester: d.semester,
  groupNumber: d.groupNumber,
  status: d.status,
  courses: JSON.parse(JSON.stringify(d.courses)),
  createdBy: d.createdBy ? { _id: d.createdBy, fullName: 'Karim Coordinator' } : null,
  updatedAt: d.updatedAt,
});
const findByIdReturns = (getDoc) =>
  ScheduleTemplate.findById.mockImplementation(() => {
    const query = {
      populate: vi.fn(() => query),
      lean: vi.fn(async () => {
        const d = getDoc();
        return d ? snapshot(d) : null;
      }),
      then: (resolve, reject) => Promise.resolve(getDoc()).then(resolve, reject),
    };
    return query;
  });

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  offeringsReturn(offerings);
  findTemplatesInUse.mockResolvedValue([]);
  doc = makeDoc();
  findByIdReturns(() => doc);
});

const getOne = (user, templateId = TEMPLATE) => {
  const req = request(app).get(`/api/schedule-templates/${templateId}`);
  return user ? req.set('Authorization', tokenFor(user)) : req;
};
const patchOne = (user, payload, templateId = TEMPLATE) => {
  const req = request(app).patch(`/api/schedule-templates/${templateId}`);
  return (user ? req.set('Authorization', tokenFor(user)) : req).send(payload);
};

describe('GET /api/schedule-templates/:id (REQ-029) access and validation', () => {
  it('returns 401 without a token', async () => {
    const res = await getOne(null);
    expect(res.status).toBe(401);
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
  });

  it.each([
    ['advisor', advisor],
    ['administrator', administrator],
    ['normal student', student],
  ])('returns 403 for %s', async (_label, user) => {
    const res = await getOne(user);
    expect(res.status).toBe(403);
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
  });

  it.each(['abc', id(1).slice(0, 23), 'z'.repeat(24)])(
    'returns 400 for the malformed id %s',
    async (bad) => {
      const res = await getOne(coordinator, bad);
      expect(res.status).toBe(400);
      expect(res.body.details).toContainEqual({
        path: 'id',
        message: 'Template is not a valid id',
      });
      expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
    },
  );

  it('returns 404 for an unknown template', async () => {
    doc = null;
    const res = await getOne(coordinator, id(999));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Template not found');
    expect(findTemplatesInUse).not.toHaveBeenCalled();
  });

  it('does not treat /terms or /options as an id', async () => {
    const res = await request(app)
      .get('/api/schedule-templates/options?term=bad')
      .set('Authorization', tokenFor(coordinator));
    expect(res.status).toBe(400);
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
  });
});

describe('GET /api/schedule-templates/:id (REQ-029) response shape', () => {
  it('returns the template with picks, course codes, synced slotIds and inUse false', async () => {
    doc = makeDoc({
      courses: [
        // Older document: week missing on one pick, slotIds out of sync.
        {
          offering: phys._id,
          slots: [{ slotId: id(11) }, { slotId: id(12), week: 'A' }],
          slotIds: [],
        },
      ],
    });
    const res = await getOne(coordinator);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      _id: TEMPLATE,
      term: { _id: TERM, academicYear: '2026/2027', season: 'Winter' },
      major: 'CS',
      semester: 1,
      groupNumber: 1,
      status: 'draft',
      courses: [
        {
          offering: phys._id,
          courseCode: 'PHYS 101',
          slots: [
            { slotId: id(11), week: null },
            { slotId: id(12), week: 'A' },
          ],
          slotIds: [id(11), id(12)],
        },
      ],
      createdBy: 'Karim Coordinator',
      updatedAt: '2026-10-01T10:00:00.000Z',
      inUse: false,
    });
    expect(findTemplatesInUse).toHaveBeenCalledWith([TEMPLATE]);
    // Course codes come from one Offering query over all offerings, published or not.
    expect(Offering.find).toHaveBeenCalledTimes(1);
    expect(Offering.find).toHaveBeenCalledWith({ _id: { $in: [phys._id] } }, 'course');
  });

  it('reports inUse true when a student schedule uses the template', async () => {
    findTemplatesInUse.mockResolvedValue([TEMPLATE]);
    const res = await getOne(coordinator);
    expect(res.status).toBe(200);
    expect(res.body.data.inUse).toBe(true);
  });

  it('returns courseCode null for a deleted offering and createdBy null for a deleted user', async () => {
    offeringsReturn([]);
    doc = makeDoc({ createdBy: null });
    const res = await getOne(coordinator);
    expect(res.status).toBe(200);
    expect(res.body.data.courses[0].courseCode).toBeNull();
    expect(res.body.data.createdBy).toBeNull();
  });

  it('skips the course-code query for a template with no courses', async () => {
    doc = makeDoc({ courses: [] });
    const res = await getOne(coordinator);
    expect(res.status).toBe(200);
    expect(res.body.data.courses).toEqual([]);
    expect(Offering.find).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/schedule-templates/:id (REQ-029) access and validation', () => {
  it('returns 401 without a token and saves nothing', async () => {
    const res = await patchOne(null, { publish: false, courses: partialPicks() });
    expect(res.status).toBe(401);
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('returns 401 for an invalid token', async () => {
    const res = await request(app)
      .patch(`/api/schedule-templates/${TEMPLATE}`)
      .set('Authorization', 'Bearer not-a-token')
      .send({ courses: partialPicks() });
    expect(res.status).toBe(401);
  });

  it.each([
    ['advisor', advisor],
    ['administrator', administrator],
    ['normal student', student],
  ])('returns 403 for %s and saves nothing', async (_label, user) => {
    const res = await patchOne(user, { publish: false, courses: partialPicks() });
    expect(res.status).toBe(403);
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('returns 400 for a malformed id before any lookup', async () => {
    const res = await patchOne(coordinator, { courses: partialPicks() }, 'not-an-id');
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({ path: 'id', message: 'Template is not a valid id' });
    expect(ScheduleTemplate.findById).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown template without querying offerings', async () => {
    doc = null;
    const res = await patchOne(coordinator, { courses: partialPicks() }, id(999));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Template not found');
    expect(Offering.find).not.toHaveBeenCalled();
  });

  it('returns 400 when courses are missing', async () => {
    const res = await patchOne(coordinator, { publish: true });
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({ path: 'courses', message: 'Courses are required' });
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('returns 400 for an empty courses array', async () => {
    const res = await patchOne(coordinator, { courses: [] });
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({
      path: 'courses',
      message: 'Pick slots for at least one course',
    });
  });

  it('returns 400 for a course with no slots', async () => {
    const res = await patchOne(coordinator, { courses: [{ offering: phys._id, slots: [] }] });
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({
      path: 'courses.0.slots',
      message: 'Every listed course needs at least one slot',
    });
  });

  it('returns 400 for week C and saves nothing', async () => {
    const res = await patchOne(coordinator, {
      courses: [{ offering: phys._id, slots: [{ slotId: id(12), week: 'C' }] }],
    });
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({
      path: 'courses.0.slots.0.week',
      message: 'Week must be A or B',
    });
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('returns 400 for a malformed slot id and a non-boolean publish', async () => {
    const res = await patchOne(coordinator, {
      publish: 'maybe',
      courses: [{ offering: phys._id, slots: [{ slotId: 'xyz' }] }],
    });
    expect(res.status).toBe(400);
    const paths = res.body.details.map((d) => d.path);
    expect(paths).toContain('publish');
    expect(paths).toContain('courses.0.slots.0.slotId');
  });
});

describe('PATCH /api/schedule-templates/:id (REQ-029) business rules', () => {
  it('saves a partial draft and returns the GET shape with status draft', async () => {
    doc = makeDoc({ status: 'published', courses: completePicks() });
    const res = await patchOne(coordinator, { publish: false, courses: partialPicks() });
    expect(res.status).toBe(200);
    expect(doc.save).toHaveBeenCalledTimes(1);
    expect(doc.status).toBe('draft');
    expect(doc.courses).toEqual(partialPicks());
    expect(res.body.data.status).toBe('draft');
    expect(res.body.data.inUse).toBe(false);
    expect(res.body.data.courses).toEqual([
      {
        offering: phys._id,
        courseCode: 'PHYS 101',
        slots: [{ slotId: id(11), week: null }],
        slotIds: [id(11)],
      },
    ]);
  });

  it('treats a missing publish flag as a draft', async () => {
    const res = await patchOne(coordinator, { courses: partialPicks() });
    expect(res.status).toBe(200);
    expect(doc.status).toBe('draft');
  });

  it('refuses to publish an incomplete template, lists the problems and saves nothing', async () => {
    const res = await patchOne(coordinator, { publish: true, courses: partialPicks() });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The template cannot be published yet');
    expect(res.body.details).toContainEqual({
      path: 'courses',
      message: 'EDPT 201 is missing from the template',
    });
    expect(res.body.details).toContainEqual({
      path: 'courses',
      message: 'PHYS 101: 1 weekly tutorial still needed',
    });
    expect(doc.save).not.toHaveBeenCalled();
    expect(doc.status).toBe('draft');
  });

  it('publishes a complete template and keeps week A and B', async () => {
    const res = await patchOne(coordinator, { publish: true, courses: completePicks() });
    expect(res.status).toBe(200);
    expect(doc.save).toHaveBeenCalledTimes(1);
    expect(doc.status).toBe('published');
    expect(res.body.data.status).toBe('published');
    const physOut = res.body.data.courses.find((c) => c.courseCode === 'PHYS 101');
    expect(physOut.slots).toEqual([
      { slotId: id(11), week: null },
      { slotId: id(12), week: 'A' },
      { slotId: id(13), week: null },
    ]);
    const edptOut = res.body.data.courses.find((c) => c.courseCode === 'EDPT 201');
    expect(edptOut.slots[0]).toEqual({ slotId: id(21), week: 'B' });
  });

  it('lets a published template go back to draft', async () => {
    doc = makeDoc({ status: 'published', courses: completePicks() });
    const res = await patchOne(coordinator, { publish: false, courses: completePicks() });
    expect(res.status).toBe(200);
    expect(doc.status).toBe('draft');
    expect(res.body.data.status).toBe('draft');
  });

  it('accepts week null as a weekly pick', async () => {
    const res = await patchOne(coordinator, {
      publish: false,
      courses: [{ offering: phys._id, slots: [{ slotId: id(11), week: null }] }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.courses[0].slots).toEqual([{ slotId: id(11), week: null }]);
  });

  it('rejects a draft that is wrong (clash) even though drafts may be partial', async () => {
    const res = await patchOne(coordinator, {
      publish: false,
      courses: [
        { offering: phys._id, slots: [{ slotId: id(12), week: 'A' }] },
        { offering: edpt._id, slots: [{ slotId: id(21), week: 'A' }] },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The template has problems');
    expect(res.body.details[0].message).toContain('clashes with');
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('returns 400 for an offering not published for the template cohort, saves nothing', async () => {
    const res = await patchOne(coordinator, {
      publish: false,
      courses: [{ offering: id(99), slots: [{ slotId: id(11) }] }],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The template has problems');
    expect(res.body.details).toEqual([
      {
        path: 'courses',
        message: `Offering ${id(99)} is not a published offering for this term, major and semester`,
      },
    ]);
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('returns 400 for a slot of another offering', async () => {
    const res = await patchOne(coordinator, {
      courses: [{ offering: phys._id, slots: [{ slotId: id(21) }] }],
    });
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({
      path: 'courses',
      message: `PHYS 101: slot ${id(21)} does not belong to this offering`,
    });
  });

  it('ignores term, major, semester, groupNumber, createdBy and status in the body', async () => {
    const res = await patchOne(coordinator, {
      term: OTHER_TERM,
      major: 'DMET',
      semester: 7,
      groupNumber: 9,
      createdBy: id(777),
      status: 'published',
      publish: false,
      courses: partialPicks(),
    });
    expect(res.status).toBe(200);
    expect(doc.term).toBe(TERM);
    expect(doc.major).toBe('CS');
    expect(doc.semester).toBe(1);
    expect(doc.groupNumber).toBe(1);
    expect(doc.createdBy).toBe(coordinator._id);
    expect(doc.status).toBe('draft');
    // The cohort used for validation is the stored one, not the body's.
    expect(Offering.find.mock.calls[0][0]).toEqual({
      term: TERM,
      isPublished: true,
      eligibleGroups: { $elemMatch: { major: 'CS', semester: 1 } },
    });
    expect(res.body.data).toMatchObject({ major: 'CS', semester: 1, groupNumber: 1 });
  });

  it('returns 409 when the template is in use, and saves nothing', async () => {
    findTemplatesInUse.mockResolvedValue([TEMPLATE]);
    const res = await patchOne(coordinator, { publish: true, courses: completePicks() });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'This template is already assigned to students and can no longer be edited',
    );
    expect(findTemplatesInUse).toHaveBeenCalledWith([TEMPLATE]);
    expect(doc.save).not.toHaveBeenCalled();
    expect(doc.status).toBe('draft');
  });

  it('answers 409 (not 400) for an in-use template even when the picks are invalid', async () => {
    findTemplatesInUse.mockResolvedValue([TEMPLATE]);
    const res = await patchOne(coordinator, { publish: true, courses: partialPicks() });
    expect(res.status).toBe(409);
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('turns a VersionError on save into the save-conflict 409', async () => {
    doc.save.mockRejectedValue(
      Object.assign(new Error('No matching document'), { name: 'VersionError' }),
    );
    const res = await patchOne(coordinator, { publish: false, courses: partialPicks() });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'This template was changed by someone else meanwhile. Reload and try again',
    );
  });

  it('passes any other save error on as a 500', async () => {
    doc.save.mockRejectedValue(new Error('disk full'));
    const res = await patchOne(coordinator, { publish: false, courses: partialPicks() });
    expect(res.status).toBe(500);
  });
});

describe('GET /api/schedule-templates (REQ-029 inUse in the list)', () => {
  const listReturns = (list) =>
    ScheduleTemplate.find.mockImplementation(() => {
      const query = {
        populate: vi.fn(() => query),
        sort: vi.fn(() => query),
        lean: vi.fn().mockResolvedValue(list),
      };
      return query;
    });

  it('marks each template inUse with a single lookup', async () => {
    listReturns([
      { ...snapshot(makeDoc({ _id: id(901) })), courses: [{}, {}] },
      { ...snapshot(makeDoc({ _id: id(902), groupNumber: 2 })), courses: [{}] },
    ]);
    findTemplatesInUse.mockResolvedValue([id(902)]);
    const res = await request(app)
      .get('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator));
    expect(res.status).toBe(200);
    expect(findTemplatesInUse).toHaveBeenCalledTimes(1);
    expect(findTemplatesInUse).toHaveBeenCalledWith([id(901), id(902)]);
    expect(res.body.data.map((t) => [t._id, t.inUse, t.courseCount])).toEqual([
      [id(901), false, 2],
      [id(902), true, 1],
    ]);
    expect(res.body.data[0].createdBy).toBe('Karim Coordinator');
  });

  it('returns an empty list and still answers', async () => {
    listReturns([]);
    findTemplatesInUse.mockResolvedValue([]);
    const res = await request(app)
      .get('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('returns 403 for an advisor', async () => {
    const res = await request(app)
      .get('/api/schedule-templates')
      .set('Authorization', tokenFor(advisor));
    expect(res.status).toBe(403);
  });
});
