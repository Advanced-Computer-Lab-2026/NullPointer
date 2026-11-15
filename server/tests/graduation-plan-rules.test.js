import { describe, it, expect } from 'vitest';
import {
  PLAN_TERM_COUNT,
  checkPlanTerms,
  exitExamCovers,
  remainingTerms,
  termLabel,
} from '../src/services/graduationPlanRules.js';

// REQ-103 and REQ-104: the terms a student has ahead, and the rules that decide whether the terms an advisor chose are
// allowed. Pure: no database, no mocks.

describe('remainingTerms: the terms ahead of a student', () => {
  const labels = (semester, season) => remainingTerms(semester, season).map(termLabel);

  it('a plan covers only the next 3 terms', () => {
    expect(PLAN_TERM_COUNT).toBe(3);
    for (const [semester, season] of [[1, null], [5, 'Winter'], [8, 'Spring'], [10, 'Summer'], [12, 'Spring']]) {
      expect(remainingTerms(semester, season)).toHaveLength(3);
    }
  });

  it('semester 5 in Winter: Spring 6, Summer 6, Winter 7', () => {
    expect(labels(5, 'Winter')).toEqual(['Spring 6', 'Summer 6', 'Winter 7']);
  });

  it('semester 7 in Winter: Spring 8, Summer 8, Winter 9', () => {
    expect(labels(7, 'Winter')).toEqual(['Spring 8', 'Summer 8', 'Winter 9']);
  });

  it('puts Winter on odd semesters, Spring on even ones, and one Summer after every Spring', () => {
    for (const term of remainingTerms(1, null)) {
      if (term.season === 'Winter') expect(term.semester % 2).toBe(1);
      else expect(term.semester % 2).toBe(0);
    }
    const summers = remainingTerms(1, null).filter((t) => t.season === 'Summer');
    const springs = remainingTerms(1, null).filter((t) => t.season === 'Spring');
    expect(summers.map((t) => t.semester)).toEqual(springs.map((t) => t.semester));
  });

  it('a Summer keeps the number of the Spring before it', () => {
    expect(remainingTerms(1, null)).toContainEqual({ season: 'Summer', semester: 2 });
  });

  it("semester 4 in Spring: this year's Summer 4 is still ahead and comes first", () => {
    expect(labels(4, 'Spring').slice(0, 3)).toEqual(['Summer 4', 'Winter 5', 'Spring 6']);
  });

  it('semester 4 in Winter or Summer, or with no season: Summer 4 is not ahead', () => {
    expect(labels(4, 'Winter')[0]).toBe('Winter 5');
    expect(labels(4, 'Summer')[0]).toBe('Winter 5');
    expect(labels(4, null)[0]).toBe('Winter 5');
  });

  it('an odd semester in Spring has no Summer of its own to come', () => {
    expect(labels(5, 'Spring')[0]).toBe('Spring 6');
  });

  it('semester 8 in Spring: Summer 8, Winter 9, Spring 10', () => {
    expect(labels(8, 'Spring')).toEqual(['Summer 8', 'Winter 9', 'Spring 10']);
  });

  it('there is no last semester: semester 10 goes on to 11, 12 and 13', () => {
    expect(labels(10, 'Spring')).toEqual(['Summer 10', 'Winter 11', 'Spring 12']);
    expect(labels(10, 'Summer')).toEqual(['Winter 11', 'Spring 12', 'Summer 12']);
    expect(labels(10, 'Winter')).toEqual(['Winter 11', 'Spring 12', 'Summer 12']);
    expect(labels(11, 'Winter')).toEqual(['Spring 12', 'Summer 12', 'Winter 13']);
  });
});

// The terms of the tests below: what remainingTerms and the limits give for a student of semester 8 in Spring.
const plannedTerms = [
  { season: 'Summer', semester: 8, limit: 10 },
  { season: 'Winter', semester: 9, limit: 24 },
  { season: 'Spring', semester: 10, limit: 24 },
  { season: 'Summer', semester: 10, limit: 12 },
];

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

const term = (season, semester, ...courseCodes) => ({ season, semester, courseCodes });

const check = (requestedTerms, over = {}) =>
  checkPlanTerms({ requestedTerms, remainingCourses: remaining, plannedTerms, ...over });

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
      [term('Spring', 10, 'CSEN 802'), term('Winter', 9, 'CSEN 801', 'CSEN 804', 'CSEN 803')],
      { requireComplete: true },
    );

    expect(terms).toEqual([
      {
        order: 1,
        season: 'Winter',
        semester: 9,
        courseCodes: ['CSEN 801', 'CSEN 803', 'CSEN 804'],
        creditHours: 15,
      },
      { order: 2, season: 'Spring', semester: 10, courseCodes: ['CSEN 802'], creditHours: 6 },
    ]);
    expect(exitExamCourseCode).toBeNull();
  });

  it('never trusts the order or hours a client sends', () => {
    const { terms } = check([{ ...term('Winter', 9, 'CSEN 801'), order: 9, creditHours: 99 }]);
    expect(terms).toEqual([
      { order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
    ]);
  });

  it('accepts a prerequisite that is already passed (not a remaining course)', () => {
    const { terms } = checkPlanTerms({
      requestedTerms: [term('Winter', 9, 'CSEN 901')],
      remainingCourses: [course('CSEN 901', { prerequisites: ['CSEN 301'] })],
      plannedTerms,
      requireComplete: true,
    });
    expect(terms).toHaveLength(1);
  });

  it('accepts a prerequisite placed in an earlier term', () => {
    expect(() =>
      check([term('Winter', 9, 'CSEN 801'), term('Spring', 10, 'CSEN 802')]),
    ).not.toThrow();
  });

  it('accepts a Summer term of the graduation year with up to 12 hours', () => {
    const summerCourses = [
      course('CSEN 811', { offeringSeasons: ['Summer'] }),
      course('CSEN 812', { offeringSeasons: ['Summer'] }),
    ];
    const { terms } = check([term('Summer', 10, 'CSEN 811', 'CSEN 812')], {
      remainingCourses: summerCourses,
    });
    expect(terms).toEqual([
      {
        order: 1,
        season: 'Summer',
        semester: 10,
        courseCodes: ['CSEN 811', 'CSEN 812'],
        creditHours: 12,
      },
    ]);
  });
});

describe('checkPlanTerms: a choice that is refused', () => {
  it('refuses a code that is not a remaining course of the student', () => {
    const error = failure([term('Winter', 9, 'CSEN 801', 'CSEN 999')]);
    expect(error.statusCode).toBe(400);
    expect(error.message).toContain('CSEN 999 is not a remaining course of this student');
  });

  it('refuses the same course placed twice', () => {
    const error = failure([term('Winter', 9, 'CSEN 801'), term('Spring', 10, 'CSEN 801')]);
    expect(error.message).toContain('CSEN 801 is placed more than once');
  });

  it('refuses a course placed in a season it is not offered in', () => {
    const error = failure([term('Winter', 9, 'CSEN 801', 'CSEN 802')]);
    expect(error.message).toContain('CSEN 802 is not offered in Winter');
  });

  it('refuses a prerequisite in the same term', () => {
    const error = failure([term('Spring', 10, 'CSEN 801', 'CSEN 802')]);
    expect(error.message).toContain('CSEN 802 must come after its prerequisite CSEN 801');
  });

  it('refuses a prerequisite in a later term', () => {
    // Both courses are offered in Winter and Spring, so only the order is wrong: 802 comes BEFORE its prerequisite 801.
    const error = failure([term('Winter', 9, 'CSEN 802'), term('Spring', 10, 'CSEN 801')], {
      remainingCourses: [course('CSEN 801'), course('CSEN 802', { prerequisites: ['CSEN 801'] })],
    });
    expect(error.message).toBe(
      'Cannot save the plan: CSEN 802 must come after its prerequisite CSEN 801',
    );
  });

  it('refuses a prerequisite that is remaining but not placed', () => {
    const error = failure([term('Spring', 10, 'CSEN 802')]);
    expect(error.message).toContain(
      'CSEN 802 needs CSEN 801, which is not placed in an earlier term',
    );
  });

  it('refuses a term above its limit and says the term, how many hours and the limit', () => {
    const error = failure([term('Summer', 8, 'CSEN 804', 'CSEN 802')]);
    expect(error.message).toContain(
      'Summer 8 has 11 credit hours, which is above its limit of 10 credit hours',
    );
  });

  it('applies the limit of each term separately', () => {
    // Summer 8 holds 10 hours and Summer 10 holds 12: 11 hours fit in the second only.
    const eleven = [
      course('CSEN 804', { creditHours: 5, offeringSeasons: ['Summer'] }),
      course('CSEN 806', { creditHours: 6, offeringSeasons: ['Summer'] }),
    ];
    expect(
      failure([term('Summer', 8, 'CSEN 804', 'CSEN 806')], { remainingCourses: eleven }).message,
    ).toContain('Summer 8 has 11 credit hours, which is above its limit of 10 credit hours');
    expect(() =>
      check([term('Summer', 10, 'CSEN 804', 'CSEN 806')], { remainingCourses: eleven }),
    ).not.toThrow();
  });

  it('refuses a term that is not one of the remaining terms, and names it', () => {
    const error = failure([term('Winter', 5, 'CSEN 801')]);
    expect(error.message).toContain('Winter 5 is not one of the remaining terms of this student');
  });

  it("refuses a Summer that is not ahead, such as this year's Summer when the student is not in Spring", () => {
    const error = failure([term('Summer', 8, 'CSEN 804')], { plannedTerms: plannedTerms.slice(1) });
    expect(error.message).toContain('Summer 8 is not one of the remaining terms of this student');
  });

  it('refuses the same term twice', () => {
    const error = failure([term('Winter', 9, 'CSEN 801'), term('Winter', 9, 'CSEN 804')]);
    expect(error.message).toContain('Winter 9 appears more than once');
  });

  it('accepts the same season in two different semesters', () => {
    const summerCourses = [
      course('CSEN 811', { offeringSeasons: ['Summer'] }),
      course('CSEN 812', { offeringSeasons: ['Summer'] }),
    ];
    expect(() =>
      check([term('Summer', 8, 'CSEN 811'), term('Summer', 10, 'CSEN 812')], {
        remainingCourses: summerCourses,
      }),
    ).not.toThrow();
  });

  it('reports every problem in one message', () => {
    const error = failure(
      [term('Winter', 9, 'CSEN 802', 'CSEN 999'), term('Spring', 10, 'CSEN 801', 'CSEN 801')],
      { plannedTerms: plannedTerms.map((t) => ({ ...t, limit: 3 })) },
    );
    expect(error.statusCode).toBe(400);
    expect(error.message.startsWith('Cannot save the plan: ')).toBe(true);
    expect(error.message).toContain('CSEN 999 is not a remaining course of this student');
    expect(error.message).toContain('CSEN 801 is placed more than once');
    expect(error.message).toContain('CSEN 802 is not offered in Winter');
    expect(error.message).toContain('above its limit of 3 credit hours');
    expect(error.message.split('; ').length).toBeGreaterThanOrEqual(4);
  });
});

describe('checkPlanTerms: completeness (requireComplete)', () => {
  it('lists every course that is not assigned', () => {
    const error = failure([term('Winter', 9, 'CSEN 801')], { requireComplete: true });
    expect(error.message).toContain(
      'these remaining courses are not assigned to a term: CSEN 802, CSEN 803, CSEN 804',
    );
  });

  it('lets the failed course of the approved exit exam stay unplaced and returns its code', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const { terms, exitExamCourseCode } = check(
      [term('Winter', 9, 'CSEN 801', 'CSEN 804'), term('Spring', 10, 'CSEN 802')],
      { remainingCourses: courses, requireComplete: true, exitExamCourseCode: 'CSEN 803' },
    );
    expect(exitExamCourseCode).toBe('CSEN 803');
    expect(terms.flatMap((t) => t.courseCodes)).not.toContain('CSEN 803');
  });

  it('matches the exit exam course without regard to case', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const { exitExamCourseCode } = check(
      [term('Winter', 9, 'CSEN 801', 'CSEN 804'), term('Spring', 10, 'CSEN 802')],
      { remainingCourses: courses, requireComplete: true, exitExamCourseCode: 'csen 803' },
    );
    expect(exitExamCourseCode).toBe('CSEN 803');
  });

  it('does not accept an exit exam course that is NOT failed as unplaced', () => {
    // CSEN 803 is only "not_taken": the exit exam may not replace it.
    const error = failure(
      [term('Winter', 9, 'CSEN 801', 'CSEN 804'), term('Spring', 10, 'CSEN 802')],
      { requireComplete: true, exitExamCourseCode: 'CSEN 803' },
    );
    expect(error.message).toContain('these remaining courses are not assigned to a term: CSEN 803');
  });

  it('does not use the exit exam when the failed course is placed anyway', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const { exitExamCourseCode } = check(
      [term('Winter', 9, 'CSEN 801', 'CSEN 803', 'CSEN 804'), term('Spring', 10, 'CSEN 802')],
      { remainingCourses: courses, requireComplete: true, exitExamCourseCode: 'CSEN 803' },
    );
    expect(exitExamCourseCode).toBeNull();
  });

  it('accepts an unfinished plan when requireComplete is not set', () => {
    const { terms } = check([term('Winter', 9, 'CSEN 801')]);
    expect(terms).toEqual([
      { order: 1, season: 'Winter', semester: 9, courseCodes: ['CSEN 801'], creditHours: 6 },
    ]);
  });

  it('accepts a plan with no terms at all when it may be unfinished', () => {
    expect(check([]).terms).toEqual([]);
  });
});

describe('checkPlanTerms: the saved terms', () => {
  it('drops empty terms and leaves no gap in the order', () => {
    const { terms } = check([
      term('Winter', 9),
      term('Spring', 10),
      term('Summer', 10, 'CSEN 804'),
    ]);
    expect(terms).toEqual([
      { order: 1, season: 'Summer', semester: 10, courseCodes: ['CSEN 804'], creditHours: 5 },
    ]);

    const second = check([
      term('Winter', 9, 'CSEN 801'),
      term('Spring', 10),
      term('Summer', 10, 'CSEN 804'),
    ]).terms;
    expect(second.map((t) => [t.order, termLabel(t)])).toEqual([
      [1, 'Winter 9'],
      [2, 'Summer 10'],
    ]);
  });

  it('keeps the terms in the order of the timeline whatever order they were sent in', () => {
    const { terms } = check([term('Summer', 10, 'CSEN 804'), term('Winter', 9, 'CSEN 801')]);
    expect(terms.map(termLabel)).toEqual(['Winter 9', 'Summer 10']);
  });

  it('matches course codes without regard to case and saves the catalogue spelling', () => {
    const { terms } = check([term('Winter', 9, 'csen 801')]);
    expect(terms[0].courseCodes).toEqual(['CSEN 801']);
  });
});

describe('checkPlanTerms: input with missing parts', () => {
  it('a term sent without courseCodes places nothing', () => {
    const { terms } = check([{ season: 'Winter', semester: 9 }]);
    expect(terms).toEqual([]);
  });

  it('a course without offeringSeasons is not offered in any season', () => {
    const error = failure([term('Winter', 9, 'CSEN 901')], {
      remainingCourses: [{ code: 'CSEN 901', creditHours: 4, status: 'not_taken' }],
    });
    expect(error.message).toContain('CSEN 901 is not offered in Winter');
  });

  it('a course without a prerequisites list has nothing to check', () => {
    const { terms } = check([term('Winter', 9, 'CSEN 902')], {
      remainingCourses: [
        { code: 'CSEN 902', creditHours: 4, offeringSeasons: ['Winter'], status: 'not_taken' },
      ],
    });
    expect(terms).toHaveLength(1);
  });

  it('a prerequisite given in another case is still found among the remaining courses', () => {
    const error = failure([term('Spring', 10, 'CSEN 802')], {
      remainingCourses: [
        course('CSEN 801'),
        course('CSEN 802', { prerequisites: ['csen 801'], offeringSeasons: ['Spring'] }),
      ],
    });
    expect(error.message).toContain(
      'CSEN 802 needs csen 801, which is not placed in an earlier term',
    );
  });
});

describe('checkPlanTerms: the exit exam does not hide other unassigned courses', () => {
  it('lists the course that is not covered, and not the one the exit exam covers', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const error = failure([term('Winter', 9, 'CSEN 801'), term('Spring', 10, 'CSEN 802')], {
      remainingCourses: courses,
      requireComplete: true,
      exitExamCourseCode: 'CSEN 803',
    });
    expect(error.message).toContain('these remaining courses are not assigned to a term: CSEN 804');
    expect(error.message).not.toContain('CSEN 803');
  });

  it('with no exit exam, a failed course left out is reported like any other', () => {
    const courses = remaining.map((c) => (c.code === 'CSEN 803' ? { ...c, status: 'failed' } : c));
    const error = failure(
      [term('Winter', 9, 'CSEN 801', 'CSEN 804'), term('Spring', 10, 'CSEN 802')],
      {
        remainingCourses: courses,
        requireComplete: true,
      },
    );
    expect(error.message).toContain('not assigned to a term: CSEN 803');
  });

  it('the exit exam course is covered only when it is really left out, even without requireComplete', () => {
    const { exitExamCourseCode } = check([term('Winter', 9, 'CSEN 801')], {
      exitExamCourseCode: 'CSEN 803',
    });
    expect(exitExamCourseCode).toBeNull();
  });
});

describe('remainingTerms: past semester 10', () => {
  it('semester 12 in Spring still has this year\'s Summer first', () => {
    expect(remainingTerms(12, 'Spring').map(termLabel)).toEqual(['Summer 12', 'Winter 13', 'Spring 14']);
  });

  it('an odd semester in Spring has no Summer of its own', () => {
    expect(remainingTerms(11, 'Spring').map(termLabel)).toEqual(['Spring 12', 'Summer 12', 'Winter 13']);
  });

  it('semester 9 in any season has Spring 10, Summer 10 and Winter 11 ahead', () => {
    for (const season of ['Winter', 'Spring', 'Summer', null]) {
      expect(remainingTerms(9, season).map(termLabel)).toEqual(['Spring 10', 'Summer 10', 'Winter 11']);
    }
  });
});

describe('exitExamCovers: when an approved exit exam may replace a course', () => {
  const remainingCourses = [
    { code: 'CSEN 801', status: 'not_taken' },
    { code: 'CSEN 803', status: 'failed' },
  ];
  const covers = (exitExamCourseCode, terms = []) =>
    exitExamCovers({ exitExamCourseCode, remainingCourses, terms });

  it('covers a failed remaining course that is not placed in a term', () => {
    expect(covers('CSEN 803', [{ courseCodes: ['CSEN 801'] }])).toBe(true);
  });

  it('matches the code whatever its case', () => {
    expect(covers('csen 803')).toBe(true);
  });

  it('a term without a course list places nothing', () => {
    expect(covers('CSEN 803', [{ season: 'Winter', semester: 9 }])).toBe(true);
  });

  it('does not cover the course when it is also placed in a term', () => {
    expect(covers('CSEN 803', [{ courseCodes: ['CSEN 801', 'CSEN 803'] }])).toBe(false);
  });

  it('does not cover a remaining course that is not failed', () => {
    expect(covers('CSEN 801')).toBe(false);
  });

  it('does not cover a course that is not remaining, or when there is no exam', () => {
    expect(covers('CSEN 999')).toBe(false);
    expect(covers(null)).toBe(false);
  });
});
