import AssignmentTurnedInOutlinedIcon from '@mui/icons-material/AssignmentTurnedInOutlined';
import { ROLES } from '../utils/constants';
import MyExitExamRequestsPage from '../pages/myExitExams/MyExitExamRequestsPage';
import MyExitExamRequestDetailsPage from '../pages/myExitExams/MyExitExamRequestDetailsPage';

// REQ-115: the advising student's view of their exit-exam requests. Owner: Abdulrahman Mohamed.
const STUDENT = [ROLES.ADVISING_STUDENT];

export const routes = [
  { path: '/my-exit-exam-requests', element: <MyExitExamRequestsPage />, roles: STUDENT },
  { path: '/my-exit-exam-requests/:id', element: <MyExitExamRequestDetailsPage />, roles: STUDENT },
];
export const navItems = [
  {
    label: 'My exit-exam requests',
    path: '/my-exit-exam-requests',
    roles: STUDENT,
    group: 'Requests',
    icon: AssignmentTurnedInOutlinedIcon,
    tabGroup: 'my-requests',
    tabLabel: 'Exit exams',
    tabOrder: 2,
  },
];
