import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import ScheduleTemplate from '../src/models/ScheduleTemplate.js';

// REQ-029 model rules, checked with validate() on new documents (no database connection needed).
const oid = () => new mongoose.Types.ObjectId();

const base = (courses) =>
  new ScheduleTemplate({
    term: oid(),
    major: 'CS',
    semester: 1,
    groupNumber: 1,
    status: 'draft',
    createdBy: oid(),
    courses,
  });

const plain = (course) => ({
  slots: course.slots.map((s) => ({ slotId: String(s.slotId), week: s.week })),
  slotIds: course.slotIds.map(String),
});

describe('ScheduleTemplate model (REQ-029)', () => {
  it('turns the older slotIds-only shape into weekly slots', async () => {
    const a = oid();
    const b = oid();
    const template = base([{ offering: oid(), slotIds: [a, b] }]);
    await template.validate();
    expect(plain(template.courses[0])).toEqual({
      slots: [
        { slotId: String(a), week: null },
        { slotId: String(b), week: null },
      ],
      slotIds: [String(a), String(b)],
    });
  });

  it('mirrors slots into slotIds and overrides stale slotIds', async () => {
    const a = oid();
    const b = oid();
    const stale = oid();
    const template = base([
      { offering: oid(), slots: [{ slotId: a }, { slotId: b, week: 'B' }], slotIds: [stale] },
    ]);
    await template.validate();
    expect(plain(template.courses[0])).toEqual({
      slots: [
        { slotId: String(a), week: null },
        { slotId: String(b), week: 'B' },
      ],
      slotIds: [String(a), String(b)],
    });
  });

  it('keeps slotIds synced after the courses are replaced (update path)', async () => {
    const template = base([{ offering: oid(), slots: [{ slotId: oid() }] }]);
    await template.validate();
    const c = oid();
    template.courses = [{ offering: oid(), slots: [{ slotId: c, week: 'A' }] }];
    await template.validate();
    expect(template.courses[0].slotIds.map(String)).toEqual([String(c)]);
  });

  it('accepts week null and rejects week C', async () => {
    await expect(
      base([{ offering: oid(), slots: [{ slotId: oid(), week: null }] }]).validate(),
    ).resolves.toBeUndefined();
    await expect(
      base([{ offering: oid(), slots: [{ slotId: oid(), week: 'C' }] }]).validate(),
    ).rejects.toThrow(/week/);
  });

  it('rejects an unknown status', async () => {
    const template = base([]);
    template.status = 'archived';
    await expect(template.validate()).rejects.toThrow(/status/);
  });

  it('declares the unique cohort index', () => {
    const indexes = ScheduleTemplate.schema.indexes();
    expect(indexes).toContainEqual([
      { term: 1, major: 1, semester: 1, groupNumber: 1 },
      expect.objectContaining({ unique: true }),
    ]);
  });
});
