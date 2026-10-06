import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import Schedule from '../src/models/Schedule.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import {
  NORMAL_WORKFLOW_STATUSES,
  SCHEDULE_STATUSES,
  SCHEDULE_STATUS_VALUES,
} from '../src/config/constants.js';
import * as constants from '../src/config/constants.js';
import { demoNormalStudents } from '../seeds/03-normal-students-demo.seed.js';
import { studentAccounts, staffAccounts } from '../seeds/01-users.seed.js';

// REQ-030: the Schedule model (a normal student's standard schedule) and the demo normal students,
// checked against the real schemas (no database needed).

const oid = () => new mongoose.Types.ObjectId();

// A standard schedule stores only its group and template; its sessions come from the template.
const validSchedule = (overrides = {}) => ({
  student: oid(),
  term: oid(),
  status: 'processed',
  groupNumber: 1,
  template: oid(),
  ...overrides,
});

// Resolves to the validation error (or null when the document is valid).
const validationError = (doc) =>
  new Schedule(doc).validate().then(
    () => null,
    (error) => error,
  );

describe('REQ-030 constants', () => {
  it('defines the schedule statuses and the normal-student workflow statuses', () => {
    expect(SCHEDULE_STATUSES).toEqual({ PROCESSED: 'processed' });
    expect(SCHEDULE_STATUS_VALUES).toEqual(['processed']);
    expect(NORMAL_WORKFLOW_STATUSES.SCHEDULE_ASSIGNED).toBe('Schedule Assigned');
    expect(Object.isFrozen(NORMAL_WORKFLOW_STATUSES)).toBe(true);
  });

  it('has no schedule kinds (advising schedules are not part of this model)', () => {
    expect(constants).not.toHaveProperty('SCHEDULE_KINDS');
    expect(constants).not.toHaveProperty('SCHEDULE_KIND_VALUES');
  });
});

describe('Schedule model', () => {
  it('declares a unique index on student + term and an index on template', () => {
    const indexes = Schedule.schema.indexes();
    expect(indexes).toContainEqual([
      { student: 1, term: 1 },
      expect.objectContaining({ unique: true }),
    ]);
    expect(indexes).toContainEqual([{ template: 1 }, expect.anything()]);
  });

  it('keeps the model name Schedule and the schedules collection', () => {
    expect(Schedule.modelName).toBe('Schedule');
    expect(Schedule.collection.collectionName).toBe('schedules');
  });

  it('accepts a standard schedule with its group and template', async () => {
    const doc = new Schedule(validSchedule());
    await expect(doc.validate()).resolves.toBeUndefined();
    expect(doc.template).toBeInstanceOf(mongoose.Types.ObjectId);
  });

  it('has no kind or entries path', () => {
    expect(Schedule.schema.path('kind')).toBeUndefined();
    expect(Schedule.schema.path('entries')).toBeUndefined();
    const doc = new Schedule(validSchedule({ kind: 'advising', entries: [{ courseCode: 'X' }] }));
    expect(doc.toObject()).not.toHaveProperty('kind');
    expect(doc.toObject()).not.toHaveProperty('entries');
  });

  it('casts a template id given as a string to an ObjectId', () => {
    const templateId = String(oid());
    const doc = new Schedule(validSchedule({ template: templateId }));
    expect(doc.template).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(String(doc.template)).toBe(templateId);
  });

  it.each([
    ['status', { status: 'draft' }],
    ['groupNumber', { groupNumber: 0 }],
  ])('rejects a bad %s', async (path, overrides) => {
    const error = await validationError(validSchedule(overrides));
    expect(Object.keys(error.errors)).toEqual([path]);
  });

  it.each(['student', 'term', 'status', 'groupNumber', 'template'])('requires %s', async (path) => {
    const doc = validSchedule();
    delete doc[path];
    const error = await validationError(doc);
    expect(Object.keys(error.errors)).toEqual([path]);
  });
});

describe('REQ-030 demo normal students seed', () => {
  it('has 21 students with IDs 66-30001 to 66-30021 and the documented cohorts', () => {
    expect(demoNormalStudents).toHaveLength(21);
    expect(demoNormalStudents.map((s) => s.studentId)).toEqual(
      Array.from({ length: 21 }, (_, i) => `66-${30001 + i}`),
    );
    const cohorts = {};
    demoNormalStudents.forEach((s) => {
      const key = `${s.major} ${s.currentSemester}`;
      cohorts[key] = (cohorts[key] ?? 0) + 1;
    });
    expect(cohorts).toEqual({ 'CS 1': 3, 'CS 2': 6, 'DMET 2': 4, 'CS 4': 4, 'CS 5': 4 });
  });

  it('every account is a valid active normal-student User and a valid Student', async () => {
    for (const s of demoNormalStudents) {
      const user = new User({
        email: s.email,
        fullName: s.fullName,
        role: 'normal_student',
        passwordHash: 'x',
      });
      await expect(user.validate()).resolves.toBeUndefined();
      expect(user.isActive).toBe(true);
      await expect(
        new Student({
          user: oid(),
          studentId: s.studentId,
          major: s.major,
          currentSemester: s.currentSemester,
        }).validate(),
      ).resolves.toBeUndefined();
    }
  });

  it('emails and student IDs are unique and do not collide with the 01-users seed', () => {
    const emails = [...demoNormalStudents, ...studentAccounts, ...staffAccounts].map(
      (a) => a.email,
    );
    expect(new Set(emails).size).toBe(emails.length);
    const ids = [...demoNormalStudents, ...studentAccounts].map((a) => a.studentId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
