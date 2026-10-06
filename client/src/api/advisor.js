import http from './http';

export const removeAdvisor = async (email) => {
  const response = await http.patch('/api/advisors/remove', { email });
  return response.data;
};