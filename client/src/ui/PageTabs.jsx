import { Link as RouterLink } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { palette } from './themeVars';

// The tab strip of a tab group (UI revamp): sibling pages that share one sidebar link. Each tab is a link to its own
// route, so the URL, refresh and the browser history always match the tab shown. Drawn by PageContainer.
//   tabs = [{ label, path, to? }]   value = the path of the current tab   (`to` may carry a remembered query string)
export default function PageTabs({ tabs, value }) {
  if (!tabs || tabs.length < 2) return null;
  return (
    // Sticky (UI revamp): the strip stays under the top bar while the page below it scrolls.
    <Box
      sx={(t) => ({
        position: 'sticky',
        top: { xs: 60, sm: 64 }, // the top bar's height (AppLayout Toolbar minHeight)
        zIndex: t.zIndex.appBar - 1,
        bgcolor: 'background.default',
        borderBottom: '1.5px dashed',
        borderColor: palette(t).seam ?? palette(t).divider,
        mb: -1,
      })}
    >
      <Tabs
        value={tabs.some((tab) => tab.path === value) ? value : false}
        variant="scrollable"
        scrollButtons="auto"
        aria-label="Pages in this section"
        sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44, fontWeight: 600, textTransform: 'none', fontSize: 14 } }}
      >
        {tabs.map((tab) => (
          <Tab key={tab.path} label={tab.label} value={tab.path} component={RouterLink} to={tab.to ?? tab.path} />
        ))}
      </Tabs>
    </Box>
  );
}
