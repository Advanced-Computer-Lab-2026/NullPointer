import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import { ROLES } from '../utils/constants';
import NewSwapRequestPage from '../pages/swapRequests/NewSwapRequestPage';
import MySwapRequestsPage from '../pages/swapRequests/MySwapRequestsPage';

// Swap requests (REQ-035 to 039), normal students. Owner: Youssef Rafik.
export const routes = [
  { path: '/swap-requests/new', element: <NewSwapRequestPage />, roles: [ROLES.NORMAL_STUDENT] },
  { path: '/swap-requests', element: <MySwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] },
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
    label: 'My swap requests',
    path: '/swap-requests',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: ListAltOutlinedIcon,
  },
];
