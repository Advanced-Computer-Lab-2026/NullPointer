import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import DraftsOutlinedIcon from '@mui/icons-material/DraftsOutlined';
import { ROLES } from '../utils/constants';
import NewSwapRequestPage from '../pages/swapRequests/NewSwapRequestPage';
import OpenSwapRequestsPage from '../pages/swapRequests/OpenSwapRequestsPage';

// Swap requests (REQ-035 to 039), normal students. Owner: Youssef Rafik.
export const routes = [
  { path: '/swap-requests/new', element: <NewSwapRequestPage />, roles: [ROLES.NORMAL_STUDENT] },
  { path: '/swap-requests/open', element: <OpenSwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] },
];
export const navItems = [
  {
    label: 'Request a swap',
    path: '/swap-requests/new',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: SendOutlinedIcon,
  },
  {
    label: 'Open swap requests',
    path: '/swap-requests/open',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: DraftsOutlinedIcon,
  },
];
