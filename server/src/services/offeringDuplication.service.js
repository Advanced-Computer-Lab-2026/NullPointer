import Offering from '../models/Offering.js';
import Term from '../models/Term.js';
import { ApiError } from '../utils/ApiError.js';
import { runInTransaction } from '../utils/transaction.js';

const overlaps = (first, second) =>
  first.day === second.day && first.startTime < second.endTime && second.startTime < first.endTime;

const sameRoom = (first, second) =>
  first.room.trim().toLowerCase() === second.room.trim().toLowerCase();

const courseId = (course) => course?._id ?? course;
const courseSummary = (course) => ({ id: String(courseId(course)), code: course.code, name: course.name });

function sharedInstructors(first, second) {
  const secondNames = new Set(second.instructors.map((name) => name.trim().toLowerCase()));
  return first.instructors.filter((name) => secondNames.has(name.trim().toLowerCase()));
}

function copySlot(slot) {
  return {
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity: slot.maxCapacity,
    assignedCount: 0,
  };
}

// Flags are response-only. The copies are normal unpublished drafts that an administrator can edit.
function findConflicts(source, targetOfferings) {
  const conflicts = [];
  // Two slots of one offering can overlap the same slot of another, so repeats are dropped.
  const seen = new Set();
  const add = (conflict) => {
    const key = JSON.stringify(conflict);
    if (seen.has(key)) return;
    seen.add(key);
    conflicts.push(conflict);
  };
  for (const target of targetOfferings) {
    const instructors = sharedInstructors(source, target);
    for (const sourceSlot of source.slots) {
      for (const targetSlot of target.slots) {
        if (!overlaps(sourceSlot, targetSlot)) continue;
        const timing = { day: sourceSlot.day, startTime: sourceSlot.startTime, endTime: sourceSlot.endTime };
        if (sameRoom(sourceSlot, targetSlot)) {
          add({
            type: 'room',
            againstCourse: courseSummary(target.course),
            room: sourceSlot.room,
            ...timing,
          });
        }
        if (instructors.length > 0) {
          add({
            type: 'instructor',
            againstCourse: courseSummary(target.course),
            instructors,
            ...timing,
          });
        }
      }
    }
  }
  return conflicts;
}

// REQ-024: skip target duplicates, preserve course/group/slot structure, and reset student counts.
export async function duplicateOfferings({ sourceTermId, targetTermId }) {
  return runInTransaction(async (session) => {
    // MongoDB permits only one in-flight operation per transaction session. Do not
    // run these reads in Promise.all: concurrent session commands cause error 117.
    const sourceTerm = await Term.findById(sourceTermId).session(session).lean();
    const targetTerm = await Term.findById(targetTermId).session(session).lean();
    if (!sourceTerm) throw ApiError.notFound('Source academic term not found');
    if (!targetTerm) throw ApiError.notFound('Target academic term not found');
    if (sourceTerm.termStart >= targetTerm.termStart) {
      throw ApiError.badRequest('Source academic term must be earlier than the target term');
    }
    const sourceOfferings = await Offering.find({ term: sourceTerm._id })
      .populate('course', 'code name')
      .session(session)
      .lean();
    const targetOfferings = await Offering.find({ term: targetTerm._id })
      .populate('course', 'code name')
      .session(session)
      .lean();
    const targetCourseIds = new Set(targetOfferings.map((offering) => String(courseId(offering.course))));
    const skipped = sourceOfferings
      .filter((offering) => targetCourseIds.has(String(courseId(offering.course))))
      .map((offering) => ({ course: courseSummary(offering.course), reason: 'already_exists_in_target' }));
    const copying = sourceOfferings.filter((offering) => !targetCourseIds.has(String(courseId(offering.course))));
    const drafts = copying.map((offering) => ({
      course: courseId(offering.course),
      term: targetTerm._id,
      instructors: [...offering.instructors],
      eligibleGroups: offering.eligibleGroups.map(({ major, semester }) => ({ major, semester })),
      isPublished: false,
      slots: offering.slots.map(copySlot),
    }));
    let inserted = [];
    try {
      if (drafts.length) inserted = await Offering.insertMany(drafts, { session });
    } catch (error) {
      // The unique course + term index caught an offering created after the reads above.
      if (error?.code === 11000) {
        throw ApiError.conflict('The target term changed while copying. Nothing was copied; try again.');
      }
      throw error;
    }
    // Each copied pair is considered once (the later draft is a comparison target), so the
    // response flags collisions introduced by this batch as well as ones already in the term.
    const conflicts = copying.flatMap((offering, index) =>
      findConflicts(offering, [...targetOfferings, ...copying.slice(index + 1)]).map((conflict) => ({
        course: courseSummary(offering.course),
        offeringId: inserted[index]._id,
        ...conflict,
      })),
    );
    return {
      created: inserted.map((offering, index) => ({
        ...(offering.toObject ? offering.toObject() : offering),
        course: courseSummary(copying[index].course),
      })),
      skipped,
      conflicts,
      summary: { copied: inserted.length, skipped: skipped.length, conflicts: conflicts.length },
    };
  });
}
