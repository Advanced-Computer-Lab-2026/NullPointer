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
