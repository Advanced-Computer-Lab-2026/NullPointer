import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { ROLES } from '../utils/constants';
import SlotChangeReviewsPage from '../pages/slotChangeReviews/SlotChangeReviewsPage';
import SlotChangeReviewDetailsPage from '../pages/slotChangeReviews/SlotChangeReviewDetailsPage';

// Staff list of advising-student slot-change requests (REQ-043).
export const routes = [
  {
    path: '/slot-change-reviews',
    element: <SlotChangeReviewsPage />,
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
  },
  {
    path: '/slot-change-reviews/:id',
    element: <SlotChangeReviewDetailsPage />,
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
  },
];

export const navItems = [
  {
    label: 'Slot-change requests',
    path: '/slot-change-reviews',
    roles: [ROLES.ADVISOR, ROLES.COORDINATOR],
    group: 'Requests',
    icon: FactCheckOutlinedIcon,
    tabGroup: 'requests',
    tabLabel: 'Slot changes',
    tabOrder: 1,
  },
];
