import { Stack } from '@mui/material';

// Wraps the content of a page: consistent width, side space and gap between blocks.
// maxWidth: 'lg' (default, most pages), 'md' (forms), 'xl' (wide tables and calendars).
// It also restarts the section numbers (01, 02 ...) that every titled SectionCard shows.
const WIDTHS = { md: 900, lg: 1200, xl: 1500 };

export default function PageContainer({ children, maxWidth = 'lg' }) {
  return (
    <Stack
      spacing={3.5}
      sx={{ width: '100%', maxWidth: WIDTHS[maxWidth] ?? WIDTHS.lg, mx: 'auto', counterReset: 'wovn-section' }}
    >
      {children}
    </Stack>
  );
}
