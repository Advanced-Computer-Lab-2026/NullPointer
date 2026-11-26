import { useSearchParams } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import useAuth from '../hooks/useAuth';
import { ROLES } from '../utils/constants';
import { palette } from '../ui/themeVars';
import StudentScheduleView from './StudentScheduleView';
import AdvisingSummaryPage from '../pages/advisingStudents/AdvisingSummaryPage';
import AcademicHistoryPage from '../pages/academicHistory/AcademicHistoryPage';

const STAFF = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

// The tabs of the student hub (UI revamp, PM feedback week): one student's page holds everything staff look up about
// them, instead of separate "enter a student ID" pages. Each tab is shown only to the roles whose page (and API) allows
// it, and the open tab is kept in the URL (?tab=), so refresh and the browser history keep it.
//   Overview          the details page's own sections (`overview`)
//   Schedule          REQ-031 (StudentScheduleView)               advisor, coordinator, administrator (read-only)
//   Advising summary  REQ-059 (AdvisingSummaryPage, embedded)     advising students; advisor, coordinator, administrator
//   Academic history  REQ-054 to 056 (AcademicHistoryPage, embedded)  advising students; advisor, coordinator
// student = { id (Student _id), studentId (code, for example 64-10001), advising (boolean) }
const TABS = [
  { key: 'overview', label: 'Overview', roles: STAFF },
  { key: 'schedule', label: 'Schedule', roles: STAFF },
  { key: 'summary', label: 'Advising summary', roles: STAFF, advisingOnly: true },
  { key: 'history', label: 'Academic history', roles: [ROLES.ADVISOR, ROLES.COORDINATOR], advisingOnly: true },
];

export default function StudentHub({ student, overview }) {
  const { user } = useAuth() ?? {};
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = TABS.filter((tab) => tab.roles.includes(user?.role) && (!tab.advisingOnly || student.advising));
  const requested = searchParams.get('tab');
  const active = tabs.some((tab) => tab.key === requested) ? requested : 'overview';

  const change = (_event, key) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'overview') next.delete('tab');
    else next.set('tab', key);
    setSearchParams(next, { replace: true });
  };

  if (tabs.length < 2) return overview;

  return (
    <>
      {/* Sticky like the page tab strips (PageTabs): it stays under the top bar while the tab's content scrolls. */}
      <Box
        sx={(t) => ({
          position: 'sticky',
          top: { xs: 60, sm: 64 },
          zIndex: t.zIndex.appBar - 1,
          bgcolor: 'background.default',
          borderBottom: '1.5px dashed',
          borderColor: palette(t).seam ?? palette(t).divider,
        })}
      >
        <Tabs
          value={active}
          onChange={change}
          variant="scrollable"
          scrollButtons="auto"
          aria-label="Student sections"
          sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44, fontWeight: 600, textTransform: 'none', fontSize: 14 } }}
        >
          {tabs.map((tab) => (
            <Tab key={tab.key} value={tab.key} label={tab.label} id={`student-tab-${tab.key}`} aria-controls={`student-panel-${tab.key}`} />
          ))}
        </Tabs>
      </Box>
      <Box role="tabpanel" id={`student-panel-${active}`} aria-labelledby={`student-tab-${active}`} sx={{ minWidth: 0 }}>
        {active === 'overview' && overview}
        {active === 'schedule' && <StudentScheduleView studentId={student.studentId} />}
        {active === 'summary' && <AdvisingSummaryPage embeddedId={student.id} />}
        {active === 'history' && <AcademicHistoryPage studentRef={student.studentId} embedded />}
      </Box>
    </>
  );
}
