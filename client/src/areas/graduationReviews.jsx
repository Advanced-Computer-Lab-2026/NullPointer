import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { ROLES } from '../utils/constants';
import GraduationReviewsPage from '../pages/graduationReviews/GraduationReviewsPage';
import GraduationReviewDetailsPage from '../pages/graduationReviews/GraduationReviewDetailsPage';

const STAFF = [ROLES.ADVISOR, ROLES.COORDINATOR];

export const routes = [
  { path: '/graduation-reviews', element: <GraduationReviewsPage />, roles: STAFF },
  { path: '/graduation-reviews/:id', element: <GraduationReviewDetailsPage />, roles: STAFF },
];
export const navItems = [
  {
    label: 'Graduation plans',
    path: '/graduation-reviews',
    roles: STAFF,
    group: 'Requests',
    icon: SchoolOutlinedIcon,
    tabGroup: 'requests',
    tabLabel: 'Graduation plans',
    tabOrder: 4,
  },
];