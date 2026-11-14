import { describe, expect, it } from 'vitest';
import { summarizeHours } from '../src/utils/creditHours';

// REQ-073: the hours summary follows what is picked, whether or not it is saved.
const offerings = [
  { id: 'o1', code: 'CSEN 401', creditHours: 6 },
  { id: 'o2', code: 'MATH 301', creditHours: 4 },
];
const candidates = [
  { courseCode: 'CSEN 301', creditHours: 6, selected: true },
  { courseCode: 'PHYS 201', creditHours: 4, selected: false },
];

describe('REQ-073 summarizeHours', () => {
  it('is all zeros except the allowance for an empty schedule', () => {
    expect(summarizeHours({ allowedHours: 34 })).toEqual({
      allowed: 34,
      selected: 0,
      mandatory: 0,
      other: 0,
      project: null,
      extra: 0,
      remaining: 34,
      mandatoryUsesAllHours: false,
    });
  });

  it('counts the chosen mandatory courses before they have slots', () => {
    const summary = summarizeHours({ allowedHours: 34, candidates });
    expect(summary).toMatchObject({ selected: 6, mandatory: 6, other: 0, remaining: 28 });
  });

  it('adds the courses picked in the editor once per course, however many slots they have', () => {
    const entries = [
      { offeringId: 'o1', slotId: 's1' },
      { offeringId: 'o1', slotId: 's2' },
      { offeringId: 'o2', slotId: 's3' },
    ];
    const summary = summarizeHours({ allowedHours: 34, candidates, offerings, entries });
    expect(summary).toMatchObject({ selected: 16, mandatory: 6, other: 10, remaining: 18, extra: 0 });
  });

  it('counts a mandatory course that is also picked only once', () => {
    const entries = [{ offeringId: 'o3', slotId: 's9' }];
    const both = [...offerings, { id: 'o3', code: 'csen 301', creditHours: 6 }];
    expect(summarizeHours({ allowedHours: 34, candidates, offerings: both, entries }).selected).toBe(6);
  });

  it('shows the hours above the allowance as extra, and none remaining', () => {
    const entries = [{ offeringId: 'o1', slotId: 's1' }];
    const summary = summarizeHours({ allowedHours: 10, candidates, offerings, entries });
    expect(summary).toMatchObject({ selected: 12, extra: 2, remaining: 0 });
  });

  it('notices when the mandatory courses use all the allowed hours', () => {
    expect(summarizeHours({ allowedHours: 6, candidates }).mandatoryUsesAllHours).toBe(true);
    expect(summarizeHours({ allowedHours: 7, candidates }).mandatoryUsesAllHours).toBe(false);
  });

  it('leaves allowed, extra and remaining empty when there is no allowance', () => {
    const summary = summarizeHours({ allowedHours: null, candidates });
    expect(summary).toMatchObject({ allowed: null, extra: null, remaining: null, mandatoryUsesAllHours: false });
    expect(summary.selected).toBe(6);
  });

  it('ignores picks whose offering is unknown', () => {
    const entries = [{ offeringId: 'gone', slotId: 's1' }];
    expect(summarizeHours({ allowedHours: 34, offerings, entries }).selected).toBe(0);
  });
});

// REQ-060: in the bachelor term the project hours are selected and every other course hour is extra
// (docs/schema.md, 'Bachelor term').
describe('REQ-073 summarizeHours in the bachelor term (REQ-060)', () => {
  const bachelorProject = { courseCode: 'CSEN 6801', projectHours: 20, courseCodes: ['CSEN 401'] };
  const entries = [{ offeringId: 'o1', slotId: 's1' }];

  it('selects the project hours and counts every course hour as extra, even within the allowance', () => {
    expect(summarizeHours({ allowedHours: 24, offerings, entries, bachelorProject })).toEqual({
      allowed: 24,
      selected: 26,
      mandatory: 0,
      other: 6,
      project: 20,
      extra: 6,
      remaining: 0,
      mandatoryUsesAllHours: false,
    });
  });

  it('shows only the project before any course is added', () => {
    const summary = summarizeHours({ allowedHours: 24, bachelorProject });
    expect(summary).toMatchObject({ selected: 20, project: 20, extra: 0, remaining: 0 });
  });
});
