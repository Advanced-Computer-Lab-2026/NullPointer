import { Box, Stack, Typography } from '@mui/material';
import WovnLogo from './WovnLogo';
import { APP_NAME, APP_TAGLINE } from './brand';
import { palette } from './themeVars';

// Logo + "Wovn" + the tagline. size="sm" for the sidebar, "lg" for the login pages. tone as in WovnLogo.
export default function BrandLockup({ size = 'sm', tone = 'dark', showTagline = true }) {
  const large = size === 'lg';
  const ink = (t) => (tone === 'dark' ? palette(t).sidebar?.contrastText : palette(t).text.primary);
  const muted = (t) => (tone === 'dark' ? palette(t).sidebar?.muted : palette(t).text.secondary);
  return (
    <Stack direction="row" spacing={large ? 2 : 1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
      <WovnLogo size={large ? 52 : 30} tone={tone} />
      <Box sx={{ minWidth: 0 }}>
        <Typography
          component="span"
          sx={(t) => ({
            display: 'block',
            fontFamily: t.typography.fontFamilyDisplay,
            fontWeight: 800,
            fontSize: large ? 44 : 23,
            lineHeight: 1,
            letterSpacing: '-0.04em',
            color: ink(t),
          })}
        >
          {APP_NAME}
        </Typography>
        {showTagline && (
          <Typography
            component="span"
            sx={{ display: 'block', mt: large ? 1 : 0.4, fontSize: large ? 17 : 11, lineHeight: 1.3, whiteSpace: 'nowrap', color: muted }}
          >
            {APP_TAGLINE}
          </Typography>
        )}
      </Box>
    </Stack>
  );
}
