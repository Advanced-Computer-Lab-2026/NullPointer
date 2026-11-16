import { describe, expect, it, vi } from 'vitest';
import { GRADUATION_PLAN_STATUS } from '../src/config/constants.js';
import seed, { REVIEW_STUDENTS, buildPlanTerms, planFor } from '../seeds/20-graduationReview-demo.seed.js';

// REQ-110 demo seed: opt-in, its own students, and plans that pass the REQ-103/107 rules.
const course = (code, creditHours, offeringSeasons, prerequisites = []) => ({ code, creditHours, offeringSeasons, prerequisites });

const catalogue = [
  course('CSEN 1001', 4, ['Spring']),
  course('CSEN 1002', 4, ['Spring', 'Summer']),
  course('CSEN 1003', 4, ['Summer']),
  course('CSEN 901', 4, ['Winter']),
  course('CSEN 902', 4, ['Winter'], ['CSEN 901']),
];

describe('20-graduationReview-demo seed', () => {
  it('is skipped by npm run seed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await seed();
    expect(log.mock.calls[0][0]).toMatch(/opt-in/);
    log.mockRestore();
  });

  it('uses only its own 67-5xxxx students and covers submitted, accepted and draft', () => {
    expect(REVIEW_STUDENTS.every(({ studentId }) => /^67-5/.test(studentId))).toBe(true);
    const statuses = new Set(REVIEW_STUDENTS.map(({ status }) => status));
    expect(statuses).toEqual(new Set(Object.values(GRADUATION_PLAN_STATUS)));
    expect(new Set(REVIEW_STUDENTS.map(({ advisor }) => advisor)).size).toBe(2);
  });

  it('submits the plans on different days, so the REQ-111 date range tells them apart', () => {
    const now = Date.parse('2026-11-15T12:00:00.000Z');
    const advisorUser = { _id: 'a1' };
    const coordinator = { _id: 'c1' };
    const plans = REVIEW_STUDENTS.map((spec) => planFor(spec, spec.studentId, advisorUser, coordinator, [], now));
    const days = plans
      .filter((plan) => plan.status !== GRADUATION_PLAN_STATUS.DRAFT)
      .map((plan) => Math.round((now - plan.submittedAt.getTime()) / (24 * 60 * 60 * 1000)));
    expect(days).toEqual([3, 20, 60]);

    const draft = plans.find((plan) => plan.status === GRADUATION_PLAN_STATUS.DRAFT);
    expect(draft.submittedAt).toBeUndefined();
    const accepted = plans.find((plan) => plan.status === GRADUATION_PLAN_STATUS.ACCEPTED);
    expect(accepted.decidedAt.getTime()).toBeGreaterThan(accepted.submittedAt.getTime());
    expect(accepted.history.map(({ status }) => status)).toEqual([GRADUATION_PLAN_STATUS.SUBMITTED, GRADUATION_PLAN_STATUS.ACCEPTED]);
  });

  it('places courses in their offering season, never one with a prerequisite, and counts the hours', () => {
    const terms = buildPlanTerms(catalogue);
    expect(terms.map(({ season, semester }) => `${season} ${semester}`)).toEqual(['Spring 10', 'Summer 10', 'Winter 11']);
    expect(terms[0]).toMatchObject({ order: 1, courseCodes: ['CSEN 1001', 'CSEN 1002'], creditHours: 8 });
    expect(terms[1]).toMatchObject({ courseCodes: ['CSEN 1003'], creditHours: 4 });
    expect(terms[2]).toMatchObject({ courseCodes: ['CSEN 901'], creditHours: 4 });
  });

  it('refuses to build a plan without a catalogue', () => {
    expect(() => buildPlanTerms([])).toThrow(/Not enough catalogue courses/);
  });
});
