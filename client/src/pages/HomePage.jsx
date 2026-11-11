import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import useAuth from '../hooks/useAuth';
import { areaHomeWidgets } from '../areas';
import navItems, { NAV_GROUPS } from '../layouts/navItems';
import { PageContainer } from '../ui';
import { ROLES, ROLE_LABELS } from '../utils/constants';
import { HomeHeader, QuickLinks } from './home/HomeParts';
import StudentHome from './home/StudentHome';
import { AdminHome, AdvisorHome, CoordinatorHome } from './home/StaffHome';

// The main actions of each role, shown as buttons in the home header (the first one is the primary action).
// Only paths this role can open are shown, so a renamed or removed page simply drops out.
const ACTIONS = {
  [ROLES.NORMAL_STUDENT]: ['/my-schedule', '/swap-destinations', '/notifications'],
  [ROLES.ADVISING_STUDENT]: ['/preferences', '/my-schedule', '/academic-history'],
  [ROLES.ADVISOR]: ['/advising-schedules', '/advising-students', '/student-schedules'],
  [ROLES.COORDINATOR]: ['/schedule-assignments', '/schedule-templates', '/students'],
  [ROLES.ADMINISTRATOR]: ['/offerings', '/courses', '/users'],
};

const ROLE_HOME = {
  [ROLES.NORMAL_STUDENT]: () => <StudentHome advising={false} />,
  [ROLES.ADVISING_STUDENT]: () => <StudentHome advising />,
  [ROLES.ADVISOR]: AdvisorHome,
  [ROLES.COORDINATOR]: CoordinatorHome,
  [ROLES.ADMINISTRATOR]: AdminHome,
};

// The landing page after login: a compact greeting with the role's main actions, then a dashboard made for the
// role (today's classes for students, what is waiting for staff), the widgets each area registers, and an index of
// every page the role can open.
export default function HomePage() {
  const { user } = useAuth();
  const items = navItems.filter((item) => !item.roles || item.roles.includes(user.role));
  const actions = (ACTIONS[user.role] ?? [])
    .map((path) => items.find((item) => item.path === path))
    .filter(Boolean)
    .map((item) => ({ ...item, icon: item.icon ?? CalendarMonthOutlinedIcon }));
  const widgets = areaHomeWidgets.filter((widget) => !widget.roles || widget.roles.includes(user.role));
  const groups = NAV_GROUPS.map((group) => ({ group, items: items.filter((item) => item.group === group) })).filter(
    (g) => g.items.length > 0,
  );
  const RoleHome = ROLE_HOME[user.role];

  return (
    <PageContainer maxWidth="xl">
      <HomeHeader user={user} roleLabel={ROLE_LABELS[user.role] ?? user.role} actions={actions} />
      {RoleHome && <RoleHome />}
      {widgets.map(({ key, component: Widget }) => (
        <Widget key={key} />
      ))}
      <QuickLinks groups={groups} />
    </PageContainer>
  );
}
