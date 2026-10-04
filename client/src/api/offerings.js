import http from './http';

// Creates an offering through the shared authenticated HTTP client.
export async function createOffering(payload) {
  const response = await http.post('/offerings', payload);
  return response.data.data.offering;
}
