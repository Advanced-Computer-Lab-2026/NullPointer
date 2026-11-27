import PendingActionsIcon from '@mui/icons-material/PendingActions';
import { ROLES } from '../utils/constants';
import PendingWorkPage from '../pages/dashboard/PendingWorkPage';

// Pending-work dashboard (REQ-122). Coordinator only.
export const routes = [{ path: '/pending-work', element: <PendingWorkPage />, roles: [ROLES.COORDINATOR] }];
export const navItems = [
  { label: 'Pending work', path: '/pending-work', roles: [ROLES.COORDINATOR], group: 'Students', icon: PendingActionsIcon, hidden: true }, // the Coordinator home shows it
];
// UI revamp: the Coordinator home renders PendingWorkWidget itself as its main section, so no home widget here.
export const homeWidgets = [];
