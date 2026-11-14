import { ROLES } from '../utils/constants';
import NewGraduationPlanPage from '../pages/graduationPlans/NewGraduationPlanPage';

// Graduation plans (REQ-103 to 107, 113), advisors. Owner: Zeiad.
// No sidebar item: the plan starts from "Go to graduation plan" on the Advising Student details page; the route also
// works by its URL.
export const routes = [
  { path: '/graduation-plans/new', element: <NewGraduationPlanPage />, roles: [ROLES.ADVISOR] },
];
export const navItems = [];
