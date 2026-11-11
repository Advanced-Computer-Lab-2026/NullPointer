import Course from '../models/Course.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { CODE_COLLATION, codeKey } from '../utils/courseCode.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { startOfLocalDay, startOfNextLocalDay } from '../utils/localDay.js';
import { paginate } from '../utils/pagination.js';
import { ROLES } from '../config/constants.js';

// REQ-065 to 067: the Coordinator's list of mandatory-course removal requests, with search and filters.
// Kept in its own file so it never conflicts with mandatoryRemoval.service.js (the advisor's request, REQ-064).

const idOf = (value) => String(value?._id ?? value ?? '');

const LIST_POPULATE = [
  {
    path: 'student',
    select: 'studentId user',
    populate: { path: 'user', select: 'fullName email' },
  },
  { path: 'term', select: 'academicYear season' },
  { path: 'requestedBy', select: 'fullName email' },
];

// A course code is found however it is typed: "CSEN 301", "csen301" and "CSEN  301" all match "CSEN 301".
const looseCodePattern = (text) =>
  new RegExp(
    escapeRegex(text)
      .replace(/\s+/g, '\\s*')
      .replace(/([A-Za-z])(?=\d)|(\d)(?=[A-Za-z])/g, '$&\\s*'),
    'i',
  );

// REQ-066: one search box for a student ID, a course code, or the requesting Advisor's name or GUC email (part of any).
async function searchFilter(text) {
  const plain = new RegExp(escapeRegex(text), 'i');
  const [students, advisors] = await Promise.all([
    Student.find({ studentId: plain }, '_id').lean(),
    User.find({ role: ROLES.ADVISOR, $or: [{ fullName: plain }, { email: plain }] }, '_id').lean(),
  ]);
  return {
    $or: [
      { courseCode: looseCodePattern(text) },
      { student: { $in: students.map((student) => student._id) } },
      { requestedBy: { $in: advisors.map((advisor) => advisor._id) } },
    ],
  };
}

function presentListed(request, courseNames) {
  return {
    id: idOf(request),
    status: request.status,
    reason: request.reason,
    note: request.note,
    decisionNote: request.decisionNote ?? null,
    courseCode: request.courseCode,
    courseName: courseNames.get(codeKey(request.courseCode)) ?? null,
    student: {
      studentId: request.student?.studentId ?? '',
      fullName: request.student?.user?.fullName ?? '',
    },
    advisor: request.requestedBy
      ? {
          id: idOf(request.requestedBy),
          fullName: request.requestedBy.fullName ?? '',
          email: request.requestedBy.email ?? '',
        }
      : null,
    term: request.term
      ? { id: idOf(request.term), label: `${request.term.season} ${request.term.academicYear}` }
      : null,
    createdAt: request.createdAt ?? null,
    decidedAt: request.decidedAt ?? null,
  };
}

// GET (Coordinator): one page of removal requests, newest first. Everything optional, and the filters combine:
//   q                      REQ-066 search: student ID, course code, or the Advisor's name or GUC email
//   advisorId              REQ-067 the Advisor who sent the request
//   status                 REQ-067 pending, approved or rejected
//   dateFrom, dateTo       REQ-067 the day it was submitted ("YYYY-MM-DD", Cairo days, both included)
export async function listRemovalRequests(viewer, query, { page, limit }) {
  if (viewer.role !== ROLES.COORDINATOR) {
    throw ApiError.forbidden('Only a Coordinator can see the removal requests');
  }

  const filter = {};
  const { q, advisorId, status, dateFrom, dateTo } = query;
  if (advisorId) filter.requestedBy = advisorId;
  if (status) filter.status = status;
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom) filter.createdAt.$gte = startOfLocalDay(dateFrom);
    if (dateTo) filter.createdAt.$lt = startOfNextLocalDay(dateTo);
  }
  const text = String(q ?? '').trim();
  if (text) Object.assign(filter, await searchFilter(text));

  const { items, meta } = await paginate(MandatoryRemovalRequest, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    populate: LIST_POPULATE,
  });
  if (!items.length) return { items: [], meta };

  // the course names, for the courses on this page only
  const courses = await Course.find({ code: { $in: [...new Set(items.map((item) => item.courseCode))] } }, 'code name', {
    collation: CODE_COLLATION,
  }).lean();
  const courseNames = new Map(courses.map((course) => [codeKey(course.code), course.name]));
  return { items: items.map((item) => presentListed(item, courseNames)), meta };
}
