import { describe, it, expect } from 'vitest';
import { solve } from '../src/agents/scheduleAgent/solver.js';
import {
  compareScores,
  preferenceReport,
  scoreSessions,
} from '../src/agents/scheduleAgent/preferences.js';
import {
  checkAdd,
  checkCourse,
  checkSwap,
  extraHoursOptions,
} from '../src/agents/scheduleAgent/rules.js';
import { rankEligible } from '../src/agents/scheduleAgent/ranking.js';
import { buildProposal } from '../src/agents/scheduleAgent/engine.js';
import { templateSummary } from '../src/agents/scheduleAgent/report.js';
import { approvedExtraHours, makeFacts } from './helpers/scheduleAgentFacts.js';

// Schedule agent (extra feature): the plain-code parts that decide legality and build proposals. No database, no AI.

const s = (id, type, day, startTime, endTime, extra = {}) => ({
  id,
  type,
  groupNumber: extra.groupNumber ?? 1,
  day,
  startTime,
  endTime,
  room: 'R1',
  remaining: extra.remaining ?? 10,
});
const need = (lectureWeekly, tutorialWeekly = 0, lectureAlt = 0) => ({
  lecture: { weekly: lectureWeekly, alternating: lectureAlt },
  tutorial: { weekly: tutorialWeekly, alternating: 0 },
  lab: { weekly: 0, alternating: 0 },
});

describe('slot solver', () => {
  it('picks every required session without clashes', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(1, 1),
          slots: [
            s('a1', 'lecture', 'Sunday', '08:30', '10:30'),
            s('a2', 'tutorial', 'Sunday', '10:45', '12:45'),
          ],
        },
        {
          code: 'B 1',
          offeringId: 'o2',
          needs: need(1),
          slots: [
            s('b1', 'lecture', 'Sunday', '08:30', '10:30'),
            s('b2', 'lecture', 'Monday', '08:30', '10:30'),
          ],
        },
      ],
    });
    expect(result.feasible).toBe(true);
    expect(result.byCourse.get('A 1').map((x) => x.slotId)).toEqual(['a1', 'a2']);
    expect(result.byCourse.get('B 1').map((x) => x.slotId)).toEqual(['b2']); // b1 clashes with a1
  });

  it('never uses a full slot, and says when every slot is full', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(1),
          slots: [s('a1', 'lecture', 'Sunday', '08:30', '10:30', { remaining: 0 })],
        },
      ],
    });
    expect(result.feasible).toBe(false);
    expect(result.problems[0].code).toBe('NO_CAPACITY');
  });

  it('keeps a held lecture and still picks a free lab when the tutorial is full', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: {
            lecture: { weekly: 1, alternating: 0 },
            tutorial: { weekly: 1, alternating: 0 },
            lab: { weekly: 1, alternating: 0 },
          },
          slots: [
            s('lec', 'lecture', 'Sunday', '08:30', '10:30', { remaining: 0 }),
            s('tut', 'tutorial', 'Sunday', '10:45', '12:45', { remaining: 0 }),
            s('labClash', 'lab', 'Sunday', '08:30', '10:30'),
            s('lab', 'lab', 'Monday', '08:30', '10:30'),
          ],
          heldSlotIds: new Set(['lec']),
          heldPicks: [{ slotId: 'lec', week: null }],
        },
      ],
    });
    expect(result.feasible).toBe(true);
    // The held lecture stays, the full tutorial is left out, and the free lab that does not clash is picked.
    expect(result.byCourse.get('A 1').map((x) => x.slotId)).toEqual(['lec', 'lab']);
  });

  it('says when an offering has fewer slots than the course needs', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(2),
          slots: [s('a1', 'lecture', 'Sunday', '08:30', '10:30')],
        },
      ],
    });
    expect(result.problems[0]).toMatchObject({ code: 'NO_SLOTS', courseCode: 'A 1' });
  });

  it('lets week A and week B sessions share a time', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(0, 0, 1),
          slots: [s('a1', 'lecture', 'Sunday', '08:30', '10:30')],
        },
        {
          code: 'B 1',
          offeringId: 'o2',
          needs: need(0, 0, 1),
          slots: [s('b1', 'lecture', 'Sunday', '08:30', '10:30')],
        },
      ],
    });
    expect(result.feasible).toBe(true);
    const weeks = result.sessions.map((x) => x.week).sort();
    expect(weeks).toEqual(['A', 'B']);
  });

  it('names the two courses that can never go together', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(1),
          slots: [s('a1', 'lecture', 'Sunday', '08:30', '10:30')],
        },
        {
          code: 'B 1',
          offeringId: 'o2',
          needs: need(1),
          slots: [s('b1', 'lecture', 'Sunday', '09:00', '11:00')],
        },
      ],
    });
    expect(result.feasible).toBe(false);
    expect(result.problems[0].message).toContain('A 1 and B 1');
  });

  it('keeps slots the advisor already chose', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(1),
          fixedPicks: [{ slotId: 'a2', week: null }],
          slots: [
            s('a1', 'lecture', 'Sunday', '08:30', '10:30'),
            s('a2', 'lecture', 'Monday', '08:30', '10:30'),
          ],
        },
      ],
    });
    expect(result.byCourse.get('A 1')[0].slotId).toBe('a2');
  });
});

describe('student preferences', () => {
  const sunday = [
    {
      day: 'Sunday',
      startTime: '08:30',
      endTime: '10:30',
      type: 'lecture',
      groupNumber: 1,
      courseCode: 'A 1',
    },
  ];
  const monday = [
    {
      day: 'Monday',
      startTime: '08:30',
      endTime: '10:30',
      type: 'lecture',
      groupNumber: 1,
      courseCode: 'A 1',
    },
  ];

  it('never trades a higher-ranked preference for a lower one', () => {
    const prefs = [
      { priority: 1, type: 'desiredDayOff', day: 'Sunday' },
      { priority: 2, type: 'avoidedDay', day: 'Monday' },
    ];
    expect(compareScores(scoreSessions(prefs, monday), scoreSessions(prefs, sunday))).toBeLessThan(
      0,
    );
  });

  it('the solver follows the top preference when a choice exists', () => {
    const result = solve({
      courses: [
        {
          code: 'A 1',
          offeringId: 'o1',
          needs: need(1),
          slots: [
            s('a1', 'lecture', 'Sunday', '08:30', '10:30'),
            s('a2', 'lecture', 'Monday', '08:30', '10:30'),
          ],
        },
      ],
      preferences: [{ priority: 1, type: 'desiredDayOff', day: 'Sunday' }],
    });
    expect(result.sessions[0].day).toBe('Monday');
  });

  it('explains a preference that could not be met because there was no other slot', () => {
    const course = { code: 'A 1', slots: [s('a1', 'lecture', 'Sunday', '08:30', '10:30')] };
    const report = preferenceReport(
      [{ priority: 1, type: 'desiredDayOff', day: 'Sunday' }],
      [{ ...sunday[0], slotId: 'a1' }],
      [course],
    );
    expect(report[0]).toMatchObject({ status: 'not_met', text: 'Sunday off' });
    expect(report[0].why[0]).toContain('no other lecture slot');
  });
});

describe('course rules', () => {
  it('refuses a course whose prerequisite is not passed, naming it', () => {
    const check = checkCourse(makeFacts(), 'CSEN 401');
    expect(check.legal).toBe(false);
    expect(check.violations[0]).toMatchObject({ rule: 'PREREQUISITE' });
    expect(check.violations[0].message).toContain('CSEN 301');
  });

  it('refuses a passed course, one of another season and one with no offering', () => {
    const facts = makeFacts({ passed: ['CSEN 201', 'CSEN 501'] });
    expect(checkCourse(facts, 'CSEN 501').violations.map((v) => v.rule)).toContain(
      'ALREADY_PASSED',
    );
    expect(checkCourse(facts, 'CSEN 799').violations.map((v) => v.rule)).toEqual(
      expect.arrayContaining(['SEASON', 'NOT_OFFERED']),
    );
    expect(checkCourse(facts, 'XYZ 999').violations[0].rule).toBe('UNKNOWN_COURSE');
  });

  it('only allows the project courses in the bachelor term', () => {
    const facts = makeFacts({
      bachelor: { allowedCodes: ['CSEN 601'], courseCodes: ['CSEN 601'], projectHours: 4 },
    });
    expect(checkCourse(facts, 'CSEN 501').violations.map((v) => v.rule)).toContain('BACHELOR_TERM');
    expect(checkCourse(facts, 'CSEN 601').legal).toBe(true);
  });

  it('puts mandatory courses first', () => {
    const add = checkAdd(makeFacts(), 'CSEN 501', []);
    expect(add.legal).toBe(false);
    expect(add.violations.map((v) => v.rule)).toContain('MANDATORY_FIRST');
  });

  it('refuses a course over the hour limit and says whether extra hours are possible', () => {
    const facts = makeFacts({ allowance: 8 });
    const add = checkAdd(facts, 'CSEN 501', ['CSEN 301', 'CSEN 601']);
    const hours = add.violations.find((v) => v.rule === 'CREDIT_HOURS');
    expect(hours.message).toContain('12 hours but 8 are allowed');
    expect(hours.message).toContain('at most 3 hours');
  });

  it('refuses removing a mandatory course in a swap', () => {
    const swap = checkSwap(makeFacts(), 'CSEN 301', 'CSEN 501', ['CSEN 301']);
    expect(swap.legal).toBe(false);
    expect(swap.violations[0].rule).toBe('MANDATORY_REMOVE');
  });

  it('allows a legal swap of two eligible courses', () => {
    const swap = checkSwap(makeFacts(), 'CSEN 501', 'CSEN 601', ['CSEN 301', 'CSEN 501']);
    expect(swap.legal).toBe(true);
  });

  it('knows when extra hours are impossible (probation, 34 hours)', () => {
    expect(extraHoursOptions(makeFacts({ onProbation: true }), 32).possible).toBe(false);
    expect(extraHoursOptions(makeFacts({ graduatingWithinYear: true }), 36).reasons[0]).toContain(
      '34',
    );
    expect(extraHoursOptions(makeFacts({ graduatingWithinYear: true }), 34).possible).toBe(true);
  });
});

describe('eligible course ranking', () => {
  it('puts behind-schedule courses and courses that unlock others first', () => {
    const order = rankEligible(makeFacts()).map((c) => c.code);
    // semester 1-3 courses are behind for a semester 5 student; CSEN 301 unlocks CSEN 401
    expect(order.indexOf('CSEN 301')).toBeLessThan(order.indexOf('CSEN 601'));
    expect(order.indexOf('HUMA 101')).toBeLessThan(order.indexOf('CSEN 601'));
  });
});

describe('proposal engine', () => {
  it('adds the mandatory course first, then eligible courses within the limit, all legal', () => {
    const p = buildProposal(makeFacts());
    expect(p.courses[0]).toMatchObject({ code: 'CSEN 301', kind: 'mandatory' });
    expect(p.hours.used).toBeLessThanOrEqual(30);
    expect(p.courses.some((c) => c.kind === 'eligible')).toBe(true);
    expect(p.issues).toEqual([]);
    expect(p.status).toBe('complete');
    expect(p.entries.length).toBeGreaterThan(0);
  });

  it('stops when the mandatory courses exceed the limit, adds no eligible course, and says what to do', () => {
    const p = buildProposal(makeFacts({ allowance: 6, mandatory: ['CSEN 301', 'CSEN 501'] }));
    expect(p.status).toBe('needs_action');
    expect(p.courses.every((c) => c.kind === 'mandatory')).toBe(true);
    expect(p.blockers[0].code).toBe('OVER_ALLOWANCE');
    expect(p.blockers[0].message).toContain('8 hours but 6 are allowed');
  });

  it('on probation, says extra hours are not possible and points to a removal', () => {
    const p = buildProposal(
      makeFacts({ allowance: 6, onProbation: true, mandatory: ['CSEN 301', 'CSEN 501'] }),
    );
    expect(p.blockers[0].message).toContain('probation');
    expect(p.blockers[0].message).toContain('removal');
  });

  it('adds the courses of approved extra hours and warns when payment is pending', () => {
    const facts = makeFacts({
      allowance: 4,
      extraHours: [approvedExtraHours(['CSEN 601'], { paymentPending: true })],
    });
    const p = buildProposal(facts);
    expect(p.courses.map((c) => [c.code, c.kind])).toEqual([
      ['CSEN 301', 'mandatory'],
      ['CSEN 601', 'extra_hours'],
    ]);
    expect(p.warnings.map((w) => w.code)).toContain('EXTRA_HOURS_PAYMENT');
  });

  it('does not force an approved extra-hours course: the advisor can leave it out and the proposal says what that means', () => {
    const facts = makeFacts({
      allowance: 4,
      extraHours: [approvedExtraHours(['CSEN 601'], { paymentPending: true })],
    });
    const p = buildProposal(facts, { exclude: ['CSEN 601'] });
    expect(p.courses.map((c) => c.code)).not.toContain('CSEN 601');
    const warning = p.warnings.find((w) => w.code === 'EXTRA_HOURS_COURSE_LEFT_OUT');
    expect(warning.message).toContain('CSEN 601 was left out');
    expect(warning.message).toContain('approved');
  });

  it('keeps an extra-hours course out when the advisor changes something else afterwards', () => {
    const facts = makeFacts({
      allowance: 4,
      extraHours: [approvedExtraHours(['CSEN 601'])],
    });
    const p = buildProposal(facts, { base: ['CSEN 301'], fillEligible: false });
    expect(p.courses.map((c) => c.code)).toEqual(['CSEN 301']);
  });

  it('reports "no legal schedule" when a mandatory course has no free seat, and keeps its hours', () => {
    const facts = makeFacts({
      slotOverrides: {
        'CSEN 301': [
          ['lecture', 1, 'Sunday', '08:30', '10:30', { maxCapacity: 10, assignedCount: 10 }],
          ['tutorial', 1, 'Sunday', '10:45', '12:45'],
        ],
      },
    });
    const p = buildProposal(facts);
    expect(p.status).toBe('impossible');
    expect(p.blockers[0].code).toBe('NO_CAPACITY');
    expect(p.hours.used).toBeLessThanOrEqual(26); // 4 hours stay reserved for CSEN 301
  });

  it('never drops a mandatory course on request, and refuses an illegal course the advisor asks for', () => {
    const p = buildProposal(makeFacts(), { exclude: ['CSEN 301'], include: ['CSEN 401'] });
    expect(p.courses.map((c) => c.code)).toContain('CSEN 301');
    expect(p.blockers.map((b) => b.code)).toEqual(
      expect.arrayContaining(['MANDATORY_REMOVE', 'ILLEGAL_COURSE']),
    );
  });

  it('mentions an approved removal instead of adding the course', () => {
    const p = buildProposal(makeFacts({ mandatory: [], removed: ['CSEN 301'] }));
    expect(p.warnings.map((w) => w.code)).toContain('MANDATORY_REMOVED');
  });

  it('follows the student preference and reports it', () => {
    const p = buildProposal(
      makeFacts({ preferences: [{ priority: 1, type: 'desiredDayOff', day: 'Sunday' }] }),
    );
    expect(p.courses.flatMap((c) => c.sessions).some((x) => x.day === 'Sunday')).toBe(false);
    expect(p.preferences[0]).toMatchObject({ text: 'Sunday off', status: 'met' });
  });

  it('suggests an eligible course the advisor could take instead', () => {
    // 10 hours: CSEN 301 (4) + HUMA 101 (2) + HUMA 201 (2); CSEN 501 (4) could replace a 2-hour course
    const p = buildProposal(makeFacts({ allowance: 10 }));
    expect(p.alternatives.length).toBeGreaterThan(0);
    expect(p.alternatives[0]).toHaveProperty('insteadOf');
  });

  it('writes a correct plain summary', () => {
    const text = templateSummary(buildProposal(makeFacts()));
    expect(text).toMatch(/^I included the mandatory course CSEN 301 first/);
    expect(text).toContain('of 30 allowed hours');
  });
});

describe('proposal engine: the cases the review found', () => {
  // A draft holding the given courses (first slot of each), as facts.schedule.
  const withDraft = (facts, codes, mandatory = []) => {
    const entries = codes.map((code) => {
      const offering = facts.offeringsByCode.get(code.toLowerCase());
      const slot = offering.slots[0];
      return {
        offeringId: offering.offeringId,
        slotId: slot.id,
        week: null,
        courseCode: code,
        slotType: slot.type,
      };
    });
    facts.schedule = {
      id: 's1',
      status: 'draft',
      isEditable: true,
      version: 'v1',
      entries,
      mandatoryCourses: mandatory,
      addedCourses: codes.filter((c) => !mandatory.includes(c)),
    };
    return facts;
  };

  it('in the bachelor term, reports a mandatory course outside the project instead of adding it', () => {
    const p = buildProposal(
      makeFacts({
        bachelor: { allowedCodes: ['CSEN 601'], courseCodes: ['CSEN 601'], projectHours: 4 },
      }),
    );
    expect(p.courses.map((c) => c.code)).not.toContain('CSEN 301');
    expect(p.warnings.map((w) => w.code)).toContain('BACHELOR_MANDATORY');
    expect(p.issues.map((i) => i.code)).not.toContain('BACHELOR_TERM');
  });

  it('in the bachelor term, never advises a normal extra-hours request', () => {
    expect(
      extraHoursOptions(
        makeFacts({ bachelor: { allowedCodes: [] }, graduatingWithinYear: true }),
        30,
      ).possible,
    ).toBe(false);
  });

  it('refuses a course the advisor asks for when it would pass the hour limit', () => {
    const p = buildProposal(makeFacts({ allowance: 6 }), {
      include: ['CSEN 501'],
      fillEligible: false,
    });
    expect(p.courses.map((c) => c.code)).not.toContain('CSEN 501');
    expect(p.blockers.map((b) => b.code)).toContain('ILLEGAL_COURSE');
    expect(p.blockers[0].message).toContain('hours but');
  });

  it('adds nothing the advisor asks for while the mandatory courses already exceed the limit', () => {
    const p = buildProposal(makeFacts({ allowance: 6, mandatory: ['CSEN 301', 'CSEN 501'] }), {
      include: ['CSEN 601'],
    });
    expect(p.status).toBe('needs_action');
    expect(p.courses.map((c) => c.code)).not.toContain('CSEN 601');
    expect(p.blockers.map((b) => b.code)).toContain('OVER_ALLOWANCE_FIRST');
  });

  it('counts only the mandatory courses in the over-the-limit message, not an elective already in the draft', () => {
    const facts = withDraft(makeFacts({ allowance: 8 }), ['CSEN 601', 'CSEN 501']); // 8 hours of electives, no mandatory in draft
    const p = buildProposal(facts);
    expect(p.status).not.toBe('needs_action'); // CSEN 301 (4 hours) alone fits in 8
    expect(p.courses.find((c) => c.code === 'CSEN 301')).toMatchObject({ kind: 'mandatory' });
  });

  it('lets a kept course give way when a mandatory course needs its hours or time, and lists it as removed', () => {
    const facts = withDraft(makeFacts({ allowance: 8 }), ['CSEN 601', 'CSEN 501']);
    const p = buildProposal(facts, { fillEligible: false });
    expect(p.courses.map((c) => c.code)).toContain('CSEN 301');
    expect(p.hours.used).toBeLessThanOrEqual(8);
    expect(p.removedCodes.length).toBeGreaterThan(0);
    expect(p.removedCodes.every((c) => c !== 'CSEN 301')).toBe(true);
  });

  it('lists exactly the courses it takes out of the draft, and carries a fingerprint of what it was built from', () => {
    const facts = withDraft(makeFacts(), ['CSEN 301', 'CSEN 501'], ['CSEN 301']);
    const p = buildProposal(facts, { exclude: ['CSEN 501'], fillEligible: false });
    expect(p.removedCodes).toEqual(['CSEN 501']);
    expect(p.base).toMatchObject({
      exists: true,
      codes: ['csen 301', 'csen 501'],
      mandatory: ['csen 301'],
    });
  });
});
