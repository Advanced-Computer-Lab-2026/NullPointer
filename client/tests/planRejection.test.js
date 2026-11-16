import { describe, expect, it } from 'vitest';
import { latestRejection } from '../src/utils/planRejection';

// REQ-113: the Coordinator's latest rejection of a plan, read from its history. A rejection entry has the status draft
// (the status the plan goes back to) and the Coordinator in `by`; the advisor's own entries ("Plan created", "Plan
// updated") are also drafts, but their `by` is the advisor who made the plan.

const ADVISOR = 'advisor-1';
const COORDINATOR = 'coordinator-1';
const entry = (status, by, note, at = '2026-11-10T10:00:00.000Z') => ({ status, by, note, at });

const draft = (history, extra = {}) => ({ status: 'draft', advisor: ADVISOR, history, ...extra });

describe('latestRejection', () => {
  it('is null for a plan that was never rejected', () => {
    const plan = draft([
      entry('draft', ADVISOR, 'Plan created'),
      entry('draft', ADVISOR, 'Plan updated'),
    ]);
    expect(latestRejection(plan)).toBeNull();
  });

  it('finds the rejection: a draft entry made by someone other than the advisor', () => {
    const plan = draft([
      entry('draft', ADVISOR, 'Plan created'),
      entry('submitted', ADVISOR, 'Plan submitted'),
      entry('draft', COORDINATOR, 'Place CSEN 803 earlier.', '2026-11-11T09:00:00.000Z'),
    ]);
    expect(latestRejection(plan)).toEqual({
      note: 'Place CSEN 803 earlier.',
      at: '2026-11-11T09:00:00.000Z',
    });
  });

  it('keeps showing it after the advisor updated the draft', () => {
    const plan = draft([
      entry('submitted', ADVISOR, 'Plan submitted'),
      entry('draft', COORDINATOR, 'Fix the terms.'),
      entry('draft', ADVISOR, 'Plan updated'),
    ]);
    expect(latestRejection(plan)).toMatchObject({ note: 'Fix the terms.' });
  });

  it('answers the LATEST rejection when the plan was rejected more than once', () => {
    const plan = draft([
      entry('draft', COORDINATOR, 'First rejection.', '2026-11-10T10:00:00.000Z'),
      entry('submitted', ADVISOR, 'Plan submitted'),
      entry('draft', COORDINATOR, 'Second rejection.', '2026-11-12T10:00:00.000Z'),
    ]);
    expect(latestRejection(plan)).toEqual({
      note: 'Second rejection.',
      at: '2026-11-12T10:00:00.000Z',
    });
  });

  it('compares ids when they are populated objects, and when they are plain ids', () => {
    const plan = {
      status: 'draft',
      advisor: { _id: ADVISOR },
      history: [
        entry('draft', { _id: ADVISOR }, 'Plan created'),
        entry('draft', { _id: COORDINATOR }, 'Rejected.'),
      ],
    };
    expect(latestRejection(plan)).toMatchObject({ note: 'Rejected.' });
    expect(
      latestRejection({ ...plan, history: [entry('draft', { _id: ADVISOR }, 'Plan created')] }),
    ).toBeNull();
  });

  it('answers an empty note when the entry has none', () => {
    const plan = draft([{ status: 'draft', by: COORDINATOR, at: '2026-11-11T09:00:00.000Z' }]);
    expect(latestRejection(plan)).toEqual({ note: '', at: '2026-11-11T09:00:00.000Z' });
  });

  it('ignores entries with no author', () => {
    const plan = draft([
      { status: 'draft', by: null, note: 'System entry', at: '2026-11-11T09:00:00.000Z' },
    ]);
    expect(latestRejection(plan)).toBeNull();
  });

  it('is null for a plan that is not a draft: a submitted or accepted plan was not sent back', () => {
    const history = [entry('draft', COORDINATOR, 'Rejected.')];
    expect(latestRejection(draft(history, { status: 'submitted' }))).toBeNull();
    expect(latestRejection(draft(history, { status: 'accepted' }))).toBeNull();
  });

  it('is null when the plan has no advisor to compare with', () => {
    expect(
      latestRejection({ status: 'draft', history: [entry('draft', COORDINATOR, 'Rejected.')] }),
    ).toBeNull();
  });

  it('is null for no plan, and for a draft with no history', () => {
    expect(latestRejection(null)).toBeNull();
    expect(latestRejection(undefined)).toBeNull();
    expect(latestRejection({ status: 'draft', advisor: ADVISOR })).toBeNull();
    expect(latestRejection(draft([]))).toBeNull();
  });
});
