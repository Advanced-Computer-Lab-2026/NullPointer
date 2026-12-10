import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import { ROLES } from '../utils/constants';
import AdvisorMeetingLoadPage from '../pages/advisorMeetingLoad/AdvisorMeetingLoadPage';

// Advisor office hours: meeting load per advisor. The Administrator is not decided yet (see the server route).
const VIEWER_ROLES = [ROLES.COORDINATOR];

export const routes = [
  { path: '/meeting-load', element: <AdvisorMeetingLoadPage />, roles: VIEWER_ROLES },
];

export const navItems = [
  {
    label: 'Advising meetings',
    path: '/meeting-load',
    roles: VIEWER_ROLES,
    group: 'Scheduling',
    icon: BarChartOutlinedIcon,
  },
];
