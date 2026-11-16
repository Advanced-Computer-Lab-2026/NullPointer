import http from './http';

// Read a single page of offerings in the selected academic term, optionally matching a course code or name.
export async function listOfferings({ term, page = 1, limit = 10, search = '' }) {
  const params = { term, page, limit };
  if (search.trim()) params.search = search.trim();
  const response = await http.get('/offerings', { params });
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

// REQ-025: changes an offering's instructors and/or eligible groups; returns the updated offering.
export async function updateOffering(offeringId, changes) {
  const response = await http.patch(`/offerings/${encodeURIComponent(offeringId)}`, changes);
  return response.data.data.offering;
}

// REQ-025: changes one slot of an offering; returns the whole updated offering.
export async function updateSlot(offeringId, slotId, changes) {
  const response = await http.patch(
    `/offerings/${encodeURIComponent(offeringId)}/slots/${encodeURIComponent(slotId)}`,
    changes,
  );
  return response.data.data.offering;
}

// REQ-025: adds one slot to an offering; returns the whole updated offering.
export async function addSlot(offeringId, slot) {
  const response = await http.post(`/offerings/${encodeURIComponent(offeringId)}/slots`, slot);
  return response.data.data.offering;
}
