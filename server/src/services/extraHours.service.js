import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import AdvisingSchedule from '../models/AdvisingSchedule.js';
import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import Offering from '../models/Offering.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { paginate } from '../utils/pagination.js';
import { runInTransaction } from '../utils/transaction.js';
import {
  ROLES,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_RATES,
  SETTLEMENT_STATUS,
  CREDIT_HOUR_LIMITS,
} from '../config/constants.js';
import { findTermById, findOpenAdvisingTerm } from './termLookup.js';
import { allowedCreditHours, isOnProbation } from './creditRules.service.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { bachelorTermOf } from './bachelorTerm.js';

// Extra-hours requests (REQ-083 to 087, 095, 096, 120). Model and rules: docs/schema.md ("ExtraHoursRequest").

const { PENDING, APPROVED, WITHDRAWN } = EXTRA_HOURS_DECISION;

// REQ-086: filter value for requests whose settlement has not started (not approved yet, or no choice made).
// It is not a stored status, so it is not in SETTLEMENT_STATUS (constants.js belongs to the Scrum Master).
export const SETTLEMENT_NOT_STARTED = 'not_started';

// Requests that still hold their hours: pending, or approved and not cancelled or refunded later.
const ACTIVE = {
  status: { $in: [PENDING, APPROVED] },
  'settlement.status': { $nin: [SETTLEMENT_STATUS.CANCELLED, SETTLEMENT_STATUS.REFUNDED] },
};

const idOf = (value) => String(value?._id ?? value ?? '');
const sum = (list, pick) => list.reduce((total, item) => total + Number(pick(item) || 0), 0);
const rateFor = (isRepeat) =>
  isRepeat ? EXTRA_HOURS_RATES.REPEATED_COURSE_PER_HOUR : EXTRA_HOURS_RATES.NEW_COURSE_PER_HOUR;

// PROVISIONAL (docs/schema.md, "Open questions"): the workbook does not say how "graduating within one year" is
// decided. Until the PO answers, a student in semester 7 or later counts as graduating within one year.
export const isGraduatingWithinYear = (student) => Number(student?.currentSemester ?? 0) >= 7;

// Probation as REQ-059 defines it (GPA), or as the student's stored standing says.
const onProbation = (student) => isOnProbation(student) || student?.academicStanding === 'Probation';

// ---------------------------------------------------------------------------------------------------------------
// The hours rules (REQ-083, checked again on approval in REQ-087)
// ---------------------------------------------------------------------------------------------------------------

// What the student already has in the term: the courses in the advising draft and in their other active requests.
// Each course counts once, so a course that is in the draft and in a request is not counted twice.
export async function hoursPicture(student, term, { excludeRequestId, session } = {}) {
  const schedule = await AdvisingSchedule.findOne(
    { student: student._id, term: term._id },
    '_id entries',
    { session },
  ).lean();

  const offeringIds = [...new Set((schedule?.entries ?? []).map((e) => idOf(e.offering)))];
  const offerings = offeringIds.length
    ? await Offering.find({ _id: { $in: offeringIds } }, 'course', { session }).lean()
    : [];
  const scheduledIds = [...new Set(offerings.map((o) => idOf(o.course)))];
  const scheduledCourses = scheduledIds.length
    ? await Course.find({ _id: { $in: scheduledIds } }, 'creditHours', { session }).lean()
    : [];
  const scheduled = new Set(scheduledIds);

  const others = await ExtraHoursRequest.find(
    {
      student: student._id,
      term: term._id,
      ...ACTIVE,
      ...(excludeRequestId ? { _id: { $ne: excludeRequestId } } : {}),
    },
    'courses',
    { session },
  ).lean();
  const requested = new Map();
  for (const request of others) {
    for (const c of request.courses ?? []) {
      if (!scheduled.has(idOf(c.course))) requested.set(idOf(c.course), Number(c.hours || 0));
    }
  }

  return {
    schedule,
    scheduledCourseIds: scheduled,
    requestedCourseIds: new Set(requested.keys()),
    scheduledHours: sum(scheduledCourses, (c) => c.creditHours),
    otherExtraHours: [...requested.values()].reduce((a, b) => a + b, 0),
  };
}

// Each REQ-083 rule for these courses, and the reasons the request cannot go ahead (empty = it can).
// onRequest: when the request is made, courses that fit within the allowance must go in the draft instead.
export function checkEligibility(
  student,
  picture,
  courseHours,
  { onRequest, bachelorProject = false, projectHours = 0 },
) {
  const allowance = allowedCreditHours(student);
  const graduating = isGraduatingWithinYear(student);
  // The bachelor project is a catalogue course: its hours count towards the 34-hour maximum (REQ-060 only)
  const projectCredit = bachelorProject ? Number(projectHours) || 0 : 0;
  const projectedHours = picture.scheduledHours + picture.otherExtraHours + courseHours + projectCredit;
  // ASSUMPTION (REQ-060, PO not answered yet): all bachelor-project course hours are extra hours (option A), so in
  // bachelor-project mode every course hour is above the allowance, whatever the allowance is.
  const hoursAboveAllowance =
    allowance === null || bachelorProject
      ? picture.otherExtraHours + courseHours
      : Math.max(0, projectedHours - allowance);
  const limit = graduating ? null : CREDIT_HOUR_LIMITS.extraHoursMaxNotGraduatingWithinYear;
  const max = CREDIT_HOUR_LIMITS.maximumHours;

  const problems = [];
  if (onProbation(student)) problems.push('The student is on academic probation, so they cannot receive extra hours.');
  if (projectedHours > max) {
    problems.push(`The student would have ${projectedHours} credit hours this term; the absolute maximum is ${max}.`);
  }
  // Not in bachelor-project mode: there the courses are extra hours even when they fit (option A above)
  if (onRequest && !bachelorProject && allowance !== null && projectedHours <= allowance) {
    problems.push(
      `These courses fit within the student's allowance of ${allowance} hours (${projectedHours} in total), ` +
        'so add them to the draft schedule instead.',
    );
  }
  if (limit !== null && hoursAboveAllowance > limit) {
    problems.push(
      `The student would be ${hoursAboveAllowance} hours above their allowance of ${allowance ?? 'their semester'}; ` +
        `a student not graduating within one year may take at most ${limit}.`,
    );
  }

  return {
    problems,
    eligibility: {
      notOnProbation: !onProbation(student),
      graduatingWithinYear: graduating,
      allowance,
      scheduledHours: picture.scheduledHours,
      otherExtraHours: picture.otherExtraHours,
      projectedHours,
      maximumHours: max,
      hoursAboveAllowance,
      hoursAboveAllowanceLimit: limit,
      passed: problems.length === 0,
    },
  };
}

// Blocks two requests for the same student from being checked at the same time: inside a transaction, the first one
// to write the student document wins and the other is retried by MongoDB and sees the first one's request.
const lockStudent = (studentId, session) =>
  Student.updateOne({ _id: studentId }, { $currentDate: { updatedAt: true } }, { session });

const termFor = async (termId) => {
  const term = termId ? await findTermById(termId) : await findOpenAdvisingTerm();
  if (!term) throw ApiError.notFound(termId ? 'Academic term not found' : 'No academic term is open for advising');
  return term;
};

// The advising student with this student ID, if this Advisor is assigned to them. In bachelor-project mode
// (REQ-060) a Coordinator may also act.
async function assignedStudent(viewer, studentId, { bachelorProject = false } = {}) {
  const student = await Student.findOne({ studentId })
    .populate('user', 'fullName email role')
    .lean();
  if (!student) throw ApiError.notFound(`No student found with ID ${studentId}`);
  if (student.user?.role !== ROLES.ADVISING_STUDENT) {
    throw ApiError.badRequest(`${studentId} is not an advising student`);
  }
  const isAssignedAdvisor = idOf(student.advisor) === idOf(viewer._id);
  const isProjectCoordinator = bachelorProject && viewer.role === ROLES.COORDINATOR;
  if (!isAssignedAdvisor && !isProjectCoordinator) {
    throw ApiError.forbidden('You can only request extra hours for advising students assigned to you');
  }
  return student;
}

// The student's attempts at these courses: passed ones cannot be requested, failed or unattended ones are repeats.
async function attemptsOf(student, courses) {
  const records = await AcademicRecord.find(
    {
      student: student._id,
      $or: [{ course: { $in: courses.map((c) => c._id) } }, { courseCode: { $in: courses.map((c) => c.code) } }],
    },
    'course courseCode status',
  ).lean();
  const statusesOf = (course) =>
    records
      .filter((r) => idOf(r.course) === idOf(course._id) || r.courseCode === course.code)
      .map((r) => r.status);
  return {
    passed: (course) => statusesOf(course).includes('passed'),
    isRepeat: (course) => statusesOf(course).some((s) => s === 'failed' || s === 'unattended'),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-083: what the request form needs, and the request itself (Advisor)
// ---------------------------------------------------------------------------------------------------------------

// REQ-060: in the student's bachelor term every extra course goes through the bachelor project (at most two core and
// two humanities), so a normal request there is refused (docs/schema.md, "Bachelor term").
async function refuseInBachelorTerm(student, term) {
  if (await bachelorTermOf(student._id, term)) {
    throw ApiError.conflict(
      `${term.season} ${term.academicYear} is ${student.user?.fullName ?? 'the student'}'s bachelor term: extra courses are picked on the Bachelor project page`,
    );
  }
}

// The student's hours picture for the term and the courses that can be requested: published in the term, not
// passed, and not already in the draft or in another open request. Each course says whether it is a repeat and its rate.
export async function getRequestOptions(viewer, studentId, { termId, bachelorProject = false } = {}) {
  const student = await assignedStudent(viewer, studentId, { bachelorProject });
  const term = await termFor(termId);
  if (!bachelorProject) await refuseInBachelorTerm(student, term);
  const picture = await hoursPicture(student, term);

  const offerings = await Offering.find({ term: term._id, isPublished: true }, 'course').lean();
  const courseIds = [...new Set(offerings.map((o) => idOf(o.course)))];
  const catalogue = await Course.find({ _id: { $in: courseIds } }, 'code name creditHours').sort({ code: 1 }).lean();
  const attempts = await attemptsOf(student, catalogue);

  const courses = catalogue
    .filter(
      (c) =>
        !attempts.passed(c) &&
        !picture.scheduledCourseIds.has(idOf(c._id)) &&
        !picture.requestedCourseIds.has(idOf(c._id)),
    )
    .map((c) => {
      const isRepeat = attempts.isRepeat(c);
      return { id: idOf(c._id), code: c.code, name: c.name, hours: c.creditHours, isRepeat, rate: rateFor(isRepeat) };
    });

  const { eligibility } = checkEligibility(student, picture, 0, { onRequest: false });
  return {
    student: { studentId: student.studentId, fullName: student.user?.fullName ?? '' },
    term: { id: idOf(term._id), label: `${term.season} ${term.academicYear}` },
    eligibility,
    courses,
  };
}

// POST: the Advisor requests extra hours for these courses. Hours come from the catalogue, the repeat flag from the
// student's academic records, and the price from EXTRA_HOURS_RATES; the Advisor only picks the courses.
export async function requestExtraHours(
  viewer,
  studentId,
  { termId, courseIds },
  { bachelorProject = false, projectHours = 0 } = {},
) {
  const student = await assignedStudent(viewer, studentId, { bachelorProject });
  const term = await termFor(termId);
  if (!bachelorProject) await refuseInBachelorTerm(student, term);

  const ids = [...new Set(courseIds.map(String))];
  const courses = await Course.find({ _id: { $in: ids } }, 'code name creditHours').lean();
  const missing = ids.filter((id) => !courses.some((c) => idOf(c._id) === id));
  if (missing.length) throw ApiError.badRequest(`Course ${missing[0]} was not found`);

  const offered = await Offering.find(
    { term: term._id, isPublished: true, course: { $in: ids } },
    'course',
  ).lean();
  const notOffered = courses.filter((c) => !offered.some((o) => idOf(o.course) === idOf(c._id)));
  if (notOffered.length) {
    throw ApiError.badRequest(
      `${notOffered.map((c) => c.code).join(', ')} ${notOffered.length === 1 ? 'is' : 'are'} not offered in ${term.season} ${term.academicYear}`,
    );
  }

  const attempts = await attemptsOf(student, courses);
  const passed = courses.filter((c) => attempts.passed(c));
  if (passed.length) throw ApiError.badRequest(`The student already passed ${passed.map((c) => c.code).join(', ')}`);

  const items = courses.map((c) => {
    const isRepeat = attempts.isRepeat(c);
    const rate = rateFor(isRepeat);
    return { course: c._id, courseCode: c.code, hours: c.creditHours, isRepeat, rate, subtotal: c.creditHours * rate };
  });
  const totalHours = sum(items, (c) => c.hours);
  const totalCost = sum(items, (c) => c.subtotal);

  const created = await runInTransaction(async (session) => {
    await lockStudent(student._id, session);
    const picture = await hoursPicture(student, term, { session });

    const duplicate = items.find(
      (c) => picture.scheduledCourseIds.has(idOf(c.course)) || picture.requestedCourseIds.has(idOf(c.course)),
    );
    if (duplicate) {
      throw ApiError.conflict(`${duplicate.courseCode} is already in the draft schedule or in another open request`);
    }

    const { problems, eligibility } = checkEligibility(student, picture, totalHours, {
      onRequest: true,
      bachelorProject,
      projectHours,
    });

    if (problems.length) {
      throw ApiError.badRequest(
        problems[0],
        problems.map((message) => ({ path: 'eligibility', message })),
      );
    }

    const now = new Date();
    const [request] = await ExtraHoursRequest.create(
      [
        {
          student: student._id,
          term: term._id,
          advisingSchedule: picture.schedule?._id,
          requestedBy: viewer._id,
          courses: items,
          totalHours,
          totalCost,
          eligibility,
          status: PENDING,
          ...(bachelorProject ? { bachelorProject: true, projectHours } : {}),
          history: [{ status: PENDING, by: viewer._id, at: now }],
        },
      ],
      { session },
    );
    return request;
  });

  // after saving, outside the transaction (docs/SERVER_HELPERS.md)
  await recomputeWorkflowState(student._id); // the student is now "Pending Approval" (approval.rule.js)
  await notifyEvent('extraHours.requested', {
    actor: viewer._id,
    requestId: created._id,
    advisorName: viewer.fullName,
    studentName: student.user?.fullName,
  }); // REQ-120: every active Coordinator

  return { id: idOf(created._id), status: PENDING, totalHours, totalCost, courses: items.map(presentCourse) };
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-084/085/086/095: list and view, scoped by role
// ---------------------------------------------------------------------------------------------------------------

// Who sees what: Coordinators every request; Advisors their assigned students' requests and the ones they made;
// an advising student only their own. Returns a filter, or null when the viewer can see none.
async function scopeFor(viewer) {
  if (viewer.role === ROLES.COORDINATOR) return {};
  if (viewer.role === ROLES.ADVISOR) {
    const assigned = await Student.find({ advisor: viewer._id }, '_id').lean();
    return { $or: [{ student: { $in: assigned.map((s) => s._id) } }, { requestedBy: viewer._id }] };
  }
  if (viewer.role === ROLES.ADVISING_STUDENT) {
    const own = await Student.findOne({ user: viewer._id }, '_id').lean();
    return own ? { student: own._id } : null;
  }
  return null;
}

const POPULATE = [
  {
    path: 'student',
    select: 'studentId major user advisor',
    populate: { path: 'user', select: 'fullName email' },
  },
  { path: 'term', select: 'season academicYear' },
  { path: 'requestedBy', select: 'fullName email role' },
  { path: 'decidedBy', select: 'fullName role' },
  { path: 'history.by', select: 'fullName role' },
];

const person = (user) => (user?.fullName ? { fullName: user.fullName, role: user.role ?? null } : null);
const presentCourse = (c) => ({
  courseId: idOf(c.course),
  courseCode: c.courseCode,
  // the catalogue name, read only for the details page (DETAILS_POPULATE); null elsewhere or when the course is gone
  courseName: c.course?.name ?? null,
  hours: c.hours,
  isRepeat: Boolean(c.isRepeat),
  rate: c.rate,
  subtotal: c.subtotal,
});

function present(r, viewer) {
  const pending = r.status === PENDING;
  const me = idOf(viewer._id);
  return {
    id: idOf(r._id),
    student: {
      studentId: r.student?.studentId ?? '',
      fullName: r.student?.user?.fullName ?? '',
      email: r.student?.user?.email ?? '',
      major: r.student?.major ?? null,
    },
    advisor: r.requestedBy?.fullName
      ? { id: idOf(r.requestedBy), fullName: r.requestedBy.fullName, email: r.requestedBy.email }
      : null,
    term: r.term?.season ? { id: idOf(r.term), label: `${r.term.season} ${r.term.academicYear}` } : null,
    courses: (r.courses ?? []).map(presentCourse),
    totalHours: r.totalHours,
    totalCost: r.totalCost,
    eligibility: r.eligibility ?? null,
    status: r.status,
    decidedBy: person(r.decidedBy),
    decidedAt: r.decidedAt ?? null,
    responseNote: r.responseNote ?? '',
    settlement: {
      status: r.settlement?.status ?? null,
      option: r.settlement?.option ?? null,
      method: r.settlement?.method ?? null,
    },
    // REQ-095: oldest first; entries at the same moment keep the order they were saved in
    history: [...(r.history ?? [])]
      .map((h) => ({ status: h.status, at: h.at ?? null, by: person(h.by), note: h.note ?? '' }))
      .sort((a, b) => new Date(a.at ?? 0) - new Date(b.at ?? 0)),
    createdAt: r.createdAt ?? null,
    // what this viewer may do now (the pages show the buttons from these)
    canDecide: viewer.role === ROLES.COORDINATOR && pending,
    canWithdraw:
      viewer.role === ROLES.ADVISOR &&
      pending &&
      (idOf(r.requestedBy) === me || idOf(r.student?.advisor) === me),
  };
}

// GET: one page of requests, newest first. Filters combine (all must match):
// studentId (REQ-085, full or part of an ID; ignored for a student), advisorId (the requesting Advisor), status
// (the decision), settlementOption, settlementStatus (or SETTLEMENT_NOT_STARTED), termId (REQ-086).
export async function listRequests(viewer, query, { page, limit }) {
  const scope = await scopeFor(viewer);
  if (!scope) return { items: [], meta: { page, limit, total: 0, pages: 0 } };

  const filter = { ...scope };
  const { studentId, advisorId, status, settlementOption, settlementStatus, termId } = query;
  if (termId) filter.term = termId;
  if (advisorId) filter.requestedBy = advisorId;
  if (status) filter.status = status;
  if (settlementOption) filter['settlement.option'] = settlementOption;
  if (settlementStatus === SETTLEMENT_NOT_STARTED) filter['settlement.status'] = null;
  else if (settlementStatus) filter['settlement.status'] = settlementStatus;

  const idSearch = String(studentId ?? '').trim();
  if (idSearch && viewer.role !== ROLES.ADVISING_STUDENT) {
    const matches = await Student.find({ studentId: new RegExp(escapeRegex(idSearch)) }, '_id').lean();
    if (!matches.length) return { items: [], meta: { page, limit, total: 0, pages: 0 } };
    filter.$and = [{ student: { $in: matches.map((s) => s._id) } }];
  }

  const { items, meta } = await paginate(ExtraHoursRequest, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    populate: POPULATE,
  });
  return { items: items.map((r) => present(r, viewer)), meta };
}

// The details page also names each course (from the catalogue); the list keeps the codes only.
const DETAILS_POPULATE = [...POPULATE, { path: 'courses.course', select: 'name' }];

// GET one request with its history (REQ-095). A request the viewer may not see answers 404.
export async function getRequest(viewer, id) {
  const scope = await scopeFor(viewer);
  const request = scope
    ? await ExtraHoursRequest.findOne({ ...scope, _id: id }).populate(DETAILS_POPULATE).lean()
    : null;
  if (!request) throw ApiError.notFound('This extra-hours request was not found');
  return present(request, viewer);
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-087: the Coordinator's decision
// ---------------------------------------------------------------------------------------------------------------

// Approval confirms the eligibility rules and the itemized cost against the student's hours as they are now, then makes
// the request available for the student to settle ("awaiting payment choice"). It does not activate the hours or add
// the courses to the schedule (settlement does, REQ-092). Rejection frees the hours for a new request.
export async function decideRequest(viewer, id, { decision, note }) {
  const decidedAt = new Date();
  const approving = decision === APPROVED;

  const { request, student } = await runInTransaction(async (session) => {
    const current = await ExtraHoursRequest.findOne({ _id: id }, null, { session }).lean();
    if (!current) throw ApiError.notFound('This extra-hours request was not found');
    if (current.status !== PENDING) {
      throw ApiError.conflict(`This request was already ${current.status}. Only a pending request can be decided`);
    }
    const owner = await Student.findOne({ _id: current.student }, 'user currentSemester gpa academicStanding', {
      session,
    }).lean();
    if (!owner) throw ApiError.notFound('The student of this request was not found');

    if (approving) {
      await lockStudent(owner._id, session);
      const itemized = sum(current.courses ?? [], (c) => Number(c.hours) * rateFor(c.isRepeat));
      if (itemized !== current.totalCost) {
        throw ApiError.conflict(
          'The itemized cost no longer matches the request total. Reject it and ask the advisor to request again',
        );
      }
      const picture = await hoursPicture(owner, { _id: current.term }, { excludeRequestId: current._id, session });
      const { problems } = checkEligibility(owner, picture, current.totalHours, {
        onRequest: false,
        bachelorProject: Boolean(current.bachelorProject),
        projectHours: current.projectHours ?? 0,
      });
      if (problems.length) {
        throw ApiError.conflict(`${problems[0]} Reject the request instead.`);
      }
    }

    const history = [{ status: decision, by: viewer._id, at: decidedAt, note }];
    // approval starts the settlement at the same moment; nobody "does" it, so it has no `by`
    if (approving) history.push({ status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, at: decidedAt });

    // only while it is still pending, so two people cannot decide (or withdraw) it at the same time
    const saved = await ExtraHoursRequest.findOneAndUpdate(
      { _id: id, status: PENDING },
      {
        $set: {
          status: decision,
          decidedBy: viewer._id,
          decidedAt,
          responseNote: note,
          ...(approving ? { settlement: { status: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE } } : {}),
        },
        $push: { history: { $each: history } },
      },
      { session, returnDocument: 'after' },
    ).lean();
    if (!saved) {
      throw ApiError.conflict('This request was decided or withdrawn meanwhile. Reload it to see what happened');
    }
    return { request: saved, student: owner };
  });

  await recomputeWorkflowState(student._id);
  await notifyEvent('extraHours.decided', {
    users: [student.user],
    actor: viewer._id,
    requestId: request._id,
    decision,
    note,
  });
  return getRequest(viewer, id);
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-096: the Advisor withdraws a request before the Coordinator decides
// ---------------------------------------------------------------------------------------------------------------

// Only a pending request: an approved, rejected, paid or deferred one cannot be withdrawn (approved requests use the
// cancellation or refund flow). The request is kept with status "withdrawn" and no longer counts toward the limits.
export async function withdrawRequest(viewer, id) {
  const current = await ExtraHoursRequest.findOne({ _id: id }, 'student requestedBy status').lean();
  if (!current) throw ApiError.notFound('This extra-hours request was not found');
  const owner = await Student.findOne({ _id: current.student }, 'advisor').lean();

  const me = idOf(viewer._id);
  if (idOf(current.requestedBy) !== me && idOf(owner?.advisor) !== me) {
    throw ApiError.forbidden('You can only withdraw requests for advising students assigned to you');
  }
  if (current.status !== PENDING) {
    throw ApiError.conflict(
      current.status === APPROVED
        ? 'This request was already approved, so it cannot be withdrawn. Approved requests use the cancellation or refund flow'
        : `This request was already ${current.status}, so it cannot be withdrawn`,
    );
  }

  const at = new Date();
  const saved = await ExtraHoursRequest.findOneAndUpdate(
    { _id: id, status: PENDING },
    {
      $set: { status: WITHDRAWN, decidedAt: at },
      $push: { history: { status: WITHDRAWN, by: viewer._id, at } },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!saved) {
    throw ApiError.conflict('The Coordinator decided this request meanwhile, so it cannot be withdrawn. Reload it');
  }

  await recomputeWorkflowState(current.student);
  return getRequest(viewer, id);
}

// ---------------------------------------------------------------------------------------------------------------
// REQ-081: what the advising schedule must wait for before it can be processed
// ---------------------------------------------------------------------------------------------------------------

// A request still waiting for the Coordinator, or approved and waiting for the student's payment choice, blocks
// processing the term's schedule. Returns [{ code, message }] like the other processing blockers.
export async function extraHoursProcessingBlockers(studentId, termId) {
  const open = await ExtraHoursRequest.find(
    {
      student: studentId,
      term: termId,
      $or: [
        { status: PENDING },
        { status: APPROVED, 'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE },
      ],
    },
    'status totalHours',
  ).lean();

  return open.map((r) =>
    r.status === PENDING
      ? {
          code: 'EXTRA_HOURS_PENDING',
          message: `An extra-hours request (${r.totalHours} hours) is waiting for the Coordinator's decision.`,
        }
      : {
          code: 'EXTRA_HOURS_PAYMENT',
          message: `An approved extra-hours request (${r.totalHours} hours) is waiting for the student's payment choice.`,
        },
  );
}

