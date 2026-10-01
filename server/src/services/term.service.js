import Term from '../models/Term.js';
import { ApiError } from '../utils/ApiError.js';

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
