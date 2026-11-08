import Term from '../models/Term.js';
import { ApiError } from '../utils/ApiError.js';
import { termDateIssues } from '../utils/termDates.js';

// List every term without deadline filtering, using a deterministic order across pages.
export async function listTerms({ page, limit }) {
  const [items, total] = await Promise.all([
    Term.find({})
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Term.countDocuments({}),
  ]);
  return { items, meta: { page, limit, total, pages: Math.ceil(total / limit) } };
}

// Persists a validated term; the unique index prevents duplicate year/season pairs.
export async function createTerm(termData) {
  const issues = termDateIssues(termData);
  if (issues.length > 0) throw ApiError.badRequest('Validation failed', issues);
  return Term.create(termData);
}

// Atomically updates supplied fields, validates them, and preserves omitted term values.
export async function updateTerm(termId, termChanges) {
  const existing = await Term.findById(termId).lean();
  if (!existing) throw ApiError.notFound('Academic term not found');

  const issues = termDateIssues({ ...existing, ...termChanges });
  if (issues.length > 0) throw ApiError.badRequest('Validation failed', issues);

  const term = await Term.findOneAndUpdate(
    { _id: termId, updatedAt: existing.updatedAt },
    { $set: termChanges },
    { returnDocument: 'after', runValidators: true },
  );
  if (!term)
    throw ApiError.conflict('This term was changed by someone else. Reload it and try again.');
  return term;
}
