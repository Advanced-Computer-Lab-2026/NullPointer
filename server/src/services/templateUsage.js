import mongoose from 'mongoose';

// Which schedule templates are already assigned to students (REQ-029 locks those against edits).
// A student's schedule records its template in `Schedule.template` (docs/schema.md, REQ-030).
// REQ-030 has not created the Schedule model yet, so this reads the raw `schedules` collection:
// it needs no model, returns nothing today and keeps working once REQ-030 stores schedules.
// REQ-030 developer: once models/Schedule.js exists, this can become
// `Schedule.distinct('template', { template: { $in: ids } })` with no change for callers.
// Kept in its own module so tests can mock it.

// Returns the subset of the given template ids (as strings) referenced by at least one schedule.
export async function findTemplatesInUse(templateIds) {
  if (templateIds.length === 0) return [];
  // The raw driver does not cast, so the ids are converted to ObjectIds here.
  const ids = templateIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const usedIds = await mongoose.connection
    .collection('schedules')
    .distinct('template', { template: { $in: ids } });
  return usedIds.map(String);
}
