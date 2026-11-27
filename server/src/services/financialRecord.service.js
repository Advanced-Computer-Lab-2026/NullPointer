import mongoose from 'mongoose';
import FinancialRecord from '../models/FinancialRecord.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import Student from '../models/Student.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { buildMeta } from '../utils/pagination.js';
import { toCsv } from '../utils/csvExport.js';
import { ApiError } from '../utils/ApiError.js';
import { localDateIn } from './calendarEvents.js';
import { FINANCIAL_RECORD_STATUS, PAYMENT_METHODS, SETTLEMENT_OPTIONS } from '../config/constants.js';

// Extra-hours financial records list, search and filters (REQ-098/099/100), details (REQ-101), export (REQ-127). Owner: Omar Elhousseiny.
// Read-only: records are written by the settlement flow (payment.service.js, settlement.service.js).

const FULL_ID = /^[a-f\d]{24}$/i;
const ID_FRAGMENT = /^[a-f\d]{4,24}$/i;

const REVERSED = [FINANCIAL_RECORD_STATUS.REFUNDED, FINANCIAL_RECORD_STATUS.CANCELLED];

/**
 * The record's relevant date, the ONLY place it is defined (relevantDateOf below is its JS twin, tested to agree):
 * refunded or cancelled -> reversal.at; paid -> paidAt; otherwise (or when that field is missing) createdAt.
 */
export const RELEVANT_DATE = {
  $cond: [
    { $in: ['$status', REVERSED] },
    { $ifNull: ['$reversal.at', '$createdAt'] },
    {
      $cond: [{ $eq: ['$status', FINANCIAL_RECORD_STATUS.PAID] }, { $ifNull: ['$paidAt', '$createdAt'] }, '$createdAt'],
    },
  ],
};

/**
 * The same rule as RELEVANT_DATE for one record already loaded in JS (the details page, REQ-101).
 * Keep the two in step: the tests check both on the same fixtures.
 */
export function relevantDateOf(record) {
  if (REVERSED.includes(record.status)) return record.reversal?.at ?? record.createdAt;
  if (record.status === FINANCIAL_RECORD_STATUS.PAID) return record.paidAt ?? record.createdAt;
  return record.createdAt;
}

// Short request ID shown in the list: the last 8 hex characters of the request _id, upper case.
export const requestCode = (id) => (id ? String(id).slice(-8).toUpperCase() : null);

/**
 * REQ-099: the $or for the search text. A record matches when q is part of its student's GUC ID (studentIds,
 * found beforehand), its transaction or deferred-charge reference, or (hex-like q only) its request ID:
 * a full 24-hex id exactly, or a 4-24 hex fragment at the end of the id.
 * @returns {object|null} null when q is empty
 */
export function buildSearchFilter(q, studentIds = []) {
  const text = typeof q === 'string' ? q.trim() : '';
  if (!text) return null;
  const pattern = { $regex: escapeRegex(text), $options: 'i' };
  const or = [];
  if (studentIds.length) or.push({ student: { $in: studentIds } });
  if (FULL_ID.test(text)) {
    or.push({ request: new mongoose.Types.ObjectId(text) });
  } else if (ID_FRAGMENT.test(text)) {
    or.push({
      $expr: { $regexMatch: { input: { $toString: '$request' }, regex: `${escapeRegex(text)}$`, options: 'i' } },
    });
  }
  or.push({ transactionRef: pattern }, { deferredChargeRef: pattern });
  return { $or: or };
}

/**
 * The stages shared by the list and the export (REQ-098/099/100/127): search, option and status filters,
 * relevantDate, the date range on it, newest first. The list adds a $facet page, the export a $limit.
 * @param {{ q?: string, option?: string, status?: string, from?: Date, to?: Date }} query (already validated)
 * @param {Array} studentIds Student _ids whose GUC ID matches q
 */
export function buildFinancialRecordStages(query = {}, studentIds = []) {
  const match = {};
  if (query.option) match.option = query.option;
  if (query.status) match.status = query.status;
  const search = buildSearchFilter(query.q, studentIds);
  if (search) Object.assign(match, search);

  const stages = [{ $match: match }, { $addFields: { relevantDate: RELEVANT_DATE } }];
  if (query.from || query.to) {
    const range = {};
    if (query.from) range.$gte = new Date(query.from);
    if (query.to) range.$lte = new Date(query.to);
    stages.push({ $match: { relevantDate: range } });
  }
  stages.push({ $sort: { relevantDate: -1, _id: -1 } });
  return stages;
}

/**
 * The whole list aggregation: buildFinancialRecordStages, then one page and the total in a $facet.
 * @param {{ q?: string, option?: string, status?: string, from?: Date, to?: Date }} query (already validated)
 * @param {{ page: number, limit: number }} paging
 * @param {Array} studentIds Student _ids whose GUC ID matches q
 */
export function buildFinancialRecordPipeline(query = {}, { page, limit }, studentIds = []) {
  return [
    ...buildFinancialRecordStages(query, studentIds),
    { $facet: { items: [{ $skip: (page - 1) * limit }, { $limit: limit }], total: [{ $count: 'count' }] } },
  ];
}

// Student _ids whose GUC ID contains q (REQ-099); no query when q is empty.
async function matchingStudentIds(q) {
  const text = typeof q === 'string' ? q.trim() : '';
  if (!text) return [];
  const students = await Student.find({ studentId: { $regex: escapeRegex(text), $options: 'i' } }).select('_id').lean();
  return (students ?? []).map((s) => s._id);
}

const byId = (docs) => new Map((docs ?? []).map((doc) => [String(doc._id), doc]));
const uniqueIds = (rows, key) => [...new Set(rows.map((row) => row[key]).filter(Boolean).map(String))];

// One batched lookup each for the rows' students (with their user's name) and requests.
async function loadRelated(rows, requestFields) {
  const studentIds = uniqueIds(rows, 'student');
  const requestIds = uniqueIds(rows, 'request');
  const [students, requests] = await Promise.all([
    studentIds.length
      ? Student.find({ _id: { $in: studentIds } }).select('studentId user').populate('user', 'fullName').lean()
      : [],
    requestIds.length && requestFields
      ? ExtraHoursRequest.find({ _id: { $in: requestIds } }).select(requestFields).lean()
      : [],
  ]);
  return { students: byId(students), requests: byId(requests) };
}

const referenceTypeOf = (row) => {
  if (row.transactionRef) return 'transaction';
  if (row.deferredChargeRef) return 'deferred_charge';
  return null;
};

const toItem = (row, students, requests) => {
  const student = row.student ? students.get(String(row.student)) : null;
  const extraHours = row.request ? requests.get(String(row.request)) : null;
  return {
    id: String(row._id),
    // A missing Student or User gives nulls (the record keeps its student id), never an error.
    student: row.student
      ? { id: String(row.student), studentId: student?.studentId ?? null, fullName: student?.user?.fullName ?? null }
      : null,
    request: row.request
      ? { id: String(row.request), code: requestCode(row.request), totalHours: extraHours?.totalHours ?? null }
      : null,
    amount: row.amount,
    option: row.option,
    method: row.method ?? null,
    status: row.status,
    reference: row.transactionRef ?? row.deferredChargeRef ?? null,
    referenceType: referenceTypeOf(row),
    transactionRef: row.transactionRef ?? null,
    deferredChargeRef: row.deferredChargeRef ?? null,
    relevantDate: row.relevantDate,
    createdAt: row.createdAt,
  };
};

/**
 * REQ-098/099/100: one page of financial records, newest relevant date first.
 * @returns {Promise<{ items: object[], meta: { page, limit, total, pages } }>}
 */
export async function listFinancialRecords(query = {}, { page, limit }) {
  const pipeline = buildFinancialRecordPipeline(query, { page, limit }, await matchingStudentIds(query.q));
  const [result] = await FinancialRecord.aggregate(pipeline);
  const rows = result?.items ?? [];
  const total = result?.total?.[0]?.count ?? 0;
  const { students, requests } = await loadRelated(rows, 'totalHours');
  return { items: rows.map((row) => toItem(row, students, requests)), meta: buildMeta({ page, limit, total }) };
}

// REQ-127: an export holds at most this many rows (newest relevant date first), so one request cannot load the whole
// collection. Longer results are cut silently (the oldest rows are left out); narrow the filters to export older ones.
export const EXPORT_ROW_LIMIT = 5000;

const OPTION_LABELS = { [SETTLEMENT_OPTIONS.PAY_NOW]: 'Pay now', [SETTLEMENT_OPTIONS.NEXT_INSTALLMENT]: 'Next installment' };
const METHOD_LABELS = { [PAYMENT_METHODS.WALLET]: 'Wallet', [PAYMENT_METHODS.GATEWAY]: 'Card (online)' };
const REFERENCE_TYPE_LABELS = { transaction: 'Transaction', deferred_charge: 'Deferred charge' };
const capitalise = (value) => {
  const text = String(value ?? '');
  return text ? text[0].toUpperCase() + text.slice(1) : '';
};

const exportColumns = (students) => [
  { header: 'Date', value: (row) => (row.relevantDate ? localDateIn(row.relevantDate) : '') },
  { header: 'Student ID', value: (row) => (row.student ? students.get(String(row.student))?.studentId ?? '' : '') },
  {
    header: 'Student name',
    value: (row) => (row.student ? students.get(String(row.student))?.user?.fullName ?? '' : ''),
  },
  { header: 'Request ID', value: (row) => requestCode(row.request) ?? '' },
  { header: 'Amount (EGP)', value: (row) => row.amount },
  { header: 'Settlement option', value: (row) => OPTION_LABELS[row.option] ?? capitalise(row.option) },
  { header: 'Method', value: (row) => METHOD_LABELS[row.method] ?? '' },
  { header: 'Status', value: (row) => capitalise(row.status) },
  { header: 'Reference type', value: (row) => REFERENCE_TYPE_LABELS[referenceTypeOf(row)] ?? '' },
  { header: 'Reference', value: (row) => row.transactionRef ?? row.deferredChargeRef ?? '' },
];

/**
 * REQ-127: every record matching the list filters (same stages as listFinancialRecords), newest first, as CSV.
 * Capped at EXPORT_ROW_LIMIT rows.
 * @param {{ q?: string, option?: string, status?: string, from?: Date, to?: Date }} query (already validated)
 * @param {Date} [now] used for the file name's date
 * @returns {Promise<{ fileName: string, csv: string }>}
 */
export async function exportFinancialRecords(query = {}, now = new Date()) {
  const stages = buildFinancialRecordStages(query, await matchingStudentIds(query.q));
  const rows = (await FinancialRecord.aggregate([...stages, { $limit: EXPORT_ROW_LIMIT }])) ?? [];
  const { students } = await loadRelated(rows, null);
  return {
    fileName: `financial-records-${localDateIn(now)}.csv`,
    csv: toCsv(exportColumns(students), rows),
  };
}

const userSummary = (user) =>
  user && user._id
    ? { id: String(user._id), fullName: user.fullName ?? null, email: user.email ?? null, role: user.role ?? null }
    : null;

const termSummary = (term) =>
  term && term._id ? { id: String(term._id), label: `${term.academicYear ?? ''} ${term.season ?? ''}`.trim() } : null;

const requestDetails = (id, request) =>
  id
    ? {
        id: String(id),
        code: requestCode(id),
        totalHours: request?.totalHours ?? null,
        totalCost: request?.totalCost ?? null,
        decision: request?.status ?? null,
        settlementStatus: request?.settlement?.status ?? null,
        courses: (request?.courses ?? []).map((c) => ({
          courseCode: c.courseCode,
          courseName: c.course?.name ?? null, // from the catalogue on the details page only; null otherwise
          hours: c.hours,
          isRepeat: c.isRepeat,
          subtotal: c.subtotal,
        })),
        term: termSummary(request?.term),
      }
    : null;

const byNewest = (a, b) => new Date(b.relevantDate) - new Date(a.relevantDate) || String(b.id).localeCompare(String(a.id));

/**
 * REQ-101: one financial record with its student, request, reversal and the request's other attempts.
 * A missing student, user, request, term or reversal user gives nulls, never an error.
 * @param {string} id FinancialRecord _id (validated as 24 hex)
 * @returns {Promise<object>} the record
 * @throws {ApiError} 404 when no record has this id
 */
export async function getFinancialRecord(id) {
  const record = await FinancialRecord.findById(id)
    .populate({ path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName email' } })
    .populate('reversal.by', 'fullName email role')
    .lean();
  if (!record) throw ApiError.notFound('Financial record not found');

  const requestId = record.request?._id ?? record.request ?? null;
  const [request, others] = await Promise.all([
    requestId
      ? ExtraHoursRequest.findById(requestId)
          .select('totalHours totalCost status settlement courses term')
          .populate('term', 'academicYear season')
          .populate('courses.course', 'name')
          .lean()
      : null,
    requestId
      ? FinancialRecord.find({ request: requestId, _id: { $ne: record._id } })
          .select('status amount method transactionRef deferredChargeRef paidAt reversal createdAt')
          .lean()
      : [],
  ]);

  const student = record.student && record.student._id ? record.student : null;
  const installment = record.installment ?? {};
  const reversal = record.reversal ?? null;
  return {
    id: String(record._id),
    status: record.status,
    amount: record.amount,
    option: record.option,
    method: record.method ?? null,
    reference: record.transactionRef ?? record.deferredChargeRef ?? null,
    referenceType: referenceTypeOf(record),
    transactionRef: record.transactionRef ?? null,
    deferredChargeRef: record.deferredChargeRef ?? null,
    relevantDate: relevantDateOf(record),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt ?? null,
    paidAt: record.paidAt ?? null,
    failureReason: record.failureReason ?? null,
    installment:
      installment.label || installment.dueDate
        ? { label: installment.label ?? null, dueDate: installment.dueDate ?? null }
        : null,
    reversal: reversal
      ? {
          at: reversal.at ?? null,
          reason: reversal.reason ?? null,
          by: userSummary(reversal.by),
          walletTransactionId: reversal.walletTransaction ? String(reversal.walletTransaction) : null,
        }
      : null,
    student: student
      ? {
          id: String(student._id),
          studentId: student.studentId ?? null,
          fullName: student.user?.fullName ?? null,
          email: student.user?.email ?? null,
        }
      : null,
    request: requestDetails(requestId, request),
    // The request's other attempts, newest first (e.g. a failed card payment before the successful retry).
    otherAttempts: (others ?? [])
      .map((other) => ({
        id: String(other._id),
        status: other.status,
        amount: other.amount,
        method: other.method ?? null,
        reference: other.transactionRef ?? other.deferredChargeRef ?? null,
        relevantDate: relevantDateOf(other),
      }))
      .sort(byNewest),
  };
}
