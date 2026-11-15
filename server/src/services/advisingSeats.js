import Offering from '../models/Offering.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-076/077/078: seats of an advising schedule. A saved draft holds one seat in every slot it lists.
// Saving compares the saved slots with the new ones: a slot that is no longer listed gives its seat back,
// a new slot takes one. The caller runs this inside runInTransaction() together with the schedule update,
// so either every seat change and the new entries are saved, or nothing is (schema.md decisions 2 and 14).

// A seat is one slot of one offering; an entry picked for week A or B still holds a single seat.
const seatKey = (entry) => `${entry.offering}:${entry.slotId}`;

/**
 * The seats to take and to give back when the saved entries `before` are replaced by `after`.
 * `held` = whether `before` hold their seats (AdvisingSchedule.seatsHeld). A schedule saved before REQ-076 holds none:
 * then every slot of `after` takes a seat and nothing is given back.
 */
export function seatChanges(before = [], after = [], held = true) {
  if (!held) return seatChanges([], after);
  const unique = (entries) => new Map(entries.map((e) => [seatKey(e), e]));
  const old = unique(before);
  const next = unique(after);
  return {
    added: [...next].filter(([key]) => !old.has(key)).map(([, e]) => e),
    removed: [...old].filter(([key]) => !next.has(key)).map(([, e]) => e),
  };
}

// Takes one seat atomically: the filter checks that the offering is published and that
// assignedCount < maxCapacity on that slot, in the same single-document update. False = no seat left.
async function takeSeat({ offering, slotId }, session) {
  const result = await Offering.updateOne(
    {
      _id: offering,
      isPublished: true,
      $expr: {
        $anyElementTrue: [
          {
            $map: {
              input: '$slots',
              as: 'slot',
              in: {
                $and: [
                  { $eq: ['$$slot._id', slotId] },
                  { $lt: ['$$slot.assignedCount', '$$slot.maxCapacity'] },
                ],
              },
            },
          },
        ],
      },
    },
    { $inc: { 'slots.$[seat].assignedCount': 1 } },
    { arrayFilters: [{ 'seat._id': slotId }], session },
  );
  return result.modifiedCount === 1;
}

// Gives one seat back, never going below 0.
function releaseSeat({ offering, slotId }, session) {
  return Offering.updateOne(
    { _id: offering, slots: { $elemMatch: { _id: slotId, assignedCount: { $gt: 0 } } } },
    { $inc: { 'slots.$.assignedCount': -1 } },
    { session },
  );
}

/** The entries whose seats can be given back: none when the schedule never took them (saved before REQ-076). */
export const heldEntries = (schedule, entries = schedule?.entries ?? []) =>
  schedule?.seatsHeld ? entries : [];

/**
 * Gives back the removed seats, then takes the added ones. The first seat that cannot be taken
 * throws a 409 naming the slot (`describe(entry)`), which rolls the whole transaction back.
 */
export async function applySeatChanges({ added, removed }, describe, session) {
  for (const entry of removed) await releaseSeat(entry, session);
  for (const entry of added) {
    if (!(await takeSeat(entry, session))) {
      throw ApiError.conflict(
        `${describe(entry)} has no seats left. Pick another slot and save again`,
      );
    }
  }
}
