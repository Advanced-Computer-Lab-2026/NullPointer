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

// Schedule agent window, docked on the right of the draft editor (Advisor only). It is NOT the system helper bot:
// it only talks about this student's schedule, it is reached only from this page, and it changes the draft only when
// the advisor confirms. `agent` is what useScheduleAgent returns.

const SUGGESTIONS = [
  'Which eligible courses fit in this schedule?',
  'Can I swap one course for another?',
  'Why is a mandatory course missing?',
];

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

export default function ScheduleAgentPanel({ agent, canBuild, dirty = false }) {
  const [text, setText] = useState('');
  const [clearing, setClearing] = useState(false);
  const endRef = useRef(null);
  const { conversation, loading, error, busy } = agent;
  const messages = conversation?.messages ?? [];

  // Keeps the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, busy]);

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
      sx={{ '& .MuiDrawer-paper': { width: { xs: '100%', sm: 460 }, boxSizing: 'border-box' } }}
    >
      <Stack sx={{ height: '100%' }}>
        <Stack direction="row" spacing={1} sx={{ p: 2, pb: 1, alignItems: 'flex-start' }}>
          <EventAvailableOutlinedIcon color="primary" sx={{ mt: 0.5 }} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              Schedule agent
            </Typography>
            <Typography variant="body2" color="text.secondary">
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
        <Typography variant="caption" color="text.secondary" sx={{ px: 2, pb: 1 }}>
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
              <Typography variant="caption" color="text.secondary">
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
