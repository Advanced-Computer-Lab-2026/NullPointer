import Offering from '../models/Offering.js';
import Term from '../models/Term.js';
import { resolveCatalogueCourseStub } from './course-catalogue.stub.js';
import { ApiError } from '../utils/ApiError.js';

// Creates an offering and all embedded slots in one write, with no initial student assignments.
export async function createOffering(offeringData) {
  const term = await Term.findById(offeringData.term);
  if (!term) throw ApiError.notFound('Academic term not found');

  // #TODO REQ-018: switch this adapter/input to the complete catalogue's existing-course lookup.
  const course = await resolveCatalogueCourseStub(offeringData.course);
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
