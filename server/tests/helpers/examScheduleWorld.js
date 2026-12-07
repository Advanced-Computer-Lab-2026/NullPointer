import { vi } from 'vitest';
import mongoose from 'mongoose';
import User from '../../src/models/User.js';
import Student from '../../src/models/Student.js';
import Schedule from '../../src/models/Schedule.js';
import ScheduleTemplate from '../../src/models/ScheduleTemplate.js';
import AdvisingSchedule from '../../src/models/AdvisingSchedule.js';
import Offering from '../../src/models/Offering.js';
import ExamSchedule from '../../src/models/ExamSchedule.js';
import { findLatestTerm, findOpenAdvisingTerm, findTermById } from '../../src/services/termLookup.js';
import { signToken } from '../../src/utils/jwt.js';

// Shared fake data for the final exam schedule tests (examSchedule.test.js, myExams.test.js). Each test file mocks the
// models with vi.mock (hoisted, so it cannot live here) and calls installWorld(). Every query is answered from `db`.

const hex = (prefix, n) => `${prefix}${String(n).padStart(24 - prefix.length, '0')}`;

export const IDS = {
  term: hex('a', 1),
  otherTerm: hex('a', 2),
  coordinator: hex('c', 1),
  administrator: hex('c', 2),
  advisor: hex('c', 3),
  templatePublished: hex('d', 1),
  templateDraft: hex('d', 2),
  courses: { csen701: hex('e', 1), csen702: hex('e', 2), csen704: hex('e', 3), bachelor: hex('e', 4), dmet703: hex('e', 5) },
  offerings: { csen701: hex('f', 1), csen702: hex('f', 2), csen704: hex('f', 3), bachelor: hex('f', 4), dmet703: hex('f', 5) },
  // students (Student ids) and their users
  s: (n) => hex('b', n),
  u: (n) => hex('9', n),
};

export const term = {
  _id: IDS.term,
  academicYear: '2026/2027',
  season: 'Winter',
  teachingEnd: new Date('2027-01-07T15:15:00.000Z'),
  termEnd: new Date('2027-01-28T15:00:00.000Z'),
};

const course = (key, code, name, lectureHours, tutorialHours, labHours) => ({
  _id: IDS.courses[key],
  code,
  name,
  lectureHours,
  tutorialHours,
  labHours,
});
const COURSES = {
  csen701: course('csen701', 'CSEN 701', 'Embedded Systems', 3, 2, 0),
  csen702: course('csen702', 'CSEN 702', 'Microprocessors', 3, 2, 0),
  csen704: course('csen704', 'CSEN 704', 'Embedded Lab', 0, 0, 4), // lab only: no final exam
  bachelor: course('bachelor', 'CSEN 6801', 'Bachelor Project', 4, 0, 0), // the bachelor project: no final exam
  dmet703: course('dmet703', 'DMET 703', 'Video Processing', 2, 2, 0),
};

const student = (n, role, { active = true, name } = {}) => ({
  _id: IDS.s(n),
  studentId: `61-1000${n}`,
  user: { _id: IDS.u(n), fullName: name ?? `Student ${n}`, role, isActive: active },
});

// A fresh copy of the database for each test.
export function freshDb() {
  return {
    terms: [term, { ...term, _id: IDS.otherTerm, season: 'Spring' }],
    // s1 normal (published template), s2 normal (draft template: not counted), s3 advising ready_for_review,
    // s4 advising draft, s5 normal Schedule + advising draft (the advising schedule wins: not counted),
    // s6 inactive normal (not counted, not "without schedule"), s7 no schedule at all.
    students: [
      student(1, 'normal_student', { name: 'Nour Adel' }),
      student(2, 'normal_student'),
      student(3, 'advising_student', { name: 'Ahmed Hassan' }),
      student(4, 'advising_student'),
      student(5, 'advising_student'),
      student(6, 'normal_student', { active: false }),
      student(7, 'normal_student'),
    ],
    schedules: [
      { _id: hex('7', 1), student: IDS.s(1), term: IDS.term, template: IDS.templatePublished },
      { _id: hex('7', 2), student: IDS.s(2), term: IDS.term, template: IDS.templateDraft },
      { _id: hex('7', 5), student: IDS.s(5), term: IDS.term, template: IDS.templatePublished },
      { _id: hex('7', 6), student: IDS.s(6), term: IDS.term, template: IDS.templatePublished },
    ],
    templates: [
      {
        _id: IDS.templatePublished,
        status: 'published',
        courses: ['csen701', 'csen702', 'csen704'].map((k) => ({ offering: IDS.offerings[k] })),
      },
      { _id: IDS.templateDraft, status: 'draft', courses: [{ offering: IDS.offerings.dmet703 }] },
    ],
    advising: [
      {
        _id: hex('6', 3),
        student: IDS.s(3),
        term: IDS.term,
        status: 'ready_for_review',
        entries: [
          { offering: IDS.offerings.csen701 },
          { offering: IDS.offerings.csen701 },
          { offering: IDS.offerings.dmet703 },
          { offering: IDS.offerings.bachelor },
        ],
      },
      { _id: hex('6', 4), student: IDS.s(4), term: IDS.term, status: 'draft', entries: [{ offering: IDS.offerings.csen702 }] },
      { _id: hex('6', 5), student: IDS.s(5), term: IDS.term, status: 'draft', entries: [] },
    ],
    offerings: Object.keys(COURSES).map((k) => ({ _id: IDS.offerings[k], term: IDS.term, course: COURSES[k] })),
    examSchedules: [],
  };
}

export let db = freshDb();

// --- a tiny query engine over `db` ---
const str = (v) => (v == null ? v : String(v?._id ?? v));
function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, cond]) => {
    const value = key.split('.').reduce((o, k) => (o == null ? o : o[k]), doc);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !mongoose.isValidObjectId(cond)) {
      if ('$in' in cond) return cond.$in.map(str).includes(str(value));
      return false;
    }
    return str(value) === str(cond);
  });
}
export const chain = (value) => {
  const query = {};
  for (const method of ['populate', 'select', 'sort', 'skip', 'limit', 'session', 'collation']) query[method] = vi.fn(() => query);
  const resolve = () => (typeof value === 'function' ? value() : value);
  query.lean = vi.fn(async () => resolve());
  query.then = (ok, fail) => Promise.resolve().then(resolve).then(ok, fail);
  return query;
};
const clone = (doc) => (doc ? structuredClone(doc) : doc);
const people = (doc) =>
  doc && {
    ...doc,
    generatedBy: doc.generatedBy ? { _id: doc.generatedBy, fullName: 'Karim Coordinator', email: 'karim@guc.edu.eg' } : undefined,
    publishedBy: doc.publishedBy ? { _id: doc.publishedBy, fullName: 'Karim Coordinator', email: 'karim@guc.edu.eg' } : undefined,
  };
const withExamIds = (exams = []) =>
  exams.map((exam) => ({ ...exam, _id: exam._id ?? new mongoose.Types.ObjectId().toString() }));

export function installWorld() {
  db = freshDb();
  findTermById.mockImplementation(async (id) => clone(db.terms.find((t) => str(t._id) === str(id)) ?? null));
  findOpenAdvisingTerm.mockImplementation(async () => clone(db.terms[0]));
  findLatestTerm.mockImplementation(async () => clone(db.terms[0]));

  Student.find.mockImplementation(() => chain(() => clone(db.students)));
  Student.findOne.mockImplementation((filter) =>
    chain(() => clone(db.students.find((s) => str(s.user._id) === str(filter.user)) ?? null)),
  );
  // Schedule.find(...).populate({ path: 'template', match: { status: 'published' } }): the template, or null when unpublished.
  Schedule.find.mockImplementation((filter) =>
    chain(() =>
      clone(db.schedules.filter((d) => matches(d, filter))).map((d) => ({
        ...d,
        template:
          clone(db.templates.find((t) => str(t._id) === str(d.template) && t.status === 'published')) ?? null,
      })),
    ),
  );
  Schedule.findOne.mockImplementation((filter) => chain(() => clone(db.schedules.find((d) => matches(d, filter)) ?? null)));
  ScheduleTemplate.find.mockImplementation((filter) => chain(() => clone(db.templates.filter((d) => matches(d, filter)))));
  ScheduleTemplate.findOne.mockImplementation((filter) =>
    chain(() => clone(db.templates.find((d) => matches(d, filter)) ?? null)),
  );
  AdvisingSchedule.find.mockImplementation((filter) => chain(() => clone(db.advising.filter((d) => matches(d, filter)))));
  AdvisingSchedule.findOne.mockImplementation((filter) =>
    chain(() => clone(db.advising.find((d) => matches(d, filter)) ?? null)),
  );
  Offering.find.mockImplementation((filter) => chain(() => clone(db.offerings.filter((d) => matches(d, filter)))));

  ExamSchedule.findOne.mockImplementation((filter) =>
    chain(() => people(clone(db.examSchedules.find((d) => matches(d, filter)) ?? null))),
  );
  ExamSchedule.find.mockImplementation((filter = {}) =>
    chain(() =>
      clone(
        db.examSchedules.filter(
          (d) => (!filter.status || d.status === filter.status) && (!filter.term?.$ne || str(d.term) !== str(filter.term.$ne)),
        ),
      ),
    ),
  );
  ExamSchedule.findById.mockImplementation((id) =>
    chain(() => people(clone(db.examSchedules.find((d) => str(d._id) === str(id)) ?? null))),
  );
  ExamSchedule.create.mockImplementation(async (doc) => {
    const saved = { ...structuredClone(doc), _id: hex('5', db.examSchedules.length + 1), exams: withExamIds(doc.exams) };
    saved.term = str(saved.term);
    db.examSchedules.push(saved);
    return { _id: saved._id };
  });
  ExamSchedule.findOneAndUpdate.mockImplementation((filter, update) =>
    chain(() => {
      const doc = db.examSchedules.find((d) => matches(d, filter));
      if (!doc) return null;
      Object.assign(doc, structuredClone(update.$set ?? {}));
      if (update.$set?.exams) doc.exams = withExamIds(doc.exams);
      for (const [k, v] of Object.entries(update.$inc ?? {})) doc[k] = (doc[k] ?? 0) + v;
      for (const k of Object.keys(update.$unset ?? {})) delete doc[k];
      return people(clone(doc));
    }),
  );
}

export const tokenFor = (role, _id) => {
  const user = { _id, role, isActive: true, fullName: 'Someone', email: 'someone@guc.edu.eg' };
  User.findById.mockResolvedValue(user);
  return `Bearer ${signToken(user)}`;
};
export const asCoordinator = () => tokenFor('coordinator', IDS.coordinator);
export const asAdministrator = () => tokenFor('administrator', IDS.administrator);
export const asAdvisor = () => tokenFor('advisor', IDS.advisor);
export const asStudent = (n) => tokenFor(n === 3 || n === 4 || n === 5 ? 'advising_student' : 'normal_student', IDS.u(n));
