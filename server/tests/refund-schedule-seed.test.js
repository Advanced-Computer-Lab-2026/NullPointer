import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { ADVISING_SCHEDULE_STATUS } from '../src/config/constants.js';
import seed, { demos } from '../seeds/19-refund-schedule-demo.seed.js';

// Seed 19, REQ-102 test data: advising schedules for the settled extra-hours demos, so a reversal can be seen
// removing courses from a draft and leaving a processed schedule alone. Models are mocked.

vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { exists: vi.fn(), create: vi.fn() } }));
vi.mock('../src/models/Course.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Offering.js', () => ({ default: { findOne: vi.fn(), create: vi.fn() } }));
vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/Term.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/User.js', () => ({ default: { findOne: vi.fn() } }));

const oid = () => new mongoose.Types.ObjectId();
const lean = (value) => ({ lean: async () => value });
const TERM_ID = oid();
const STAFF_ID = oid();
const SLOT_ID = oid();
const offeringOf = (code) => ({
  _id: oid(),
  code,
  slots: [{ _id: oid(), type: 'tutorial' }, { _id: SLOT_ID, type: 'lecture' }],
});

// email -> user id and user id -> student id, for every demo student
const users = new Map(demos.map((demo) => [demo.email, oid()]));
const students = new Map([...users.values()].map((userId) => [String(userId), oid()]));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  Term.findOne.mockReturnValue(lean({ _id: TERM_ID }));
  User.findOne.mockImplementation(({ email }) =>
    lean(email === 'coordinator@guc.edu.eg' ? { _id: STAFF_ID } : users.has(email) ? { _id: users.get(email) } : null),
  );
  Student.findOne.mockImplementation(({ user }) => lean({ _id: students.get(String(user)) }));
  Course.findOne.mockImplementation(({ code }) => ({
    collation: () => lean({ _id: oid(), code }),
  }));
  Offering.findOne.mockImplementation(() => lean(offeringOf('existing')));
  AdvisingSchedule.exists.mockResolvedValue(null);
});

describe('seed 19: advising schedules for the refund demos (REQ-102)', () => {
  it('gives each demo student one schedule with the status and courses of the table', async () => {
    await seed();

    expect(AdvisingSchedule.create).toHaveBeenCalledTimes(demos.length);
    for (const [index, demo] of demos.entries()) {
      const [doc] = AdvisingSchedule.create.mock.calls[index];
      const processed = demo.status === ADVISING_SCHEDULE_STATUS.PROCESSED;
      expect(doc).toMatchObject({
        student: students.get(String(users.get(demo.email))),
        term: TERM_ID,
        status: demo.status,
        createdBy: STAFF_ID,
        updatedBy: STAFF_ID,
      });
      expect(doc.entries.map((e) => e.courseCode)).toEqual(demo.codes);
      // the lecture slot is used, not the first slot
      expect(doc.entries.every((e) => e.slotId === SLOT_ID && e.slotType === 'lecture')).toBe(true);
      expect(Boolean(doc.processedBy)).toBe(processed);
    }
    // one processed schedule, so "left as it is" can be shown
    expect(demos.filter((d) => d.status === ADVISING_SCHEDULE_STATUS.PROCESSED)).toHaveLength(1);
  });

  it('is safe to run twice: existing offerings and schedules are kept', async () => {
    AdvisingSchedule.exists.mockResolvedValue({ _id: oid() });
    await seed();
    expect(Offering.create).not.toHaveBeenCalled();
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });

  it('creates a published offering with a lecture slot when the course has none this term', async () => {
    Offering.findOne.mockImplementation(() => lean(null));
    Offering.create.mockImplementation(async (doc) => ({
      toObject: () => ({ ...doc, _id: oid(), slots: [{ ...doc.slots[0], _id: SLOT_ID }] }),
    }));
    await seed();
    expect(Offering.create).toHaveBeenCalledTimes(2);
    expect(Offering.create.mock.calls[0][0]).toMatchObject({ term: TERM_ID, isPublished: true });
    expect(Offering.create.mock.calls[0][0].slots[0].type).toBe('lecture');
    expect(AdvisingSchedule.create).toHaveBeenCalledTimes(demos.length);
  });

  it('skips a student without a profile and stops when the term is missing', async () => {
    Student.findOne.mockImplementationOnce(() => lean(null));
    await seed();
    expect(AdvisingSchedule.create).toHaveBeenCalledTimes(demos.length - 1);

    vi.clearAllMocks();
    Term.findOne.mockReturnValue(lean(null));
    await seed();
    expect(AdvisingSchedule.create).not.toHaveBeenCalled();
  });
});
