// REQ-118: starting probation counters for the seeded advising students (see seeds/probationStart.js), so the
// Administrator can demonstrate the warning email by recording the standings of the current term on the Terms page.
// Safe to run twice: only a student whose counter was never used is touched (streak 0, no semester counted, no email).
import { ACADEMIC_STANDING, ROLES } from '../src/config/constants.js';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';
import { studentAccounts } from './01-users.seed.js';
import { startingProbationCounter } from './probationStart.js';

// On probation last semester and in good standing now: recording the standings shows the counter going back to 0.
export const PROBATION_LAST_SEMESTER_EMAILS = ['tarek.wael@student.guc.edu.eg'];

// Pure: the counter each seeded advising student starts with, by email.
export function probationStartsByEmail(accounts = studentAccounts) {
  return accounts
    .filter((account) => account.role === ROLES.ADVISING_STUDENT)
    .map((account) => ({
      email: account.email,
      ...startingProbationCounter({
        academicStanding: account.gpa >= 3.7 ? ACADEMIC_STANDING.PROBATION : ACADEMIC_STANDING.GOOD,
        probationLastSemester: PROBATION_LAST_SEMESTER_EMAILS.includes(account.email),
      }),
    }));
}

const NEVER_COUNTED = {
  probationStreak: { $in: [0, null] },
  lastStandingTerm: null,
  probationWarningSentAt: null,
};

export default async function seed() {
  let updated = 0;
  for (const start of probationStartsByEmail()) {
    if (!start.probationStreak) continue;
    const user = await User.findOne({ email: start.email }).select('_id').lean();
    if (!user) continue;
    // The standing stored on the student decides, like the service: a seeded student whose standing changed is skipped.
    const filter = { user: user._id, ...NEVER_COUNTED };
    if (!PROBATION_LAST_SEMESTER_EMAILS.includes(start.email)) filter.academicStanding = ACADEMIC_STANDING.PROBATION;
    const result = await Student.updateOne(filter, { $set: { probationStreak: start.probationStreak } });
    updated += result.modifiedCount;
  }
  console.log(`  ${updated} probation counters set`);
}
