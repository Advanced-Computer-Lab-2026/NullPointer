import { describe, it, expect } from 'vitest';
import { checkPlanTerms } from '../src/services/graduationPlanRules.js';

// REQ-103 and REQ-104: the rules that decide whether the terms an advisor chose are allowed. Pure: no database, no mocks.

const SEASONS = ['Winter', 'Spring', 'Summer'];
const limitFor = () => 24;

// A remaining course, as getAcademicHistory returns it. Offered in Winter and Spring unless said otherwise.
const course = (code, over = {}) => ({
  code,
  creditHours: 6,
  prerequisites: [],
  offeringSeasons: ['Winter', 'Spring'],
  status: 'not_taken',
  ...over,
});

const remaining = [
  course('CSEN 801'),
  course('CSEN 802', { prerequisites: ['CSEN 801'], offeringSeasons: ['Spring', 'Summer'] }),
  course('CSEN 803', { creditHours: 4 }),
  course('CSEN 804', { creditHours: 5, offeringSeasons: ['Winter', 'Spring', 'Summer'] }),
];

const winter = (...courseCodes) => ({ season: 'Winter', courseCodes });
const spring = (...courseCodes) => ({ season: 'Spring', courseCodes });
const summer = (...courseCodes) => ({ season: 'Summer', courseCodes });

const check = (requestedTerms, over = {}) =>
  checkPlanTerms({
    requestedTerms,
    remainingCourses: remaining,
    seasons: SEASONS,
    limitFor,
    ...over,
  });

// The error a check throws, so a test can look at its status and text.
const failure = (requestedTerms, over) => {
  try {
    check(requestedTerms, over);
  } catch (error) {
    return error;
  }
  throw new Error('The check accepted the terms');
};

describe('checkPlanTerms: a valid choice', () => {
  it('returns the terms with order and credit hours worked out by the function', () => {
    const { terms, exitExamCourseCode } = check(
      [spring('CSEN 802'), winter('CSEN 801', 'CSEN 804', 'CSEN 803')],
      { requireComplete: true },
    );

    expect(terms).toEqual([
      {
        order: 1,
        season: 'Winter',
        courseCodes: ['CSEN 801', 'CSEN 803', 'CSEN 804'],
        creditHours: 15,
      },
      { order: 2, season: 'Spring', courseCodes: ['CSEN 802'], creditHours: 6 },
    ]);
    expect(exitExamCourseCode).toBeNull();
  });

  it('never trusts the order or hours a client sends', () => {
    const { terms } = check([
      { season: 'Winter', courseCodes: ['CSEN 801'], order: 9, creditHours: 99 },
    ]);
    expect(terms).toEqual([
      { order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 },
    ]);
  });

  it('accepts a prerequisite that is already passed (not a remaining course)', () => {
    const courses = [course('CSEN 901', { prerequisites: ['CSEN 301'] })];
    const { terms } = checkPlanTerms({
      requestedTerms: [winter('CSEN 901')],
      remainingCourses: courses,
      seasons: SEASONS,
      limitFor,
      requireComplete: true,
    });
    expect(terms).toHaveLength(1);
  });

  it('accepts a prerequisite placed in an earlier term', () => {
    expect(() => check([winter('CSEN 801'), spring('CSEN 802')])).not.toThrow();
  });
});

describe('checkPlanTerms: a choice that is refused', () => {
  it('refuses a code that is not a remaining course of the student', () => {
    const error = failure([winter('CSEN 801', 'CSEN 999')]);
    expect(error.statusCode).toBe(400);
    expect(error.message).toContain('CSEN 999 is not a remaining course of this student');
  });

  it('refuses the same course placed twice', () => {
    const error = failure([winter('CSEN 801'), spring('CSEN 801')]);
    expect(error.message).toContain('CSEN 801 is placed more than once');
  });

  it('refuses a course placed in a season it is not offered in', () => {
    const error = failure([winter('CSEN 801', 'CSEN 802')]);
    expect(error.message).toContain('CSEN 802 is not offered in Winter');
  });

  it('refuses a prerequisite in the same term', () => {
    const error = failure([spring('CSEN 801', 'CSEN 802')]);
    expect(error.message).toContain('CSEN 802 must come after its prerequisite CSEN 801');
  });

  it('refuses a prerequisite in a later term', () => {
    // Both courses are offered in Winter and Spring, so only the order is wrong: 802 comes BEFORE its prerequisite 801.
    const error = failure([winter('CSEN 802'), spring('CSEN 801')], {
      remainingCourses: [course('CSEN 801'), course('CSEN 802', { prerequisites: ['CSEN 801'] })],
    });
    expect(error.message).toBe(
      'Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801',
    );
  });

  it('refuses a prerequisite that is remaining but not placed', () => {
    const error = failure([spring('CSEN 802')]);
    expect(error.message).toContain(
      'CSEN 802 needs CSEN 801, which is not placed in an earlier term',
    );
  });

  it('refuses a term above the credit-hour limit and says how many hours and what the limit is', () => {
    const error = failure([winter('CSEN 801', 'CSEN 803', 'CSEN 804')], { limitFor: () => 10 });
    expect(error.message).toContain('Winter has 15 credit hours, above the limit of 10');
  });

  it('applies the limit of each term separately', () => {
    // Winter holds 20, Spring only 5: the same 6-hour course fits in Winter and not in Spring.
    const limits = (n) => (n === 1 ? 20 : 5);
    expect(() => check([winter('CSEN 801')], { limitFor: limits })).not.toThrow();
    expect(failure([spring('CSEN 801')], { limitFor: limits }).message).toContain(
      'Spring has 6 credit hours, above the limit of 5',
    );
  });

  it('refuses a season that is not Winter, Spring or Summer', () => {
    const error = failure([{ season: 'Autumn', courseCodes: ['CSEN 801'] }]);
    expect(error.message).toContain(
      'Autumn is not one of the planned terms (Winter, Spring, Summer)',
    );
  });

  it('refuses the same season twice', () => {
    const error = failure([winter('CSEN 801'), winter('CSEN 804')]);
    expect(error.message).toContain('Winter appears more than once');
  });

  it('reports every problem in one message', () => {
    const error = failure([winter('CSEN 802', 'CSEN 999'), spring('CSEN 801', 'CSEN 801')], {
      limitFor: () => 3,
    });
    expect(error.statusCode).toBe(400);
    expect(error.message.startsWith('Cannot save the plan: ')).toBe(true);
    expect(error.message).toContain('CSEN 999 is not a remaining course of this student');
    expect(error.message).toContain('CSEN 801 is placed more than once');
    expect(error.message).toContain('CSEN 802 is not offered in Winter');
    expect(error.message).toContain('above the limit of 3');
    expect(error.message.split('; ').length).toBeGreaterThanOrEqual(4);
  });
});

describe('checkPlanTerms: completeness (requireComplete)', () => {
  it('lists every course that is not assigned', () => {
    const error = failure([winter('CSEN 801')], { requireComplete: true });
    expect(error.message).toContain(
      'these remaining courses are not assigned to a term: CSEN 802, CSEN 803, CSEN 804',
    );
  });

  it('lets the failed course of the approved exit exam stay unplaced and returns its code', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const { terms, exitExamCourseCode } = check(
      [winter('CSEN 801', 'CSEN 804'), spring('CSEN 802')],
      {
        remainingCourses: courses,
        requireComplete: true,
        exitExamCourseCode: 'CSEN 803',
      },
    );
    expect(exitExamCourseCode).toBe('CSEN 803');
    expect(terms.flatMap((t) => t.courseCodes)).not.toContain('CSEN 803');
  });

  it('matches the exit exam course without regard to case', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const { exitExamCourseCode } = check([winter('CSEN 801', 'CSEN 804'), spring('CSEN 802')], {
      remainingCourses: courses,
      requireComplete: true,
      exitExamCourseCode: 'csen 803',
    });
    expect(exitExamCourseCode).toBe('CSEN 803');
  });

  it('does not accept an exit exam course that is NOT failed as unplaced', () => {
    // CSEN 803 is only "not_taken": the exit exam may not replace it.
    const error = failure([winter('CSEN 801', 'CSEN 804'), spring('CSEN 802')], {
      requireComplete: true,
      exitExamCourseCode: 'CSEN 803',
    });
    expect(error.message).toContain('these remaining courses are not assigned to a term: CSEN 803');
  });

  it('does not use the exit exam when the failed course is placed anyway', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const { exitExamCourseCode } = check(
      [winter('CSEN 801', 'CSEN 803', 'CSEN 804'), spring('CSEN 802')],
      { remainingCourses: courses, requireComplete: true, exitExamCourseCode: 'CSEN 803' },
    );
    expect(exitExamCourseCode).toBeNull();
  });

  it('accepts an unfinished plan when requireComplete is not set', () => {
    const { terms } = check([winter('CSEN 801')]);
    expect(terms).toEqual([
      { order: 1, season: 'Winter', courseCodes: ['CSEN 801'], creditHours: 6 },
    ]);
  });

  it('accepts a plan with no terms at all when it may be unfinished', () => {
    expect(check([]).terms).toEqual([]);
  });
});

describe('checkPlanTerms: the saved terms', () => {
  it('drops empty terms and leaves no gap in the order', () => {
    const { terms } = check([winter(), spring(), summer('CSEN 804')]);
    expect(terms).toEqual([
      { order: 1, season: 'Summer', courseCodes: ['CSEN 804'], creditHours: 5 },
    ]);

    const second = check([winter('CSEN 801'), spring(), summer('CSEN 804')]).terms;
    expect(second.map((t) => [t.order, t.season])).toEqual([
      [1, 'Winter'],
      [2, 'Summer'],
    ]);
  });

  it('keeps the terms in the order Winter, Spring, Summer whatever order they were sent in', () => {
    const { terms } = check([summer('CSEN 804'), winter('CSEN 801')]);
    expect(terms.map((t) => t.season)).toEqual(['Winter', 'Summer']);
  });

  it('matches course codes without regard to case and saves the catalogue spelling', () => {
    const { terms } = check([winter('csen 801')]);
    expect(terms[0].courseCodes).toEqual(['CSEN 801']);
  });
});
