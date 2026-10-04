import http from './http';

// Create a term through the shared authenticated HTTP client.
export async function createTerm(payload) {
  const response = await http.post('/terms', payload);
  return response.data.data.term;
}

// Send only selected changes and return the persisted term snapshot.
export async function updateTerm(termId, payload) {
  const response = await http.patch(`/terms/${encodeURIComponent(termId)}`, payload);
  return response.data.data.term;
}
