import { describe, it, expect } from 'vitest';
import { evaluate, iterationBudget, mulberry32, pairKind, solve } from '../src/services/examTimetable/solver.js';
import { buildSlots, usableDays, defaultSettings, toDateOnly } from '../src/services/examTimetable/examWindow.js';

// Final exam schedule (Sprint 3): the pure timetabling solver and the window helpers. No database.

const slotsOf = (days, periods) => {
  const slots = [];
  for (let d = 0; d < days; d += 1) for (let p = 0; p < periods; p += 1) slots.push({ dayIndex: d, period: p });
  return slots;
};
const exam = (id, size = 1, locked) => ({ id, size, ...(locked ? { locked } : {}) });
const key = (slot) => `${slot.dayIndex}:${slot.period}`;

describe('pairKind', () => {
  it('names how two exams of one student relate', () => {
    expect(pairKind({ dayIndex: 0, period: 1 }, { dayIndex: 0, period: 1 })).toBe('clash');
    expect(pairKind({ dayIndex: 3, period: 0 }, { dayIndex: 3, period: 2 })).toBe('sameDay');
    expect(pairKind({ dayIndex: 3, period: 0 }, { dayIndex: 4, period: 0 })).toBe('backToBack');
    expect(pairKind({ dayIndex: 5, period: 2 }, { dayIndex: 3, period: 0 })).toBe('twoDaysApart');
    expect(pairKind({ dayIndex: 0, period: 0 }, { dayIndex: 3, period: 0 })).toBeNull();
  });
});

describe('mulberry32', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    const values = Array.from({ length: 100 }, () => a());
    expect(values).toEqual(Array.from({ length: 100 }, () => b()));
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(mulberry32(6)()).not.toBe(values[0]);
  });
});

describe('solve', () => {
  it('returns an empty timetable for no exams', () => {
    const result = solve({ exams: [], enrolments: [], slots: slotsOf(2, 2), seed: 1 });
    expect(result.assignment).toEqual({});
    expect(result.metrics).toMatchObject({ clashes: 0, sameDay: 0, backToBack: 0, seatOverflow: 0, score: 0 });
  });

  it('refuses exams without any slot', () => {
    expect(() => solve({ exams: [exam('a')], enrolments: [], slots: [] })).toThrow(TypeError);
  });

  it('places a single exam in the earliest slot', () => {
    const result = solve({ exams: [exam('a', 3)], enrolments: [['a'], ['a']], slots: slotsOf(3, 2), seed: 1 });
    expect(result.assignment).toEqual({ a: { dayIndex: 0, period: 0 } });
    expect(result.metrics.score).toBe(0);
  });

  it('puts a triangle of shared exams in three different slots, far apart when it can', () => {
    const enrolments = [['a', 'b'], ['b', 'c'], ['a', 'c']];
    const tight = solve({ exams: [exam('a'), exam('b'), exam('c')], enrolments, slots: slotsOf(1, 3), seed: 2 });
    expect(new Set(Object.values(tight.assignment).map(key)).size).toBe(3);
    expect(tight.metrics).toMatchObject({ clashes: 0, sameDay: 3 });

    const roomy = solve({ exams: [exam('a'), exam('b'), exam('c')], enrolments, slots: slotsOf(7, 1), seed: 2 });
    expect(roomy.metrics).toMatchObject({ clashes: 0, sameDay: 0, backToBack: 0, twoDaysApart: 0, score: 0 });
  });

  it('reports clashes (and does not throw) when a clique is bigger than the slot count', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const result = solve({ exams: ids.map((id) => exam(id)), enrolments: [ids], slots: slotsOf(1, 3), seed: 3 });
    expect(Object.keys(result.assignment)).toHaveLength(5);
    // 5 exams in 3 slots: at best two slots hold two exams each -> 2 clashing pairs for this student
    expect(result.metrics.clashes).toBe(2);
    expect(result.metrics.studentsAffected.clashes).toBe(1);
  });

  it('never moves a locked exam', () => {
    const enrolments = [['a', 'b'], ['a', 'c'], ['b', 'c']];
    const exams = [exam('a', 1, { day: 2, period: 1 }), exam('b'), exam('c', 1, { day: 0, period: 0 })];
    for (const seed of [1, 2, 3, 4]) {
      const result = solve({ exams, enrolments, slots: slotsOf(5, 2), seed });
      expect(result.assignment.a).toEqual({ dayIndex: 2, period: 1 });
      expect(result.assignment.c).toEqual({ dayIndex: 0, period: 0 });
      expect(result.metrics.clashes).toBe(0);
    }
  });

  it('keeps two locked exams in the same slot even if that clashes, and works around them', () => {
    const exams = [exam('a', 1, { day: 0, period: 0 }), exam('b', 1, { day: 0, period: 0 }), exam('c')];
    const result = solve({ exams, enrolments: [['a', 'b'], ['b', 'c']], slots: slotsOf(4, 1), seed: 1 });
    expect(result.assignment.a).toEqual(result.assignment.b);
    expect(result.metrics.clashes).toBe(1);
    expect(result.assignment.c.dayIndex).toBeGreaterThanOrEqual(3);
  });

  it('treats a lock outside the slots as no lock', () => {
    const result = solve({ exams: [exam('a', 1, { day: 9, period: 0 })], enrolments: [], slots: slotsOf(1, 1) });
    expect(result.assignment.a).toEqual({ dayIndex: 0, period: 0 });
  });

  it('gives the same result for the same input and seed', () => {
    const random = mulberry32(11);
    const ids = Array.from({ length: 30 }, (_, i) => `x${String(i).padStart(2, '0')}`);
    const enrolments = Array.from({ length: 200 }, () => ids.filter(() => random() < 0.15));
    const input = { exams: ids.map((id) => exam(id, 10)), enrolments, slots: slotsOf(8, 2), seatsPerPeriod: 60 };
    const first = solve({ ...input, seed: 99 });
    const second = solve({ ...input, seed: 99 });
    expect(second.assignment).toEqual(first.assignment);
    expect(second.metrics).toEqual(first.metrics);
  });

  it('spreads exams to respect the seats per period', () => {
    const exams = [exam('a', 30), exam('b', 30), exam('c', 30)];
    const result = solve({ exams, enrolments: [], slots: slotsOf(1, 2), seatsPerPeriod: 60, seed: 1 });
    expect(result.metrics.seatOverflow).toBe(0);
    const capped = solve({ exams, enrolments: [], slots: slotsOf(1, 1), seatsPerPeriod: 60, seed: 1 });
    expect(capped.metrics.seatOverflow).toBe(30);
    expect(capped.metrics.score).toBe(30 * 1000);
  });

  it('finds a clash-free timetable for a larger random term with enough slots, quickly', () => {
    const random = mulberry32(2026);
    const ids = Array.from({ length: 120 }, (_, i) => `c${String(i).padStart(3, '0')}`);
    // 1500 students, each in one of 15 cohorts of 8 courses, taking 6 of them
    const enrolments = Array.from({ length: 1500 }, () => {
      const cohort = Math.floor(random() * 15);
      const own = ids.slice(cohort * 8, cohort * 8 + 8);
      return own.filter(() => random() < 0.75);
    });
    const sizes = new Map(ids.map((id) => [id, 0]));
    for (const list of enrolments) for (const id of list) sizes.set(id, sizes.get(id) + 1);
    const slots = slotsOf(18, 3).filter((slot) => slot.dayIndex % 7 !== 6); // Fridays off
    const started = Date.now();
    const result = solve({ exams: ids.map((id) => exam(id, sizes.get(id))), enrolments, slots, seed: 7 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.metrics.clashes).toBe(0);
    expect(Object.keys(result.assignment)).toHaveLength(120);
    expect(result.iterations).toBeLessThanOrEqual(iterationBudget(120));
  });

  it('improves on the greedy start', () => {
    const random = mulberry32(4);
    const ids = Array.from({ length: 40 }, (_, i) => `g${String(i).padStart(2, '0')}`);
    const enrolments = Array.from({ length: 400 }, () => ids.filter(() => random() < 0.12));
    const input = { exams: ids.map((id) => exam(id, 5)), enrolments, slots: slotsOf(12, 2), seed: 5 };
    const greedy = solve({ ...input, iterations: 0 });
    const improved = solve(input);
    expect(improved.metrics.score).toBeLessThanOrEqual(greedy.metrics.score);
  });
});

describe('evaluate', () => {
  it('counts every student pair by kind, with the students affected', () => {
    // Day 0: A (p0), B (p1); day 1: C (p0); day 2: D (p0); day 0 p0 also E (same slot as A).
    const assignment = {
      A: { dayIndex: 0, period: 0 },
      B: { dayIndex: 0, period: 1 },
      C: { dayIndex: 1, period: 0 },
      D: { dayIndex: 2, period: 0 },
      E: { dayIndex: 0, period: 0 },
      F: { dayIndex: 6, period: 0 },
    };
    const enrolments = [
      ['A', 'B', 'C'], // A-B same day, A-C 1 day, B-C 1 day
      ['A', 'D'], // 2 days apart
      ['A', 'E', 'F'], // clash; A-F and E-F far apart
      ['C', 'C', 'unknown'], // repeats and unknown ids are ignored
    ];
    const exams = Object.keys(assignment).map((id) => ({ id, size: 40 }));
    const metrics = evaluate({ exams, enrolments, assignment, seatsPerPeriod: 50 });
    expect(metrics).toEqual({
      clashes: 1,
      sameDay: 1,
      backToBack: 2,
      twoDaysApart: 1,
      seatOverflow: 30, // A + E = 80 seats in one slot of 50
      score: 10000 + 16 + 2 * 4 + 1 + 30 * 1000,
      studentsAffected: { clashes: 1, sameDay: 1, backToBack: 1, twoDaysApart: 1 },
    });
  });

  it('matches the cost the solver optimises', () => {
    const random = mulberry32(8);
    const ids = Array.from({ length: 25 }, (_, i) => `m${i}`);
    const enrolments = Array.from({ length: 150 }, () => ids.filter(() => random() < 0.2));
    const result = solve({ exams: ids.map((id) => exam(id, 6)), enrolments, slots: slotsOf(5, 2), seatsPerPeriod: 40, seed: 3 });
    const again = evaluate({ exams: ids.map((id) => exam(id, 6)), enrolments, assignment: result.assignment, seatsPerPeriod: 40 });
    expect(again).toEqual(result.metrics);
  });
});

describe('exam window', () => {
  it('skips days off and keeps real calendar gaps in dayIndex', () => {
    const days = usableDays({
      startDate: '2027-01-07', // Thursday
      endDate: '2027-01-11',
      excludedWeekdays: ['Friday'],
      excludedDates: [new Date('2027-01-10T00:00:00.000Z')],
    });
    expect(days.map((d) => [d.key, d.dayIndex, d.weekday])).toEqual([
      ['2027-01-07', 0, 'Thursday'],
      ['2027-01-09', 2, 'Saturday'],
      ['2027-01-11', 4, 'Monday'],
    ]);
    expect(buildSlots(days, [{}, {}])).toHaveLength(6);
  });

  it('accepts weekday numbers too (0 = Sunday)', () => {
    const days = usableDays({ startDate: '2027-01-08', endDate: '2027-01-09', excludedWeekdays: [5] });
    expect(days.map((d) => d.weekday)).toEqual(['Saturday']);
  });

  it('defaults to the day after teaching ends (Cairo day) up to the end of the term', () => {
    const defaults = defaultSettings({
      teachingEnd: new Date('2027-01-07T17:15:00+02:00'),
      termEnd: new Date('2027-01-28T17:00:00+02:00'),
    });
    expect(defaults.startDate).toEqual(toDateOnly('2027-01-08'));
    expect(defaults.endDate).toEqual(toDateOnly('2027-01-28'));
    expect(defaults.excludedWeekdays).toEqual(['Friday']);
    expect(defaults.periods).toHaveLength(3);
    expect(defaults.seatsPerPeriod).toBeNull();
  });

  it('caps a default window at 60 days', () => {
    const defaults = defaultSettings({ teachingEnd: new Date('2027-01-01T10:00:00Z'), termEnd: new Date('2027-06-01T10:00:00Z') });
    expect((defaults.endDate - defaults.startDate) / 86400000 + 1).toBe(60);
  });
});

describe('review edge cases', () => {
  it('counts a repeated exam in one student list once (no self pair, no double pair)', () => {
    const metrics = evaluate({
      exams: [exam('a'), exam('b')],
      enrolments: [['a', 'a', 'b', 'b', 'ghost']],
      assignment: { a: { dayIndex: 0, period: 0 }, b: { dayIndex: 0, period: 0 } },
    });
    expect(metrics).toMatchObject({ clashes: 1, score: 10000, studentsAffected: { clashes: 1 } });
  });

  it('reports the metrics of the timetable it returns (score = evaluate of the assignment)', () => {
    const random = mulberry32(11);
    const exams = Array.from({ length: 30 }, (_, i) => exam(`e${i}`, 0));
    const enrolments = Array.from({ length: 300 }, () => [0, 1, 2, 3].map(() => `e${Math.floor(random() * 30)}`));
    for (const list of enrolments) for (const id of new Set(list)) exams[Number(id.slice(1))].size += 1;
    const result = solve({ exams, enrolments, slots: slotsOf(8, 3), seatsPerPeriod: 60, seed: 5 });
    expect(evaluate({ exams, enrolments, assignment: result.assignment, seatsPerPeriod: 60 })).toEqual(result.metrics);
  });

  it('never moves locked exams even when slot swaps are tried for a long time', () => {
    const exams = [exam('l1', 1, { day: 0, period: 0 }), exam('l2', 1, { day: 1, period: 1 }), ...['a', 'b', 'c', 'd'].map((id) => exam(id))];
    const enrolments = [['l1', 'a', 'b'], ['l2', 'c', 'd'], ['a', 'c'], ['b', 'd']];
    const result = solve({ exams, enrolments, slots: slotsOf(3, 2), seed: 9, iterations: 20000 });
    expect(result.assignment.l1).toEqual({ dayIndex: 0, period: 0 });
    expect(result.assignment.l2).toEqual({ dayIndex: 1, period: 1 });
  });

  it('stops (no endless loop) when an exam alone is bigger than a period, and reports the overflow', () => {
    const result = solve({ exams: [exam('big', 50)], enrolments: [], slots: slotsOf(2, 1), seatsPerPeriod: 10, seed: 1 });
    expect(result.metrics.seatOverflow).toBe(40);
    expect(result.iterations).toBeLessThanOrEqual(iterationBudget(1));
  });

  it('handles one slot with many exams without moving anything', () => {
    const result = solve({ exams: [exam('a'), exam('b')], enrolments: [['a', 'b']], slots: slotsOf(1, 1), seed: 1 });
    expect(result).toMatchObject({ iterations: 0, metrics: { clashes: 1 } });
  });

  it('keeps calendar days across a month end and an excluded date (UTC, no shift)', () => {
    const days = usableDays({
      startDate: '2027-01-29',
      endDate: '2027-02-02',
      excludedWeekdays: ['Friday'],
      excludedDates: [toDateOnly('2027-02-01')],
    });
    expect(days.map((d) => `${d.key}:${d.dayIndex}`)).toEqual(['2027-01-30:1', '2027-01-31:2', '2027-02-02:4']);
  });

  it('defaults a teaching end late in the Cairo evening to the next Cairo day', () => {
    // 22:30 UTC on 7 Jan is 00:30 on 8 Jan in Cairo: exams start on 9 Jan
    const defaults = defaultSettings({ teachingEnd: new Date('2027-01-07T22:30:00Z'), termEnd: new Date('2027-01-28T10:00:00Z') });
    expect(defaults.startDate.toISOString()).toBe('2027-01-09T00:00:00.000Z');
  });
});
