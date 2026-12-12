import Joi from 'joi';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import User from '../models/User.js';
import Term from '../models/Term.js';
import RevokedToken from '../models/RevokedToken.js';
import {
  ROLES,
  BLOCKING_STEPS,
  EXTRA_HOURS_DECISION,
  TERM_SEASONS,
  ACADEMIC_YEAR_REGEX,
} from '../config/constants.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { getMyWeeklySchedule, getStudentWeeklySchedule } from './schedule.service.js';
import { filterAdvisingStudents, getAdvisingStudentSummary } from './advisingStudents.service.js';
import { getPendingWorkSummary, listPendingWorkStudents } from './dashboard.service.js';
import { listFinancialRecords } from './financialRecord.service.js';
import { countMyUnread, listMyNotifications, markAllAsRead } from './notification.service.js';
import { listTerms } from './term.service.js';
import { listUsers, setAccountStatus, toAccount } from './users.service.js';
import { listStudents } from './student.service.js';
import { searchAdvisingStudent } from './advisingStudents.service.js';
import { getMyProfile } from './profile.service.js';
import { listMyScheduleTerms, getSwapDestinations } from './swapDestination.service.js';
import { getMyPreferences } from './preference.service.js';
import { getMyWallet } from './wallet.service.js';
import { listMySlotChangeRequests } from './slotChangeRequest.service.js';
import { listMyPaymentHistory } from './myExtraHours.service.js';
import { listMyApprovedRequests } from './settlement.service.js';
import { getMyAcceptedPlan } from './myGraduationPlan.service.js';
import { listMine as listMyExitExamRequests } from './myExitExam.service.js';
import { listRequests as listExtraHoursRequests } from './extraHours.service.js';
import { listScheduleActivity } from './scheduleActivity.service.js';
import { listCourses } from './course.service.js';
import { listOfferings } from './offering.service.js';
import { getAcademicHistory } from './academicHistory.service.js';
import { createSwapRequest } from './swapRequest.service.js';
import { getSlotChangeOptions, createSlotChangeRequest } from './slotChangeRequest.service.js';
import { getDraft, markReadyForReview } from './advisingSchedule.service.js';
import {
  getRequest as getExtraHoursRequest,
  decideRequest as decideExtraHoursRequest,
} from './extraHours.service.js';

const pageProperties = {
  page: { type: 'integer', minimum: 1, maximum: 100 },
};
const id = Joi.string().hex().length(24);
const termReference = Joi.string()
  .trim()
  .max(50)
  .custom((value, helpers) => {
    const [season, academicYear, extra] = value.split(/\s+/);
    return /^[a-f\d]{24}$/i.test(value) ||
      (!extra &&
        TERM_SEASONS.some((item) => item.toLowerCase() === season?.toLowerCase()) &&
        ACADEMIC_YEAR_REGEX.test(academicYear))
      ? value
      : helpers.error('string.pattern.base');
  });
const empty = Joi.object({}).unknown(false);
const paged = Joi.object({ page: Joi.number().integer().min(1).max(100).default(1) }).unknown(
  false,
);
const schemas = {
  my_schedule: empty,
  my_notifications: empty,
  my_students_payment: empty,
  pending_work: empty,
  pending_students: empty,
  financial_records: empty,
  academic_terms: paged,
  accounts: paged.keys({
    search: Joi.string().trim().min(1).max(100),
    status: Joi.string().valid('active', 'inactive'),
  }),
  students: paged.keys({ q: Joi.string().trim().min(1).max(100) }),
  advising_students: Joi.object({ search: Joi.string().trim().min(1).max(100).required() }).unknown(
    false,
  ),
  propose_account_status: Joi.object({
    targetId: Joi.string().hex().length(24).required(),
    isActive: Joi.boolean().required(),
  }).unknown(false),
  my_profile: empty,
  my_swap_terms: empty,
  swap_destinations: Joi.object({ term: id.required() }).unknown(false),
  my_preferences: Joi.object({ termId: id }).unknown(false),
  my_wallet: empty,
  my_slot_requests: paged,
  my_payment_history: paged,
  my_approved_extra_hours: paged,
  my_graduation_plan: empty,
  my_exit_exam_requests: paged,
  extra_hours_requests: paged,
  schedule_activity: paged.keys({ q: Joi.string().trim().min(1).max(100) }),
  courses: paged.keys({ term: termReference }),
  offerings: paged.keys({
    term: termReference.required(),
    search: Joi.string().trim().min(1).max(100),
    detail: Joi.string().valid('summary', 'full').default('summary'),
  }),
  student_schedule: Joi.object({
    studentId: Joi.string()
      .pattern(/^\d{2}-\d{4,5}$/)
      .required(),
  }).unknown(false),
  academic_history: Joi.object({
    ref: Joi.string()
      .pattern(/^(me|[a-f\d]{24}|\d{2}-\d{4,5})$/i)
      .required(),
  }).unknown(false),
  advising_summary: Joi.object({ studentId: id.required() }).unknown(false),
  propose_notifications_read: empty,
  propose_swap_request: Joi.object({
    term: id.required(),
    desiredGroups: Joi.array()
      .items(Joi.number().integer().min(1))
      .min(1)
      .max(10)
      .unique()
      .required(),
  }).unknown(false),
  propose_slot_change: Joi.object({
    offeringId: id.required(),
    slotId: id.required(),
    preferenceNote: Joi.string().trim().allow('').max(500).default(''),
  }).unknown(false),
  propose_schedule_ready: Joi.object({
    studentId: Joi.string()
      .pattern(/^\d{2}-\d{4,5}$/)
      .required(),
  }).unknown(false),
  propose_extra_hours_decision: Joi.object({
    requestId: id.required(),
    decision: Joi.string()
      .valid(EXTRA_HOURS_DECISION.APPROVED, EXTRA_HOURS_DECISION.REJECTED)
      .required(),
    note: Joi.string().trim().min(1).max(500).required(),
  }).unknown(false),
};

const definitions = {
  my_schedule: {
    description: 'Read my visible weekly schedule and lab locations.',
    parameters: { type: 'object', properties: {} },
  },
  my_notifications: {
    description: 'Read my recent notifications.',
    parameters: { type: 'object', properties: {} },
  },
  my_students_payment: {
    description: 'List my assigned advising students waiting on payment choice or settlement.',
    parameters: { type: 'object', properties: {} },
  },
  pending_work: {
    description: 'Read coordinator pending work summary.',
    parameters: { type: 'object', properties: {} },
  },
  pending_students: {
    description: 'Read the first page of coordinator students awaiting action.',
    parameters: { type: 'object', properties: {} },
  },
  financial_records: {
    description: 'Read the first page of extra-hours financial records.',
    parameters: { type: 'object', properties: {} },
  },
  academic_terms: {
    description: 'List academic terms, newest first. Administrator only.',
    parameters: { type: 'object', properties: pageProperties },
  },
  accounts: {
    description:
      'Find user accounts by name or email and optional status. Use to identify the exact account before proposing a status change.',
    parameters: {
      type: 'object',
      properties: {
        ...pageProperties,
        search: { type: 'string' },
        status: { type: 'string', enum: ['active', 'inactive'] },
      },
    },
  },
  students: {
    description: 'Find students by name, email or student ID, including workflow status.',
    parameters: { type: 'object', properties: { ...pageProperties, q: { type: 'string' } } },
  },
  advising_students: {
    description:
      'Search advising students by name, email or student ID. Covers all advising students, including those assigned to other advisors.',
    parameters: {
      type: 'object',
      properties: { search: { type: 'string' } },
      required: ['search'],
    },
  },
  propose_account_status: {
    description:
      'Prepare activating or deactivating one exact user account. This only presents a confirmation; it never changes the account. First use accounts to find the target. Ask who if unspecified.',
    parameters: {
      type: 'object',
      properties: {
        targetId: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
        isActive: { type: 'boolean' },
      },
      required: ['targetId', 'isActive'],
    },
  },
  my_profile: {
    description: 'Read my own account profile.',
    parameters: { type: 'object', properties: {} },
  },
  my_swap_terms: {
    description: 'List terms where I have a normal-student schedule.',
    parameters: { type: 'object', properties: {} },
  },
  swap_destinations: {
    description:
      'List eligible destination groups and full schedules for a term I have a schedule in.',
    parameters: { type: 'object', properties: { term: { type: 'string' } }, required: ['term'] },
  },
  my_preferences: {
    description: 'Read my submitted advising preferences.',
    parameters: { type: 'object', properties: { termId: { type: 'string' } } },
  },
  my_wallet: {
    description: 'Read my wallet balance and history.',
    parameters: { type: 'object', properties: {} },
  },
  my_slot_requests: {
    description: 'List my advising slot-change requests and responses.',
    parameters: { type: 'object', properties: pageProperties },
  },
  my_payment_history: {
    description: 'Read my extra-hours payment and deferred-charge history.',
    parameters: { type: 'object', properties: pageProperties },
  },
  my_approved_extra_hours: {
    description: 'Read my approved extra-hours requests and settlement status.',
    parameters: { type: 'object', properties: pageProperties },
  },
  my_graduation_plan: {
    description: 'Read my accepted graduation plan, if any.',
    parameters: { type: 'object', properties: {} },
  },
  my_exit_exam_requests: {
    description: 'Read my exit-exam requests and decisions.',
    parameters: { type: 'object', properties: pageProperties },
  },
  extra_hours_requests: {
    description: 'List extra-hours requests visible to my role, scoped by Node.',
    parameters: { type: 'object', properties: pageProperties },
  },
  schedule_activity: {
    description: 'Search schedule processing and reopening activity.',
    parameters: { type: 'object', properties: { ...pageProperties, q: { type: 'string' } } },
  },
  courses: {
    description:
      'Read catalogue courses. To list courses present in one academic term, pass its term ID or label in term, for example Winter 2026/2027.',
    parameters: {
      type: 'object',
      properties: {
        ...pageProperties,
        term: { type: 'string', description: 'Term ID or label, for example Winter 2026/2027' },
      },
    },
  },
  offerings: {
    description:
      'Read courses offered in one academic term. Summary mode lists course codes, names and publication status. Use full detail only for questions about slots or instructors.',
    parameters: {
      type: 'object',
      properties: {
        ...pageProperties,
        term: { type: 'string', description: 'Term ID or label, for example Winter 2026/2027' },
        search: { type: 'string' },
        detail: { type: 'string', enum: ['summary', 'full'] },
      },
      required: ['term'],
    },
  },
  student_schedule: {
    description: 'Read the visible weekly schedule for one student ID.',
    parameters: {
      type: 'object',
      properties: { studentId: { type: 'string' } },
      required: ['studentId'],
    },
  },
  academic_history: {
    description:
      'Read permitted advising academic history. Advising students use ref me; staff use an advising student ID.',
    parameters: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] },
  },
  advising_summary: {
    description:
      'Read one advising student summary and credit-hour allowance using the Student record ID.',
    parameters: {
      type: 'object',
      properties: { studentId: { type: 'string' } },
      required: ['studentId'],
    },
  },
  propose_notifications_read: {
    description:
      'Prepare marking all my unread notifications as read. This never changes them until I confirm.',
    parameters: { type: 'object', properties: {} },
  },
  propose_swap_request: {
    description:
      'Prepare a whole-schedule swap request for eligible destination groups. Requires separate confirmation.',
    parameters: {
      type: 'object',
      properties: {
        term: { type: 'string' },
        desiredGroups: { type: 'array', items: { type: 'integer' } },
      },
      required: ['term', 'desiredGroups'],
    },
  },
  propose_slot_change: {
    description:
      'Prepare asking staff to change one of my assigned slots. Requires separate confirmation.',
    parameters: {
      type: 'object',
      properties: {
        offeringId: { type: 'string' },
        slotId: { type: 'string' },
        preferenceNote: { type: 'string' },
      },
      required: ['offeringId', 'slotId'],
    },
  },
  propose_schedule_ready: {
    description:
      'Prepare marking one assigned advising-student draft ready for review. Requires separate confirmation.',
    parameters: {
      type: 'object',
      properties: { studentId: { type: 'string' } },
      required: ['studentId'],
    },
  },
  propose_extra_hours_decision: {
    description:
      'Prepare approving or rejecting one pending extra-hours request with an exact response note. Requires separate confirmation.',
    parameters: {
      type: 'object',
      properties: {
        requestId: { type: 'string' },
        decision: { type: 'string', enum: ['approved', 'rejected'] },
        note: { type: 'string' },
      },
      required: ['requestId', 'decision', 'note'],
    },
  },
};

const byRole = {
  [ROLES.NORMAL_STUDENT]: [
    'my_schedule',
    'my_notifications',
    'my_profile',
    'my_swap_terms',
    'swap_destinations',
    'propose_notifications_read',
    'propose_swap_request',
  ],
  [ROLES.ADVISING_STUDENT]: [
    'my_schedule',
    'my_notifications',
    'my_profile',
    'my_preferences',
    'my_wallet',
    'my_slot_requests',
    'my_payment_history',
    'my_approved_extra_hours',
    'my_graduation_plan',
    'my_exit_exam_requests',
    'extra_hours_requests',
    'academic_history',
    'propose_notifications_read',
    'propose_slot_change',
  ],
  [ROLES.ADVISOR]: [
    'my_students_payment',
    'my_notifications',
    'my_profile',
    'advising_students',
    'extra_hours_requests',
    'academic_history',
    'student_schedule',
    'advising_summary',
    'propose_notifications_read',
    'propose_schedule_ready',
  ],
  [ROLES.COORDINATOR]: [
    'pending_work',
    'pending_students',
    'financial_records',
    'my_notifications',
    'students',
    'my_profile',
    'extra_hours_requests',
    'schedule_activity',
    'academic_history',
    'student_schedule',
    'advising_summary',
    'propose_notifications_read',
    'propose_extra_hours_decision',
    'propose_schedule_ready',
  ],
  [ROLES.ADMINISTRATOR]: [
    'financial_records',
    'my_notifications',
    'academic_terms',
    'accounts',
    'students',
    'propose_account_status',
    'my_profile',
    'schedule_activity',
    'courses',
    'offerings',
    'student_schedule',
    'advising_summary',
    'propose_notifications_read',
  ],
};

// Retain the course facts needed for a list without sending every slot to the model.
function summarizeOfferings(result) {
  const offerings = [];
  for (const offering of result.offerings) {
    offerings.push({
      course: { code: offering.course?.code, name: offering.course?.name },
      isPublished: offering.isPublished,
    });
  }
  return { offerings, meta: result.meta };
}

// Resolve a user-facing term label to the stored term ID before reading its offerings.
async function resolveOfferingTerm(reference) {
  if (/^[a-f\d]{24}$/i.test(reference)) return reference;
  const [suppliedSeason, academicYear] = reference.split(/\s+/);
  const season = TERM_SEASONS.find((item) => item.toLowerCase() === suppliedSeason?.toLowerCase());
  if (!season || !ACADEMIC_YEAR_REGEX.test(academicYear))
    throw ApiError.badRequest('Use an academic term such as Winter 2026/2027');
  const term = await Term.findOne({ season, academicYear });
  if (!term) throw ApiError.notFound('Academic term not found');
  return String(term._id);
}

// Return only source paths from the server's fixed allowlist, never model supplied links.
async function execute(name, user, args) {
  if (name === 'my_schedule')
    return { data: await getMyWeeklySchedule(user), source: '/my-schedule' };
  if (name === 'my_notifications') {
    return {
      data: await listMyNotifications(user._id, { limit: 10 }),
      source: '/?notifications=open',
    };
  }
  if (name === 'my_students_payment') {
    const steps = BLOCKING_STEPS.filter((step) =>
      ['Student payment choice', 'Awaiting settlement (next installment)'].includes(step),
    );
    const groups = await Promise.all(
      steps.map((blockingStep) =>
        filterAdvisingStudents({ advisor: String(user._id), blockingStep }),
      ),
    );
    return {
      data: groups.flat().map((student) => ({
        studentId: student.studentId,
        name: student.user?.fullName,
        blockingStep: student.blockingStep,
        path: `/advising-students/${student._id}`,
      })),
      source: '/advising-students',
    };
  }
  if (name === 'pending_work')
    return { data: await getPendingWorkSummary(), source: '/pending-work' };
  if (name === 'pending_students') {
    return {
      data: await listPendingWorkStudents({ awaiting: true }, { page: 1, limit: 20 }),
      source: '/pending-work',
    };
  }
  if (name === 'financial_records') {
    return {
      data: await listFinancialRecords({}, { page: 1, limit: 20 }),
      source: '/financial-records',
    };
  }
  if (name === 'academic_terms')
    return { data: await listTerms({ page: args.page, limit: 20 }), source: '/terms' };
  if (name === 'accounts')
    return { data: await listUsers({ ...args, limit: 20 }), source: '/users' };
  if (name === 'students')
    return { data: await listStudents({ ...args, limit: 20 }), source: '/students' };
  if (name === 'advising_students') {
    const matches = await searchAdvisingStudent(args.search);
    return {
      data: { items: matches.slice(0, 20), total: matches.length, truncated: matches.length > 20 },
      source: '/advising-students',
    };
  }
  if (name === 'my_profile') return { data: await getMyProfile(user), source: '/profile' };
  if (name === 'my_swap_terms')
    return { data: await listMyScheduleTerms(user._id), source: '/swap-requests' };
  if (name === 'swap_destinations')
    return { data: await getSwapDestinations(user._id, args.term), source: '/swap-requests' };
  if (name === 'my_preferences')
    return { data: await getMyPreferences(user, { termId: args.termId }), source: '/preferences' };
  if (name === 'my_wallet') return { data: await getMyWallet(user._id), source: '/wallet' };
  if (name === 'my_slot_requests')
    return {
      data: await listMySlotChangeRequests(user, { page: args.page, limit: 20 }),
      source: '/slot-change-requests',
    };
  if (name === 'my_payment_history')
    return {
      data: await listMyPaymentHistory(user._id, { page: args.page, limit: 20 }),
      source: '/my-extra-hours',
    };
  if (name === 'my_approved_extra_hours')
    return {
      data: await listMyApprovedRequests(user._id, { page: args.page, limit: 20 }),
      source: '/my-extra-hours',
    };
  if (name === 'my_graduation_plan')
    return { data: await getMyAcceptedPlan(user), source: '/my-graduation-plan' };
  if (name === 'my_exit_exam_requests')
    return {
      data: await listMyExitExamRequests(user, {}, { page: args.page, limit: 20 }),
      source: '/my-exit-exam-requests',
    };
  if (name === 'extra_hours_requests')
    return {
      data: await listExtraHoursRequests(user, {}, { page: args.page, limit: 20 }),
      source: '/extra-hours',
    };
  if (name === 'schedule_activity')
    return {
      data: await listScheduleActivity({ q: args.q }, { page: args.page, limit: 20 }),
      source: '/schedule-activity',
    };
  if (name === 'courses') {
    if (args.term) {
      const term = await resolveOfferingTerm(args.term);
      return {
        data: summarizeOfferings(await listOfferings({ term, page: args.page, limit: 100 })),
        source: '/offerings',
      };
    }
    return { data: await listCourses({ page: args.page, limit: 20 }), source: '/courses' };
  }
  if (name === 'offerings') {
    const { detail, ...query } = args;
    const result = await listOfferings({
      ...query,
      term: await resolveOfferingTerm(args.term),
      limit: detail === 'full' ? 20 : 100,
    });
    return {
      data: detail === 'full' ? result : summarizeOfferings(result),
      source: '/offerings',
    };
  }
  if (name === 'student_schedule')
    return { data: await getStudentWeeklySchedule(user, args.studentId), source: '/students' };
  if (name === 'academic_history')
    return { data: await getAcademicHistory(user, args.ref), source: '/academic-history' };
  if (name === 'advising_summary')
    return { data: await getAdvisingStudentSummary(args.studentId), source: '/advising-students' };
  throw ApiError.badRequest('Unknown Ask Wovn tool');
}

// Resolve a target and issue a short-lived, actor-bound confirmation for one exact status change.
async function proposeAccountStatus(user, args, sources) {
  if (String(user._id) === args.targetId) {
    throw ApiError.forbidden('You cannot activate or deactivate your own account');
  }
  const target = await User.findById(args.targetId);
  if (!target) throw ApiError.notFound('User not found');
  const account = toAccount(target);
  const verb = args.isActive ? 'activate' : 'deactivate';
  const summary = `${verb[0].toUpperCase()}${verb.slice(1)} ${account.fullName} (${account.email})?`;
  if (account.isActive === args.isActive) {
    return {
      answer: `${account.fullName} is already ${args.isActive ? 'active' : 'inactive'}.`,
      sources,
    };
  }
  const token = jwt.sign(
    {
      kind: 'propose_account_status',
      nonce: randomUUID(),
      targetId: args.targetId,
      isActive: args.isActive,
      currentStatus: account.isActive,
      statusChangedAt: target.statusChangedAt?.toISOString() ?? null,
    },
    env.jwtSecret,
    { subject: String(user._id), audience: 'ask-wovn-account-status', expiresIn: '5m' },
  );
  return {
    answer: `${summary} Confirm this action to continue.`,
    sources,
    confirmation: { token, summary, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() },
  };
}

// Prepare a signed action without changing application state.
async function proposeCommonAction(name, user, args, sources) {
  let summary;
  let expected = {};
  if (name === 'propose_notifications_read') {
    const unread = await countMyUnread(user._id);
    if (!unread) return { answer: 'You have no unread notifications.', sources };
    summary = `Mark all ${unread} unread notifications as read?`;
    expected = { unread };
  } else if (name === 'propose_swap_request') {
    const options = await getSwapDestinations(user._id, args.term);
    const eligible = new Set(options.destinations.map((group) => group.groupNumber));
    if (args.desiredGroups.some((group) => !eligible.has(group))) {
      throw ApiError.badRequest('Choose eligible destination groups from your swap options');
    }
    summary = `Request a whole-schedule swap from group ${options.currentGroup.groupNumber} to group ${args.desiredGroups.join(', ')} in ${options.term.season} ${options.term.academicYear}?`;
    expected = { currentGroup: options.currentGroup.groupNumber };
  } else if (name === 'propose_slot_change') {
    const options = await getSlotChangeOptions(user._id);
    if (!options.canRequest)
      throw ApiError.forbidden(options.reason || 'A slot change cannot be requested now');
    const slot = options.slots.find(
      (item) => String(item.offering) === args.offeringId && String(item.slotId) === args.slotId,
    );
    if (!slot || slot.hasPendingRequest)
      throw ApiError.badRequest('Choose an assigned slot without a pending request');
    summary = `Ask staff to change your ${slot.courseCode} ${slot.slotType} slot${args.preferenceNote ? `, with note: ${args.preferenceNote}` : ''}?`;
    expected = { scheduleId: String(options.schedule._id) };
  } else if (name === 'propose_schedule_ready') {
    const draft = await getDraft(user, args.studentId);
    if (!draft.schedule?.version) throw ApiError.conflict('The draft is not ready to review');
    summary = `Mark the draft for ${draft.student?.fullName || args.studentId} ready for student review?`;
    expected = { termId: String(draft.term.id), version: draft.schedule.version };
  } else if (name === 'propose_extra_hours_decision') {
    const request = await getExtraHoursRequest(user, args.requestId);
    if (request.status !== EXTRA_HOURS_DECISION.PENDING)
      throw ApiError.conflict('Only a pending extra-hours request can be decided');
    summary = `${args.decision === EXTRA_HOURS_DECISION.APPROVED ? 'Approve' : 'Reject'} ${request.student.fullName}'s ${request.totalHours}-hour extra-hours request with response: ${args.note}?`;
  } else {
    throw ApiError.badRequest('Unknown Ask Wovn action');
  }
  const token = jwt.sign({ kind: name, args, expected, nonce: randomUUID() }, env.jwtSecret, {
    subject: String(user._id),
    audience: 'ask-wovn-account-status',
    expiresIn: '5m',
  });
  return {
    answer: `${summary} Confirm this action to continue.`,
    sources,
    confirmation: { token, summary, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() },
  };
}

// Claim a signed proposal once in the existing TTL token registry before any write service runs.
async function claimConfirmation(user, action) {
  if (typeof action.nonce !== 'string' || !/^[a-f\d-]{36}$/i.test(action.nonce)) {
    throw ApiError.badRequest('Confirmation expired or invalid');
  }
  try {
    await RevokedToken.create({
      jti: `ask-wovn:${action.nonce}`,
      user: user._id,
      expiresAt: new Date(action.exp * 1000),
    });
  } catch (error) {
    if (error?.code === 11000) throw ApiError.conflict('This change was already confirmed');
    throw error;
  }
}
// Verify the separate user confirmation and recheck target state before calling the existing account service.
export async function confirmAskWovnAction(user, token) {
  let action;
  try {
    action = jwt.verify(token, env.jwtSecret, {
      audience: 'ask-wovn-account-status',
      subject: String(user._id),
    });
  } catch {
    throw ApiError.badRequest('Confirmation expired or invalid');
  }
  if (action.kind !== 'propose_account_status') {
    if (!byRole[user.role]?.includes(action.kind) || !action.kind?.startsWith('propose_')) {
      throw ApiError.forbidden();
    }
    const { value: args, error } = schemas[action.kind].validate(action.args);
    if (error) throw ApiError.badRequest('Confirmation expired or invalid');
    await claimConfirmation(user, action);
    if (action.kind === 'propose_notifications_read') {
      if ((await countMyUnread(user._id)) !== action.expected?.unread) {
        throw ApiError.conflict('Notifications changed. Ask Wovn to review them again.');
      }
      await markAllAsRead(user._id);
      return {
        answer: 'Your notifications are now marked as read.',
        sources: ['/?notifications=open'],
      };
    }
    if (action.kind === 'propose_swap_request') {
      const options = await getSwapDestinations(user._id, args.term);
      if (options.currentGroup.groupNumber !== action.expected?.currentGroup) {
        throw ApiError.conflict('Your group changed. Ask Wovn to review the swap again.');
      }
      await createSwapRequest(user, args);
      return { answer: 'Your swap request was submitted.', sources: ['/swap-requests'] };
    }
    if (action.kind === 'propose_slot_change') {
      const options = await getSlotChangeOptions(user._id);
      if (String(options.schedule?._id) !== action.expected?.scheduleId) {
        throw ApiError.conflict('Your schedule changed. Ask Wovn to review the slot again.');
      }
      await createSlotChangeRequest(user, args);
      return {
        answer: 'Your slot-change request was submitted.',
        sources: ['/slot-change-requests'],
      };
    }
    if (action.kind === 'propose_schedule_ready') {
      await markReadyForReview(user, args.studentId, {
        termId: action.expected?.termId,
        version: action.expected?.version,
      });
      return { answer: 'The draft is ready for student review.', sources: ['/advising-students'] };
    }
    if (action.kind === 'propose_extra_hours_decision') {
      await decideExtraHoursRequest(user, args.requestId, {
        decision: args.decision,
        note: args.note,
      });
      return { answer: `The extra-hours request was ${args.decision}.`, sources: ['/extra-hours'] };
    }
    throw ApiError.badRequest('Confirmation expired or invalid');
  }
  if (user.role !== ROLES.ADMINISTRATOR) throw ApiError.forbidden();
  await claimConfirmation(user, action);
  if (!/^[a-fA-F0-9]{24}$/.test(action.targetId) || typeof action.isActive !== 'boolean') {
    throw ApiError.badRequest('Confirmation expired or invalid');
  }
  const target = await User.findById(action.targetId);
  if (!target) throw ApiError.notFound('User not found');
  if (
    target.isActive !== action.currentStatus ||
    (target.statusChangedAt?.toISOString() ?? null) !== action.statusChangedAt
  ) {
    throw ApiError.conflict('Account status changed. Ask Wovn to review it again.');
  }
  const updated = await setAccountStatus(user, action.targetId, action.isActive);
  return {
    answer: `${updated.fullName} is now ${updated.isActive ? 'active' : 'inactive'}.`,
    sources: ['/users'],
  };
}

// Log bounded agent progress with one trace ID and no question or result content.
function traceAskWovn(traceId, event, fields = {}) {
  if (!env.isTest) console.info('Ask Wovn trace:', JSON.stringify({ traceId, event, ...fields }));
}

// Ask the Python model for one decision, with a short timeout and no credential forwarding.
async function decide(messages, tools, role, traceId, step) {
  const body = JSON.stringify({
    version: 1,
    traceId,
    role,
    now: new Date().toISOString(),
    messages,
    tools,
  });
  const started = Date.now();
  traceAskWovn(traceId, 'model_request', {
    step,
    bytes: Buffer.byteLength(body),
    messages: messages.length,
    tools: tools.length,
  });
  let response;
  try {
    response = await fetch(`${env.aiUrl}/v1/turn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError';
    traceAskWovn(traceId, 'model_transport_error', {
      step,
      durationMs: Date.now() - started,
      code: timedOut ? 'ai_timeout' : 'ai_connection_error',
    });
    throw new ApiError(503, 'Ask Wovn is unavailable', {
      traceId,
      code: timedOut ? 'ai_timeout' : 'ai_connection_error',
      description: timedOut ? 'AI service request timed out' : 'Could not connect to AI service',
    });
  }
  if (!response.ok) {
    let upstream = {};
    try {
      upstream = await response.json();
    } catch {
      // The HTTP status still identifies an upstream failure when its body is not JSON.
    }
    const details = { traceId, aiServiceStatus: response.status };
    for (const key of ['error', 'provider', 'code', 'description']) {
      if (typeof upstream?.[key] === 'string') details[key] = upstream[key].slice(0, 300);
    }
    if (Number.isInteger(upstream?.status)) details.providerStatus = upstream.status;
    traceAskWovn(traceId, 'model_rejected', {
      step,
      durationMs: Date.now() - started,
      ...details,
    });
    throw new ApiError(503, 'Ask Wovn is unavailable', details);
  }
  try {
    const decision = await response.json();
    traceAskWovn(traceId, 'model_decision', {
      step,
      durationMs: Date.now() - started,
      type: decision?.type,
      tool: decision?.type === 'tool' ? decision.name : undefined,
      answerChars: decision?.type === 'answer' ? decision.content?.length : undefined,
    });
    return decision;
  } catch {
    traceAskWovn(traceId, 'model_invalid_response', { step, durationMs: Date.now() - started });
    throw new ApiError(503, 'Ask Wovn returned an invalid response', {
      traceId,
      code: 'invalid_ai_response',
    });
  }
}

// Run at most four bounded service queries or prepare one confirmation as the authenticated user.
export async function askWovn(user, question, history = [], traceId = randomUUID()) {
  const allowed = byRole[user.role];
  if (!allowed) throw ApiError.forbidden();
  traceAskWovn(traceId, 'request_started', { role: user.role, historyMessages: history.length });
  const tools = allowed.map((name) => ({ name, ...definitions[name] }));
  const messages = [
    ...history.map((item) => ({
      type: item.type === 'assistant' ? 'assistant_text' : 'user',
      content: item.content,
    })),
    { type: 'user', content: question },
  ];
  const sources = new Set();
  for (let step = 0; step < 5; step += 1) {
    const decision = await decide(messages, tools, user.role, traceId, step + 1);
    if (decision?.type === 'answer' && typeof decision.content === 'string') {
      if (!decision.content.trim()) {
        traceAskWovn(traceId, 'empty_answer', { step: step + 1, sources: sources.size });
        throw new ApiError(503, 'Ask Wovn returned an empty answer', {
          traceId,
          code: 'empty_model_answer',
          step: step + 1,
        });
      }
      traceAskWovn(traceId, 'request_completed', {
        step: step + 1,
        answerChars: decision.content.length,
        sources: sources.size,
      });
      return {
        answer: sources.size
          ? `${decision.content}\n\nSources: ${[...sources].map((path) => `[Open page](${path})`).join(', ')}`
          : decision.content,
        sources: [...sources],
      };
    }
    if (decision?.type !== 'tool' || !allowed.includes(decision.name) || step === 4) {
      traceAskWovn(traceId, 'invalid_decision', {
        step: step + 1,
        type: decision?.type,
        tool: decision?.name,
      });
      throw new ApiError(503, 'Ask Wovn could not complete this request', {
        traceId,
        code: 'invalid_model_decision',
        step: step + 1,
      });
    }
    const { value: args, error } = schemas[decision.name].validate(decision.arguments ?? {});
    if (error) {
      traceAskWovn(traceId, 'invalid_tool_arguments', {
        step: step + 1,
        tool: decision.name,
        issues: error.details.length,
      });
      messages.push({
        type: 'assistant',
        toolCall: {
          id: decision.id,
          name: decision.name,
          arguments:
            decision.arguments &&
            !Array.isArray(decision.arguments) &&
            typeof decision.arguments === 'object'
              ? decision.arguments
              : {},
        },
      });
      messages.push({
        type: 'tool',
        toolCallId: decision.id,
        content: JSON.stringify({
          error: 'invalid_arguments',
          details: error.details.map((detail) => detail.message),
        }),
      });
      continue;
    }
    if (decision.name === 'propose_account_status') {
      traceAskWovn(traceId, 'action_proposed', { step: step + 1, tool: decision.name });
      return proposeAccountStatus(user, args, [...sources]);
    }
    if (decision.name.startsWith('propose_')) {
      traceAskWovn(traceId, 'action_proposed', { step: step + 1, tool: decision.name });
      return proposeCommonAction(decision.name, user, args, [...sources]);
    }
    let result;
    try {
      result = await execute(decision.name, user, args);
    } catch (error) {
      traceAskWovn(traceId, 'tool_failed', {
        step: step + 1,
        tool: decision.name,
        errorType: error.name,
        statusCode: error.statusCode,
      });
      throw error;
    }
    const resultContent = JSON.stringify(result.data);
    traceAskWovn(traceId, 'tool_completed', {
      step: step + 1,
      tool: decision.name,
      bytes: Buffer.byteLength(resultContent),
      total: result.data?.meta?.total,
      pages: result.data?.meta?.pages,
    });
    sources.add(result.source);
    messages.push({
      type: 'assistant',
      toolCall: { id: decision.id, name: decision.name, arguments: args },
    });
    messages.push({ type: 'tool', toolCallId: decision.id, content: resultContent });
  }
  traceAskWovn(traceId, 'step_limit_reached');
  throw new ApiError(503, 'Ask Wovn could not complete this request', {
    traceId,
    code: 'step_limit_reached',
  });
}
