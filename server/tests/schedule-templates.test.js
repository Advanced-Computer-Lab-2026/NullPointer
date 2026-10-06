import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import RevokedToken from '../src/models/RevokedToken.js';
import Term from '../src/models/Term.js';
import Offering from '../src/models/Offering.js';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';
import { signToken } from '../src/utils/jwt.js';
import {
  getCourseHours,
  sessionPlan,
  validateTemplate,
} from '../src/services/scheduleTemplateRules.js';

// The models are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { exists: vi.fn(), find: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ScheduleTemplate.js', () => ({
  default: { exists: vi.fn(), create: vi.fn(), find: vi.fn() },
}));

const id = (n) => n.toString(16).padStart(24, '0');
const TERM = id(1);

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

// PHYS 101 (3 lecture h, 2 tutorial h) and EDPT 201 (1 lecture h, 2 tutorial h), as in the curriculum sheet.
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

describe('session plan from course hours', () => {
  it('turns even hours into weekly sessions and an odd hour into an every-other-week one', () => {
    expect(sessionPlan({ lecture: 3, tutorial: 2, lab: 0 })).toEqual({
      lecture: { weekly: 1, alternating: 1 },
      tutorial: { weekly: 1, alternating: 0 },
      lab: { weekly: 0, alternating: 0 },
    });
    expect(sessionPlan({ lecture: 1, tutorial: 0, lab: 0 }).lecture).toEqual({
      weekly: 0,
      alternating: 1,
    });
    expect(sessionPlan({ lecture: 4, tutorial: 4, lab: 0 }).lecture).toEqual({
      weekly: 2,
      alternating: 0,
    });
  });

  it('has no plan when the catalogue hours are missing', () => {
    expect(getCourseHours({ code: 'X', lectureHours: 2 })).toBeNull();
    expect(sessionPlan(null)).toBeNull();
  });
});

describe('validateTemplate (REQ-028 rules)', () => {
  it('accepts a complete template where two odd-hour lectures alternate weeks in one time', () => {
    expect(
      validateTemplate({ courses: completePicks(), offerings, requireComplete: true }),
    ).toEqual([]);
  });

  it('reports a clash when both alternating lectures are in the same week', () => {
    const picks = completePicks();
    picks[1].slots[0].week = 'A';
    const issues = validateTemplate({ courses: picks, offerings, requireComplete: true });
    expect(issues).toEqual([
      'PHYS 101 lecture (Thursday 08:30-10:30) clashes with EDPT 201 lecture (Thursday 08:30-10:30)',
    ]);
  });

  it('reports a clash between a weekly and an alternating session at the same time', () => {
    const picks = completePicks();
    delete picks[1].slots[0].week;
    const issues = validateTemplate({ courses: picks, offerings, requireComplete: false });
    expect(issues.some((i) => i.includes('clashes with'))).toBe(true);
  });

  it('needs 1 weekly + 1 every-other-week lecture for 3 lecture hours', () => {
    const picks = completePicks();
    delete picks[0].slots[1].week; // both PHYS lectures picked as weekly
    const issues = validateTemplate({ courses: picks, offerings, requireComplete: true });
    expect(issues).toContain('PHYS 101: 2 weekly lectures picked but 1 needed');
    expect(issues).toContain('PHYS 101: 1 every-other-week lecture still needed');
  });

  it('lets a draft be partial but lists what is missing when publishing', () => {
    const partial = [{ offering: phys._id, slots: [{ slotId: id(11) }] }];
    expect(validateTemplate({ courses: partial, offerings, requireComplete: false })).toEqual([]);
    const issues = validateTemplate({ courses: partial, offerings, requireComplete: true });
    expect(issues).toContain('PHYS 101: 1 every-other-week lecture still needed');
    expect(issues).toContain('PHYS 101: 1 weekly tutorial still needed');
    expect(issues).toContain('EDPT 201 is missing from the template');
  });

  it('rejects a slot of another course and an offering outside the cohort', () => {
    const issues = validateTemplate({
      courses: [
        { offering: phys._id, slots: [{ slotId: id(21) }] },
        { offering: id(99), slots: [{ slotId: id(11) }] },
      ],
      offerings,
      requireComplete: false,
    });
    expect(issues).toContain(`PHYS 101: slot ${id(21)} does not belong to this offering`);
    expect(issues).toContain(
      `Offering ${id(99)} is not a published offering for this term, major and semester`,
    );
  });

  it('blocks publishing a course whose hours are missing in the catalogue', () => {
    const noHours = { ...edpt, course: { code: 'EDPT 201', name: 'Production Technology' } };
    const issues = validateTemplate({
      courses: completePicks(),
      offerings: [phys, noHours],
      requireComplete: true,
    });
    expect(issues).toEqual([
      'EDPT 201: lecture, tutorial and lab hours are missing in the course catalogue',
    ]);
  });
});

const coordinator = { _id: id(500), role: 'coordinator', isActive: true };
const advisor = { _id: id(501), role: 'advisor', isActive: true };
const tokenFor = (user) => {
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
const offeringsReturn = (list) =>
  Offering.find.mockReturnValue({
    populate: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(list) }),
  });

const body = (overrides = {}) => ({
  term: TERM,
  major: 'CS',
  semester: 1,
  groupNumber: 1,
  publish: true,
  courses: completePicks(),
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  RevokedToken.exists.mockResolvedValue(null);
  Term.exists.mockResolvedValue({ _id: TERM });
  ScheduleTemplate.exists.mockResolvedValue(null);
  ScheduleTemplate.create.mockImplementation(async (doc) => ({
    toObject: () => ({ _id: id(900), ...doc }),
  }));
  offeringsReturn(offerings);
});

describe('POST /api/schedule-templates (REQ-028)', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).post('/api/schedule-templates').send(body());
    expect(res.status).toBe(401);
  });

  it('returns 403 for a role other than Coordinator', async () => {
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(advisor))
      .send(body());
    expect(res.status).toBe(403);
    expect(ScheduleTemplate.create).not.toHaveBeenCalled();
  });

  it('returns 400 with a readable message when the group number is missing', async () => {
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator))
      .send(body({ groupNumber: undefined }));
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({
      path: 'groupNumber',
      message: 'Group number is required',
    });
  });

  it('returns 409 when the group already has a template in this term', async () => {
    ScheduleTemplate.exists.mockResolvedValue({ _id: id(901) });
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator))
      .send(body());
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      'A template for CS semester 1 group 1 already exists in this term',
    );
  });

  it('refuses to publish an incomplete template and lists the problems', async () => {
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator))
      .send(body({ courses: [{ offering: phys._id, slots: [{ slotId: id(11) }] }] }));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The template cannot be published yet');
    expect(res.body.details.map((d) => d.message)).toContain(
      'EDPT 201 is missing from the template',
    );
    expect(ScheduleTemplate.create).not.toHaveBeenCalled();
  });

  it('saves the same partial template as a draft', async () => {
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator))
      .send(
        body({ publish: false, courses: [{ offering: phys._id, slots: [{ slotId: id(11) }] }] }),
      );
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('draft');
  });

  it('publishes a complete template and records who created it', async () => {
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator))
      .send(body());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const saved = ScheduleTemplate.create.mock.calls[0][0];
    expect(saved.status).toBe('published');
    expect(String(saved.createdBy)).toBe(coordinator._id);
    expect(saved.courses[0].slots[1]).toEqual({ slotId: id(12), week: 'A' });
    expect(Offering.find).toHaveBeenCalledWith({
      term: TERM,
      isPublished: true,
      eligibleGroups: { $elemMatch: { major: 'CS', semester: 1 } },
    });
  });

  it('returns 404 for an unknown term', async () => {
    Term.exists.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/schedule-templates')
      .set('Authorization', tokenFor(coordinator))
      .send(body());
    expect(res.status).toBe(404);
  });
});

describe('GET /api/schedule-templates/options (REQ-028)', () => {
  it('returns each course with its session plan and slots with remaining seats', async () => {
    const res = await request(app)
      .get(`/api/schedule-templates/options?term=${TERM}&major=CS&semester=1`)
      .set('Authorization', tokenFor(coordinator));
    expect(res.status).toBe(200);
    const [first, second] = res.body.data;
    expect(first.courseCode).toBe('EDPT 201');
    expect(first.plan.lecture).toEqual({ weekly: 0, alternating: 1 });
    expect(second.courseCode).toBe('PHYS 101');
    expect(second.slots[0].remainingCapacity).toBe(20);
  });

  it('returns 400 when the major is not CS or DMET', async () => {
    const res = await request(app)
      .get(`/api/schedule-templates/options?term=${TERM}&major=XYZ&semester=1`)
      .set('Authorization', tokenFor(coordinator));
    expect(res.status).toBe(400);
  });
});
