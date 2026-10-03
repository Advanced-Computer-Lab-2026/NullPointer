import { describe, it, expect } from 'vitest';
import User from '../src/models/User.js';
import { hashPassword } from '../src/utils/password.js';

describe('User model', () => {
  it('accepts a staff email for a staff role and a student email for a student role', async () => {
<<<<<<< HEAD
    await new User({
      email: 'a@guc.edu.eg',
      fullName: 'A',
      role: 'advisor',
      passwordHash: 'x',
    }).validate();
    await new User({
      email: 'b@student.guc.edu.eg',
      fullName: 'B',
      role: 'normal_student',
      passwordHash: 'x',
    }).validate();
  });

  it('rejects a student role with a staff email, and the other way round', async () => {
    await expect(
      new User({
        email: 'a@guc.edu.eg',
        fullName: 'A',
        role: 'advising_student',
        passwordHash: 'x',
      }).validate(),
    ).rejects.toThrow(/email/i);
    await expect(
      new User({
        email: 'b@student.guc.edu.eg',
        fullName: 'B',
        role: 'coordinator',
        passwordHash: 'x',
      }).validate(),
    ).rejects.toThrow(/email/i);
  });

  it('comparePassword works with a real bcrypt hash', async () => {
    const user = new User({
      email: 'a@guc.edu.eg',
      fullName: 'A',
      role: 'advisor',
      passwordHash: await hashPassword('secret-1'),
    });
=======
    await new User({ email: 'a@guc.edu.eg', fullName: 'A', role: 'advisor', passwordHash: 'x' }).validate();
    await new User({ email: 'b@student.guc.edu.eg', fullName: 'B', role: 'normal_student', passwordHash: 'x' }).validate();
  });

  it('rejects a student role with a staff email, and the other way round', async () => {
    await expect(new User({ email: 'a@guc.edu.eg', fullName: 'A', role: 'advising_student', passwordHash: 'x' }).validate()).rejects.toThrow(/email/i);
    await expect(new User({ email: 'b@student.guc.edu.eg', fullName: 'B', role: 'coordinator', passwordHash: 'x' }).validate()).rejects.toThrow(/email/i);
  });

  it('comparePassword works with a real bcrypt hash', async () => {
    const user = new User({ email: 'a@guc.edu.eg', fullName: 'A', role: 'advisor', passwordHash: await hashPassword('secret-1') });
>>>>>>> origin/dev
    expect(await user.comparePassword('secret-1')).toBe(true);
    expect(await user.comparePassword('nope')).toBe(false);
  });
});
