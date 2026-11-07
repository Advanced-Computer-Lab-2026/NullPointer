import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { ROLES } from '../utils/constants';
import NewSwapRequestPage from '../pages/swapRequests/NewSwapRequestPage';

// Swap requests (REQ-035 to 039), normal students. Owner: Youssef Rafik.
export const routes = [
  { path: '/swap-requests/new', element: <NewSwapRequestPage />, roles: [ROLES.NORMAL_STUDENT] },
];
export const navItems = [
  {
    label: 'Request a swap',
    path: '/swap-requests/new',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: SendOutlinedIcon,
  },
];
