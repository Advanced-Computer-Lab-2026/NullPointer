import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Term from '../src/models/Term.js';
import {
  MANDATORY_REMOVAL_REASON_VALUES,
  ROLES,
  STAFF_EMAIL_DOMAIN,
  STUDENT_EMAIL_DOMAIN,
} from '../src/config/constants.js';
import {
  buildAcademicHistory,
  buildMandatoryCandidates,
} from '../src/services/academicHistory.service.js';
import { termDateIssues } from '../src/utils/termDates.js';
import { validateTemplate, timesOverlap } from '../src/services/scheduleTemplateRules.js';
import { validateDraft } from '../src/services/advisingSchedule.service.js';
import { computeEligibleCourses } from '../src/services/eligibleCourses.service.js';
import { allowedCreditHours } from '../src/services/creditRules.service.js';
import { checkEligibility } from '../src/services/extraHours.service.js';
import { evaluateBachelorProject } from '../src/services/bachelorProject.service.js';
import { checkPlanTerms, remainingTerms } from '../src/services/graduationPlanRules.js';
import { REMINDER_WINDOW_DAYS } from '../src/jobs/reminders.job.js';
import { evalCourses, electiveCourses, validateEvalCourses } from '../seeds/eval/curriculum.js';
import { buildTimetable, PERIODS } from '../seeds/eval/timetable.js';
import { currentRowsFor, recordsFor, summarize } from '../seeds/eval/records.js';
import {
  draftCourses,
  draftSlots,
  findReplaceable,
  overlaps,
  pickCourses,
} from '../seeds/eval/plan.js';
import { shiftDates } from '../seeds/eval/timeline.js';
import { findSwapMatches } from '../src/services/swapMatching.service.js';
import {
  DIRECT_SWAP_GROUPS,
  DOUBLE_SWITCH_GROUPS,
  SHEET_COUNTS,
  advisingStudents,
  agentDemoStudents,
  advisors,
  buildEvalTerm,
  cohorts,
  evalTerm,
  exitExamPlan,
  extraHoursPlan,
  graduationPlans,
  normalStudents,
  pastOfferingCodes,
  pastTerm,
  pendingAdvisor,
  removalPlan,
  staffAccounts,
  studentByKey,
  swapMarketCast,
  templates,
  viaGroupOf,
} from '../seeds/eval/data.js';

const DAY = 24 * 60 * 60 * 1000;

// The evaluation seed (npm run seed:eval) checked without a database: the data, and every scenario against the same
// rule functions the services use, so a scenario the app would refuse fails here first.
describe('evaluation seed data', () => {
  const timetable = buildTimetable();
  const coursesByCode = new Map(
    evalCourses.map((c) => [c.code, { _id: new mongoose.Types.ObjectId(), ...c }]),
  );
  const offerings = timetable.offerings.map((o) => ({
    _id: new mongoose.Types.ObjectId(),
    term: 'term',
    course: coursesByCode.get(o.code),
    ...o,
  }));
  const offeringOf = (code) => offerings.find((o) => o.code === code);
  const offeringsById = new Map(
    offerings.map((o) => [String(o._id), { ...o, course: o.course._id }]),
  );
  const coursesById = new Map([...coursesByCode.values()].map((c) => [String(c._id), c]));
  const hoursOf = (codes) =>
    codes.reduce((sum, code) => sum + coursesByCode.get(code).creditHours, 0);

  // Each advising student as the app sees them: the profile calculated from the records.
  const profileOf = (s) => ({ ...s, ...summarize(s, recordsFor(s)) });
  // The sessions of the student's schedule once every step of the seed has run.
  const finalSlots = (s) => {
    let slots = draftSlots(timetable, s);
    const later = [...draftCourses(s).paid, ...(s.key === 'layla' ? ['CSEN 914'] : [])];
    if (later.length) slots = [...slots, ...pickCourses(timetable, later, s.group, slots)];
    return slots;
  };
  const codesOf = (slots) => [...new Set(slots.map((slot) => slot.code))];
  const entriesOf = (slots) =>
    slots.map((slot) => ({
      offering: offeringOf(slot.code)._id,
      courseCode: slot.code,
      slotType: slot.type,
      slotId: slot.slotId,
      week: slot.week,
    }));
  // The students whose schedule the seed marks Ready for Student Review or processes.
  const REVIEWED = ['ahmed', 'mariam', 'layla', 'kareem'];
  // The students whose schedule is final, so their courses are `current` in the history.
  const PROCESSED = ['layla', 'kareem'];
  const historyOf = (key) => {
    const s = studentByKey(key);
    const rows = [
      ...recordsFor(s),
      ...(PROCESSED.includes(key) ? currentRowsFor(codesOf(finalSlots(s))) : []),
    ];
    const catalogueMajor = s.major === 'CS' ? 'CSEN' : 'DMET';
    const catalogue = evalCourses.filter(
      (c) => c.majors.includes(catalogueMajor) && ['core', 'huma'].includes(c.type),
    );
    return buildAcademicHistory({ ...profileOf(s), _id: 'student' }, rows, catalogue);
  };

  it('has exactly the numbers of the Evaluation DB sheet', () => {
    const byRole = (role) => staffAccounts.filter((a) => a.role === role).length;
    expect(byRole(ROLES.ADMINISTRATOR)).toBe(SHEET_COUNTS.administrators);
    expect(byRole(ROLES.COORDINATOR)).toBe(SHEET_COUNTS.coordinators);
    expect(advisors).toHaveLength(SHEET_COUNTS.advisors);
    expect(advisingStudents).toHaveLength(SHEET_COUNTS.advisingStudents);
    expect(electiveCourses).toHaveLength(SHEET_COUNTS.electives);
  });

  it('seeds the two real inboxes where an email is demonstrated, and nowhere else', () => {
    // REQ-118 goes to an advising student on probation for one semester already: Khalid's real GUC inbox.
    const khalid = advisingStudents.find((s) => s.email === 'khalid.khedr@student.guc.edu.eg');
    expect(khalid).toMatchObject({ active: true, probationStreak: 1 });
    expect(profileOf(khalid).academicStanding).toBe('Probation');
    // REQ-011/013: the PO's inbox is an advisor ACCOUNT that is not in the advising system, so nothing reaches her
    // until the Coordinator adds her.
    expect(pendingAdvisor.email).toBe('hadwa.hassan@guc.edu.eg');
    expect(pendingAdvisor.role).toBe(ROLES.ADVISOR);
    expect(advisors.map((a) => a.email)).not.toContain(pendingAdvisor.email);
    expect(staffAccounts).toContain(pendingAdvisor);
    expect(advisingStudents.some((s) => advisors[s.advisor] === undefined)).toBe(false);
    // Only Khalid reaches the warning: every other ACTIVE student on probation would be emailed too.
    const warned = advisingStudents.filter(
      (s) =>
        s.active && profileOf(s).academicStanding === 'Probation' && (s.probationStreak ?? 0) >= 1,
    );
    expect(warned.map((s) => s.key)).toEqual(['khalid']);
  });

  it('gives every account an email of its role and every student a unique ID', () => {
    for (const a of staffAccounts) expect(a.email.endsWith(STAFF_EMAIL_DOMAIN)).toBe(true);
    const all = [...normalStudents, ...advisingStudents];
    for (const s of all) {
      expect(s.email.endsWith(STUDENT_EMAIL_DOMAIN)).toBe(true);
      expect(s.studentId).toMatch(/^\d{2}-\d{4,5}$/);
      expect(['CS', 'DMET']).toContain(s.major);
    }
    expect(new Set(all.map((s) => s.studentId)).size).toBe(all.length);
    const emails = [...staffAccounts, ...all].map((a) => a.email);
    expect(new Set(emails).size).toBe(emails.length);
    for (const s of advisingStudents) expect(typeof s.active).toBe('boolean');
    expect(advisingStudents.filter((s) => !s.active).map((s) => s.key)).toEqual(['ziad']);
  });

  it('has a valid catalogue with every curriculum course', async () => {
    expect(() => validateEvalCourses()).not.toThrow();
    for (const code of ['CSEN 102', 'CHEMp 102', 'DMET 502', 'CSEN 704', 'HUMA 1001', 'DE 404']) {
      expect(coursesByCode.has(code)).toBe(true);
    }
    for (const course of evalCourses) await new Course(course).validate();
  });

  it('has valid terms; the deadlines are ahead and the advising deadline is inside the reminder window', async () => {
    expect(termDateIssues(evalTerm)).toEqual([]);
    expect(termDateIssues(pastTerm)).toEqual([]);
    await new Term(evalTerm).validate();
    await new Term(pastTerm).validate();
    expect(pastTerm.termEnd.getTime()).toBeLessThan(evalTerm.termStart.getTime());
    // whenever the seed runs, at any time of day and late in the term too
    for (const now of [
      new Date(),
      new Date('2026-11-23T00:30:00Z'),
      new Date('2026-11-23T23:30:00Z'),
      new Date('2027-01-05T10:00:00Z'),
    ]) {
      const term = buildEvalTerm(now);
      expect(termDateIssues(term)).toEqual([]);
      const ahead = term.advisingDeadline.getTime() - now.getTime();
      expect(ahead).toBeGreaterThan(5 * DAY);
      expect(ahead).toBeLessThanOrEqual(REMINDER_WINDOW_DAYS * DAY); // REQ-121: the job reminds in the last 7 days
      expect(term.swapDeadline.getTime()).toBeGreaterThan(term.advisingDeadline.getTime());
    }
  });

  it('builds valid offerings on the GUC teaching slots', async () => {
    const times = new Set(PERIODS.map(([s, e]) => `${s}-${e}`));
    for (const o of offerings) {
      await new Offering({
        ...o,
        course: o.course._id,
        term: new mongoose.Types.ObjectId(),
      }).validate();
      for (const slot of o.slots) expect(times.has(`${slot.startTime}-${slot.endTime}`)).toBe(true);
      // a course is offered only in a season the catalogue lists (otherwise it could never be scheduled, REQ-079)
      expect(o.course.offeringSeasons, o.code).toContain(evalTerm.season);
    }
    expect(offerings.filter((o) => !o.isPublished).map((o) => o.code)).toEqual(['DMET 912']);
  });

  it('never uses one room twice at the same time', () => {
    const seen = new Set();
    for (const slot of offerings.flatMap((o) => o.slots)) {
      const key = `${slot.day} ${slot.startTime} ${slot.room}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it('gives every cohort group a complete timetable without clashes', () => {
    for (const cohort of cohorts) {
      for (let group = 1; group <= cohort.groups; group += 1) {
        const picks = timetable.picksFor(cohort.major, cohort.semester, group);
        const slots = picks.flatMap(({ code }) =>
          offeringOf(code).slots.filter((s) => s.groupNumber === group),
        );
        for (let i = 0; i < slots.length; i += 1) {
          for (let j = i + 1; j < slots.length; j += 1) {
            expect(timesOverlap(slots[i], slots[j])).toBe(false);
          }
        }
      }
    }
  });

  it('builds templates that pass the REQ-028 rules, with 20 published CS 7 groups to swap between', () => {
    for (const t of templates) {
      const cohortOfferings = offerings.filter(
        (o) =>
          o.isPublished &&
          o.eligibleGroups.some((g) => g.major === t.major && g.semester === t.semester),
      );
      const courses = timetable
        .picksFor(t.major, t.semester, t.groupNumber, t.onlyCourses)
        .map(({ code, slots }) => ({ offering: offeringOf(code)._id, slots }));
      const issues = validateTemplate({
        courses,
        offerings: cohortOfferings,
        requireComplete: t.publish,
        groupNumber: t.groupNumber,
      });
      expect(issues).toEqual([]);
    }
    const published = (major, semester) =>
      templates
        .filter((t) => t.publish && t.major === major && t.semester === semester)
        .map((t) => t.groupNumber);
    expect(published('CS', 7)).toEqual([1, 2, ...Array.from({ length: 18 }, (_, i) => i + 4)]);
  });

  it('puts every assigned normal student in a published group and covers every swap status (REQ-035 to 039)', () => {
    for (const s of normalStudents.filter((x) => x.groupNumber)) {
      expect(
        templates.some(
          (t) =>
            t.publish &&
            t.major === s.major &&
            t.semester === s.currentSemester &&
            t.groupNumber === s.groupNumber,
        ),
        s.fullName,
      ).toBe(true);
    }
    expect(
      normalStudents
        .map((s) => s.swap)
        .filter(Boolean)
        .sort(),
    ).toEqual(['completer', 'expired', 'open', 'requester', 'withdrawn']);
    const group = (swap) => normalStudents.find((s) => s.swap === swap).groupNumber;
    // the completer is in the group the requester asks for; the open request can be completed by someone in group 1
    expect(group('completer')).not.toBe(group('requester'));
    expect(group('open')).toBe(2);
    expect(normalStudents.some((s) => !s.swap && s.groupNumber === 1 && s.major === 'CS')).toBe(
      true,
    );
    // two students are left for the Coordinator to assign live (REQ-030)
    expect(normalStudents.filter((s) => !s.groupNumber)).toHaveLength(2);
  });

  describe('schedule agent demo students (Sprint 3)', () => {
    const hoursOf = (s) =>
      Object.keys(s.events).reduce(
        (sum, code) => sum + evalCourses.find((c) => c.code === code).creditHours,
        0,
      );
    const byKey = (key) => agentDemoStudents.find((s) => s.key === key);

    it('adds six students of Hana Adel on top of the sheet, with their own IDs and no draft', () => {
      expect(agentDemoStudents).toHaveLength(6);
      expect(advisingStudents).toHaveLength(SHEET_COUNTS.advisingStudents);
      const ids = [...advisingStudents, ...normalStudents].map((s) => s.studentId);
      const emails = [...advisingStudents, ...normalStudents].map((s) => s.email);
      for (const s of agentDemoStudents) {
        expect(advisors[s.advisor].fullName).toBe('Hana Adel');
        expect(s.active).toBe(true);
        expect(s.group).toBeUndefined();
        expect(ids).not.toContain(s.studentId);
        expect(emails).not.toContain(s.email);
        expect(() => recordsFor(s)).not.toThrow();
      }
    });

    it('builds each case with the hours and standing it needs', () => {
      const standing = (key) => summarize(byKey(key), recordsFor(byKey(key))).academicStanding;
      expect(hoursOf(byKey('omarKhairy'))).toBe(12); // fits in 28
      expect(hoursOf(byKey('hazemMansour'))).toBe(28); // above 24, not on probation: extra hours
      expect(standing('hazemMansour')).not.toBe('Probation');
      expect(hoursOf(byKey('sherifGalal'))).toBe(22); // above 18 on probation: a removal
      expect(standing('sherifGalal')).toBe('Probation');
      expect(byKey('nadaHesham').agent.removal in byKey('nadaHesham').events).toBe(true);
      expect(byKey('hanaSobhy').agent.fullCourse in byKey('hanaSobhy').events).toBe(true);
      expect(byKey('mostafaNabil').agent.extraHours).toEqual(['CSEN 911']);
    });
  });

  describe('swap marketplace (Sprint 3), run through the real matching rules', () => {
    const cast = normalStudents.filter((s) => s.market);
    const groupOf = (market) => cast.find((s) => s.market === market).groupNumber;
    const nameOf = (market) => cast.find((s) => s.market === market).fullName;
    // An entry as findSwapMatches takes it; the template of group N is "tN". Older entries come first.
    let clock = 0;
    const entryOf = (
      market,
      wants = swapMarketCast[market].wants,
      auto = swapMarketCast[market].auto ?? [],
    ) => ({
      _id: `e${String((clock += 1)).padStart(3, '0')}-${market}`,
      student: market,
      fromTemplate: `t${groupOf(market)}`,
      fromGroup: groupOf(market),
      preferences: wants.map((g, i) => ({
        template: `t${g}`,
        groupNumber: g,
        rank: i + 1,
        autoAccept: auto.includes(g),
      })),
      createdAt: new Date(clock * 1000),
    });
    const searching = () =>
      Object.entries(swapMarketCast)
        .filter(([, c]) => c.state === 'searching')
        .map(([market]) => entryOf(market));

    it('casts CS 7 students in published groups, with nobody holding a manual swap request', () => {
      expect(cast.map((s) => s.market).sort()).toEqual(Object.keys(swapMarketCast).sort());
      expect(cast.every((s) => !s.swap && s.major === 'CS' && s.currentSemester === 7)).toBe(true);
      expect([groupOf('demo'), groupOf('auto'), groupOf('spare')]).toEqual([1, 1, 1]);
      // nobody in group 1 is searching, so nothing can match before the demo
      const active = Object.entries(swapMarketCast).filter(([, c]) =>
        ['searching', 'pending'].includes(c.state),
      );
      expect(active.every(([market]) => groupOf(market) !== 1)).toBe(true);
      expect(active.length).toBeGreaterThanOrEqual(30);
    });

    it('builds the history pairs and the two pending matches from students who want each other', () => {
      expect(swapMarketCast.swappedA.wants).toEqual([groupOf('swappedB')]);
      expect(swapMarketCast.swappedB.wants).toEqual([groupOf('swappedA')]);
      expect(swapMarketCast.cancelledA.wants).toEqual([groupOf('cancelledB')]);
      expect(swapMarketCast.cancelledB.wants).toEqual([groupOf('cancelledA')]);
      const pending = findSwapMatches(
        ['pairA', 'pairB', 'cycleA', 'cycleB', 'cycleC'].map((m) => entryOf(m)),
      );
      expect(pending.map((m) => m.type).sort()).toEqual(['cycle3', 'direct']);
    });

    it('leaves the searching crowd with no possible match', () => {
      expect(findSwapMatches(searching())).toEqual([]);
    });

    it.each(DOUBLE_SWITCH_GROUPS)(
      'closes a double switch when a group-1 student picks group %i',
      (group) => {
        const [match] = findSwapMatches([...searching(), entryOf('demo', [group])]);
        expect(match.type).toBe('cycle3');
        const members = match.members.map((m) => m.entry.student);
        expect(members).toContain('demo');
        expect(members).toContain(`via-${group}`);
        const other = match.members.find(
          (m) => !['demo', `via-${group}`].includes(m.entry.student),
        );
        expect(other.entry.fromGroup).toBe(viaGroupOf(group));
        expect(other.autoAccept).toBe(true); // already confirmed: the demo student and the via student confirm
        expect(match.members.find((m) => m.entry.student === `via-${group}`).autoAccept).toBe(
          false,
        );
        expect(nameOf(`via-${group}`)).toBeTruthy();
      },
    );

    it.each(DIRECT_SWAP_GROUPS)(
      'swaps a group-1 student into group %i at once when both sides switch without asking',
      (group) => {
        const [match] = findSwapMatches([...searching(), entryOf('auto', [group], [group])]);
        expect(match.type).toBe('direct');
        expect(match.members.every((m) => m.autoAccept)).toBe(true);
        expect(match.members.find((m) => m.entry.student !== 'auto').entry.fromGroup).toBe(group);
      },
    );
  });

  it('offers last Winter courses that a copy into the current term must skip, and one it must copy (REQ-024)', () => {
    const current = new Set(offerings.map((o) => o.code));
    expect(pastOfferingCodes.filter((code) => current.has(code))).toEqual([
      'CSEN 701',
      'CSEN 703',
      'CSEN 911',
    ]);
    expect(pastOfferingCodes.filter((code) => !current.has(code))).toEqual(['CSEN 915']);
    for (const code of pastOfferingCodes) expect(coursesByCode.has(code)).toBe(true);
  });

  it('calculates standing and at least one advising reason for every advising student', () => {
    const summaries = advisingStudents.map((s) => summarize(s, recordsFor(s)));
    for (const summary of summaries) {
      expect(summary.advisingReasons.length).toBeGreaterThan(0);
      expect(summary.academicStanding).toBe(
        summary.gpa >= 3.7 ? 'Probation' : 'Good Academic Standing',
      );
    }
    const reasons = new Set(summaries.flatMap((s) => s.advisingReasons));
    expect([...reasons].sort()).toEqual(
      [
        'More than two failed courses in a season',
        'Probation',
        'Transfer',
        'Unattended courses',
      ].sort(),
    );
    const standings = new Set(summaries.map((s) => s.academicStanding));
    expect([...standings].sort()).toEqual(['Good Academic Standing', 'Probation']);
  });

  it('adds to each draft only courses the student is eligible for, mandatory courses first (REQ-063, 070, 071)', () => {
    const term = { season: evalTerm.season };
    const populated = offerings.map((o) => ({ ...o, course: o.course }));
    for (const s of advisingStudents.filter((x) => x.group)) {
      const profile = profileOf(s);
      const records = recordsFor(s);
      const eligible = new Set(
        computeEligibleCourses({ student: profile, term, offerings: populated, records }).map(
          (c) => c.code,
        ),
      );
      const candidates = buildMandatoryCandidates(profile, records).courses.map(
        (c) => c.courseCode,
      );
      const offeredCandidates = candidates.filter((code) => offeringOf(code)?.isPublished);
      const { mandatory, own, extra, paid } = draftCourses(s);
      // every failed or unattended course offered this term is chosen as mandatory, and nothing else is
      expect(mandatory.sort(), s.key).toEqual(offeredCandidates.sort());
      for (const code of [...own, ...extra, ...paid, ...(s.key === 'layla' ? ['CSEN 914'] : [])]) {
        expect(eligible.has(code), `${code} for ${s.key}`).toBe(true);
        expect(candidates, `${code} for ${s.key}`).not.toContain(code);
      }
    }
  });

  it('keeps every draft inside the credit hours the student may take (REQ-059, 063, 073)', () => {
    const approved = (key) =>
      extraHoursPlan
        .filter(
          (p) => p.student === key && ['paid_card', 'deferred', 'awaiting'].includes(p.outcome),
        )
        .reduce((sum, p) => sum + hoursOf(p.courses), 0);
    for (const s of advisingStudents.filter((x) => x.group)) {
      const allowed = allowedCreditHours(profileOf(s));
      const { mandatory, own, extra, paid } = draftCourses(s);
      expect(hoursOf([...mandatory, ...own, ...extra]), s.key).toBeLessThanOrEqual(allowed);
      expect(hoursOf(codesOf(finalSlots(s))), s.key).toBeLessThanOrEqual(allowed + approved(s.key));
      // a course above the allowance is in the plan as paid or deferred extra hours
      for (const code of paid) {
        expect(
          extraHoursPlan.some(
            (p) =>
              p.student === s.key &&
              p.courses.includes(code) &&
              ['paid_card', 'deferred'].includes(p.outcome),
          ),
        ).toBe(true);
      }
    }
    // probation: 25% fewer hours, rounded up (28 -> 21), and never an increase
    expect(allowedCreditHours(profileOf(studentByKey('khalid')))).toBe(21);
  });

  it('builds drafts without clashes, complete for the students marked ready or processed (REQ-076, 079, 080)', () => {
    for (const s of advisingStudents.filter((x) => x.group)) {
      const slots = finalSlots(s);
      for (let i = 0; i < slots.length; i += 1) {
        for (let j = i + 1; j < slots.length; j += 1) {
          expect(
            overlaps(slots[i], slots[j]),
            `${s.key}: ${slots[i].code} and ${slots[j].code}`,
          ).toBe(false);
        }
      }
    }
    for (const key of REVIEWED) {
      const s = studentByKey(key);
      const profile = profileOf(s);
      const records = recordsFor(s);
      const mandatory = buildMandatoryCandidates(profile, records).courses;
      const schedule = {
        entries: entriesOf(finalSlots(s)),
        mandatoryCourses: draftCourses(s).mandatory,
      };
      const issues = validateDraft(
        schedule,
        { _id: 'term', season: evalTerm.season },
        {
          offeringsById,
          coursesById,
          mandatory,
          records,
          student: profile,
        },
      );
      expect(issues, key).toEqual([]);
    }
  });

  it('makes every extra-hours request one the rules accept (REQ-083), and none for a student on probation', () => {
    const scheduled = new Map(); // hours in the draft when the request is made
    for (const s of advisingStudents.filter((x) => x.group)) {
      // Layla's request is made after her second processing (with CSEN 914); the others before any paid course is added
      const slots = s.key === 'layla' ? finalSlots(s) : draftSlots(timetable, s);
      scheduled.set(s.key, hoursOf(codesOf(slots)));
    }
    const active = new Map(); // hours of the student's earlier requests that still stand
    for (const plan of extraHoursPlan) {
      const s = studentByKey(plan.student);
      const hours = hoursOf(plan.courses);
      const picture = {
        scheduledHours: scheduled.get(plan.student),
        otherExtraHours: active.get(plan.student) ?? 0,
      };
      const { problems } = checkEligibility(profileOf(s), picture, hours, { onRequest: true });
      expect(problems, `${plan.student} ${plan.courses}`).toEqual([]);
      for (const code of plan.courses) {
        expect(offeringOf(code)?.isPublished, code).toBe(true);
        expect(codesOf(draftSlots(timetable, s))).not.toContain(code);
      }
      if (['pending', 'awaiting', 'paid_card', 'deferred'].includes(plan.outcome)) {
        active.set(plan.student, (active.get(plan.student) ?? 0) + hours);
        // a request that still stands is for courses that fit the student's timetable, so approving and paying it
        // live leads to courses the advisor can really schedule
        expect(
          () => pickCourses(timetable, plan.courses, s.group, draftSlots(timetable, s)),
          `${plan.student} ${plan.courses}`,
        ).not.toThrow();
      }
    }
    expect(extraHoursPlan.map((p) => p.outcome).sort()).toEqual([
      'awaiting',
      'awaiting',
      'cancelled',
      'deferred',
      'paid_card',
      'pending',
      'pending',
      'pending',
      'refunded',
      'rejected',
      'withdrawn',
    ]);
    // three pending requests (approve, reject, withdraw: REQ-087, 096) and two awaiting payment, one of them with too
    // little in the wallet (REQ-091)
    // the requesting advisors differ, so the Coordinator can filter by advisor (REQ-086)
    expect(
      new Set(extraHoursPlan.map((p) => studentByKey(p.student).advisor)).size,
    ).toBeGreaterThan(2);
    // wallet payments need the money: Layla pays hers from the wallet, Mostafa can pay his live
    const balance = (key) =>
      (studentByKey(key).wallet ?? []).reduce(
        (sum, [, type, amount]) => sum + (type === 'credit' ? amount : -amount),
        0,
      );
    const cost = (key, outcome) =>
      hoursOf(extraHoursPlan.find((p) => p.student === key && p.outcome === outcome).courses) * 800;
    expect(balance('layla')).toBeGreaterThanOrEqual(cost('layla', 'refunded'));
    expect(balance('mostafa')).toBeGreaterThanOrEqual(cost('mostafa', 'awaiting'));
    expect(balance('kareem')).toBeGreaterThan(0);
    expect(balance('kareem')).toBeLessThan(cost('kareem', 'awaiting'));
    // cancellations of a settled request: withdrawn, rejected and pending ones (REQ-102)
    const withPending = extraHoursPlan.filter((p) => p.pendingCancellation);
    expect(withPending.length).toBeGreaterThanOrEqual(2);
    expect(
      withPending.flatMap((p) => (p.cancellationHistory ?? []).map((c) => c.decision)).sort(),
    ).toEqual(['rejected', 'withdrawn']);
    for (const p of withPending) expect(['paid_card', 'deferred']).toContain(p.outcome);
    // Khalid is on probation: the same request is refused for him
    const khalid = profileOf(studentByKey('khalid'));
    const refused = checkEligibility(khalid, { scheduledHours: 11, otherExtraHours: 0 }, 12, {
      onRequest: true,
    });
    expect(refused.problems[0]).toMatch(/probation/);
  });

  it('has a free replacement slot for each approved slot change and enough slots for the others (REQ-040 to 048)', () => {
    for (const [key, requests] of [
      ['ahmed', 6],
      ['mariam', 2],
    ]) {
      const slots = finalSlots(studentByKey(key));
      const found = findReplaceable(timetable, slots);
      expect(found, key).toBeTruthy();
      expect(found.replacement.type).toBe(found.current.type);
      expect(found.replacement.code).toBe(found.current.code);
      const others = slots.filter((s) => s !== found.current);
      expect(others.some((s) => overlaps(found.replacement, s))).toBe(false);
      expect(slots.length).toBeGreaterThanOrEqual(requests + 1);
    }
  });

  it('requests the removal of real mandatory courses only (REQ-064 to 069)', () => {
    expect(removalPlan.map((r) => r.decision ?? 'pending').sort()).toEqual([
      'approved',
      'pending',
      'pending',
      'rejected',
      'rejected',
    ]);
    expect(new Set(removalPlan.map((r) => studentByKey(r.student).advisor)).size).toBeGreaterThan(
      1,
    );
    for (const r of removalPlan) {
      const s = studentByKey(r.student);
      expect(s.active, r.student).toBe(true);
      expect(s.group, `${r.student} has a draft`).toBeTruthy(); // a removal is requested on a draft
      expect(MANDATORY_REMOVAL_REASON_VALUES).toContain(r.reason);
      const candidate = buildMandatoryCandidates(s, recordsFor(s)).courses.find(
        (c) => c.courseCode === r.course,
      );
      expect(candidate, `${r.course} is a mandatory candidate of ${r.student}`).toBeTruthy();
      // the service's makeup rule: a first makeup is always left after a failed regular sitting
      if (r.reason === 'makeup_eligibility' && candidate.reason === 'failed')
        expect(candidate.sitting).toBe('regular');
    }
    // the pending one is on a course in the draft, so approving it shows the course leaving the draft (REQ-069)
    const pending = removalPlan.find((r) => !r.decision && r.student === 'khalid');
    expect(draftCourses(studentByKey(pending.student)).mandatory).toContain(pending.course);
  });

  it('asks for an exit exam only for a failed remaining course (REQ-108), in every status, two pending', () => {
    expect(exitExamPlan.map((p) => p.decision ?? 'pending').sort()).toEqual([
      'approved',
      'pending',
      'pending',
      'rejected',
    ]);
    for (const plan of exitExamPlan) {
      const course = historyOf(plan.student).remainingCourses.find((c) => c.code === plan.course);
      expect(course?.status, `${plan.course} of ${plan.student}`).toBe('failed');
    }
    expect(new Set(exitExamPlan.map((p) => p.student)).size).toBe(exitExamPlan.length);
  });

  it('builds graduation plans the rules accept (REQ-103, 107, 113)', () => {
    const approvedExitExam = (key) =>
      exitExamPlan.find((p) => p.student === key && p.decision === 'approved')?.course ?? null;
    for (const plan of graduationPlans) {
      const s = studentByKey(plan.student);
      const profile = profileOf(s);
      const { remainingCourses } = historyOf(plan.student);
      // the latest term of the evaluation database is a Winter term
      const plannedTerms = remainingTerms(s.currentSemester, evalTerm.season).map((term) => ({
        ...term,
        limit:
          term.season === 'Summer'
            ? 12
            : allowedCreditHours({ ...profile, currentSemester: term.semester }),
      }));
      const check = () =>
        checkPlanTerms({
          requestedTerms: plan.terms,
          remainingCourses,
          plannedTerms,
          requireComplete: plan.state !== 'draft', // a draft may be unfinished; a submitted plan places every course
          exitExamCourseCode: plan.coveredByExitExam ? approvedExitExam(plan.student) : null,
        });
      expect(check, `${plan.state} plan of ${plan.student}`).not.toThrow();
      if (plan.coveredByExitExam)
        expect(check().exitExamCourseCode).toBe(approvedExitExam(plan.student));
    }
    expect(graduationPlans.map((p) => p.state).sort()).toEqual([
      'accepted',
      'draft',
      'rejected',
      'submitted',
      'submitted',
    ]);
    // one plan per advisor and student, and the accepted one is on its own student so the others stay open
    const pairs = graduationPlans.map((p) => `${p.student}:${p.advisor}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    const accepted = graduationPlans.find((p) => p.state === 'accepted').student;
    expect(graduationPlans.filter((p) => p.student === accepted)).toHaveLength(1);
    // the planned students' schedules are final, so their semester's courses are current, not remaining
    for (const key of new Set(graduationPlans.map((p) => p.student)))
      expect(PROCESSED).toContain(key);
  });

  it('has a clean, eligible student for the bachelor project and a student who is not eligible (REQ-059, 060)', () => {
    const eligibility = (key) => {
      const s = studentByKey(key);
      const catalogueMajor = s.major === 'CS' ? 'CSEN' : 'DMET';
      const requiredCodes = evalCourses
        .filter(
          (c) =>
            ['core', 'huma'].includes(c.type) &&
            c.recommendedSemesters.some((r) => r.major === catalogueMajor && r.semester <= 6),
        )
        .map((c) => c.code);
      return evaluateBachelorProject({ requiredCodes, records: recordsFor(s) });
    };
    const jana = studentByKey('jana');
    expect(eligibility('jana').eligible).toBe(true);
    expect(jana.group).toBeUndefined(); // no draft: the project can only be added to an empty term
    expect(extraHoursPlan.some((p) => p.student === 'jana')).toBe(false);
    expect(eligibility('mostafa').eligible).toBe(false);
    // Winter has two core and two humanities courses she can take with the project: 20 + 14 = 34 hours, the maximum
    const withProject = ['CSEN 901', 'CSEN 903', 'CSEN 1004', 'HUMA 1001'];
    for (const code of withProject) expect(offeringOf(code)?.isPublished, code).toBe(true);
    expect(coursesByCode.get('CSEN 6801').creditHours + hoursOf(withProject)).toBe(34);
    const slots = pickCourses(timetable, withProject, 1);
    expect(slots.every((slot) => slot.groupNumber === 1)).toBe(true); // they fit together in group 1
  });

  it('dates the seeded work without changing its order', () => {
    const at = new Date('2026-11-16T10:00:00Z');
    const doc = {
      createdAt: at,
      history: [{ at, note: 'x' }, { at: new Date(at.getTime() + 60000) }],
      installment: { dueDate: new Date('2027-02-01T00:00:00Z') },
      id: new mongoose.Types.ObjectId(),
    };
    const moved = shiftDates(doc, 2 * DAY);
    expect(moved.createdAt.toISOString()).toBe('2026-11-14T10:00:00.000Z');
    expect(moved.history[1].at.getTime() - moved.history[0].at.getTime()).toBe(60000);
    expect(moved.installment.dueDate).toEqual(doc.installment.dueDate); // a due date is not "when it happened"
    expect(moved.id).toBe(doc.id);
    expect(doc.createdAt).toEqual(at); // the original is not changed
    const days = advisingStudents.filter((s) => s.group).map((s) => s.daysAgo);
    expect(new Set(days).size).toBe(days.length); // every student on a different day, for the date filters
  });
});
