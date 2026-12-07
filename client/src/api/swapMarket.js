import http from './http';

// Sprint 3, Smart Swap Marketplace: the Coordinator's view (SM-08) and the normal student's pages (below).

// The terms to pick from, newest first: [{ _id, academicYear, season, swapDeadline, termStart }].
export async function listSwapMarketTerms() {
  const response = await http.get('/swap-market/terms');
  return response.data.data;
}

// Per-group demand and the term totals: { term, totals, groups, lastSweepAt }.
export async function getSwapMarketOverview(term) {
  const response = await http.get('/swap-market/overview', { params: { term } });
  return response.data.data;
}

// The term's matches, newest first: { items, meta }. params: { term, status, type, page }.
export async function listSwapMatches(params) {
  const response = await http.get('/swap-market/matches', { params });
  return response.data.data;
}

// Runs matching for the term now: { created, completed, closed }.
export async function runSwapMatching(term) {
  const response = await http.post('/swap-market/run', { term });
  return response.data.data;
}

// ---- Normal students (SM-01, SM-02, SM-04, SM-07) ----

// The groups the student may rank in a term and what blocks joining:
// { term, deadlinePassed, scheduleProcessed, hasOpenSwapRequest, activeEntryId, currentGroup, destinations }.
export async function getEligibleSwapGroups(term) {
  const response = await http.get('/swap-market/eligible-groups', { params: { term } });
  return response.data.data;
}

// My entry (the active one, otherwise the latest), or null when I never joined. params: { term } (optional).
export async function getMySwapEntry(params = {}) {
  const response = await http.get('/swap-market/entries/me', { params });
  return response.data.data;
}

// Joins the marketplace: { term, preferences: [{ templateId, autoAccept }] }, most wanted first.
export async function joinSwapMarket(body) {
  const response = await http.post('/swap-market/entries', body);
  return response.data.data;
}

// Replaces the ranked groups of my searching entry: { preferences }.
export async function updateMySwapEntry(body) {
  const response = await http.patch('/swap-market/entries/me', body);
  return response.data.data;
}

// Leaves the marketplace (cancels a pending match for everyone).
export async function withdrawMySwapEntry() {
  const response = await http.post('/swap-market/entries/me/withdraw', {});
  return response.data.data;
}

// One of my matches with both timetables.
export async function getMySwapMatch(id) {
  const response = await http.get(`/swap-market/matches/${id}`);
  return response.data.data;
}

// Confirms my part of a match; the last confirmation moves everyone.
export async function confirmSwapMatch(id) {
  const response = await http.post(`/swap-market/matches/${id}/confirm`);
  return response.data.data;
}

// Declines a match: { keepSearching } keeps me in the marketplace.
export async function declineSwapMatch(id, body) {
  const response = await http.post(`/swap-market/matches/${id}/decline`, body);
  return response.data.data;
}
