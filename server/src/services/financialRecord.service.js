import mongoose from 'mongoose';
import FinancialRecord from '../models/FinancialRecord.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import Student from '../models/Student.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { buildMeta } from '../utils/pagination.js';
import { FINANCIAL_RECORD_STATUS } from '../config/constants.js';

// Extra-hours financial records list, search and filters (REQ-098/099/100). Owner: Omar Elhousseiny.
// Read-only: records are written by the settlement flow (payment.service.js, settlement.service.js).

const FULL_ID = /^[a-f\d]{24}$/i;
const ID_FRAGMENT = /^[a-f\d]{4,24}$/i;

/**
 * The record's relevant date, the ONLY place it is defined:
 * refunded or cancelled -> reversal.at; paid -> paidAt; otherwise (or when that field is missing) createdAt.
 */
export const RELEVANT_DATE = {
  $cond: [
    { $in: ['$status', [FINANCIAL_RECORD_STATUS.REFUNDED, FINANCIAL_RECORD_STATUS.CANCELLED]] },
    { $ifNull: ['$reversal.at', '$createdAt'] },
    {
      $cond: [{ $eq: ['$status', FINANCIAL_RECORD_STATUS.PAID] }, { $ifNull: ['$paidAt', '$createdAt'] }, '$createdAt'],
    },
  ],
};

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
 * The whole aggregation: search, option and status filters, relevantDate, the date range on it,
 * newest first, then one page and the total in a $facet.
 * @param {{ q?: string, option?: string, status?: string, from?: Date, to?: Date }} query (already validated)
 * @param {{ page: number, limit: number }} paging
 * @param {Array} studentIds Student _ids whose GUC ID matches q
 */
export function buildFinancialRecordPipeline(query = {}, { page, limit }, studentIds = []) {
  const match = {};
  if (query.option) match.option = query.option;
  if (query.status) match.status = query.status;
  const search = buildSearchFilter(query.q, studentIds);
  if (search) Object.assign(match, search);

  const pipeline = [{ $match: match }, { $addFields: { relevantDate: RELEVANT_DATE } }];
  if (query.from || query.to) {
    const range = {};
    if (query.from) range.$gte = new Date(query.from);
    if (query.to) range.$lte = new Date(query.to);
    pipeline.push({ $match: { relevantDate: range } });
  }
  pipeline.push(
    { $sort: { relevantDate: -1, _id: -1 } },
    { $facet: { items: [{ $skip: (page - 1) * limit }, { $limit: limit }], total: [{ $count: 'count' }] } },
  );
  return pipeline;
}

const byId = (docs) => new Map(docs.map((doc) => [String(doc._id), doc]));
const uniqueIds = (rows, key) => [...new Set(rows.map((row) => row[key]).filter(Boolean).map(String))];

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
  const text = typeof query.q === 'string' ? query.q.trim() : '';
  const matchingStudents = text
    ? await Student.find({ studentId: { $regex: escapeRegex(text), $options: 'i' } }).select('_id').lean()
    : [];

  const pipeline = buildFinancialRecordPipeline(query, { page, limit }, matchingStudents.map((s) => s._id));
  const [result] = await FinancialRecord.aggregate(pipeline);
  const rows = result?.items ?? [];
  const total = result?.total?.[0]?.count ?? 0;

  const studentIds = uniqueIds(rows, 'student');
  const requestIds = uniqueIds(rows, 'request');
  const [students, requests] = await Promise.all([
    studentIds.length
      ? Student.find({ _id: { $in: studentIds } }).select('studentId user').populate('user', 'fullName').lean()
      : [],
    requestIds.length ? ExtraHoursRequest.find({ _id: { $in: requestIds } }).select('totalHours').lean() : [],
  ]);

  const studentMap = byId(students ?? []);
  const requestMap = byId(requests ?? []);
  return { items: rows.map((row) => toItem(row, studentMap, requestMap)), meta: buildMeta({ page, limit, total }) };
}
