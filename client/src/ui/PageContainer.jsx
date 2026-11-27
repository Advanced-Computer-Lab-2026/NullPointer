import { Stack } from '@mui/material';
import PageTabs from './PageTabs';
import { usePageTabs } from './pageTabsContext';
import { PageContext } from './pageContext';

// Wraps the content of a page: consistent width, side space and gap between blocks.
// Every page uses the same width (UI revamp: pages had different side space depending on md / lg / xl). The
// `maxWidth` prop is kept so existing pages still compile, but it no longer changes the width; a form that should stay
// narrow limits its own fields (for example `sx={{ maxWidth: 480 }}` on the form).
// It also restarts the section numbers (01, 02 ...) that every titled SectionCard shows.
// When the page belongs to a tab group (navItems.js, TAB_GROUPS) the group's tab strip is drawn first.
const PAGE_WIDTH = 1500;

// oxlint-disable-next-line no-unused-vars
export default function PageContainer({ children, maxWidth }) {
  const pageTabs = usePageTabs();
  return (
    <PageContext.Provider value>
      <Stack
        spacing={3.5}
        sx={{ width: '100%', maxWidth: PAGE_WIDTH, mx: 'auto', counterReset: 'wovn-section' }}
      >
        {pageTabs && <PageTabs tabs={pageTabs.tabs} value={pageTabs.value} />}
        {children}
      </Stack>
    </PageContext.Provider>
  );
}
