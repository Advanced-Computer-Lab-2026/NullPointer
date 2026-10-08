// Accounts for every role, so anyone can log in and test. Matches the workbook's evaluation DB minimum:
// 1 administrator, 1 coordinator, 5 advisors, 10 advising students (plus 3 normal students).
// Every account gets the password in SEED_PASSWORD. Safe to run twice: only missing accounts are created.
import { env } from '../src/config/env.js';
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';

export const staffAccounts = [
  { email: 'admin@guc.edu.eg', fullName: 'Amira Administrator', role: ROLES.ADMINISTRATOR },
  { email: 'coordinator@guc.edu.eg', fullName: 'Karim Coordinator', role: ROLES.COORDINATOR },
  ...['Hana Adel', 'Omar Fathy', 'Salma Nabil', 'Youssef Ramy', 'Mona Sherif'].map((fullName, i) => ({
    email: `advisor${i + 1}@guc.edu.eg`,
    fullName,
    role: ROLES.ADVISOR,
  })),
];

const advising = [
  ['Ahmed Hassan', 'CS', 3, 2.1], ['Nour Ibrahim', 'DMET', 4, 3.8], ['Mariam Khaled', 'CS', 5, 1.9],
  ['Mostafa Adel', 'DMET', 3, 2.7], ['Farida Samir', 'CS', 6, 3.9], ['Tarek Wael', 'DMET', 5, 2.4],
  ['Layla Magdy', 'CS', 4, 2.2], ['Kareem Tamer', 'DMET', 7, 2.9], ['Jana Osama', 'CS', 8, 3.75],
  ['Ziad Emad', 'DMET', 6, 2.5],
];
const normal = [
  ['Rana Yasser', 'CS', 1, 1.8],
  ['Adam Sameh', 'DMET', 2, 2.0],
  ['Khalid Khedr', 'CS', 1, 2.0],
];

const toStudent = (role, idPrefix) => ([fullName, major, currentSemester, gpa], i) => ({
  email: `${fullName.toLowerCase().replace(/\s+/g, '.')}@student.guc.edu.eg`,
  fullName,
  role,
  studentId: `${idPrefix}-${idPrefix === '64' ? 10001 + i : 20001 + i}`,
  major,
  currentSemester,
  gpa,
});

export const studentAccounts = [
  ...advising.map(toStudent(ROLES.ADVISING_STUDENT, '64')),
  ...normal.map(toStudent(ROLES.NORMAL_STUDENT, '65')),
];

async function createUserIfMissing(account, seedPassword) {
  const existing = await User.findOne({ email: account.email });
  if (existing) {
    existing.password = seedPassword;
    await existing.save();
    return existing;
  }
  return User.create({ email: account.email, fullName: account.fullName, role: account.role, password: seedPassword });
}

export default async function seed() {
  const advisors = [];
  for (const account of staffAccounts) {
    const user = await createUserIfMissing(account, env.seedPassword);
    if (account.role === ROLES.ADVISOR) advisors.push(user);
  }

  let nextAdvisor = 0;
  for (const account of studentAccounts) {
    const user = await createUserIfMissing(account, env.seedPassword);
    if (await Student.exists({ user: user._id })) continue;
    const isAdvising = account.role === ROLES.ADVISING_STUDENT;
    await Student.create({
      user: user._id,
      studentId: account.studentId,
      major: account.major,
      currentSemester: account.currentSemester,
      gpa: account.gpa,
      // Seed rule taken from the workbook: GPA 3.7 or higher counts as probation. Adjust if needed.
      academicStanding: account.gpa >= 3.7 ? 'Probation' : 'Good Academic Standing',
      advisor: isAdvising ? advisors[nextAdvisor++ % advisors.length]._id : undefined,
    });
  }
  console.log(`  ${staffAccounts.length} staff and ${studentAccounts.length} students ensured (password: SEED_PASSWORD)`);
}
