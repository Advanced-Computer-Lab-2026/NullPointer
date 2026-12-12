import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import SwapEntry from '../src/models/SwapEntry.js';
import SwapMatch from '../src/models/SwapMatch.js';

// Sprint 3, Smart Swap Marketplace: model validation (no database: validateSync only).
const id = () => new mongoose.Types.ObjectId();
const preference = (rank, template = id()) => ({ template, groupNumber: rank + 1, rank });
const entry = (preferences) =>
  new SwapEntry({ student: id(), term: id(), fromTemplate: id(), fromGroup: 1, preferences });

describe('SwapEntry', () => {
  it('accepts 1 to 3 ranked groups and starts searching', () => {
    const doc = entry([preference(1), preference(2), preference(3)]);
    expect(doc.validateSync()).toBeUndefined();
    expect(doc.status).toBe('searching');
  });

  it('refuses no groups, more than three, a repeated group or a repeated rank', () => {
    const same = id();
    expect(entry([]).validateSync()?.errors.preferences).toBeDefined();
    expect(entry([1, 2, 3, 3].map((r) => preference(r))).validateSync()).toBeDefined();
    expect(
      entry([preference(1, same), preference(2, same)]).validateSync()?.errors.preferences,
    ).toBeDefined();
    expect(entry([preference(1), preference(1)]).validateSync()?.errors.preferences).toBeDefined();
  });

  it('has one active entry per student and term', () => {
    const index = SwapEntry.schema
      .indexes()
      .find(([, options]) => options.name === 'one_active_entry_per_student_term');
    expect(index[0]).toEqual({ student: 1, term: 1 });
    expect(index[1].unique).toBe(true);
    expect(index[1].partialFilterExpression).toEqual({ status: { $in: ['searching', 'on_hold'] } });
  });
});

describe('SwapMatch', () => {
  const member = () => ({
    entry: id(),
    student: id(),
    user: id(),
    fromTemplate: id(),
    fromGroup: 1,
    toTemplate: id(),
    toGroup: 2,
    rank: 1,
  });
  const match = (members) =>
    new SwapMatch({ term: id(), type: 'direct', members, memberKey: 'a-b', expiresAt: new Date() });

  it('needs two or three members', () => {
    expect(match([member(), member()]).validateSync()).toBeUndefined();
    expect(match([member(), member(), member()]).validateSync()).toBeUndefined();
    expect(match([member()]).validateSync()?.errors.members).toBeDefined();
    expect(
      match([member(), member(), member(), member()]).validateSync()?.errors.members,
    ).toBeDefined();
  });
});
