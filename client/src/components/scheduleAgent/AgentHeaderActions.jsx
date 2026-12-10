import { Button, Stack, Tooltip } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';

// Schedule agent: the two buttons the draft editor shows in its header (Advisor only): ask the agent, and the one-click
// automatic draft. The automatic draft needs an editable draft with nothing unsaved, so a proposal is never built from
// a screen the server has not seen; the tooltip says why it is off.
export default function AgentHeaderActions({ agent, editable, dirty }) {
  const reason = !editable
    ? 'Only a draft that can be edited can be built automatically'
    : dirty
      ? 'Save your changes first, so the proposal starts from what is saved'
      : '';
  return (
    <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
      <Button onClick={agent.openPanel} startIcon={<EventAvailableOutlinedIcon />}>
        Ask the agent
      </Button>
      <Tooltip title={reason}>
        <span>
          <Button
            variant="outlined"
            onClick={agent.autoBuild}
            loading={agent.busy === 'build'}
            disabled={Boolean(reason) || Boolean(agent.busy)}
            startIcon={<AutoAwesomeOutlinedIcon />}
          >
            Auto-build draft
          </Button>
        </span>
      </Tooltip>
    </Stack>
  );
}
