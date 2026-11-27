import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { ROLES } from '../utils/constants';
import MandatoryRemovalsPage from '../pages/mandatoryRemovals/MandatoryRemovalsPage';
import MandatoryRemovalDetailsPage from '../pages/mandatoryRemovals/MandatoryRemovalDetailsPage';

// Mandatory-course removal requests (REQ-064 to 069). Owner: Abdelrahman Ossama.
// The Coordinator reviews the requests the advisors send from the draft editor.
export const routes = [
  { path: '/mandatory-removals', element: <MandatoryRemovalsPage />, roles: [ROLES.COORDINATOR] },
  { path: '/mandatory-removals/:id', element: <MandatoryRemovalDetailsPage />, roles: [ROLES.COORDINATOR] },
];
export const navItems = [
  {
    label: 'Mandatory course removals',
    path: '/mandatory-removals',
    roles: [ROLES.COORDINATOR],
    group: 'Requests',
    icon: FactCheckOutlinedIcon,
    tabGroup: 'requests',
    tabLabel: 'Mandatory removals',
    tabOrder: 3,
  },
];
