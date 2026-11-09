import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { ROLES } from '../utils/constants';
import ExtraHoursRequestsPage from '../pages/extraHours/ExtraHoursRequestsPage';
import ExtraHoursRequestDetailsPage from '../pages/extraHours/ExtraHoursRequestDetailsPage';

export const routes = [
  { path: '/extra-hours-requests', element: <ExtraHoursRequestsPage />, roles: [ROLES.COORDINATOR] },
  { path: '/extra-hours-requests/:id', element: <ExtraHoursRequestDetailsPage />, roles: [ROLES.COORDINATOR] },
];
export const navItems = [
  {
    label: 'Extra-hours requests',
    path: '/extra-hours-requests',
    roles: [ROLES.COORDINATOR],
    group: 'Finance',
    icon: ReceiptLongIcon,
  },
];