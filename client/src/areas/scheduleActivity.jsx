import HistoryIcon from '@mui/icons-material/History';
import { ROLES } from '../utils/constants';
import ScheduleActivityPage from '../pages/scheduleActivity/ScheduleActivityPage';

// Schedule activity history (REQ-123, REQ-124).
const ROLES_ALLOWED = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

export const routes = [{ path: '/schedule-activity', element: <ScheduleActivityPage />, roles: ROLES_ALLOWED }];
export const navItems = [
  { label: 'Schedule activity', path: '/schedule-activity', roles: ROLES_ALLOWED, group: 'Scheduling', icon: HistoryIcon },
];
