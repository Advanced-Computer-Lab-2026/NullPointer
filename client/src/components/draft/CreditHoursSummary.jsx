import { Box, Stack } from '@mui/material';
import PlaylistAddCheckOutlinedIcon from '@mui/icons-material/PlaylistAddCheckOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import AddCircleOutlineOutlinedIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import HourglassBottomOutlinedIcon from '@mui/icons-material/HourglassBottomOutlined';
import { InlineAlert, StatCard } from '../../ui';

// REQ-073: selected, allowed, extra and remaining credit hours while building an advising student's schedule.
// `summary` comes from summarizeHours() (utils/creditHours.js), so it follows what is picked right now.
// `allowance` says why the allowance is missing: 'none' (the semester has none) or 'unavailable' (it could not load).
export default function CreditHoursSummary({ summary, allowance = 'none' }) {
  const { allowed, selected, mandatory, extra, remaining, mandatoryUsesAllHours } = summary;
  const known = allowed !== null;
  const missingHint =
    allowance === 'unavailable' ? 'Could not load the allowance' : 'No allowance set for this semester';
  return (
    <Stack spacing={2}>
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' },
        }}
      >
        <StatCard
          label="Selected hours"
          value={selected}
          hint={`${mandatory} from mandatory courses`}
          icon={PlaylistAddCheckOutlinedIcon}
        />
        <StatCard
          label="Allowed hours"
          value={known ? allowed : '-'}
          hint={known ? "Set by the student's semester and standing" : missingHint}
          icon={VerifiedOutlinedIcon}
          tone="secondary"
        />
        <StatCard
          label="Extra hours"
          value={known ? extra : '-'}
          hint={!known ? missingHint : extra > 0 ? 'Need Coordinator approval' : 'Within the allowance'}
          icon={AddCircleOutlineOutlinedIcon}
          tone={extra > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Remaining hours"
          value={known ? remaining : '-'}
          hint={known ? 'Still free to add' : missingHint}
          icon={HourglassBottomOutlinedIcon}
          tone="success"
        />
      </Box>
      {extra > 0 && (
        <InlineAlert severity="warning" title="Over the allowed hours">
          This schedule is {extra} {extra === 1 ? 'hour' : 'hours'} over the allowance. The extra hours need
          Coordinator approval before the schedule can be processed, and the student pays for them.
        </InlineAlert>
      )}
      {extra === 0 && mandatoryUsesAllHours && (
        <InlineAlert severity="info">
          The mandatory courses use all the allowed hours. No other course can be added without approved extra
          hours.
        </InlineAlert>
      )}
    </Stack>
  );
}
