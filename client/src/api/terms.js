import http from './http';

// Retrieve every page so the update selector includes all created terms.
export async function getTerms() {
  const terms = [];
  let page = 1;
  let pages;
  do {
    const response = await http.get('/terms', { params: { page, limit: 100 } });
    terms.push(...response.data.data);
    pages = response.data.meta.pages;
    page += 1;
  } while (page <= pages);
  return terms;
}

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

// REQ-118: count every advising student's standing for this semester and email the probation warnings that are due.
// Returns { term, recorded, onProbation, reset, alreadyRecorded, warned: [{ studentId, email }], failed: [...] }.
export async function recordTermStandings(termId) {
  const response = await http.post(`/terms/${encodeURIComponent(termId)}/standings`);
  return response.data.data;
}
