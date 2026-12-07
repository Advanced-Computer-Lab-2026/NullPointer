import http from './http';

// Sprint 3, Smart Swap Marketplace: the Coordinator's view (SM-08).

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
