// One-off migration for REQ-076 (docs/schema.md, AdvisingSchedule "Seats"): advising schedules saved before REQ-076
// hold no seat in Offering.slots.assignedCount. This takes one seat for every slot of every such schedule and marks it
// `seatsHeld: true`, so slot-change approval (REQ-048) and every later save give back seats that were really taken.
//
//   node scripts/hold-advising-seats.js           dry run: lists what it would do, changes nothing
//   node scripts/hold-advising-seats.js --apply   takes the seats (one transaction per schedule)
//
// Run it ONCE, on a database whose schedules were all saved by code from before REQ-076 (for example the shared dev
// database before this branch is merged). Do NOT run it on a database where this branch's code already saved drafts
// without the `seatsHeld` flag: those drafts already hold their seats and would be counted twice. Reseed such a
// database instead (npm run seed:eval). A slot that has no seat left is reported and its schedule is left unchanged:
// move that student to another slot in the editor, which then takes the seats itself.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import { ApiError } from '../src/utils/ApiError.js';
import { runInTransaction } from '../src/utils/transaction.js';
import { applySeatChanges, seatChanges } from '../src/services/advisingSeats.js';

const apply = process.argv.includes('--apply');
if (env.nodeEnv === 'production' && apply) {
  console.error('Refusing to change a production database from a script. Ask the team first.');
  process.exit(1);
}

await connectDB();
console.log(`${apply ? 'Applying to' : 'Dry run on'} database "${mongoose.connection.name}"`);

const schedules = await AdvisingSchedule.find({ seatsHeld: { $ne: true } })
  .select('student term status entries')
  .lean();
let done = 0;
let seats = 0;
const failed = [];
for (const schedule of schedules) {
  const { added } = seatChanges([], schedule.entries ?? []);
  const label = `schedule ${schedule._id} (${schedule.status}, ${added.length} slots)`;
  if (!apply) {
    console.log(`  would take ${added.length} seats for ${label}`);
    continue;
  }
  try {
    await runInTransaction(async (session) => {
      await applySeatChanges(
        { added, removed: [] },
        (entry) => `${entry.courseCode} ${entry.slotType}`,
        session,
      );
      const result = await AdvisingSchedule.updateOne(
        { _id: schedule._id, seatsHeld: { $ne: true } },
        { $set: { seatsHeld: true } },
        { session, timestamps: false }, // the editor's version (updatedAt) stays as it is
      );
      if (result.modifiedCount !== 1) throw ApiError.conflict('changed while migrating; run again');
    });
    done += 1;
    seats += added.length;
  } catch (err) {
    failed.push(`${label}: ${err.message}`);
  }
}

if (apply) {
  console.log(`Took ${seats} seats for ${done} of ${schedules.length} schedules.`);
  if (failed.length) console.log(`Not changed:\n  ${failed.join('\n  ')}`);
} else {
  console.log(`${schedules.length} schedules hold no seats yet. Run again with --apply to take them.`);
}
await disconnectDB();
