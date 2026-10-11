import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Preference from '../src/models/Preference.js';
import { findOpenAdvisingTerm, findLatestTerm } from '../src/services/termLookup.js';
import { rankPreferences, isAdvisingOpen } from '../src/services/preference.service.js';
import { signToken } from '../src/utils/jwt.js';

// Models and the term lookup are mocked so these tests need no database.
vi.mock('../src/models/User.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../src/models/RevokedToken.js', () => ({ default: { exists: vi.fn(async () => null) } })); // REQ-003: no token is logged out
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Preference.js', () => ({
  default: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/services/termLookup.js', () => ({
  findTermById: vi.fn(),
  findOpenAdvisingTerm: vi.fn(),
  findLatestTerm: vi.fn(),
}));

const lean = (value) => ({ lean: vi.fn().mockResolvedValue(value) });
const user = (role) => ({ _id: '64b000000000000000000011', role, isActive: true });
const tokenFor = (u) => {
  User.findById.mockResolvedValue(u);
  return `Bearer ${signToken(u)}`;
};
const openTerm = {
  _id: '64b0000000000000000000a1',
  academicYear: '2026/2027',
  season: 'Winter',
  advisingDeadline: new Date(Date.now() + 7 * 24 * 3600 * 1000),
};

beforeEach(() => {
  vi.clearAllMocks();
  Student.findOne.mockReturnValue(lean({ _id: '64b0000000000000000000b1' }));
  findOpenAdvisingTerm.mockResolvedValue(openTerm);
});

const problemsOf = (items) => {
  try {
    rankPreferences(items);
    return [];
  } catch (err) {
    return err.details.map((d) => d.message);
  }
};

describe('REQ-057 ranking and rules', () => {
  it('ranks by list order when no priorities are given', () => {
    const ranked = rankPreferences([
      { type: 'desiredDayOff', day: 'Thursday' },
      { type: 'avoidedTimeRange', startTime: '15:45', endTime: '17:15' },
      { type: 'preferredGroup', groupNumber: 2, courseCode: 'DMET 702', slotType: 'tutorial' },
    ]);
    expect(ranked.map((p) => `${p.priority}.${p.type}`)).toEqual([
      '1.desiredDayOff',
      '2.avoidedTimeRange',
      '3.preferredGroup',
    ]);
    expect(ranked[2]).toEqual({
      priority: 3,
      type: 'preferredGroup',
      groupNumber: 2,
      courseCode: 'DMET 702',
      slotType: 'tutorial',
    });
  });

  it('sorts by the given priorities and renumbers them 1..n', () => {
    const ranked = rankPreferences([
      { type: 'preferredDay', day: 'Sunday', priority: 7 },
      { type: 'desiredDayOff', day: 'Tuesday', priority: 2 },
    ]);
    expect(ranked.map((p) => `${p.priority}:${p.day}`)).toEqual(['1:Tuesday', '2:Sunday']);
  });

  it('rejects mixed or repeated priorities', () => {
    expect(
      problemsOf([
        { type: 'preferredDay', day: 'Sunday', priority: 1 },
        { type: 'avoidedDay', day: 'Monday' },
      ]),
    ).toContain('Give a priority to every preference, or to none of them');
    expect(
      problemsOf([
        { type: 'preferredDay', day: 'Sunday', priority: 1 },
        { type: 'avoidedDay', day: 'Monday', priority: 1 },
      ]),
    ).toContain('Priority 1 is used more than once');
  });

  it('rejects contradictions and duplicates', () => {
    expect(
      problemsOf([
        { type: 'preferredDay', day: 'Sunday' },
        { type: 'avoidedDay', day: 'Sunday' },
      ]),
    ).toContain('Sunday cannot be both a preferred day and an avoided day');
    expect(
      problemsOf([
        { type: 'preferredDay', day: 'Monday' },
        { type: 'desiredDayOff', day: 'Monday' },
      ]),
    ).toContain('Monday cannot be both a preferred day and a desired day off');
    expect(
      problemsOf([
        { type: 'desiredDayOff', day: 'Monday' },
        { type: 'desiredDayOff', day: 'Monday' },
      ]),
    ).toContain('Duplicate preference: desired day off Monday');
    expect(
      problemsOf([{ type: 'avoidedTimeRange', startTime: '10:00', endTime: '08:15' }]),
    ).toContain('End time must be after start time (10:00-08:15)');
    expect(
      problemsOf([
        { type: 'preferredTimeRange', startTime: '08:15', endTime: '11:30' },
        { type: 'avoidedTimeRange', startTime: '10:00', endTime: '13:15' },
      ]),
    ).toContain('avoided time range 10:00-13:15 overlaps preferred time range 08:15-11:30');
  });

  it('requires at least one available teaching day', () => {
    const allOff = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'].map(
      (day) => ({ type: 'desiredDayOff', day }),
    );
    expect(problemsOf(allOff)).toContain(
      'Leave at least one teaching day that is not avoided or off',
    );
  });

  it('is open only before the advising deadline', () => {
    const term = { advisingDeadline: new Date('2026-10-15T00:00:00Z') };
    expect(isAdvisingOpen(term, new Date('2026-10-14T23:59:59Z'))).toBe(true);
    expect(isAdvisingOpen(term, new Date('2026-10-15T00:00:00Z'))).toBe(false);
    expect(isAdvisingOpen({}, new Date())).toBe(false);
  });
});

describe('REQ-057 /api/preferences/me', () => {
  it('requires login', async () => {
    const res = await request(app).get('/api/preferences/me');
    expect(res.status).toBe(401);
  });

  it('is only for advising students', async () => {
    const res = await request(app)
      .get('/api/preferences/me')
      .set('Authorization', tokenFor(user('normal_student')));
    expect(res.status).toBe(403);
  });

  it('returns the open term and no preferences when nothing was submitted', async () => {
    Preference.findOne.mockReturnValue(lean(null));
    const res = await request(app)
      .get('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      isOpen: true,
      submitted: false,
      preferences: null,
      term: { season: 'Winter' },
    });
    expect(res.body.data.disclaimer).toMatch(/not guaranteed/);
  });

  it('saves ranked preferences', async () => {
    Preference.findOneAndUpdate.mockImplementation((_filter, update) =>
      lean({
        items: update.$set.items,
        note: update.$set.note,
        revision: 1,
        submittedAt: new Date(),
        updatedAt: new Date(),
      }),
    );
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({
        items: [
          { type: 'desiredDayOff', day: 'Thursday' },
          { type: 'preferredDay', day: 'Sunday' },
          { type: 'preferredGroup', groupNumber: 2, courseCode: 'CSEN 301', slotType: 'Tutorial' },
        ],
        note: '  I work on Thursdays ',
      });
    expect(res.status).toBe(200);
    expect(res.body.data.preferences.items.map((p) => p.priority)).toEqual([1, 2, 3]);
    expect(res.body.data.preferences.items[2].slotType).toBe('tutorial'); // stored in lowercase
    expect(res.body.data.preferences.note).toBe('I work on Thursdays');
    const [filter, update, options] = Preference.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ student: '64b0000000000000000000b1', term: openTerm._id });
    expect(update.$inc).toEqual({ revision: 1 });
    expect(options).toMatchObject({ upsert: true, runValidators: true });
  });

  it('rejects fields that do not belong to the preference type', async () => {
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({ items: [{ type: 'preferredDay', day: 'Sunday', groupNumber: 2 }] });
    expect(res.status).toBe(400);
    expect(Preference.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects Friday', async () => {
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({ items: [{ type: 'preferredDay', day: 'Friday' }] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].message).toBe('Day must be Saturday to Thursday');
  });

  it('rejects contradictions with a clear message', async () => {
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({
        items: [
          { type: 'preferredDay', day: 'Sunday' },
          { type: 'avoidedDay', day: 'Sunday' },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Sunday cannot be both a preferred day and an avoided day');
  });

  it('compares an avoided time range without a day with preferred ranges on every day', async () => {
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({
        items: [
          { type: 'preferredTimeRange', day: 'Sunday', startTime: '10:00', endTime: '13:00' },
          { type: 'avoidedTimeRange', startTime: '12:00', endTime: '14:00' },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/overlaps preferred time range 10:00-13:00 on Sunday/);
    expect(Preference.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('blocks changes after the advising deadline', async () => {
    findOpenAdvisingTerm.mockResolvedValue(null);
    findLatestTerm.mockResolvedValue({ ...openTerm, advisingDeadline: new Date('2020-01-01') });
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({ items: [{ type: 'preferredDay', day: 'Sunday' }] });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/advising deadline has passed/);
  });

  it('requires a preference or a note the first time', async () => {
    Preference.findOneAndUpdate.mockReturnValue(lean(null));
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({ items: [], note: '' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Add at least one preference or a note');
    const [, , options] = Preference.findOneAndUpdate.mock.calls[0];
    expect(options).toMatchObject({ upsert: false });
  });

  it('lets the student withdraw all submitted preferences', async () => {
    Preference.findOneAndUpdate.mockReturnValue(
      lean({
        items: [],
        note: '',
        revision: 3,
        submittedAt: new Date(),
        updatedAt: new Date(),
      }),
    );
    const res = await request(app)
      .put('/api/preferences/me')
      .set('Authorization', tokenFor(user('advising_student')))
      .send({ items: [], note: '' });
    expect(res.status).toBe(200);
    expect(res.body.data.preferences).toMatchObject({ items: [], note: '', revision: 3 });
    const [, update, options] = Preference.findOneAndUpdate.mock.calls[0];
    expect(update.$set).toEqual({ items: [], note: '' });
    expect(options).toMatchObject({ upsert: false });
  });
});
