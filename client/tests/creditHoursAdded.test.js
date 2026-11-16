import { describe, expect, it } from 'vitest';
import { summarizeHours } from '../src/utils/creditHours';

// REQ-071 / REQ-073: a course added to the draft counts in the hours from the moment it is added.
const offerings = [{ id: 'o1', code: 'CSEN 401', creditHours: 6 }];
const candidates = [{ courseCode: 'CSEN 301', creditHours: 6, selected: true }];

describe('hours of the courses added to the draft (REQ-071)', () => {
  it('counts an added course before any of its slots is picked', () => {
    const summary = summarizeHours({
      allowedHours: 30,
      candidates,
      extraCourses: [{ courseCode: 'CSEN 402', creditHours: 6 }],
    });
    expect(summary).toMatchObject({ selected: 12, mandatory: 6, other: 6, remaining: 18, extra: 0 });
  });

  it('counts a course once when it is added and its slots are picked', () => {
    const summary = summarizeHours({
      allowedHours: 30,
      offerings,
      entries: [{ offeringId: 'o1', slotId: 's1' }, { offeringId: 'o1', slotId: 's2' }],
      extraCourses: [{ courseCode: 'csen 401', creditHours: 6 }],
    });
    expect(summary.selected).toBe(6);
  });

  it('shows the hours above the allowance as extra hours', () => {
    const summary = summarizeHours({
      allowedHours: 10,
      candidates,
      extraCourses: [{ courseCode: 'CSEN 402', creditHours: 6 }],
    });
    expect(summary).toMatchObject({ selected: 12, extra: 2, remaining: 0 });
  });

  it('keeps unknown hours unknown when the semester has no allowance', () => {
    const summary = summarizeHours({ allowedHours: null, extraCourses: [{ courseCode: 'CSEN 402', creditHours: 6 }] });
    expect(summary).toMatchObject({ selected: 6, allowed: null, extra: null, remaining: null });
  });

  it('is unchanged without added courses', () => {
    expect(summarizeHours({ allowedHours: 30, candidates }).selected).toBe(6);
  });
});
