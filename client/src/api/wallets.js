import http from './http';

// REQ-089: GET /api/wallets -> { balance, transactions } for the logged-in advising student.
export const getMyWallet = () => http.get('/wallets').then((res) => res.data.data);
