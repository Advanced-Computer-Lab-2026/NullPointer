import { Link as RouterLink } from 'react-router-dom';
import { Box, ButtonBase, Stack, Typography } from '@mui/material';
import { palette } from './themeVars';

// A number or short status with a label, for dashboards: a stitched tile (dashed seam border on paper).
// Pass `to` to make the whole tile a link. tone: primary | secondary | success | warning | error | info
export default function StatCard({ label, value, hint, icon: Icon, tone = 'primary', to }) {
  const body = (
    <Stack direction="row" spacing={1.75} sx={{ p: 2, alignItems: 'flex-start', width: '100%', textAlign: 'left' }}>
      {Icon && (
        <Box
          sx={(t) => {
            const p = palette(t);
            const channel = p[tone]?.mainChannel;
            return {
              display: 'grid',
              placeItems: 'center',
              width: 40,
              height: 40,
              flexShrink: 0,
              borderRadius: 1,
              color: p[tone]?.main,
              bgcolor: channel ? `rgba(${channel} / 0.12)` : 'action.hover',
            };
          }}
        >
          <Icon fontSize="small" />
        </Box>
      )}
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
          {label}
        </Typography>
        <Typography
          sx={(t) => ({
            fontFamily: t.typography.fontFamilyDisplay,
            fontWeight: 700,
            fontSize: '1.65rem',
            letterSpacing: '-0.03em',
            lineHeight: 1.2,
            overflowWrap: 'anywhere',
          })}
        >
          {value}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
            {hint}
          </Typography>
        )}
      </Box>
    </Stack>
  );
  const tile = (t) => ({
    display: 'flex',
    width: '100%',
    height: '100%',
    borderRadius: 1,
    border: '1.5px dashed',
    borderColor: palette(t).seam ?? palette(t).divider,
    bgcolor: 'background.paper',
    transition: 'border-color 120ms, transform 120ms',
  });
  if (to) {
    return (
      <ButtonBase
        component={RouterLink}
        to={to}
        sx={(t) => ({
          ...tile(t),
          '&:hover, &.Mui-focusVisible': { borderColor: palette(t).thread?.main ?? palette(t).primary.main },
        })}
      >
        {body}
      </ButtonBase>
    );
  }
  return <Box sx={tile}>{body}</Box>;
}
