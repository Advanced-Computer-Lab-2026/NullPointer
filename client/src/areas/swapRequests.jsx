import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import DraftsOutlinedIcon from '@mui/icons-material/DraftsOutlined';
import { ROLES } from '../utils/constants';
import NewSwapRequestPage from '../pages/swapRequests/NewSwapRequestPage';
import MySwapRequestsPage from '../pages/swapRequests/MySwapRequestsPage';
import OpenSwapRequestsPage from '../pages/swapRequests/OpenSwapRequestsPage';

// Swap requests (REQ-035 to 039), normal students. Owner: Youssef Rafik.
export const routes = [
  { path: '/swap-requests/new', element: <NewSwapRequestPage />, roles: [ROLES.NORMAL_STUDENT] },
  { path: '/swap-requests', element: <MySwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] },
  { path: '/swap-requests/open', element: <OpenSwapRequestsPage />, roles: [ROLES.NORMAL_STUDENT] },
];
export const navItems = [
  {
    // REQ-034 + REQ-035 on one page: browse the eligible groups and request a swap.
    label: 'Swap groups',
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
    tabGroup: 'swap-requests',
    tabLabel: 'Open for you',
    tabOrder: 1,
  },
  {
    label: 'My swap requests',
    path: '/swap-requests',
    roles: [ROLES.NORMAL_STUDENT],
    group: 'Scheduling',
    icon: ListAltOutlinedIcon,
    tabGroup: 'swap-requests',
    tabLabel: 'Mine',
    tabOrder: 2,
  },
];
