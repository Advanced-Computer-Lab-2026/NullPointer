import useAuth from '../hooks/useAuth';
import { areaHomeWidgets } from '../areas';
import { PageContainer } from '../ui';
import { ROLES, ROLE_LABELS } from '../utils/constants';
import { AboutYou } from './home/HomeParts';
import StudentHome from './home/StudentHome';
import { AdminHome, AdvisorHome, CoordinatorHome } from './home/StaffHome';

const ROLE_HOME = {
  [ROLES.NORMAL_STUDENT]: (props) => <StudentHome advising={false} {...props} />,
  [ROLES.ADVISING_STUDENT]: (props) => <StudentHome advising {...props} />,
  [ROLES.ADVISOR]: AdvisorHome,
  [ROLES.COORDINATOR]: CoordinatorHome,
  [ROLES.ADMINISTRATOR]: AdminHome,
};

// The landing page after login (UI revamp, PM feedback week). It answers one question for each role: what needs me
// today? Same order for everyone: "About you" (the profile, REQ-004) with up to three stat tiles beside it, then the
// role's main work list beside "Needs your attention". The sidebar is the only page index (the old "Go to" list and header buttons
// repeated it), and notifications open from the bell.
export default function HomePage() {
  const { user } = useAuth();
  const RoleHome = ROLE_HOME[user.role];
  // Extra sections an area registers for this role (src/areas/<area>.jsx, `homeWidgets`).
  const widgets = areaHomeWidgets.filter(
    (widget) => !widget.roles || widget.roles.includes(user.role),
  );
  return (
    <PageContainer maxWidth="xl">
      {/* Each role's home draws the "About you" header itself, with its own stat tiles beside the greeting. */}
      {RoleHome ? (
        <RoleHome
          header={(stats) => (
            <AboutYou user={user} roleLabel={ROLE_LABELS[user.role] ?? user.role} stats={stats} />
          )}
        />
      ) : (
        <AboutYou user={user} roleLabel={ROLE_LABELS[user.role] ?? user.role} />
      )}
      {widgets.map(({ key, component: Widget }) => (
        <Widget key={key} />
      ))}
    </PageContainer>
  );
}
