// REQ-030 demo data: extra active normal students so the standard-group cohorts have people to assign.
// All names and student IDs below are invented demo data, not real students.
// Every account gets the password in SEED_PASSWORD. Safe to run twice: existing emails and profiles are skipped.
import { env } from '../src/config/env.js';
import { ROLES } from '../src/config/constants.js';
import { hashPassword } from '../src/utils/password.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';

// [major, currentSemester, names]
const cohorts = [
  ['CS', 1, ['Hady Mansour', 'Malak Ezzat', 'Seif Barakat']],
  [
    'CS',
    2,
    ['Nada Fouad', 'Yassin Kamal', 'Habiba Lotfy', 'Omar Galal', 'Lina Shawky', 'Ali Zaki'],
  ],
  ['DMET', 2, ['Reem Hamdy', 'Khaled Nassar', 'Dina Saber', 'Marwan Helmy']],
  ['CS', 4, ['Sara Ragab', 'Hossam Badr', 'Yara Fikry', 'Amr Sobhy']],
  ['CS', 5, ['Nadine Wahba', 'Bassel Hegazy', 'Rawan Atef', 'Fady Naguib']],
];

// Flat list of demo accounts with unique emails and student IDs 66-30001 onwards.
export const demoNormalStudents = cohorts
  .flatMap(([major, currentSemester, names]) =>
    names.map((fullName) => ({ fullName, major, currentSemester })),
  )
  .map((student, i) => ({
    ...student,
    email: `${student.fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`,
    studentId: `66-${30001 + i}`,
  }));

// Creates the User and Student of every demo account that does not exist yet.
export default async function seed() {
  const passwordHash = await hashPassword(env.seedPassword);
  let created = 0;
  for (const account of demoNormalStudents) {
    const user =
      (await User.findOne({ email: account.email })) ??
      (await User.create({
        email: account.email,
        fullName: account.fullName,
        role: ROLES.NORMAL_STUDENT,
        passwordHash,
      }));
    if (user.role !== ROLES.NORMAL_STUDENT || (await Student.exists({ user: user._id }))) continue;
    await Student.create({
      user: user._id,
      studentId: account.studentId,
      major: account.major,
      currentSemester: account.currentSemester,
    });
    created += 1;
  }
  console.log(
    `  ${demoNormalStudents.length} demo normal students ensured (${created} new profiles, password: SEED_PASSWORD)`,
  );
}
