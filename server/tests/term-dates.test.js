import { describe, it, expect } from 'vitest';
import { termDateIssues } from '../src/utils/termDates.js';

describe('termDateIssues', () => {
  const validTerm = {
    termStart: '2026-01-01',
    termEnd: '2026-06-01',
    teachingStart: '2026-01-05',
    teachingEnd: '2026-05-25',
    advisingDeadline: '2026-01-10',
    swapDeadline: '2026-01-15',
  };

  it('returns no issues for a consistent term', () => {
    expect(termDateIssues(validTerm)).toEqual([]);
  });

  it('requires termEnd > termStart', () => {
    expect(termDateIssues({ ...validTerm, termEnd: '2026-01-01' })).toContainEqual({
      path: 'termEnd',
      message: 'Term end must be after term start',
    });
  });

  it('requires teachingEnd > teachingStart', () => {
    expect(termDateIssues({ ...validTerm, teachingEnd: '2026-01-05' })).toContainEqual({
      path: 'teachingEnd',
      message: 'Teaching end must be after teaching start',
    });
  });

  it('requires teachingStart >= termStart', () => {
    expect(termDateIssues({ ...validTerm, teachingStart: '2025-12-31' })).toContainEqual({
      path: 'teachingStart',
      message: 'Teaching must not start before the term starts',
    });
  });

  it('requires teachingEnd <= termEnd', () => {
    expect(termDateIssues({ ...validTerm, teachingEnd: '2026-06-02' })).toContainEqual({
      path: 'teachingEnd',
      message: 'Teaching must not end after the term ends',
    });
  });

  it('requires advisingDeadline <= teachingEnd', () => {
    expect(termDateIssues({ ...validTerm, advisingDeadline: '2026-05-26' })).toContainEqual({
      path: 'advisingDeadline',
      message: 'The advising deadline must not be after teaching ends',
    });
  });

  it('requires swapDeadline <= teachingEnd', () => {
    expect(termDateIssues({ ...validTerm, swapDeadline: '2026-05-26' })).toContainEqual({
      path: 'swapDeadline',
      message: 'The swap deadline must not be after teaching ends',
    });
  });

  it('allows boundaries (equal dates)', () => {
    const boundaries = {
      ...validTerm,
      teachingStart: validTerm.termStart,
      teachingEnd: validTerm.termEnd,
      advisingDeadline: validTerm.teachingEnd,
      swapDeadline: validTerm.teachingEnd,
    };
    expect(termDateIssues(boundaries)).toEqual([]);
  });

  it('allows deadlines earlier than termStart', () => {
    expect(termDateIssues({ ...validTerm, advisingDeadline: '2025-12-01' })).toEqual([]);
  });

  it('skips rules when values are missing or invalid', () => {
    expect(termDateIssues({ termStart: '2026-01-01' })).toEqual([]);
    expect(termDateIssues({ termStart: 'not-a-date', termEnd: '2026-01-01' })).toEqual([]);
  });

  it('checks only rules applicable to provided dates in partial objects', () => {
    const partial = {
      termStart: '2026-01-01',
      termEnd: '2025-12-01',
    };
    const issues = termDateIssues(partial);
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe('termEnd');
  });
});
