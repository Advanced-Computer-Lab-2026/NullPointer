import { Box, Stack, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import CheckIcon from '@mui/icons-material/Check';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import { palette } from '../ui/themeVars';
import { slotTone } from '../utils/scheduleConstants';

// The picture on the ink panel of the pages before login (UI revamp, PM feedback: the old list of three sentences
// said nothing). It is a small, made-up scene of Wovn itself, drawn with the app's own colours, so a first-time
// visitor sees what the product is: the weekly timetable, the advising steps and a request being answered.
//   scene="login"  the week, the advising steps and an accepted swap
//   scene="reset"  the one-time code email and the new password, the steps of resetting a password
// Purely decorative (aria-hidden): the pages' text says everything that matters.

const rise = keyframes`from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; }`;
const weave = keyframes`from { stroke-dashoffset: 420; } to { stroke-dashoffset: 0; }`;
const pop = keyframes`0% { opacity: 0; transform: scale(0.6); } 70% { transform: scale(1.06); } 100% { opacity: 1; transform: none; }`;

const motion = (name, delay = 0, duration = 600) => ({
  animation: `${name} ${duration}ms cubic-bezier(.2,.7,.2,1) ${delay}ms both`,
  '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
});

// A card floating on the ink panel: paper surface, stitched (dashed) inner edge like the app's tiles. The tilt sits
// on an outer box, because the rise animation ends on `transform: none`.
function Card({ place, tilt = 0, delay = 0, children }) {
  return (
    <Box sx={{ position: 'absolute', transform: `rotate(${tilt}deg)`, ...place }}>
      <Box
        sx={(t) => ({
          bgcolor: 'background.paper',
          color: 'text.primary',
          borderRadius: 2,
          p: 1.75,
          boxShadow: '0 18px 40px rgba(0,0,0,0.35)',
          outline: `1.5px dashed ${palette(t).divider}`,
          outlineOffset: '-6px',
          ...motion(rise, delay),
        })}
      >
        {children}
      </Box>
    </Box>
  );
}

const Label = ({ children }) => (
  <Typography
    sx={{
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: '0.08em',
      textTransform: 'uppercase',
      color: 'text.secondary',
    }}
  >
    {children}
  </Typography>
);

// The week: 6 days by 5 slots, with a few sessions in the lecture / tutorial / lab colours.
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const WEEK = {
  'Sat-1': ['CSEN 701', 'lecture'],
  'Sat-2': ['CSEN 702', 'tutorial'],
  'Sun-0': ['DMET 502', 'lecture'],
  'Sun-3': ['CSEN 704', 'lab'],
  'Mon-1': ['CSEN 703', 'tutorial'],
  'Mon-4': ['CSEN 702', 'lecture'],
  'Tue-2': ['DMET 502', 'lab'],
  'Wed-0': ['CSEN 701', 'tutorial'],
  'Wed-3': ['CSEN 703', 'lecture'],
  'Thu-1': ['CSEN 704', 'lecture'],
  'Thu-4': ['CSEN 701', 'lab'],
};

function WeekCard() {
  let order = 0;
  return (
    <Card delay={100} tilt={-2.5} place={{ top: '6%', left: '4%', width: '78%' }}>
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 1.25 }}
      >
        <Typography sx={{ fontWeight: 700, fontSize: 15 }}>My schedule</Typography>
        <Label>Winter 2026/2027</Label>
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: '30px repeat(5, 1fr)', gap: 0.5 }}>
        {DAYS.map((day) => [
          <Typography
            key={day}
            sx={{ fontSize: 10, fontWeight: 700, color: 'text.secondary', alignSelf: 'center' }}
          >
            {day}
          </Typography>,
          ...[0, 1, 2, 3, 4].map((slot) => {
            const session = WEEK[`${day}-${slot}`];
            if (!session)
              return (
                <Box
                  key={`${day}-${slot}`}
                  sx={(t) => ({ height: 26, borderRadius: 0.75, bgcolor: palette(t).action.hover })}
                />
              );
            const [code, type] = session;
            order += 1;
            return (
              <Box
                key={`${day}-${slot}`}
                sx={(t) => {
                  const tone = slotTone(t, type);
                  return {
                    height: 26,
                    borderRadius: 0.75,
                    bgcolor: tone.bg,
                    border: `1px solid ${tone.border}`,
                    color: tone.main,
                    fontFamily: t.typography.fontFamilyMono,
                    fontSize: 9,
                    fontWeight: 700,
                    display: 'grid',
                    placeItems: 'center',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    ...motion(pop, 450 + order * 70, 420),
                  };
                }}
              >
                {code}
              </Box>
            );
          }),
        ])}
      </Box>
    </Card>
  );
}

function AdvisingCard() {
  const steps = [
    ['Preferences sent', true],
    ['Draft by your advisor', true],
    ['Ready for your review', false],
  ];
  return (
    <Card delay={500} tilt={2} place={{ top: '44%', right: '2%', width: '56%' }}>
      <Label>Your advising</Label>
      <Stack spacing={0.9} sx={{ mt: 1 }}>
        {steps.map(([text, done], i) => (
          <Stack key={text} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box
              sx={(t) => ({
                width: 20,
                height: 20,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                fontSize: 11,
                fontWeight: 700,
                bgcolor: done ? palette(t).success.main : 'transparent',
                color: done ? palette(t).success.contrastText : palette(t).primary.main,
                border: done ? 'none' : `1.5px solid ${palette(t).primary.main}`,
              })}
            >
              {done ? <CheckIcon sx={{ fontSize: 14 }} /> : i + 1}
            </Box>
            <Typography sx={{ fontSize: 13, fontWeight: done ? 500 : 700 }}>{text}</Typography>
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}

function SwapCard() {
  return (
    <Card delay={850} tilt={-1.5} place={{ bottom: '8%', left: '8%', width: '62%' }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
        <Box
          sx={(t) => ({
            width: 34,
            height: 34,
            flexShrink: 0,
            borderRadius: 1,
            display: 'grid',
            placeItems: 'center',
            bgcolor: slotTone(t, 'tutorial').bg,
            color: slotTone(t, 'tutorial').main,
          })}
        >
          <SwapHorizIcon fontSize="small" />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>Swap accepted</Typography>
          <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>
            CSEN 702 tutorial → Saturday, 2nd slot
          </Typography>
        </Box>
      </Stack>
    </Card>
  );
}

function CodeCard() {
  return (
    <Card delay={100} tilt={-2} place={{ top: '10%', left: '6%', width: '76%' }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1.5 }}>
        <Box
          sx={(t) => ({
            width: 34,
            height: 34,
            borderRadius: 1,
            display: 'grid',
            placeItems: 'center',
            bgcolor: slotTone(t, 'lecture').bg,
            color: slotTone(t, 'lecture').main,
          })}
        >
          <MarkEmailReadOutlinedIcon fontSize="small" />
        </Box>
        <Box>
          <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>Your Wovn code</Typography>
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
            Sent to your GUC email
          </Typography>
        </Box>
      </Stack>
      <Stack direction="row" spacing={0.75}>
        {['4', '8', '2', '9', '1', '6'].map((digit, i) => (
          <Box
            key={i}
            sx={(t) => ({
              flex: 1,
              height: 40,
              borderRadius: 1,
              display: 'grid',
              placeItems: 'center',
              fontFamily: t.typography.fontFamilyMono,
              fontSize: 18,
              fontWeight: 700,
              border: `1.5px solid ${palette(t).divider}`,
              ...motion(pop, 450 + i * 90, 420),
            })}
          >
            {digit}
          </Box>
        ))}
      </Stack>
    </Card>
  );
}

function NewPasswordCard() {
  return (
    <Card delay={650} tilt={2} place={{ top: '48%', right: '4%', width: '60%' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.25 }}>
        <LockResetOutlinedIcon fontSize="small" color="primary" />
        <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>New password</Typography>
      </Stack>
      <Box
        sx={(t) => ({
          height: 30,
          borderRadius: 1,
          border: `1.5px solid ${palette(t).divider}`,
          px: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 0.6,
        })}
      >
        {Array.from({ length: 9 }, (_, i) => (
          <Box
            key={i}
            sx={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              bgcolor: 'text.primary',
              ...motion(pop, 900 + i * 60, 300),
            }}
          />
        ))}
      </Box>
      <Stack spacing={0.5} sx={{ mt: 1 }}>
        {['At least 6 characters', 'Both passwords match'].map((rule) => (
          <Stack key={rule} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <CheckIcon sx={{ fontSize: 14, color: (t) => palette(t).success.main }} />
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{rule}</Typography>
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}

function DoneCard() {
  return (
    <Card delay={1100} tilt={-1.5} place={{ bottom: '10%', left: '12%', width: '54%' }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
        <Box
          sx={(t) => ({
            width: 30,
            height: 30,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            bgcolor: palette(t).success.main,
            color: palette(t).success.contrastText,
          })}
        >
          <CheckIcon fontSize="small" />
        </Box>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>Back to your week</Typography>
      </Stack>
    </Card>
  );
}

// The orange thread of the logo, running behind the cards and tying them together.
function Thread() {
  return (
    <Box
      component="svg"
      viewBox="0 0 400 400"
      preserveAspectRatio="none"
      sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
    >
      <Box
        component="path"
        d="M -10 120 C 120 60, 260 200, 180 230 S 60 330, 210 350 S 380 300, 420 380"
        sx={(t) => ({
          fill: 'none',
          stroke: palette(t).sidebar?.thread,
          strokeWidth: 2.5,
          strokeDasharray: '7 7',
          strokeLinecap: 'round',
          opacity: 0.9,
          ...motion(weave, 0, 1800),
        })}
      />
    </Box>
  );
}

export default function AuthShowcase({ scene = 'login' }) {
  return (
    <Box
      aria-hidden
      sx={{
        position: 'relative',
        width: '100%',
        maxWidth: 520,
        aspectRatio: '1 / 0.92',
        mx: 'auto',
      }}
    >
      <Thread />
      {scene === 'reset' ? (
        <>
          <CodeCard />
          <NewPasswordCard />
          <DoneCard />
        </>
      ) : (
        <>
          <WeekCard />
          <AdvisingCard />
          <SwapCard />
        </>
      )}
    </Box>
  );
}
