import { Box, Stack, Typography } from '@mui/material';
import { palette } from './themeVars';
import { useSectionGrid } from './sectionGridContext';

// A titled block inside a page. Flat by design: a numbered heading over a dashed seam, then the content straight
// on the page background (no box). Boxes are kept for what needs one: stat tiles, dialogs, alerts.
// `actions` sit on the right of the heading. `flush` keeps the content tight under the seam (use it around a DataTable).
// The number (01, 02 ...) is counted per page by PageContainer; untitled sections are not numbered.
// Inside a SectionGrid every header has the same minimum height, so side-by-side seams line up.
export default function SectionCard({ title, description, actions, children, flush = false }) {
  const grid = useSectionGrid();
  const hasHeader = Boolean(title || actions);
  return (
    <Box component="section" sx={{ minWidth: 0 }}>
      {hasHeader && (
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          sx={{
            gap: 1.5,
            pb: 1.25,
            mb: flush ? 0.5 : 2,
            minHeight: grid ? { sm: grid.headerMinHeight } : undefined,
            justifyContent: 'space-between',
            alignItems: { sm: 'flex-end' },
            borderBottom: '1.5px dashed',
            borderColor: (t) => palette(t).seam ?? palette(t).divider,
          }}
        >
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'baseline', minWidth: 0 }}>
            {title && (
              <Box
                component="span"
                aria-hidden="true"
                sx={(t) => ({
                  flexShrink: 0,
                  fontFamily: t.typography.fontFamilyMono,
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  color: palette(t).thread?.ink ?? palette(t).secondary.main,
                  counterIncrement: 'wovn-section',
                  '&::before': { content: 'counter(wovn-section, decimal-leading-zero)' },
                })}
              />
            )}
            <Box sx={{ minWidth: 0 }}>
              {title && (
                <Typography variant="h6" component="h2">
                  {title}
                </Typography>
              )}
              {description && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                  {description}
                </Typography>
              )}
            </Box>
          </Stack>
          {actions && (
            <Stack direction="row" useFlexGap spacing={1} sx={{ flexShrink: 0, flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
              {actions}
            </Stack>
          )}
        </Stack>
      )}
      <Box sx={{ minWidth: 0 }}>{children}</Box>
    </Box>
  );
}
