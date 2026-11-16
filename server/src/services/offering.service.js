import Offering from '../models/Offering.js';
import Term from '../models/Term.js';
import Course from '../models/Course.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';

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
export async function listOfferings({ term: termId, page, limit, search }) {
  const termExists = await Term.exists({ _id: termId });
  if (!termExists) throw ApiError.notFound('Academic term not found');

  const filter = { term: termId };
  // Search runs over the whole term (not just one page) by matching the course code or name.
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    const courseIds = await Course.find({ $or: [{ code: pattern }, { name: pattern }] }).distinct('_id');
    filter.course = { $in: courseIds };
  }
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

// ---- REQ-026 helpers used by deleteOffering and deleteSlot ----

// The schedule templates (draft or published) that picked this offering, or, when a slotId is
// given, that picked this one slot. Old templates with only slotIds[] are matched too.
async function templatesUsing(offeringId, slotId) {
  const filter = slotId
    ? { $or: [{ 'courses.slots.slotId': slotId }, { 'courses.slotIds': slotId }] }
    : { 'courses.offering': offeringId };
  return ScheduleTemplate.find(filter).select('major semester groupNumber status').lean();
}

// Refuses the delete (409) and names the templates, so the coordinator knows what to fix first.
function refuseIfPicked(templates, what) {
  if (templates.length === 0) return;
  const names = templates
    .map((t) => `${t.major} semester ${t.semester} group ${t.groupNumber} (${t.status})`)
    .join(', ');
  throw ApiError.conflict(
    `${what} is used by schedule template ${names}. Remove it from the template first`,
  );
}

// REQ-026: deletes an offering with all its slots, unless students are assigned or a schedule
// template picked it.
export async function deleteOffering(offeringId) {
  const offering = await Offering.findById(offeringId);
  if (!offering) throw ApiError.notFound('Course offering not found');

  if (offering.slots.some((slot) => slot.assignedCount > 0)) {
    throw ApiError.conflict(
      'This offering has assigned students. Move or remove them before deleting it',
    );
  }

  // A template that picked any slot of this offering would point at slots that no longer exist.
  refuseIfPicked(await templatesUsing(offering._id), 'This offering');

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

// REQ-026: deletes one slot of an offering, unless students are assigned, it is the offering's
// last slot, or a schedule template picked it. Returns the updated offering.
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

  // A template that picked this slot would point at a slot that no longer exists.
  refuseIfPicked(await templatesUsing(offering._id, slot._id), 'This slot');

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
// because their processed schedules would point at an offering that scheduling can no longer see, and
// while a schedule template (draft or published) picked it, because that template could then no longer
// be published or have students assigned.
export async function setPublication(offeringId, isPublished) {
  const offering = await Offering.findById(offeringId);
  if (!offering) throw ApiError.notFound('Course offering not found');

  if (!isPublished && offering.slots.some((slot) => slot.assignedCount > 0)) {
    throw ApiError.conflict(
      'Students are scheduled in this offering. Move or remove them before unpublishing it',
    );
  }

  // A draft or published template that picked this offering would lose it from scheduling.
  if (!isPublished) refuseIfPicked(await templatesUsing(offering._id), 'This offering');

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

// REQ-025: updates an offering's instructors and/or eligible groups. Course and term never change,
// publication is REQ-027's endpoint and slots are changed one at a time by updateSlot.
export async function updateOffering(offeringId, changes) {
  const offering = await Offering.findById(offeringId);
  if (!offering) throw ApiError.notFound('Course offering not found');

  if (changes.instructors !== undefined) offering.instructors = changes.instructors;
  if (changes.eligibleGroups !== undefined) offering.eligibleGroups = changes.eligibleGroups;
  await offering.save();
  return getOffering(offering._id);
}

// REQ-025: adds one lecture, tutorial or lab slot to an existing offering and returns the updated offering.
// A new slot has no students and no template has picked it, so the capacity and clash rules don't apply
// (like creation). A copy of an existing slot (same type, group, day, times and room) is refused, like
// creation and updateSlot refuse it.
export async function addSlot(offeringId, slotData) {
  const offering = await Offering.findById(offeringId).lean();
  if (!offering) throw ApiError.notFound('Course offering not found');

  const slot = {
    type: slotData.type,
    groupNumber: slotData.groupNumber,
    day: slotData.day,
    startTime: slotData.startTime,
    endTime: slotData.endTime,
    room: slotData.room,
    maxCapacity: slotData.maxCapacity,
    assignedCount: 0,
  };
  if (offering.slots.some((other) => slotStructureKey(other) === slotStructureKey(slot))) {
    throw ApiError.badRequest('Slots must be distinct');
  }

  // The filter repeats the duplicate rule, so the same slot added twice at once is still saved only once.
  const { type, groupNumber, day, startTime, endTime, room } = slot;
  const { matchedCount } = await Offering.updateOne(
    {
      _id: offering._id,
      slots: { $not: { $elemMatch: { type, groupNumber, day, startTime, endTime, room } } },
    },
    { $push: { slots: slot } },
  );
  if (matchedCount === 0) {
    // Either the offering was deleted meanwhile, or the same slot was just added by someone else.
    if (!(await Offering.exists({ _id: offering._id }))) {
      throw ApiError.notFound('Course offering not found');
    }
    throw ApiError.badRequest('Slots must be distinct');
  }
  return getOffering(offering._id);
}

// ---- REQ-025 helpers used by updateSlot and addSlot ----

// Two sessions overlap when they are on the same day and each starts before the other ends.
// HH:mm strings compare correctly as text, and touching times (one ends 10:00, the other starts 10:00) do not overlap.
function timesOverlap(a, b) {
  return a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
}

// Identifies a slot by the fields that define its distinct timetable group.
function slotStructureKey({ type, groupNumber, day, startTime, endTime, room }) {
  return [type, groupNumber, day, startTime, endTime, room].join('\u0000');
}

// "C3.22", "c3.22" and "C3. 22" are the same room.
function normalizeRoom(room) {
  return room.toLowerCase().replace(/\s+/g, '');
}

// The picks of one course inside a template. Older data may only have slotIds; those count as weekly.
function picksOf(templateCourse) {
  if (templateCourse.slots?.length > 0) return templateCourse.slots;
  return (templateCourse.slotIds ?? []).map((slotId) => ({ slotId, week: null }));
}

// Two picks never meet when both are every-other-week and in different weeks (A and B).
// null means weekly, which meets every week.
function differentWeeks(weekA, weekB) {
  return Boolean(weekA && weekB && weekA !== weekB);
}

// Two slots can share a room only if every week one is used in differs from every week the other is used in.
// Example: [A] and [B] never meet; [A] and [B, null] do meet (null = weekly).
function neverMeet(weeksA, weeksB) {
  return weeksA.every((weekA) => weeksB.every((weekB) => differentWeeks(weekA, weekB)));
}

// REQ-025: updates one lecture, tutorial or lab slot of an offering. Only the fields sent change.
// A slot picked by a schedule template keeps its type and group number, and may only move
// if it clashes with nothing in its templates (C) and with no other picked slot's room (A).
export async function updateSlot(offeringId, slotId, changes) {
  // 1. The offering and the slot must exist.
  const offering = await Offering.findById(offeringId).lean();
  if (!offering) throw ApiError.notFound('Course offering not found');
  const slot = offering.slots.find((s) => String(s._id) === String(slotId));
  if (!slot) throw ApiError.notFound('Slot not found');

  // 2. The slot as it will look after the save: old values, replaced by the ones sent.
  const updated = { ...slot, ...changes };
  if (updated.startTime >= updated.endTime) {
    throw ApiError.badRequest('endTime must be after startTime');
  }

  // 3. Capacity can't go below the students already assigned.
  if (updated.maxCapacity < slot.assignedCount) {
    throw ApiError.conflict(
      `${slot.assignedCount} students are assigned to this slot, so its capacity can't be lower than that`,
    );
  }

  if (
    offering.slots.some(
      (other) =>
        String(other._id) !== String(slotId) && slotStructureKey(other) === slotStructureKey(updated),
    )
  ) {
    throw ApiError.badRequest('Slots must be distinct');
  }

  // 4. Templates of this term (draft and published) that picked this slot.
  const templates = await ScheduleTemplate.find({ term: offering.term }).lean();
  const isThisSlot = (pick) => String(pick.slotId) === String(slotId);
  const usingTemplates = templates.filter((template) =>
    template.courses.some((course) => picksOf(course).some(isThisSlot)),
  );

  if (usingTemplates.length > 0) {
    // 5. Templates picked it as this type and group, so those can't change.
    if (updated.type !== slot.type || updated.groupNumber !== slot.groupNumber) {
      throw ApiError.conflict(
        "This slot is used by a schedule template, so its type and group number can't change",
      );
    }

    // 6. Moving it (day, time or room) must not create a clash. Written in part 3.
    const moved = ['day', 'startTime', 'endTime', 'room'].some((field) => updated[field] !== slot[field]);
    if (moved) await checkPickedSlotMove(templates, usingTemplates, slotId, updated);
  }

  // 7. Save only the fields sent, and only if the capacity rule still holds right now.
  const fieldsToSet = {};
  for (const [field, value] of Object.entries(changes)) fieldsToSet[`slots.$.${field}`] = value;

  const result = await Offering.updateOne(
    {
      _id: offeringId,
      slots: { $elemMatch: { _id: slotId, assignedCount: { $lte: updated.maxCapacity } } },
    },
    { $set: fieldsToSet },
  );
  if (result.matchedCount === 0) {
    throw ApiError.conflict('The slot changed meanwhile. Reload and try again');
  }
  return getOffering(offeringId);
}

// REQ-025 step 6: a slot picked by templates is moving to `moved` (its new day, time and room).
// C: in every template that picked it, it must not overlap another session of that template,
//    except two every-other-week sessions of the same type in different weeks (schema.md decision 11).
// A: it must not use the same room at the same time as another slot picked by any template of the term,
//    unless the two are only used in opposite weeks. Slots no template uses are not checked (like create).
async function checkPickedSlotMove(templates, usingTemplates, slotId, moved) {
  const isThisSlot = (id) => String(id) === String(slotId);

  // Every slot picked by a template of the term, with the weeks it is picked in, and the offerings to load.
  const offeringIds = new Set();
  const weeksBySlot = new Map();
  for (const template of templates) {
    for (const course of template.courses) {
      offeringIds.add(String(course.offering));
      for (const pick of picksOf(course)) {
        const id = String(pick.slotId);
        if (!weeksBySlot.has(id)) weeksBySlot.set(id, []);
        weeksBySlot.get(id).push(pick.week ?? null);
      }
    }
  }

  // Templates store only ids, so day, time, room and course code are read from the offerings.
  const offerings = await Offering.find({ _id: { $in: [...offeringIds] } })
    .populate('course', 'code')
    .lean();
  const slotsById = new Map();
  for (const offering of offerings) {
    for (const slot of offering.slots) {
      slotsById.set(String(slot._id), { ...slot, courseCode: offering.course?.code });
    }
  }
  const describe = (s) =>
    `${s.courseCode} ${s.type} group ${s.groupNumber} (${s.day} ${s.startTime}-${s.endTime})`;

  // C: the other sessions of each template that picked this slot.
  for (const template of usingTemplates) {
    const picks = template.courses.flatMap(picksOf);
    const ownWeek = picks.find((pick) => isThisSlot(pick.slotId)).week ?? null;
    for (const pick of picks) {
      if (isThisSlot(pick.slotId)) continue;
      const other = slotsById.get(String(pick.slotId));
      if (!other || !timesOverlap(moved, other)) continue;
      const allowed = other.type === moved.type && differentWeeks(ownWeek, pick.week ?? null);
      if (!allowed) {
        throw ApiError.conflict(
          `This time clashes with ${describe(other)} in the schedule template of ` +
            `${template.major} semester ${template.semester} group ${template.groupNumber}`,
        );
      }
    }
  }

  // A: every other picked slot in the same room at an overlapping time.
  const ownWeeks = weeksBySlot.get(String(slotId));
  for (const [otherId, otherWeeks] of weeksBySlot) {
    if (isThisSlot(otherId)) continue;
    const other = slotsById.get(otherId);
    if (!other || normalizeRoom(other.room) !== normalizeRoom(moved.room)) continue;
    if (!timesOverlap(moved, other)) continue;
    if (!neverMeet(ownWeeks, otherWeeks)) {
      throw ApiError.conflict(`Room ${moved.room} is already used by ${describe(other)}`);
    }
  }
}
