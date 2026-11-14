import ExitExamRequest from '../models/ExitExamRequest.js';
import Student from '../models/Student.js';
import { EXIT_EXAM_STATUS } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/pagination.js';

// REQ-115: an advising student sees the status and the Coordinator's response of their own exit-exam requests.
// Read-only; creating and deciding requests is REQ-108 and 109 (Zeiad).

const idOf = (value) => String(value?._id ?? value ?? '');

const POPULATE = [
  { path: 'advisor', select: 'fullName' },
  { path: 'decidedBy', select: 'fullName' },
  { path: 'history.by', select: 'fullName role' },
];

const person = (user) => (user?.fullName ? { fullName: user.fullName, role: user.role ?? null } : null);

// One request as the student sees it. `decision` is null while the Coordinator has not decided.
export function presentExitExamRequest(doc) {
  const r = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const decided = r.status !== EXIT_EXAM_STATUS.PENDING;
  return {
    id: idOf(r._id),
    courseCode: r.courseCode,
    reason: r.reason,
    status: r.status,
    requestedAt: r.createdAt ?? null,
    advisor: r.advisor?.fullName ?? null,
    decision: decided
      ? { by: r.decidedBy?.fullName ?? null, at: r.decidedAt ?? null, note: r.responseNote ?? '' }
      : null,
    // oldest first
    history: [...(r.history ?? [])]
      .map((h) => ({ status: h.status, at: h.at ?? null, by: person(h.by), note: h.note ?? '' }))
      .sort((a, b) => new Date(a.at ?? 0) - new Date(b.at ?? 0)),
  };
}

const ownStudentId = async (viewer) => {
  const own = await Student.findOne({ user: viewer._id }, '_id').lean();
  return own?._id ?? null;
};

// GET: the logged-in student's own requests, newest first. Optional filter: status.
export async function listMine(viewer, { status }, { page, limit }) {
  const studentId = await ownStudentId(viewer);
  if (!studentId) return { items: [], meta: { page, limit, total: 0, pages: 0 } };

  const filter = { student: studentId, ...(status ? { status } : {}) };
  const { items, meta } = await paginate(ExitExamRequest, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    populate: POPULATE,
  });
  return { items: items.map(presentExitExamRequest), meta };
}

// GET one: a request that is not the student's own answers 404.
export async function getMine(viewer, id) {
  const studentId = await ownStudentId(viewer);
  const request = studentId
    ? await ExitExamRequest.findOne({ _id: id, student: studentId }).populate(POPULATE).lean()
    : null;
  if (!request) throw ApiError.notFound('This exit-exam request was not found');
  return presentExitExamRequest(request);
}
