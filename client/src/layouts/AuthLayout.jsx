import { Box, Typography } from '@mui/material';
import BrandLockup from '../ui/BrandLockup';
import { APP_DESCRIPTION } from '../ui/brand';
import { palette } from '../ui/themeVars';
import AuthShowcase from './AuthShowcase';
import ColorModeToggle from './ColorModeToggle';

// What the ink panel says above its picture, per page.
const HEADLINES = {
  login: {
    title: 'Every class, request and decision in one week.',
    text: 'Your timetable, your advising and your requests, with the next step always in view.',
  },
  reset: {
    title: 'Back in three short steps.',
    text: 'We email a one-time code to your GUC address. Enter it, choose a new password, and you are in.',
  },
};

// The frame of the pages before login (log in, reset password): the ink brand panel on the left, the form on the
// right. The panel shows a small scene of Wovn itself (AuthShowcase, UI revamp); `scene` picks it ('login', 'reset').
// On a phone the panel shrinks to the logo above the form.
export default function AuthLayout({ children, scene = 'login' }) {
  const headline = HEADLINES[scene] ?? HEADLINES.login;
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: 'minmax(380px, 5fr) 7fr' },
        bgcolor: 'background.default',
      }}
    >
      <Box
        sx={(t) => {
          const p = palette(t);
          return {
            position: 'relative',
            overflow: 'hidden',
            bgcolor: p.sidebar?.main,
            color: p.sidebar?.contrastText,
            px: { xs: 3, sm: 5, md: 6 },
            py: { xs: 3, md: 6 },
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 3,
            // A woven texture: faint warp lines, and one thread running across the bottom.
            backgroundImage: {
              md: `linear-gradient(0deg, transparent 0 96px, ${p.sidebar?.thread} 96px 98px, transparent 98px),
                   repeating-linear-gradient(90deg, rgba(255,255,255,0.035) 0 1px, transparent 1px 28px)`,
            },
          };
        }}
      >
        <BrandLockup tone="dark" size="lg" />
        <Box sx={{ display: { xs: 'none', md: 'block' } }}>
          <Typography
            component="p"
            sx={{
              fontSize: { md: 26, lg: 30 },
              fontWeight: 700,
              lineHeight: 1.2,
              letterSpacing: '-0.01em',
              maxWidth: 460,
            }}
          >
            {headline.title}
          </Typography>
          <Typography
            sx={{
              mt: 1.25,
              fontSize: 15,
              lineHeight: 1.55,
              maxWidth: 440,
              color: (t) => palette(t).sidebar?.muted,
            }}
          >
            {headline.text}
          </Typography>
          <Box sx={{ mt: { md: 3, lg: 4 } }}>
            <AuthShowcase scene={scene} />
          </Box>
        </Box>
        <Typography
          sx={{
            display: { xs: 'none', md: 'block' },
            fontSize: 13,
            color: (t) => palette(t).sidebar?.muted,
          }}
        >
          {APP_DESCRIPTION}
        </Typography>
      </Box>

      <Box
        sx={{
          position: 'relative',
          display: 'grid',
          placeItems: 'center',
          px: { xs: 2.5, sm: 4 },
          py: { xs: 4, md: 6 },
        }}
      >
        <Box sx={{ position: 'absolute', top: 12, right: 12 }}>
          <ColorModeToggle />
        </Box>
        <Box sx={{ width: '100%', maxWidth: 420 }}>{children}</Box>
      </Box>
    </Box>
  );
}
