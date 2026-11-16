import { Box, Stack } from '@mui/material';
import PlaylistAddCheckOutlinedIcon from '@mui/icons-material/PlaylistAddCheckOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import AddCircleOutlineOutlinedIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import HourglassBottomOutlinedIcon from '@mui/icons-material/HourglassBottomOutlined';
import { InlineAlert, StatCard } from '../../ui';

// REQ-073: selected, allowed, extra and remaining credit hours while building an advising student's schedule.
// `summary` comes from summarizeHours() (utils/creditHours.js), so it follows what is picked right now.
// `allowance` says why the allowance is missing: 'none' (the semester has none) or 'unavailable' (it could not load).
// `bachelorProject` (REQ-060) is the server's bachelor term, null in a normal term: then `summary.project` holds the
// project's hours and every other course hour is an extra hour (docs/schema.md, "Bachelor term").
export default function CreditHoursSummary({ summary, allowance = 'none', bachelorProject = null }) {
  const { allowed, selected, mandatory, extra, remaining, mandatoryUsesAllHours, project } = summary;
  const known = allowed !== null;
  const isBachelorTerm = Boolean(bachelorProject);
  const missingHint =
    allowance === 'unavailable' ? 'Could not load the allowance' : 'No allowance set for this semester';
  const extraHint = isBachelorTerm
    ? 'Courses taken with the bachelor project'
    : !known
      ? missingHint
      : extra > 0
        ? 'Need Coordinator approval'
        : 'Within the allowance';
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
          hint={isBachelorTerm ? `${project} from the bachelor project` : `${mandatory} from mandatory courses`}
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
          value={known || isBachelorTerm ? extra : '-'}
          hint={extraHint}
          icon={AddCircleOutlineOutlinedIcon}
          tone={extra > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Remaining hours"
          value={known ? remaining : '-'}
          hint={!known ? missingHint : isBachelorTerm ? 'The bachelor term holds only the project and its courses' : 'Still free to add'}
          icon={HourglassBottomOutlinedIcon}
          tone="success"
        />
      </Box>
      {isBachelorTerm && (
        <InlineAlert severity="info" title="Bachelor term">
          The bachelor project ({bachelorProject.courseCode}) uses {project} hours. {bachelorProject.message} Every
          hour of those courses is an extra hour that needs Coordinator approval, and the student pays for it.
        </InlineAlert>
      )}
      {!isBachelorTerm && extra > 0 && (
        <InlineAlert severity="warning" title="Over the allowed hours">
          This schedule is {extra} {extra === 1 ? 'hour' : 'hours'} over the allowance. The extra hours need
          Coordinator approval before the schedule can be marked ready, and the student pays for them.
        </InlineAlert>
      )}
      {!isBachelorTerm && extra === 0 && mandatoryUsesAllHours && (
        <InlineAlert severity="info">
          The mandatory courses use all the allowed hours. No other course can be added without approved extra
          hours.
        </InlineAlert>
      )}
    </Stack>
  );
}
