import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { ROLES } from '../utils/constants';
import ExtraHoursRequestsPage from '../pages/extraHours/ExtraHoursRequestsPage';
import ExtraHoursRequestDetailsPage from '../pages/extraHours/ExtraHoursRequestDetailsPage';

// Extra-hours requests (REQ-083 to 087, 095). Owner: Eslam.
// Coordinators see all requests, Advisors their students' requests (REQ-095), advising students their own (REQ-095).
const STAFF = [ROLES.COORDINATOR, ROLES.ADVISOR];

export const routes = [
  { path: '/extra-hours-requests', element: <ExtraHoursRequestsPage />, roles: STAFF },
  { path: '/extra-hours-requests/:id', element: <ExtraHoursRequestDetailsPage />, roles: STAFF },
  { path: '/my-extra-hours-requests', element: <ExtraHoursRequestsPage />, roles: [ROLES.ADVISING_STUDENT] },
  {
    path: '/my-extra-hours-requests/:id',
    element: <ExtraHoursRequestDetailsPage />,
    roles: [ROLES.ADVISING_STUDENT],
  },
];
export const navItems = [
  {
    label: 'Extra-hours requests',
    path: '/extra-hours-requests',
    roles: STAFF,
    group: 'Finance',
    icon: ReceiptLongIcon,
  },
  {
    label: 'My extra-hours requests',
    path: '/my-extra-hours-requests',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Finance',
    icon: ReceiptLongIcon,
  },
];
