import { Box, Stack, Typography } from '@mui/material';
import { palette } from './themeVars';
import { useSectionGrid } from './sectionGridContext';

// A titled block inside a page. Flat by design: a heading over a dashed seam, then the content straight on the page
// background (no box). Boxes are kept for what needs one: stat tiles, dialogs, alerts.
// `actions` sit on the right of the heading. `flush` keeps the content tight under the seam (use it around a DataTable).
// The heading starts with a marker, vertically centred on the title and description:
//   `icon`  an icon component that says what the section shows (`icon={ReceiptLongOutlined}`). The default.
//   `step`  a number (01, 02 ...) instead, only for pages whose sections are steps done in order (a create form).
//           PageContainer restarts the count per page and only `step` sections are counted.
// Every titled section has one of the two (check:ui); untitled sections have neither.
// Inside a SectionGrid every header has the same minimum height, so side-by-side seams line up.
export default function SectionCard({ title, description, actions, children, flush = false, icon: Icon, step = false }) {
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
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
            {title && step && (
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
            {title && !step && Icon && (
              <Box
                aria-hidden="true"
                sx={(t) => ({
                  flexShrink: 0,
                  width: 32,
                  height: 32,
                  borderRadius: 1.5,
                  display: 'grid',
                  placeItems: 'center',
                  bgcolor: palette(t).thread?.soft ?? palette(t).action.hover,
                  color: palette(t).thread?.ink ?? palette(t).secondary.main,
                })}
              >
                <Icon sx={{ fontSize: 18 }} />
              </Box>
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
