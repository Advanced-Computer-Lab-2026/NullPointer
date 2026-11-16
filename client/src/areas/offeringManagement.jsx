import { ROLES } from '../utils/constants';
import OfferingDetailsPage from '../pages/offerings/OfferingDetailsPage';

// One course offering on its own page (REQ-025 edit, REQ-026 delete, REQ-027 publish), opened from "View course
// offerings" (/offerings/view, registered in App.jsx). Administrators only. Owner: Omar Ahmed.
// No sidebar link: the breadcrumb is "View course offerings > Details" and Back returns to the list.
export const routes = [
  {
    path: '/offerings/view/:id',
    element: <OfferingDetailsPage />,
    roles: [ROLES.ADMINISTRATOR],
  },
];
