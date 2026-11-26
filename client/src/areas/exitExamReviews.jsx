import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import { ROLES } from '../utils/constants';
import ExitExamReviewsPage from '../pages/exitExamReviews/ExitExamReviewsPage';

// Exit exam requests (REQ-109). Owner: Zeiad. The Coordinator approves or rejects the requests the advisors send
// from the Advising Student details page (REQ-108).
export const routes = [
  { path: '/exit-exam-reviews', element: <ExitExamReviewsPage />, roles: [ROLES.COORDINATOR] },
];
export const navItems = [
  {
    label: 'Exit exam requests',
    path: '/exit-exam-reviews',
    roles: [ROLES.COORDINATOR],
    group: 'Requests',
    icon: SchoolOutlinedIcon,
    tabGroup: 'requests',
    tabLabel: 'Exit exams',
    tabOrder: 2,
  },
];
