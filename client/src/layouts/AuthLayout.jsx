import { Box, Stack, Typography } from '@mui/material';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import BrandLockup from '../ui/BrandLockup';
import { APP_DESCRIPTION } from '../ui/brand';
import { palette } from '../ui/themeVars';
import ColorModeToggle from './ColorModeToggle';

const POINTS = [
  { icon: EventNoteOutlinedIcon, text: 'Your whole week, Saturday to Thursday, in one timetable.' },
  { icon: ForumOutlinedIcon, text: 'Preferences, drafts and reviews between students and advisors.' },
  { icon: SwapHorizIcon, text: 'Swaps, slot changes and extra hours with clear next steps.' },
];

// The frame of the pages before login (log in, reset password): the ink brand panel on the left, the form on the
// right. On a phone the panel shrinks to the logo above the form.
export default function AuthLayout({ children }) {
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
            gap: 4,
            // A woven texture: faint warp lines, and one thread running across the bottom.
            backgroundImage: {
              md: `linear-gradient(0deg, transparent 0 96px, ${p.sidebar?.thread} 96px 98px, transparent 98px),
                   repeating-linear-gradient(90deg, rgba(255,255,255,0.035) 0 1px, transparent 1px 28px)`,
            },
          };
        }}
      >
        <BrandLockup tone="dark" size="lg" />
        <Stack spacing={2.25} sx={{ display: { xs: 'none', md: 'flex' }, maxWidth: 420 }}>
          {POINTS.map(({ icon: Icon, text }) => (
            <Stack key={text} direction="row" spacing={1.75} sx={{ alignItems: 'flex-start' }}>
              <Box
                sx={(t) => ({
                  display: 'grid',
                  placeItems: 'center',
                  width: 36,
                  height: 36,
                  flexShrink: 0,
                  borderRadius: 1,
                  outline: `1.5px dashed ${palette(t).sidebar?.thread}`,
                  outlineOffset: '-3px',
                  bgcolor: palette(t).sidebar?.active,
                })}
              >
                <Icon fontSize="small" />
              </Box>
              <Typography sx={{ fontSize: 15.5, lineHeight: 1.5, pt: 0.6 }}>{text}</Typography>
            </Stack>
          ))}
        </Stack>
        <Typography sx={{ display: { xs: 'none', md: 'block' }, fontSize: 13, color: (t) => palette(t).sidebar?.muted }}>
          {APP_DESCRIPTION}
        </Typography>
      </Box>

      <Box sx={{ position: 'relative', display: 'grid', placeItems: 'center', px: { xs: 2.5, sm: 4 }, py: { xs: 4, md: 6 } }}>
        <Box sx={{ position: 'absolute', top: 12, right: 12 }}>
          <ColorModeToggle />
        </Box>
        <Box sx={{ width: '100%', maxWidth: 420 }}>{children}</Box>
      </Box>
    </Box>
  );
}
