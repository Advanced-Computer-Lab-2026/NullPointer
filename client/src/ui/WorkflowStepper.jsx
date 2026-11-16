import { Box, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import { palette } from './themeVars';

// Shows where a request or schedule is in its flow, so the user always sees what happens next (rubric: Visibility).
// steps = ['Submitted', 'Under review', 'Decided']; activeStep = index of the current step (steps.length = all done).
// failed = true marks the current step as stopped (rejected, expired).
export default function WorkflowStepper({ steps, activeStep, failed = false }) {
  return (
    <Box
      component="ol"
      aria-label="Progress"
      sx={{
        listStyle: 'none',
        m: 0,
        p: 0,
        display: 'grid',
        gap: { xs: 1.5, sm: 2 },
        width: '100%',
        // Every step but the last shares the width (its connector line stretches); the last step is only as wide as
        // its label, so the bar runs to the right edge instead of leaving an empty last column.
        gridTemplateColumns: {
          xs: '1fr',
          sm: steps.length > 1 ? `repeat(${steps.length - 1}, minmax(0, 1fr)) auto` : '1fr',
        },
      }}
    >
      {steps.map((label, index) => {
        const state = index < activeStep ? 'done' : index === activeStep ? (failed ? 'failed' : 'now') : 'todo';
        const last = index === steps.length - 1;
        return (
          <Box
            component="li"
            key={label}
            aria-current={state === 'now' || state === 'failed' ? 'step' : undefined}
            sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}
          >
            <Box
              sx={(t) => {
                const p = palette(t);
                const base = {
                  width: 28,
                  height: 28,
                  flexShrink: 0,
                  borderRadius: '50%',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 13,
                  fontWeight: 700,
                  boxSizing: 'border-box',
                };
                if (state === 'done') return { ...base, bgcolor: p.primary.main, color: p.primary.contrastText };
                if (state === 'failed') return { ...base, bgcolor: p.error.main, color: p.error.contrastText };
                if (state === 'now') {
                  return {
                    ...base,
                    border: '2px solid',
                    borderColor: p.thread?.main ?? p.secondary.main,
                    bgcolor: p.thread?.soft ?? 'transparent',
                    color: p.thread?.ink ?? p.secondary.main,
                  };
                }
                return { ...base, border: '1.5px solid', borderColor: p.seam ?? p.divider, color: p.text.secondary };
              }}
            >
              {state === 'done' && <CheckIcon sx={{ fontSize: 16 }} />}
              {state === 'failed' && <PriorityHighIcon sx={{ fontSize: 16 }} />}
              {(state === 'now' || state === 'todo') && index + 1}
            </Box>
            <Typography
              variant="body2"
              sx={{
                fontWeight: state === 'todo' ? 500 : 700,
                color: state === 'todo' ? 'text.secondary' : state === 'failed' ? 'error.main' : 'text.primary',
                minWidth: 0,
              }}
            >
              {label}
            </Typography>
            {!last && (
              <Box
                aria-hidden="true"
                sx={(t) => ({
                  display: { xs: 'none', sm: 'block' },
                  flex: 1,
                  minWidth: 16,
                  height: 2,
                  borderRadius: 1,
                  bgcolor: state === 'done' ? palette(t).primary.main : palette(t).seam ?? palette(t).divider,
                })}
              />
            )}
          </Box>
        );
      })}
    </Box>
  );
}
