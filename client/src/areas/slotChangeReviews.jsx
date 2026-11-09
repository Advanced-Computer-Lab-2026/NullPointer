import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { ROLES } from '../utils/constants';
import SlotChangeReviewsPage from '../pages/slotChangeReviews/SlotChangeReviewsPage';

// Staff list of advising-student slot-change requests (REQ-043).
export const routes = [
  {
    path: '/slot-change-reviews',
    element: <SlotChangeReviewsPage />,
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
  },
];

export const navItems = [
  {
    label: 'Slot-change requests',
    path: '/slot-change-reviews',
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
    group: 'Scheduling',
    icon: FactCheckOutlinedIcon,
  },
];
