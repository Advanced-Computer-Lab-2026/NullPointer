import Offering from '../models/Offering.js';
import Term from '../models/Term.js';
import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';

// Creates an offering and all embedded slots in one write, with no initial student assignments.
export async function createOffering(offeringData) {
  const term = await Term.findById(offeringData.term);
  if (!term) throw ApiError.notFound('Academic term not found');

  const course = await Course.findById(offeringData.course);
  if (!course) throw ApiError.notFound('Catalogue course not found');
  // Initialize assignments on the server even when the service is called outside an HTTP route.
  const slots = offeringData.slots.map((slot) => ({
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity: slot.maxCapacity,
    assignedCount: 0,
  }));

  return Offering.create({
    course: course._id,
    term: term._id,
    instructors: offeringData.instructors,
    eligibleGroups: offeringData.eligibleGroups,
    isPublished: offeringData.isPublished,
    slots,
  });
}

// Lists all publication states in a selected term, retaining populated details and slot virtuals.
export async function listOfferings({ term: termId, page, limit }) {
  const termExists = await Term.exists({ _id: termId });
  if (!termExists) throw ApiError.notFound('Academic term not found');

  const filter = { term: termId };
  const [offerings, total] = await Promise.all([
    Offering.find(filter)
      .populate('course')
      .populate('term')
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Offering.countDocuments(filter),
  ]);

  return { offerings, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}

// Loads a selected offering's full persisted metadata and slots with calculated remaining capacity.
export async function getOffering(offeringId) {
  const offering = await Offering.findById(offeringId).populate('course').populate('term');
  if (!offering) throw ApiError.notFound('Course offering not found');
  return offering;
}

// Returns only a published offering in the selected term for future scheduling services.
// #TODO scheduling owners: call this immediately before scheduling; enforce atomicity with the
// eventual schedule mutation if concurrent publication changes are introduced.
export async function getPublishedOfferingForTerm(offeringId, termId) {
  const offering = await Offering.findOne({ _id: offeringId, term: termId });
  if (!offering) throw ApiError.notFound('Course offering not found in the selected term');
  if (!offering.isPublished) {
    throw ApiError.forbidden('A course must have a published offering in the selected term');
  }
  return offering;
}




// REQ-026: deletes an offering with all its slots, unless students are assigned.
export async function deleteOffering(offeringId) {
  const offering = await Offering.findById(offeringId);
  if (!offering) throw ApiError.notFound('Course offering not found');

  if (offering.slots.some((slot) => slot.assignedCount > 0)) {
    throw ApiError.conflict(
      'This offering has assigned students. Move or remove them before deleting it',
    );
  }

  // The filter repeats the "no assigned students" rule, so a student assigned meanwhile still blocks the delete.
  const { deletedCount } = await Offering.deleteOne({
    _id: offering._id,
    'slots.assignedCount': { $not: { $gt: 0 } },
  });
  if (deletedCount === 0) {
    throw ApiError.conflict('Students were assigned to this offering meanwhile. Reload and try again');
  }
  return { offeringId: offering._id };
}

// REQ-026: deletes one slot of an offering, unless students are assigned or it is the offering's
// last slot. Returns the updated offering.
export async function deleteSlot(offeringId, slotId) {
  const offering = await Offering.findById(offeringId);
  if (!offering) throw ApiError.notFound('Course offering not found');
  const slot = offering.slots.id(slotId);
  if (!slot) throw ApiError.notFound('Slot not found in this offering');

  if (slot.assignedCount > 0) {
    throw ApiError.conflict(
      `This slot has ${slot.assignedCount} assigned student(s). Move or remove them before deleting it`,
    );
  }
  if (offering.slots.length === 1) {
    throw ApiError.badRequest('An offering needs at least one slot. Delete the whole offering instead');
  }

  // Removes the slot only if it still has no students and is still not the last slot.
  const { modifiedCount } = await Offering.updateOne(
    {
      _id: offering._id,
      slots: { $elemMatch: { _id: slot._id, assignedCount: 0 } },
      'slots.1': { $exists: true },
    },
    { $pull: { slots: { _id: slot._id } } },
  );
  if (modifiedCount === 0) {
    throw ApiError.conflict('This offering changed meanwhile. Reload and try again');
  }
  return getOffering(offering._id);
}

// REQ-027: publishes or unpublishes an offering. Unpublishing is refused while students are assigned,
// because their processed schedules would point at an offering that scheduling can no longer see.
export async function setPublication(offeringId, isPublished) {
  const offering = await Offering.findById(offeringId);
  if (!offering) throw ApiError.notFound('Course offering not found');

  if (!isPublished && offering.slots.some((slot) => slot.assignedCount > 0)) {
    throw ApiError.conflict(
      'Students are scheduled in this offering. Move or remove them before unpublishing it',
    );
  }

  // When unpublishing, the filter repeats the "no assigned students" rule, so a student assigned meanwhile still blocks it.
  const filter = isPublished
    ? { _id: offering._id }
    : { _id: offering._id, 'slots.assignedCount': { $not: { $gt: 0 } } };
  const { matchedCount } = await Offering.updateOne(filter, { $set: { isPublished: isPublished } });
  if (matchedCount === 0) {
    throw ApiError.conflict('Students were assigned to this offering meanwhile. Reload and try again');
  }
  return getOffering(offering._id);
}
