import http from './http';

// Read a single page of offerings in the selected academic term.
export async function listOfferings({ term, page = 1, limit = 10 }) {
  const response = await http.get('/offerings', { params: { term, page, limit } });
  return { offerings: response.data.data, meta: response.data.meta };
}

// Load the selected offering's populated catalogue, term and teaching slots.
export async function getOffering(offeringId) {
  const response = await http.get(`/offerings/${encodeURIComponent(offeringId)}`);
  return response.data.data.offering;
}

// Creates an offering through the shared authenticated HTTP client.
export async function createOffering(payload) {
  const response = await http.post('/offerings', payload);
  return response.data.data.offering;
}
