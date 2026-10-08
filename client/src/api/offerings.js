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

// REQ-026: deletes a whole offering. Returns the deleted offering's id.
export async function deleteOffering(offeringId) {
  const response = await http.delete(`/offerings/${encodeURIComponent(offeringId)}`);
  return response.data.data.offeringId;
}

// REQ-026: deletes one slot. Returns the updated offering.
export async function deleteSlot(offeringId, slotId) {
  const response = await http.delete(
    `/offerings/${encodeURIComponent(offeringId)}/slots/${encodeURIComponent(slotId)}`,
  );
  return response.data.data.offering;
}

// publishes or unpublishes an offering and returns it with its new status.
export async function setPublication(offeringId, isPublished) {
  const response = await http.patch(
    `/offerings/${encodeURIComponent(offeringId)}/publication`,
    { isPublished },
  );
  return response.data.data.offering;
}
