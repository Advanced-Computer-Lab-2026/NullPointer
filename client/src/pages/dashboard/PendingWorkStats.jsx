import { Box } from '@mui/material';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import { StatCard } from '../../ui';

const TILES = {
  students: { label: 'Students', icon: PeopleOutlineIcon, tone: 'primary' },
  blocked: { label: 'Blocked', icon: BlockOutlinedIcon, tone: 'error' },
  awaitingAction: { label: 'Requests awaiting action', icon: PendingActionsOutlinedIcon, tone: 'warning' },
  completedSwaps: { label: 'Completed swaps', icon: SwapHorizOutlinedIcon, tone: 'success' },
};

// The pending-work totals as stat tiles, in a grid that wraps at phone width.
// `links` (optional): { [key]: to } makes that tile a link (the pending-work page uses them as filter shortcuts).
export default function PendingWorkStats({ totals, keys = Object.keys(TILES), links = {} }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: `repeat(${keys.length}, 1fr)` },
      }}
    >
      {keys.map((key) => (
        <StatCard
          key={key}
          label={TILES[key].label}
          value={totals?.[key] ?? 0}
          icon={TILES[key].icon}
          tone={TILES[key].tone}
          to={links[key]}
        />
      ))}
    </Box>
  );
}
