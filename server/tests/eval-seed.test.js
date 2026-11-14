import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import Course from '../src/models/Course.js';
import Offering from '../src/models/Offering.js';
import Term from '../src/models/Term.js';
import { MANDATORY_REMOVAL_REASON_VALUES, ROLES } from '../src/config/constants.js';
import { buildMandatoryCandidates } from '../src/services/academicHistory.service.js';
import { termDateIssues } from '../src/utils/termDates.js';
import { validateTemplate, timesOverlap } from '../src/services/scheduleTemplateRules.js';
import { validateDraft } from '../src/services/advisingSchedule.service.js';
import { evalCourses, electiveCourses, validateEvalCourses } from '../seeds/eval/curriculum.js';
import { buildTimetable, PERIODS } from '../seeds/eval/timetable.js';
import { recordsFor, summarize } from '../seeds/eval/records.js';
import {
  SHEET_COUNTS,
  advisingStudents,
  advisors,
  cohorts,
  evalTerm,
  mandatoryRemovals,
  normalStudents,
  staffAccounts,
  templates,
} from '../seeds/eval/data.js';

// The evaluation seed (npm run seed:eval) checked without a database.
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

  it('has exactly the numbers of the Evaluation DB sheet', () => {
    const byRole = (role) => staffAccounts.filter((a) => a.role === role).length;
    expect(byRole(ROLES.ADMINISTRATOR)).toBe(SHEET_COUNTS.administrators);
    expect(byRole(ROLES.COORDINATOR)).toBe(SHEET_COUNTS.coordinators);
    expect(advisors).toHaveLength(SHEET_COUNTS.advisors);
    expect(advisingStudents).toHaveLength(SHEET_COUNTS.advisingStudents);
    expect(electiveCourses).toHaveLength(SHEET_COUNTS.electives);
  });

  it("includes Khalid's real GUC email and a second CS 7 student in group 2 for the swap demo", () => {
    expect(normalStudents.map((s) => s.email)).toEqual([
      'khalid.khedr@student.guc.edu.eg',
      'nour.hossam@student.guc.edu.eg',
    ]);
    const [khalid, nour] = normalStudents;
    expect([nour.major, nour.currentSemester]).toEqual([khalid.major, khalid.currentSemester]);
    expect([khalid.groupNumber, nour.groupNumber]).toEqual([1, 2]);
  });

  it('gives every advising student the fields the sheet lists, with unique IDs and emails', () => {
    for (const s of advisingStudents) {
      expect(s.studentId).toMatch(/^\d{2}-\d{4,5}$/);
      expect(['CS', 'DMET']).toContain(s.major);
      expect(typeof s.active).toBe('boolean');
    }
    const all = [...normalStudents, ...advisingStudents];
    expect(new Set(all.map((s) => s.studentId)).size).toBe(all.length);
    expect(new Set(all.map((s) => s.email)).size).toBe(all.length);
    expect(advisingStudents.some((s) => !s.active)).toBe(true);
  });

  it('has a valid catalogue with every curriculum course', async () => {
    expect(() => validateEvalCourses()).not.toThrow();
    for (const code of ['CSEN 102', 'CHEMp 102', 'DMET 502', 'CSEN 704', 'HUMA 1001', 'DE 404']) {
      expect(coursesByCode.has(code)).toBe(true);
    }
    for (const course of evalCourses) await new Course(course).validate();
  });

  it('has a valid term whose dates pass the REQ-016/017 rules', async () => {
    expect(termDateIssues(evalTerm)).toEqual([]);
    await new Term(evalTerm).validate();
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
    }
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

  it('builds templates that pass the REQ-028 rules', () => {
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
  });

  it('builds complete drafts for the students marked ready or processed (REQ-080)', () => {
    const offeringsById = new Map(
      offerings.map((o) => [String(o._id), { ...o, course: o.course._id }]),
    );
    const coursesById = new Map([...coursesByCode.values()].map((c) => [String(c._id), c]));
    for (const s of advisingStudents.filter((x) => ['ready', 'processed'].includes(x.workflow))) {
      const entries = timetable
        .picksFor(s.major, s.currentSemester, s.draft.group)
        .flatMap(({ code, slots }) =>
          slots.map(({ slotId, week }) => {
            const offering = offeringOf(code);
            const slot = offering.slots.find((x) => x._id.equals(slotId));
            return { offering: offering._id, courseCode: code, slotType: slot.type, slotId, week };
          }),
        );
      expect(validateDraft({ entries }, { _id: 'term' }, { offeringsById, coursesById })).toEqual(
        [],
      );
    }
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
    expect(summaries.filter((s) => s.academicStanding === 'Probation').length).toBeGreaterThan(0);
  });

  it('has one removal request in every state, each on a real mandatory course of the student (REQ-064 to 069)', () => {
    expect(mandatoryRemovals.map((r) => r.decision?.status ?? 'pending').sort()).toEqual(
      ['approved', 'pending', 'pending', 'rejected'],
    );
    expect(new Set(mandatoryRemovals.map((r) => advisingStudents.find((s) => s.fullName === r.student).advisor)).size)
      .toBeGreaterThan(1); // the Coordinator can filter by advisor
    for (const r of mandatoryRemovals) {
      const s = advisingStudents.find((x) => x.fullName === r.student);
      expect(s, r.student).toBeTruthy();
      expect(s.active, r.student).toBe(true);
      expect(MANDATORY_REMOVAL_REASON_VALUES).toContain(r.reason);
      const candidate = buildMandatoryCandidates(s, recordsFor(s)).courses.find((c) => c.courseCode === r.course);
      expect(candidate, `${r.course} is a mandatory candidate of ${r.student}`).toBeTruthy();
      // the service's makeup rule: a first makeup is always left after a failed regular sitting
      if (r.reason === 'makeup_eligibility' && candidate.reason === 'failed') expect(candidate.sitting).toBe('regular');
      // a new request can only be made on a draft (REQ-064), so the pending ones are on draft students
      if (!r.decision) expect(s.workflow, r.student).toBe('draft');
      if (r.decision) expect(r.decision.daysAgo).toBeLessThan(r.daysAgo);
    }
  });
});
