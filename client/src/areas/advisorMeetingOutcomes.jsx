import { ROLES } from '../utils/constants';
import AdvisorMeetingsListPage from '../pages/advisorMeetingOutcomes/AdvisorMeetingsListPage';

// Advisor office hours, advisor side: the meetings list with attended / no-show and a note per meeting.
export const routes = [
  { path: '/meetings', element: <AdvisorMeetingsListPage />, roles: [ROLES.ADVISOR] },
];

// No sidebar link of its own: it is the "Meetings" tab of Office hours (nav item in advisorMeetings.jsx, which has to
// come after the Office hours item so the sidebar link of the tab group takes its name).
