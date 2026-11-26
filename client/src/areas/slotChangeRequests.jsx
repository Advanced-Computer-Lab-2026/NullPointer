import ChangeCircleOutlinedIcon from '@mui/icons-material/ChangeCircleOutlined';
import { ROLES } from '../utils/constants';
import SlotChangeRequestsPage from '../pages/slotChangeRequests/SlotChangeRequestsPage';

// Slot-change requests, student side (REQ-040 to 042), advising students. Owner: Youssef Rafik.
export const routes = [
  {
    path: '/slot-change-requests',
    element: <SlotChangeRequestsPage />,
    roles: [ROLES.ADVISING_STUDENT],
  },
];
export const navItems = [
  {
    label: 'Slot-change requests',
    path: '/slot-change-requests',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Requests',
    icon: ChangeCircleOutlinedIcon,
    tabGroup: 'my-requests',
    tabLabel: 'Slot changes',
    tabOrder: 1,
  },
];
