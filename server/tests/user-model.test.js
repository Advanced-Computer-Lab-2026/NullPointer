import { describe, it, expect } from 'vitest';
import User from '../src/models/User.js';
import { hashPassword } from '../src/utils/password.js';
import { ROLE_VALUES, STUDENT_ROLES } from '../src/config/constants.js';

describe('User model', () => {
  it('accepts each of the 5 ROLE_VALUES with a correct email domain', async () => {
    for (const role of ROLE_VALUES) {
      const isStudent = STUDENT_ROLES.includes(role);
      const email = isStudent ? 's@student.guc.edu.eg' : 'st@guc.edu.eg';
      await new User({
        email,
        fullName: 'User',
        role,
        passwordHash: 'x',
      }).validate();
    }
  });

  it('rejects legacy roles (student, advising-student, faculty, admin)', async () => {
    const legacyRoles = ['student', 'advising-student', 'faculty', 'admin'];
    for (const role of legacyRoles) {
      await expect(
        new User({
          email: 'a@guc.edu.eg',
          fullName: 'A',
          role,
          passwordHash: 'x',
        }).validate(),
      ).rejects.toThrow(/role/i);
    }
  });

  it('rejects staff roles with a non-staff email (e.g. gmail or student domain)', async () => {
    const staffRoles = ROLE_VALUES.filter(r => !STUDENT_ROLES.includes(r));
    for (const role of staffRoles) {
      // Gmail
      await expect(
        new User({
          email: 'someone@gmail.com',
          fullName: 'A',
          role,
          passwordHash: 'x',
        }).validate(),
      ).rejects.toThrow('Staff role requires a @guc.edu.eg email');

      // Student domain
      await expect(
        new User({
          email: 'x@student.guc.edu.eg',
          fullName: 'A',
          role,
          passwordHash: 'x',
        }).validate(),
      ).rejects.toThrow('Staff role requires a @guc.edu.eg email');
    }
  });

  it('rejects student roles with a staff email', async () => {
    for (const role of STUDENT_ROLES) {
      await expect(
        new User({
          email: 'x@guc.edu.eg',
          fullName: 'A',
          role,
          passwordHash: 'x',
        }).validate(),
      ).rejects.toThrow('Student role requires a @student.guc.edu.eg email');
    }
  });

  it('verifies schema status field is gone and isActive exists', () => {
    expect(User.schema.path('status')).toBeUndefined();
    expect(User.schema.path('isActive')).toBeDefined();
    expect(User.schema.path('isActive').options.default).toBe(true);
  });

  it('comparePassword works with a real bcrypt hash', async () => {
    const user = new User({
      email: 'a@guc.edu.eg',
      fullName: 'A',
      role: 'advisor',
      passwordHash: await hashPassword('secret-1'),
    });
    expect(await user.comparePassword('secret-1')).toBe(true);
    expect(await user.comparePassword('nope')).toBe(false);
  });

  it('rejects a user without a password or password hash', async () => {
    await expect(new User({
      email: 'a@guc.edu.eg',
      fullName: 'A',
      role: 'advisor',
    }).validate()).rejects.toThrow(/password/i);
  });

  it('does not authenticate a plaintext or malformed stored password', async () => {
    const user = new User({
      email: 'a@guc.edu.eg',
      fullName: 'A',
      role: 'advisor',
      passwordHash: 'secret-1',
    });
    expect(await user.comparePassword('secret-1')).toBe(false);
  });
});
