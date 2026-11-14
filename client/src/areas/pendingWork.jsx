import PendingActionsIcon from '@mui/icons-material/PendingActions';
import { ROLES } from '../utils/constants';
import PendingWorkPage from '../pages/dashboard/PendingWorkPage';
import PendingWorkWidget from '../pages/dashboard/PendingWorkWidget';

// Pending-work dashboard (REQ-122). Coordinator only.
export const routes = [{ path: '/pending-work', element: <PendingWorkPage />, roles: [ROLES.COORDINATOR] }];
export const navItems = [
  { label: 'Pending work', path: '/pending-work', roles: [ROLES.COORDINATOR], group: 'Students', icon: PendingActionsIcon },
];
export const homeWidgets = [{ key: 'pending-work', roles: [ROLES.COORDINATOR], component: PendingWorkWidget }];
