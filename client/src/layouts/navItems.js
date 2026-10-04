// Sidebar links. Add one object per page you build, for example:
//   { label: 'Students', path: '/students', roles: [ROLES.COORDINATOR, ROLES.ADVISOR] }
// `roles` = who sees the link (leave it out to show it to everyone). Import ROLES from '../utils/constants'.
// This only hides the link: also guard the route in App.jsx and the endpoint on the server.
import { ROLES } from '../utils/constants';

const navItems = [
  { label: 'Create course offering', path: '/offerings', roles: [ROLES.ADMINISTRATOR] },
];

export default navItems;
