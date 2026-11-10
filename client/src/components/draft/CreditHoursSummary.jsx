import { Box, Stack } from '@mui/material';
import PlaylistAddCheckOutlinedIcon from '@mui/icons-material/PlaylistAddCheckOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import AddCircleOutlineOutlinedIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import HourglassBottomOutlinedIcon from '@mui/icons-material/HourglassBottomOutlined';
import { InlineAlert, StatCard } from '../../ui';

// REQ-073: selected, allowed, extra and remaining credit hours while building an advising student's schedule.
// `summary` comes from summarizeHours() (utils/creditHours.js), so it follows what is picked right now.
export default function CreditHoursSummary({ summary }) {
  const { allowed, selected, mandatory, extra, remaining, mandatoryUsesAllHours } = summary;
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
          value={allowed}
          hint="Set by the student's semester and standing"
          icon={VerifiedOutlinedIcon}
          tone="secondary"
        />
        <StatCard
          label="Extra hours"
          value={extra}
          hint={extra > 0 ? 'Need the Coordinator approval' : 'Within the allowance'}
          icon={AddCircleOutlineOutlinedIcon}
          tone={extra > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Remaining hours"
          value={remaining}
          hint="Still free to add"
          icon={HourglassBottomOutlinedIcon}
          tone="success"
        />
      </Box>
      {extra > 0 && (
        <InlineAlert severity="warning" title="Over the allowed hours">
          This schedule is {extra} {extra === 1 ? 'hour' : 'hours'} over the allowance. The extra hours need the
          Coordinator approval and the student pays for them.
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
