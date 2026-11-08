import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import { staffAccounts, studentAccounts } from '../seeds/01-users.seed.js';

// Checks the seed data against the real schemas (no database needed).
describe('seed data', () => {
  it('has the evaluation minimum', () => {
    const count = (role) =>
      [...staffAccounts, ...studentAccounts].filter((a) => a.role === role).length;
    expect(count('administrator')).toBe(1);
    expect(count('coordinator')).toBe(1);
    expect(count('advisor')).toBe(5);
    expect(count('advising_student')).toBe(10);
  });

  it('every account is a valid User', async () => {
    for (const a of [...staffAccounts, ...studentAccounts]) {
      await new User({
        email: a.email,
        fullName: a.fullName,
        role: a.role,
        passwordHash: 'x',
      }).validate();
      await new User({
        email: a.email,
        fullName: a.fullName,
        role: a.role,
        passwordHash: 'x',
      }).validate();
    }
  });

  it('every student profile is a valid Student and IDs and emails are unique', async () => {
    for (const a of studentAccounts) {
      await new Student({
        user: new mongoose.Types.ObjectId(),
        studentId: a.studentId,
        major: a.major,
        currentSemester: a.currentSemester,
        gpa: a.gpa,
      }).validate();
      await new Student({
        user: new mongoose.Types.ObjectId(),
        studentId: a.studentId,
        major: a.major,
        currentSemester: a.currentSemester,
        gpa: a.gpa,
      }).validate();
    }
    const all = [...staffAccounts, ...studentAccounts];
    expect(new Set(all.map((a) => a.email)).size).toBe(all.length);
    expect(new Set(studentAccounts.map((a) => a.studentId)).size).toBe(studentAccounts.length);
  });
});
