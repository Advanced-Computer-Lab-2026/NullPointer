import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import { ROLES } from '../utils/constants';
import OfficeHoursPage from '../pages/advisorMeetings/OfficeHoursPage';
import MyAdvisorMeetingsPage from '../pages/advisorMeetings/MyAdvisorMeetingsPage';

// Advisor office hours and booking: the Advisor publishes weekly availability, the advising student books a
// 15-minute meeting with their advisor and cancels or reschedules it. Owner: Omar Ahmed (booking).
export const routes = [
  { path: '/office-hours', element: <OfficeHoursPage />, roles: [ROLES.ADVISOR] },
  {
    path: '/advisor-meetings',
    element: <MyAdvisorMeetingsPage />,
    roles: [ROLES.ADVISING_STUDENT],
  },
];

export const navItems = [
  {
    label: 'Office hours',
    path: '/office-hours',
    roles: [ROLES.ADVISOR],
    group: 'Scheduling',
    icon: ScheduleOutlinedIcon,
  },
  {
    label: 'Advisor meetings',
    path: '/advisor-meetings',
    roles: [ROLES.ADVISING_STUDENT],
    group: 'Scheduling',
    icon: EventAvailableOutlinedIcon,
  },
];
