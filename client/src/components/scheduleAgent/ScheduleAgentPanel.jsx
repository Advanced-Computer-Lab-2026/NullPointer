import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SendIcon from '@mui/icons-material/Send';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { ConfirmDialog, EmptyState, ErrorState, InlineAlert, LoadingState } from '../../ui';
import AgentMessage from './AgentMessage';
import { PANEL_WIDTH, clampPanelWidth } from './panelWidth';

// Schedule agent window, docked on the right of the draft editor (Advisor only). It is NOT the system helper bot:
// it only talks about this student's schedule, it is reached only from this page, and it changes the draft only when
// the advisor confirms. `agent` is what useScheduleAgent returns.

const SUGGESTIONS = [
  'Which eligible courses fit in this schedule?',
  'Can I swap one course for another?',
  'Why is a mandatory course missing?',
];

// Width of the window (panelWidth.js): the advisor drags its left edge (or uses the arrow keys on it) to make it wider
// or narrower. The page that docks the window owns the width (`width` + `onWidthChange`) so it can make room for it.
const { DEFAULT: DEFAULT_WIDTH, MIN: MIN_WIDTH, MAX: MAX_WIDTH, KEY_STEP } = PANEL_WIDTH;
// From sm up the window starts below the app's top bar (AppLayout: a 64px toolbar and its 1px bottom border), so the
// notifications and the user menu stay visible beside it. Below sm it is full screen, as before.
const TOP_BAR_HEIGHT = 65;

// The change the agent prepared, with Cancel and Save to draft (which asks to confirm first). While the page has
// changes that are not saved, saving the proposal is off: reloading the draft would drop them.
function PendingAction({ action, busy, dirty, onDecide }) {
  const [confirming, setConfirming] = useState(false);
  const removing = action.removedCodes ?? [];
  return (
    <>
      <InlineAlert
        severity="warning"
        title="Waiting for your confirmation"
        action={
          <Stack direction="row" spacing={1}>
            <Button
              size="small"
              color="inherit"
              onClick={() => onDecide('cancel')}
              loading={busy === 'cancel'}
              disabled={Boolean(busy)}
            >
              Cancel
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={() => setConfirming(true)}
              loading={busy === 'decide'}
              disabled={Boolean(busy) || dirty}
            >
              Save to draft
            </Button>
          </Stack>
        }
      >
        {action.summary}. Nothing is saved until you confirm.
        {dirty && ' Save or discard your changes on the page first.'}
      </InlineAlert>
      <ConfirmDialog
        open={confirming}
        title="Save this proposal to the draft?"
        description={`The proposed courses and slots are saved to the draft and take their seats.${
          removing.length
            ? ` ${removing.join(', ')} will be removed from the draft and its seats given back.`
            : ''
        } The schedule stays a draft: you still check it and mark it ready for review yourself.`}
        confirmLabel="Save to draft"
        loading={busy === 'decide'}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await onDecide('confirm');
          setConfirming(false);
        }}
      />
    </>
  );
}

// The thin bar on the left edge of the window. Drag it, or focus it and press the left or right arrow.
// A double click puts the window back to its normal width. `onResizing` says when a drag starts and ends (the page's
// margin follows the drag without an animation).
function ResizeHandle({ width, onResize, onResizing }) {
  const startDrag = (e) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture?.(e.pointerId);
    onResizing?.(true);
    const onMove = (ev) => onResize(window.innerWidth - ev.clientX);
    const onUp = () => {
      onResizing?.(false);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onResize(width + KEY_STEP);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onResize(width - KEY_STEP);
    }
  };

  return (
    <Tooltip title="Drag to resize" placement="left">
      <Box
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the schedule agent"
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={onKeyDown}
        onDoubleClick={() => onResize(DEFAULT_WIDTH)}
        sx={{
          display: { xs: 'none', sm: 'block' },
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          width: 6,
          zIndex: 1,
          cursor: 'col-resize',
          touchAction: 'none',
          bgcolor: 'transparent',
          transition: 'background-color 120ms',
          '&:hover, &:focus-visible, &:active': { bgcolor: 'primary.main', outline: 'none' },
        }}
      />
    </Tooltip>
  );
}

/**
 * `width` + `onWidthChange` (optional): the page owns the width (useAgentPanelWidth) to make room for the window;
 * `onWidthChange` receives the wanted width and the page clamps it. Without them the window keeps its own width.
 * `onResizingChange(true | false)`: a drag of the edge starts or ends.
 */
export default function ScheduleAgentPanel({
  agent,
  canBuild,
  dirty = false,
  width: controlledWidth,
  onWidthChange,
  onResizingChange,
}) {
  const [text, setText] = useState('');
  const [clearing, setClearing] = useState(false);
  const [ownWidth, setOwnWidth] = useState(DEFAULT_WIDTH);
  const controlled = controlledWidth !== undefined && Boolean(onWidthChange);
  const width = controlled ? controlledWidth : ownWidth;
  // the min/max rules always apply; the page owning the width may narrow it further (its own left edge)
  const resize = (w) => (controlled ? onWidthChange : setOwnWidth)(clampPanelWidth(w));
  const endRef = useRef(null);
  const { conversation, loading, error, busy } = agent;
  const messages = conversation?.messages ?? [];

  // Keeps the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, busy]);

  // Keeps the window inside the screen when the browser gets smaller (the page owning the width does this itself).
  useEffect(() => {
    if (controlled) return undefined;
    const onWindowResize = () => setOwnWidth((w) => clampPanelWidth(w));
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, [controlled]);

  // Sends the typed question and empties the box when it was sent.
  const send = async () => {
    const sent = await agent.ask(text);
    if (sent) setText('');
  };

  return (
    <Drawer
      anchor="right"
      variant="persistent"
      open={agent.open}
      sx={{
        '& .MuiDrawer-paper': {
          width: { xs: '100%', sm: width },
          boxSizing: 'border-box',
          top: { xs: 0, sm: TOP_BAR_HEIGHT },
          height: { xs: '100%', sm: `calc(100% - ${TOP_BAR_HEIGHT}px)` },
        },
      }}
    >
      <ResizeHandle width={width} onResize={resize} onResizing={onResizingChange} />
      <Stack sx={{ height: '100%' }}>
        <Stack direction="row" spacing={1} sx={{ p: 2, pb: 1, alignItems: 'flex-start' }}>
          <EventAvailableOutlinedIcon color="primary" sx={{ mt: 0.5 }} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              Schedule agent
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {conversation
                ? `${conversation.student.fullName} · ${conversation.term.label}`
                : 'Loading…'}
            </Typography>
          </Box>
          <Tooltip title="Close">
            <IconButton aria-label="Close the schedule agent" onClick={agent.close}>
              <CloseIcon />
            </IconButton>
          </Tooltip>
        </Stack>
        <Typography variant="caption" sx={{ color: 'text.secondary', px: 2, pb: 1 }}>
          Answers only about this student&apos;s schedule and the scheduling rules. For anything
          else, use the system helper bot.
        </Typography>
        <Stack direction="row" spacing={1} sx={{ px: 2, pb: 1 }}>
          <Button
            size="small"
            variant="outlined"
            onClick={agent.autoBuild}
            disabled={!canBuild || Boolean(busy)}
            loading={busy === 'build'}
          >
            Auto-build draft
          </Button>
          <Button
            size="small"
            onClick={() => setClearing(true)}
            disabled={!messages.length || Boolean(busy)}
          >
            Clear conversation
          </Button>
        </Stack>
        <Divider />

        <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }} role="log" aria-live="polite">
          {loading && <LoadingState variant="list" rows={3} />}
          {!loading && error && (
            <ErrorState title="Could not open the agent" message={error} onRetry={agent.reload} />
          )}
          {!loading && !error && conversation && messages.length === 0 && (
            <EmptyState
              title="Ask about this student's schedule"
              description="Build a draft automatically, or ask whether a course can be taken, swapped or why it was left out."
              action={
                <Stack spacing={1}>
                  {SUGGESTIONS.map((s) => (
                    <Button
                      key={s}
                      size="small"
                      onClick={() => setText(s)}
                      disabled={!conversation.agentAvailable}
                    >
                      {s}
                    </Button>
                  ))}
                </Stack>
              }
            />
          )}
          <Stack spacing={1.5}>
            {messages.map((m) => (
              <AgentMessage key={m.id} message={m} />
            ))}
          </Stack>
          {(busy === 'ask' || busy === 'build') && (
            <Box sx={{ mt: 1.5 }}>
              <LinearProgress />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {busy === 'build' ? 'Building a legal draft…' : 'The agent is checking the rules…'}
              </Typography>
            </Box>
          )}
          <div ref={endRef} />
        </Box>

        <Divider />
        <Stack spacing={1} sx={{ p: 2 }}>
          {conversation?.pendingAction && (
            <PendingAction
              action={conversation.pendingAction}
              busy={busy}
              dirty={dirty}
              onDecide={agent.decide}
            />
          )}
          {conversation && !conversation.agentAvailable && (
            <InlineAlert severity="info">
              Questions are turned off because the AI key is not set up on the server. Auto-build
              still works.
            </InlineAlert>
          )}
          <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
            <TextField
              label="Ask the agent"
              placeholder="For example: can I swap CSEN 962 for CSEN 963?"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!busy) send();
                }
              }}
              multiline
              maxRows={4}
              fullWidth
              size="small"
              disabled={!conversation?.agentAvailable}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <Tooltip title="Send">
              <span>
                <IconButton
                  aria-label="Send the question"
                  color="primary"
                  onClick={send}
                  disabled={!text.trim() || Boolean(busy) || !conversation?.agentAvailable}
                >
                  <SendIcon />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        </Stack>
      </Stack>

      <ConfirmDialog
        open={clearing}
        title="Clear this conversation?"
        description="Every message about this student is removed. A change still waiting for confirmation is cancelled. The draft itself is not changed."
        confirmLabel="Clear"
        tone="error"
        loading={busy === 'clear'}
        onClose={() => setClearing(false)}
        onConfirm={async () => {
          await agent.clear();
          setClearing(false);
        }}
      />
    </Drawer>
  );
}