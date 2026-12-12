import { Navigate } from 'react-router-dom';
import { ROLES } from '../utils/constants';

// Ask Wovn: the role-aware assistant, open to all five roles. Owner: Abdulrahman Mohamed.
const ALL_ROLES = Object.values(ROLES);

export const routes = [
  {
    path: '/ask-wovn',
    element: <Navigate to="/" replace state={{ openWovn: true }} />,
    roles: ALL_ROLES,
  },
];
export const navItems = [];
