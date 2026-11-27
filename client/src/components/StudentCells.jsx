import { Fragment } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import dayjs from 'dayjs';
import { StatusChip } from '../ui';

// Compact table cells shared by the Students and Advising students lists (UI revamp): related fields share one
// column so every field fits without scrolling sideways.

// The main value, and a smaller line under it. `wrapSub` lets a long second line wrap (for example advising reasons).
// `breakSub` lets the second line wrap so a table can shrink to fit instead of scrolling. An email only breaks before
// its "@" or a dot of its domain (never inside a word), and other long words only break when nothing else fits.
export function TwoLines({ main, sub, wrapSub = false, breakSub = false }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>{main}</Typography>
      {sub && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{
            fontSize: 12.5,
            whiteSpace: wrapSub || breakSub ? 'normal' : 'nowrap',
            overflowWrap: breakSub ? 'break-word' : undefined,
            maxWidth: wrapSub ? 260 : undefined,
          }}
        >
          {breakSub && typeof sub === 'string' && sub.includes('@')
            ? // Break points before the "@" and before each dot of the domain only: name / @student / .guc.edu.eg
              sub.split(/(?=@)|(?=\.)(?<=@.*)/).map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && <wbr />}
                  {part}
                </Fragment>
              ))
            : sub}
        </Typography>
      )}
    </Box>
  );
}

// A student code (64-10001) in the mono font.
export function StudentIdText({ value }) {
  return (
    <Typography
      sx={(t) => ({ fontFamily: t.typography.fontFamilyMono, fontSize: 13, whiteSpace: 'nowrap' })}
    >
      {value ?? '—'}
    </Typography>
  );
}

// Plain text that does not wrap (names).
export function NoWrap({ children }) {
  return <Box sx={{ whiteSpace: 'nowrap' }}>{children ?? '—'}</Box>;
}

// "Good Academic Standing" -> "Good standing" in a table, so the column stays narrow (same chip colour).
const STANDING_SHORT = { 'Good Academic Standing': 'Good standing' };
export function StandingChip({ status }) {
  return status ? <StatusChip status={status} label={STANDING_SHORT[status] ?? status} /> : '—';
}

// The workflow status chip with the blocking step under it.
export function WorkflowCell({ status, blockingStep }) {
  return (
    <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
      {status ? <StatusChip status={status} /> : '—'}
      {blockingStep && (
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: 12.5 }}>
          {blockingStep}
        </Typography>
      )}
    </Stack>
  );
}

// A date over its time: "25 Nov 2026" / "23:04".
export function DateTimeCell({ value }) {
  if (!value) return '—';
  return <TwoLines main={dayjs(value).format('D MMM YYYY')} sub={dayjs(value).format('HH:mm')} />;
}