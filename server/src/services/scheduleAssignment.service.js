import mongoose from 'mongoose';
import Offering from '../models/Offering.js';
import Schedule from '../models/Schedule.js';
import ScheduleTemplate from '../models/ScheduleTemplate.js';
import Student from '../models/Student.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import {
  NORMAL_WORKFLOW_STATUSES,
  ROLES,
  SCHEDULE_STATUSES,
  TEMPLATE_STATUSES,
} from '../config/constants.js';
import { findSlot, loadOfferings, templatePicks } from './scheduleSessions.service.js';

// REQ-030: assign or reassign normal students to a standard schedule group.
// A student's processed schedule is created from the assigned group's published template.
// A standard schedule stores only the template reference; its sessions and its seats always come
// from the template's picks (see scheduleSessions.service.js).

const CONCURRENT_ASSIGNMENT_MESSAGE =
  'This student was assigned by someone else meanwhile. Reload and try again';

// Terms for the Coordinator's term picker, newest first.
export const listTerms = async () => {
  const terms = await Term.find({}, 'academicYear season').sort({ termStart: -1 }).lean();
  return terms.map(({ _id, academicYear, season }) => ({ _id, academicYear, season }));
};

// Fails with 404 when the term does not exist.
async function ensureTermExists(termId) {
  if (!(await Term.exists({ _id: termId }))) throw ApiError.notFound('Term not found');
}

// Published templates (the assignable groups) of one cohort in a term, by group number.
function findPublishedTemplates(term, major, semester) {
  return ScheduleTemplate.find({ term, major, semester, status: TEMPLATE_STATUSES.PUBLISHED })
    .sort({ groupNumber: 1 })
    .lean();
}

// Active normal students of a major and semester, with their name and email, by student ID.
async function findEligibleStudents(major, semester) {
  const students = await Student.find({ major, currentSemester: semester })
    .populate({
      path: 'user',
      model: User,
      select: 'fullName email',
      match: { role: ROLES.NORMAL_STUDENT, isActive: true },
    })
    .sort({ studentId: 1 })
    .lean();
  // populate() leaves user null when the account does not match (other role or inactive).
  return students.filter((student) => student.user);
}

// The short student shape used in every response.
function studentSummary(student) {
  return { _id: student._id, studentId: student.studentId, fullName: student.user.fullName };
}

// Every offering id referenced by the given templates.
function templateOfferingIds(templates) {
  return templates.flatMap((template) => template.courses.map((course) => course.offering));
}

// The seats a student of this template needs, one per pick. Rejects picks that no longer exist,
// point to an offering of another term, or point to an offering that is not published (REQ-027:
// only published offerings are used in schedule creation). The publication check here only gives an
// early message; takeSeat enforces it atomically.
function seatsForTemplate(template, offeringsById) {
  return templatePicks(template).map((pick) => {
    const offering = offeringsById.get(String(pick.offering));
    const slot = findSlot(offering, pick.slotId);
    if (!slot || !offering.course) {
      throw ApiError.conflict(
        `The template for group ${template.groupNumber} uses a course or slot that no longer exists`,
      );
    }
    if (!offering.term?.equals(template.term)) {
      throw ApiError.conflict(`${offering.course.code} is not offered in this template's term`);
    }
    if (!offering.isPublished) {
      throw ApiError.conflict(`${offering.course.code} is no longer published`);
    }
    return { offering: offering._id, slotId: slot._id };
  });
}

// Readable name of a seat's slot, for the "is full" message.
function describeSlot(seat, offeringsById) {
  const offering = offeringsById.get(String(seat.offering));
  const slot = findSlot(offering, seat.slotId);
  return `${offering.course.code} ${slot.type} (${slot.day} ${slot.startTime}-${slot.endTime})`;
}

// The seats held through the student's current standard schedule: its template's picks. A missing
// template is a 409, so seats are never leaked or released twice on a guess.
async function seatsOfCurrentGroup(existingSchedule) {
  const template = existingSchedule.template
    ? await ScheduleTemplate.findById(existingSchedule.template).lean()
    : null;
  if (!template) {
    throw ApiError.conflict(
      "The template of this student's current group no longer exists, so the student cannot be moved",
    );
  }
  return templatePicks(template).map(({ offering, slotId }) => ({ offering, slotId }));
}

// Takes one seat atomically: the filter checks that the offering is still published and that
// assignedCount < maxCapacity on the stored slot, and the increment happens in the same
// single-document update (schema.md decision 2). False means full or no longer published.
async function takeSeat({ offering, slotId }) {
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
    { arrayFilters: [{ 'seat._id': slotId }] },
  );
  return result.modifiedCount === 1;
}

// Gives one seat back, never going below 0.
function releaseSeat({ offering, slotId }) {
  return Offering.updateOne(
    { _id: offering, slots: { $elemMatch: { _id: slotId, assignedCount: { $gt: 0 } } } },
    { $inc: { 'slots.$.assignedCount': -1 } },
  );
}

// Seats of `seats` whose slot does not appear in `others` (a slot is offering + slotId).
function seatsNotIn(seats, others) {
  // Identifies a seat by its offering and slot.
  const seatKey = (seat) => `${seat.offering}:${seat.slotId}`;
  const otherKeys = new Set(others.map(seatKey));
  return seats.filter((seat) => !otherKeys.has(seatKey(seat)));
}

// Gives back every seat in the list.
async function releaseSeats(seats) {
  await Promise.all(seats.map(releaseSeat));
}

// The 409 for a seat that could not be taken: one fresh read tells a full slot from an offering
// that was unpublished after the offerings were loaded.
async function seatNotTakenError(seat, offeringsById) {
  const fresh = await Offering.findById(seat.offering, 'isPublished').lean();
  if (fresh?.isPublished) return ApiError.conflict(`${describeSlot(seat, offeringsById)} is full`);
  const courseCode = offeringsById.get(String(seat.offering)).course.code;
  return ApiError.conflict(`${courseCode} is no longer published`);
}

// Takes every seat in the list, all or nothing: on the first seat that cannot be taken the seats
// already taken in this attempt are released and a 409 names the full slot or the unpublished course.
async function takeSeats(seats, offeringsById) {
  const taken = [];
  for (const seat of seats) {
    if (!(await takeSeat(seat))) {
      await releaseSeats(taken);
      throw await seatNotTakenError(seat, offeringsById);
    }
    taken.push(seat);
  }
}

// Saves the student's standard schedule for the template: points the existing one at the new
// template (checked to be unchanged since it was read) or creates a new one.
// Returns the saved schedule id.
async function saveSchedule(student, template, existingSchedule) {
  const fields = {
    status: SCHEDULE_STATUSES.PROCESSED,
    groupNumber: template.groupNumber,
    template: template._id,
  };
  if (existingSchedule) {
    const { matchedCount } = await Schedule.updateOne(
      { _id: existingSchedule._id, template: existingSchedule.template },
      { $set: fields },
      { runValidators: true },
    );
    if (matchedCount === 0) throw ApiError.conflict(CONCURRENT_ASSIGNMENT_MESSAGE);
    return existingSchedule._id;
  }
  try {
    const created = await Schedule.create({
      student: student._id,
      term: template.term,
      ...fields,
    });
    return created._id;
  } catch (error) {
    if (error.code === 11000) throw ApiError.conflict(CONCURRENT_ASSIGNMENT_MESSAGE);
    throw error;
  }
}

// Assigns (no existing schedule) or reassigns (existing schedule of this term) one student to a
// template. Used by manual assignment and auto-assign. `student` is a lean Student with user.fullName;
// `offeringsById` must contain the template's offerings.
async function assignOne({ student, template, offeringsById, existingSchedule = null }) {
  const previousGroupNumber = existingSchedule?.groupNumber ?? null;
  // Builds the response for the saved (or unchanged) schedule.
  const result = (scheduleId) => ({
    student: studentSummary(student),
    groupNumber: template.groupNumber,
    previousGroupNumber,
    scheduleId,
  });

  if (existingSchedule?.template?.equals(template._id)) return result(existingSchedule._id);

  const newSeats = seatsForTemplate(template, offeringsById);
  const oldSeats = existingSchedule ? await seatsOfCurrentGroup(existingSchedule) : [];
  // A slot in both the old and the new group keeps the seat the student already holds.
  const seatsToTake = seatsNotIn(newSeats, oldSeats);
  await takeSeats(seatsToTake, offeringsById);

  let scheduleId;
  try {
    scheduleId = await saveSchedule(student, template, existingSchedule);
  } catch (error) {
    await releaseSeats(seatsToTake);
    throw error;
  }
  await releaseSeats(seatsNotIn(oldSeats, newSeats));

  await Student.updateOne(
    { _id: student._id },
    {
      $set: {
        groupNumber: template.groupNumber,
        workflowStatus: NORMAL_WORKFLOW_STATUSES.SCHEDULE_ASSIGNED,
      },
    },
  );
  return result(scheduleId);
}

// Number of schedules in the term per template id.
async function countStudentsPerTemplate(term, templates) {
  const counts = await Schedule.aggregate([
    {
      $match: {
        term: new mongoose.Types.ObjectId(String(term)),
        template: { $in: templates.map((template) => template._id) },
      },
    },
    { $group: { _id: '$template', count: { $sum: 1 } } },
  ]);
  return new Map(counts.map(({ _id, count }) => [String(_id), count]));
}

// Fewest free seats over the template's picked slots, or null when it has no slots.
function seatsLeft(template, offeringsById) {
  const remaining = templatePicks(template)
    .map((pick) => findSlot(offeringsById.get(String(pick.offering)), pick.slotId))
    .filter(Boolean)
    .map((slot) => slot.maxCapacity - slot.assignedCount);
  return remaining.length ? Math.min(...remaining) : null;
}

// Group overview: student count and fewest free seats per template, read fresh from the database.
async function summarizeGroups(term, templates) {
  const [counts, offeringsById] = await Promise.all([
    countStudentsPerTemplate(term, templates),
    loadOfferings(templateOfferingIds(templates)),
  ]);
  return templates.map((template) => ({
    templateId: template._id,
    groupNumber: template.groupNumber,
    studentCount: counts.get(String(template._id)) ?? 0,
    seatsLeft: seatsLeft(template, offeringsById),
  }));
}

// This term's schedules of the given students, keyed by student id.
async function findSchedulesByStudent(term, studentIds) {
  const schedules = await Schedule.find(
    { term, student: { $in: studentIds } },
    'student groupNumber',
  ).lean();
  return new Map(schedules.map((schedule) => [String(schedule.student), schedule]));
}

// The cohort screen: its published groups and its eligible students with their group in this term.
export const getCohort = async ({ term, major, semester }) => {
  await ensureTermExists(term);
  const [templates, students] = await Promise.all([
    findPublishedTemplates(term, major, semester),
    findEligibleStudents(major, semester),
  ]);
  const [groups, schedulesByStudent] = await Promise.all([
    summarizeGroups(term, templates),
    findSchedulesByStudent(
      term,
      students.map((student) => student._id),
    ),
  ]);

  return {
    groups,
    students: students.map((student) => {
      const schedule = schedulesByStudent.get(String(student._id));
      return {
        _id: student._id,
        studentId: student.studentId,
        fullName: student.user.fullName,
        email: student.user.email,
        groupNumber: schedule?.groupNumber ?? null,
        assigned: Boolean(schedule),
      };
    }),
  };
};

// Tries the groups from least to most loaded (ties: lowest group number) until one takes the
// student. Returns the chosen template, or the reason why none could.
async function assignToLeastLoadedGroup(student, templates, loadByTemplate, offeringsById) {
  const byLoad = [...templates].sort(
    (a, b) =>
      loadByTemplate.get(String(a._id)) - loadByTemplate.get(String(b._id)) ||
      a.groupNumber - b.groupNumber,
  );
  const reasons = [];
  for (const template of byLoad) {
    try {
      await assignOne({ student, template, offeringsById });
      return { template };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // Someone else assigned this student meanwhile: trying another group would not help.
      if (error.message === CONCURRENT_ASSIGNMENT_MESSAGE) return { reason: error.message };
      reasons.push(`Group ${template.groupNumber}: ${error.message}`);
    }
  }
  return { reason: reasons.join('; ') };
}

// Auto-assign: spreads the cohort's unassigned eligible students over its published groups so each
// group gets about the same number. Existing assignments are never moved.
export const autoAssign = async ({ term, major, semester }) => {
  await ensureTermExists(term);
  const templates = await findPublishedTemplates(term, major, semester);
  if (templates.length === 0) {
    throw ApiError.badRequest(
      `There are no published templates for ${major} semester ${semester} in this term`,
    );
  }

  const students = await findEligibleStudents(major, semester);
  const [schedulesByStudent, loadByTemplate, offeringsById] = await Promise.all([
    findSchedulesByStudent(
      term,
      students.map((student) => student._id),
    ),
    countStudentsPerTemplate(term, templates),
    loadOfferings(templateOfferingIds(templates)),
  ]);
  for (const template of templates) {
    const id = String(template._id);
    loadByTemplate.set(id, loadByTemplate.get(id) ?? 0);
  }

  const assigned = [];
  const failed = [];
  for (const student of students) {
    if (schedulesByStudent.has(String(student._id))) continue;
    const outcome = await assignToLeastLoadedGroup(
      student,
      templates,
      loadByTemplate,
      offeringsById,
    );
    if (outcome.template) {
      const id = String(outcome.template._id);
      loadByTemplate.set(id, loadByTemplate.get(id) + 1);
      assigned.push({
        student: studentSummary(student),
        groupNumber: outcome.template.groupNumber,
      });
    } else {
      failed.push({ student: studentSummary(student), reason: outcome.reason });
    }
  }

  return { assigned, failed, groups: await summarizeGroups(term, templates) };
};

// Manual assign or reassign of one student (by Student id) to a group of their own major and
// semester in the given term.
export const assignStudent = async (studentId, { term, groupNumber }) => {
  const student = await Student.findById(studentId)
    .populate({ path: 'user', model: User, select: 'fullName role isActive' })
    .lean();
  if (!student) throw ApiError.notFound('Student not found');
  if (student.user?.role !== ROLES.NORMAL_STUDENT || !student.user.isActive) {
    throw ApiError.badRequest('Only active normal students can be assigned to a standard group');
  }
  await ensureTermExists(term);

  const template = await ScheduleTemplate.findOne({
    term,
    major: student.major ?? null,
    semester: student.currentSemester,
    groupNumber,
    status: TEMPLATE_STATUSES.PUBLISHED,
  }).lean();
  if (!template) {
    throw ApiError.notFound(
      `There is no published template for ${student.major} semester ${student.currentSemester} group ${groupNumber} in this term`,
    );
  }

  const existingSchedule = await Schedule.findOne({ student: student._id, term }).lean();
  const offeringsById = await loadOfferings(templateOfferingIds([template]));
  return assignOne({ student, template, offeringsById, existingSchedule });
};
