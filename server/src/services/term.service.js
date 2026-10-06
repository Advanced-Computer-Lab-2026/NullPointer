import Term from '../models/Term.js';
import { ApiError } from '../utils/ApiError.js';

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
  return Term.create(termData);
}

// Atomically updates supplied fields, validates them, and preserves omitted term values.
export async function updateTerm(termId, termChanges) {
  const term = await Term.findByIdAndUpdate(
    termId,
    { $set: termChanges },
    { returnDocument: 'after', runValidators: true },
  );
  if (!term) throw ApiError.notFound('Academic term not found');
  return term;
}
