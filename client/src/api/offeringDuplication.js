import http from './http';

// REQ-024: duplicates draft offerings from one existing academic term into another.
export async function duplicateOfferings({ sourceTermId, targetTermId }) {
  const response = await http.post('/offering-duplication', { sourceTermId, targetTermId });
  return response.data.data;
}
