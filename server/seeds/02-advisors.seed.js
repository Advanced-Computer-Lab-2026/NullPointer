// Advisor system membership and assignment history for the seeded advising cohort.
// Safe to run repeatedly: advisor records are upserted and open assignments are not duplicated.
import { ROLES } from '../src/config/constants.js';
import Advisor from '../src/models/Advisor.js';
import AdvisorAssignment from '../src/models/AdvisorAssignment.js';
import Student from '../src/models/Student.js';
import User from '../src/models/User.js';
import { staffAccounts, studentAccounts } from './01-users.seed.js';

export default async function seed() {
  const coordinator = await User.findOne({ role: ROLES.COORDINATOR });
  if (!coordinator) throw new Error('Coordinator account is required before advisor seeding');

  const advisorUsers = [];
  for (const account of staffAccounts.filter(({ role }) => role === ROLES.ADVISOR)) {
    const user = await User.findOne({ email: account.email });
    if (!user)
      throw new Error(`Advisor account is required before advisor seeding: ${account.email}`);

    const advisor = await Advisor.findOneAndUpdate(
      { user: user._id },
      {
        $set: { status: 'active', addedBy: coordinator._id, removedAt: null },
        $setOnInsert: { addedAt: new Date() },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    advisorUsers.push({ user, advisor });
  }

  let assigned = 0;
  for (const account of studentAccounts.filter(({ role }) => role === ROLES.ADVISING_STUDENT)) {
    const studentUser = await User.findOne({ email: account.email });
    const student = studentUser ? await Student.findOne({ user: studentUser._id }) : null;
    if (!student) continue;

    let advisorUserId = student.advisor;
    if (!advisorUserId) {
      advisorUserId = advisorUsers[assigned % advisorUsers.length].user._id;
      student.advisor = advisorUserId;
      await student.save();
    }

    const advisor = advisorUsers.find(({ user }) => String(user._id) === String(advisorUserId));
    if (!advisor) continue;

    const currentAssignment = await AdvisorAssignment.exists({
      student: student._id,
      unassignedAt: null,
    });
    if (!currentAssignment) {
      await AdvisorAssignment.create({
        student: student._id,
        advisor: advisor.advisor._id,
        assignedBy: coordinator._id,
      });
      assigned += 1;
    }
  }

  console.log(`  ${advisorUsers.length} advisors ensured and ${assigned} open assignments created`);
}
