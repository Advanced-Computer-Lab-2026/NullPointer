import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { ROLES } from '../utils/constants';
import AdvisorMeetingsListPage from '../pages/advisorMeetingOutcomes/AdvisorMeetingsListPage';

// Advisor office hours, advisor side: the meetings list with attended / no-show and a note per meeting.
export const routes = [
  { path: '/meetings', element: <AdvisorMeetingsListPage />, roles: [ROLES.ADVISOR] },
];

export const navItems = [
  {
    label: 'Meetings',
    path: '/meetings',
    roles: [ROLES.ADVISOR],
    group: 'Scheduling',
    icon: FactCheckOutlinedIcon,
  },
];
