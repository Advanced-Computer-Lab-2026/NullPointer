import api from './http';

export const getAdvisorDropdownData = async () => {
  const res = await api.get('/advisors/dropdown-data');
  return res.data.data;
};

export const getMyAdvisor = async () => {
  const res = await api.get('/advisors/my-advisor');
  return res.data.data;
};

export const addAdvisorSystem = async (advisorEmail) => {
  const res = await api.post('/advisors/add-system', { advisorEmail });
  return res.data;
};

export const lookupAdvisor = async (email) => {
  const res = await api.get('/advisors/lookup', { params: { email } });
  return res.data.advisor;
};

export const assignAdvisor = async (studentEmail, advisorEmail) => {
  const res = await api.post('/advisors/assign', { studentEmail, advisorEmail });
  return res.data;
};

export const removeAdvisor = async (studentEmail) => {
  const res = await api.post('/advisors/remove', { studentEmail });
  return res.data;
};

export const removeAdvisorSystem = async (advisorEmail) => {
  const res = await api.post('/advisors/remove-system', { advisorEmail });
  return res.data;
};
