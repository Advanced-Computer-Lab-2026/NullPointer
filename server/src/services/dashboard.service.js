import mongoose from 'mongoose';
import Student from '../models/Student.js';
import SwapRequest from '../models/SwapRequest.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { buildMeta } from '../utils/pagination.js';
import {
  ROLES,
  STUDENT_ROLES,
  BLOCKING_STEP_NONE,
  SWAP_REQUEST_STATUS,
  SLOT_CHANGE_STATUS,
  MANDATORY_REMOVAL_STATUS,
  EXTRA_HOURS_DECISION,
  SETTLEMENT_STATUS,
  GRADUATION_PLAN_STATUS,
  EXIT_EXAM_STATUS,
} from '../config/constants.js';

// Pending-work dashboard (REQ-122), Coordinator only. Owner: Omar Elhousseiny. Read only: workflowStatus and
// blockingStep are derived by recomputeWorkflowState and only read here.
// Queries: one for the students (User and advisor populated) and one per request type. No per-student queries.

export const STUDENT_TYPE_LABELS = Object.freeze({
  [ROLES.NORMAL_STUDENT]: 'Normal students',
  [ROLES.ADVISING_STUDENT]: 'Advising students',
});
export const UNASSIGNED_ADVISOR = 'none';

// Each request type: which stored status means "waiting for someone" and which means "done".
// `model` returns the registered model or null; GraduationPlan and ExitExamRequest are looked up by name, so a model
// that is not registered (e.g. in a test that does not import it) is skipped instead of failing.
const registered = (name) => () => mongoose.models[name] || null;
export const REQUEST_TYPES = Object.freeze([
  {
    key: 'swap',
    label: 'Group swaps',
    model: () => SwapRequest,
    awaiting: { status: SWAP_REQUEST_STATUS.OPEN },
    completed: { status: SWAP_REQUEST_STATUS.COMPLETED },
  },
  {
    key: 'slotChange',
    label: 'Slot-change requests',
    model: () => SlotChangeRequest,
    awaiting: { status: SLOT_CHANGE_STATUS.PENDING },
  },
  {
    key: 'mandatoryRemoval',
    label: 'Mandatory-course removals',
    model: () => MandatoryRemovalRequest,
    awaiting: { status: MANDATORY_REMOVAL_STATUS.PENDING },
  },
  {
    key: 'extraHours',
    label: 'Extra-hours decisions',
    model: () => ExtraHoursRequest,
    awaiting: { status: EXTRA_HOURS_DECISION.PENDING },
  },
  {
    key: 'settlement',
    label: 'Extra-hours settlements',
    model: () => ExtraHoursRequest,
    awaiting: {
      status: EXTRA_HOURS_DECISION.APPROVED,
      'settlement.status': {
        $in: [SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT],
      },
    },
    completed: { status: EXTRA_HOURS_DECISION.APPROVED, 'settlement.status': SETTLEMENT_STATUS.PAID },
    statusOf: (doc) => doc.settlement?.status ?? null,
  },
  {
    key: 'graduationPlan',
    label: 'Graduation plans',
    model: registered('GraduationPlan'),
    awaiting: { status: GRADUATION_PLAN_STATUS.SUBMITTED },
    completed: { status: GRADUATION_PLAN_STATUS.ACCEPTED },
  },
  {
    key: 'exitExam',
    label: 'Exit exams',
    model: registered('ExitExamRequest'),
    awaiting: { status: EXIT_EXAM_STATUS.PENDING },
  },
]);
export const REQUEST_TYPE_KEYS = REQUEST_TYPES.map((type) => type.key);

const activeRequestTypes = () => REQUEST_TYPES.filter((type) => type.model());

const isBlocked = (student) => Boolean(student.blockingStep) && student.blockingStep !== BLOCKING_STEP_NONE;
const matches = (doc, filter) =>
  Object.entries(filter).every(([path, expected]) => {
    const actual = path.split('.').reduce((value, part) => value?.[part], doc);
    return expected && expected.$in ? expected.$in.includes(actual) : actual === expected;
  });

// One query per request type: every awaiting or completed request, tagged with its type.
async function loadRequests(types) {
  const lists = await Promise.all(
    types.map(async (type) => {
      const conditions = [type.awaiting, type.completed].filter(Boolean);
      const docs = await type
        .model()
        .find(conditions.length > 1 ? { $or: conditions } : conditions[0])
        .select('student status settlement.status')
        .lean();
      return docs.map((doc) => ({
        student: String(doc.student),
        key: type.key,
        label: type.label,
        status: type.statusOf ? type.statusOf(doc) : doc.status,
        awaitingAction: matches(doc, type.awaiting),
      }));
    }),
  );
  return lists.flat();
}

// Every student with a student role, with its requests attached.
async function loadPendingWork() {
  const types = activeRequestTypes();
  const [students, requests] = await Promise.all([
    Student.find({})
      .select('studentId user advisor workflowStatus blockingStep')
      .populate('user', 'fullName role')
      .populate('advisor', 'fullName email')
      .lean(),
    loadRequests(types),
  ]);

  const byStudent = new Map();
  for (const request of requests) {
    if (!byStudent.has(request.student)) byStudent.set(request.student, []);
    byStudent.get(request.student).push(request);
  }

  const rows = students
    .filter((student) => STUDENT_ROLES.includes(student.user?.role))
    .map((student) => {
      const own = (byStudent.get(String(student._id)) || []).map(({ key, label, status, awaitingAction }) => ({
        key,
        label,
        status,
        awaitingAction,
      }));
      const advisor = student.advisor && student.advisor._id ? student.advisor : null;
      return {
        id: String(student._id),
        studentId: student.studentId,
        fullName: student.user.fullName ?? null,
        studentType: student.user.role,
        workflowStatus: student.workflowStatus ?? null,
        blockingStep: student.blockingStep ?? null,
        advisor: advisor ? { id: String(advisor._id), name: advisor.fullName ?? null, email: advisor.email ?? null } : null,
        requests: own,
        awaitingAction: own.filter((request) => request.awaitingAction).length,
        blocked: isBlocked(student),
      };
    });
  return { rows, types };
}

const countBy = (rows, keyOf) => {
  const counts = new Map();
  for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) || 0) + 1);
  return [...counts.entries()].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);
};

const sumAwaiting = (rows) => rows.reduce((sum, row) => sum + row.awaitingAction, 0);

/**
 * GET /api/dashboard/pending-work: totals and groupings by student type, request type and advisor.
 * @returns {Promise<{ totals: object, byStudentType: object[], byRequestType: object[], byAdvisor: object[] }>}
 */
export async function getPendingWorkSummary() {
  const { rows, types } = await loadPendingWork();
  const requests = rows.flatMap((row) => row.requests);

  const byStudentType = STUDENT_ROLES.map((key) => {
    const group = rows.filter((row) => row.studentType === key);
    return {
      key,
      label: STUDENT_TYPE_LABELS[key],
      students: group.length,
      blocked: group.filter((row) => row.blocked).length,
      awaitingAction: sumAwaiting(group),
      statuses: countBy(group, (row) => row.workflowStatus),
    };
  });

  const byRequestType = types.map(({ key, label }) => {
    const ofType = requests.filter((request) => request.key === key);
    const awaiting = ofType.filter((request) => request.awaitingAction).length;
    return { key, label, awaitingAction: awaiting, completed: ofType.length - awaiting };
  });

  // Advisors advise advising students only, so this grouping counts advising students; normal students have no advisor
  // and are not put in "Unassigned".
  const advisorGroups = new Map();
  for (const row of rows.filter((r) => r.studentType === ROLES.ADVISING_STUDENT)) {
    const id = row.advisor?.id ?? null;
    if (!advisorGroups.has(id)) {
      advisorGroups.set(id, {
        advisorId: id,
        name: row.advisor ? row.advisor.name : 'Unassigned',
        email: row.advisor ? row.advisor.email : null,
        students: 0,
        blocked: 0,
        awaitingAction: 0,
      });
    }
    const group = advisorGroups.get(id);
    group.students += 1;
    group.blocked += row.blocked ? 1 : 0;
    group.awaitingAction += row.awaitingAction;
  }
  const byAdvisor = [...advisorGroups.values()].sort((a, b) => {
    if (a.advisorId === null) return 1; // Unassigned last
    if (b.advisorId === null) return -1;
    return b.awaitingAction - a.awaitingAction || String(a.name).localeCompare(String(b.name));
  });

  return {
    totals: {
      students: rows.length,
      blocked: rows.filter((row) => row.blocked).length,
      awaitingAction: sumAwaiting(rows),
      completedSwaps: requests.filter((request) => request.key === 'swap' && !request.awaitingAction).length,
    },
    byStudentType,
    byRequestType,
    byAdvisor,
  };
}

/**
 * GET /api/dashboard/pending-work/students: the students behind the dashboard, filtered and paged.
 * `requestType` keeps students with at least one listed request (awaiting or completed) of that type.
 * `advisor` is an advisor's User id or 'none' (advising students without an advisor).
 * `blocked` / `awaiting` (booleans) and `q` (student ID or name, case-insensitive substring) are optional shortcuts.
 * @returns {Promise<{ items: object[], meta: object }>}
 */
export async function listPendingWorkStudents(query = {}, { page, limit }) {
  const { rows } = await loadPendingWork();
  const q = query.q?.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    // blocked=true / awaiting=true: the "Blocked" and "Requests awaiting action" tiles; q: student ID or name (plain text)
    if (query.blocked === true && !isBlocked(row)) return false;
    if (query.blocked === false && isBlocked(row)) return false;
    if (query.awaiting === true && !(row.awaitingAction > 0)) return false;
    if (query.awaiting === false && row.awaitingAction > 0) return false;
    if (q && !`${row.studentId ?? ''} ${row.fullName ?? ''}`.toLowerCase().includes(q)) return false;
    if (query.studentType && row.studentType !== query.studentType) return false;
    if (query.workflowStatus && row.workflowStatus !== query.workflowStatus) return false;
    if (query.blockingStep === BLOCKING_STEP_NONE) {
      if (isBlocked(row)) return false; // 'none' = not blocked: missing, null or 'none'
    } else if (query.blockingStep && row.blockingStep !== query.blockingStep) return false;
    if (query.requestType && !row.requests.some((request) => request.key === query.requestType)) return false;
    if (query.advisor === UNASSIGNED_ADVISOR) {
      if (row.studentType !== ROLES.ADVISING_STUDENT || row.advisor) return false;
    } else if (query.advisor && row.advisor?.id !== query.advisor) return false;
    return true;
  });
  filtered.sort((a, b) => b.awaitingAction - a.awaitingAction || String(a.studentId).localeCompare(String(b.studentId)));

  const items = filtered.slice((page - 1) * limit, page * limit).map(({ blocked, ...item }) => item); // eslint-disable-line no-unused-vars
  return { items, meta: buildMeta({ page, limit, total: filtered.length }) };
}
