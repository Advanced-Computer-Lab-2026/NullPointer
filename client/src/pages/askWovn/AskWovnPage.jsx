import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Box, Button, IconButton, Paper, Stack, TextField, Typography } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import CloseIcon from '@mui/icons-material/Close';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import { askWovn, confirmAskWovn } from '../../api/askWovn';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { ConfirmDialog, InlineAlert, useNotify } from '../../ui';
import AnswerText from './AnswerText';

const MAX_LENGTH = 1000;
const MAX_SAVED_MESSAGES = 50;
const MAX_CONTEXT_MESSAGES = 12;
const MAX_CONTEXT_LENGTH = 2000;
const DEFAULT_CHAT_WIDTH = 368;
const MIN_CHAT_WIDTH = 320;
const CHAT_WIDTH_KEY = 'ask-wovn:width';

// Keep the chosen desktop width for this browser tab's session.
function loadChatWidth() {
  try {
    const width = Number(sessionStorage.getItem(CHAT_WIDTH_KEY));
    return Number.isFinite(width) && width >= MIN_CHAT_WIDTH && width <= 3000
      ? width
      : DEFAULT_CHAT_WIDTH;
  } catch {
    return DEFAULT_CHAT_WIDTH;
  }
}

const SUGGESTIONS = {
  [ROLES.NORMAL_STUDENT]: [
    'When is my next class, and where?',
    'Show my available swap destinations.',
    'Do I have new notifications?',
    'What is my weekly schedule?',
  ],
  [ROLES.ADVISING_STUDENT]: [
    'When is my next class, and where?',
    'What is the status of my slot-change request?',
    'Show my approved extra hours.',
    'Do I have new notifications?',
  ],
  [ROLES.ADVISOR]: [
    'Which of my students are awaiting a payment choice?',
    'Find an advising student by name.',
    'What extra-hours requests can I see?',
    'Do I have new notifications?',
  ],
  [ROLES.COORDINATOR]: [
    "What's waiting for me today?",
    'Which students are awaiting action?',
    'Show the latest extra-hours financial records.',
    'Do I have new notifications?',
  ],
  [ROLES.ADMINISTRATOR]: [
    'Show the latest extra-hours financial records.',
    'Which accounts are inactive?',
    'Show the current academic terms.',
    'Do I have new notifications?',
  ],
};

// The fixed pages the backend can cite (docs/ASK_WOVN.md), as readable link names.
const SOURCE_LABELS = {
  '/my-schedule': 'My schedule',
  '/?notifications=open': 'Notifications',
  '/advising-students': 'Advising students',
  '/pending-work': 'Pending work',
  '/financial-records': 'Financial records',
  '/terms': 'Academic terms',
  '/users': 'Accounts',
  '/students': 'Students',
  '/profile': 'My profile',
  '/swap-requests': 'Swap requests',
  '/preferences': 'My preferences',
  '/wallet': 'My wallet',
  '/slot-change-requests': 'Slot change requests',
  '/my-extra-hours': 'My extra hours',
  '/my-graduation-plan': 'My graduation plan',
  '/my-exit-exam-requests': 'My exit exam requests',
  '/extra-hours': 'Extra hours requests',
  '/schedule-activity': 'Schedule activity',
  '/courses': 'Courses',
  '/offerings': 'Offerings',
  '/academic-history': 'Academic history',
};
const sourceLabel = (path) => SOURCE_LABELS[path] ?? path;

// The backend ends an answer with "Sources: [Open page](/path)". The links are shown from `sources` instead.
const answerText = (answer) =>
  String(answer ?? '')
    .split(/\n+\s*Sources:/)[0]
    .trim();

// Corner shapes of a chat bubble: the corner next to the speaker is square.
const USER_BUBBLE_RADIUS = '16px 4px 16px 16px';
const WOVN_BUBBLE_RADIUS = '4px 16px 16px 16px';

const newId = () => `${Date.now()}${Math.random().toString(36).slice(2, 7)}`;

// The conversation is kept in this browser tab (sessionStorage), per user, so it survives opening another page and
// coming back, and one account never sees another's. It disappears when the tab is closed or the chat is cleared.
const storageKey = (user) => {
  const id = user?.id ?? user?._id;
  return id ? `ask-wovn:${id}` : null;
};

function loadMessages(key) {
  if (!key) return [];
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((message) => String(message?.text ?? '').trim())
      : [];
  } catch {
    return [];
  }
}

function saveMessages(key, messages) {
  if (!key) return;
  try {
    if (messages.length > 0) {
      sessionStorage.setItem(key, JSON.stringify(messages.slice(-MAX_SAVED_MESSAGES)));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked or full: the chat simply is not remembered.
  }
}

// Mount a fresh chat for each signed-in account so proposals never cross accounts.
export default function AskWovnPage({ open = false, onOpen, onClose }) {
  const { user } = useAuth();
  const [localOpen, setLocalOpen] = useState(false);
  const [chatWidth, setChatWidth] = useState(loadChatWidth);
  const resizeStart = useRef(null);
  const isOpen = onOpen ? open : localOpen;

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_WIDTH_KEY, String(chatWidth));
    } catch {
      // Storage may be unavailable; resizing still works until the tab closes.
    }
  }, [chatWidth]);

  // Drag the left edge while keeping the chat anchored to the right side.
  function startResize(event) {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    event.preventDefault();
    resizeStart.current = {
      x: event.clientX,
      width: Math.min(chatWidth, Math.max(MIN_CHAT_WIDTH, window.innerWidth - 32)),
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  // Change only the desktop width; the fixed top and bottom stay in place.
  function moveResize(event) {
    if (!resizeStart.current) return;
    const maximum = Math.max(MIN_CHAT_WIDTH, window.innerWidth - 32);
    const next = resizeStart.current.width + resizeStart.current.x - event.clientX;
    setChatWidth(Math.min(maximum, Math.max(MIN_CHAT_WIDTH, next)));
  }

  // Release the drag when the mouse button is released or pointer capture is canceled.
  function stopResize() {
    resizeStart.current = null;
  }

  return (
    <>
      {!isOpen && (
        <Button
          variant="contained"
          startIcon={<AutoAwesomeOutlinedIcon />}
          onClick={onOpen ?? (() => setLocalOpen(true))}
          aria-label="Open Ask Wovn chat"
          sx={{
            position: 'fixed',
            right: { xs: 16, sm: 24 },
            bottom: { xs: 16, sm: 24 },
            zIndex: 'fab',
            borderRadius: 8,
            boxShadow: 8,
          }}
        >
          Ask Wovn
        </Button>
      )}
      <Paper
        component="aside"
        aria-label="Ask Wovn chat"
        elevation={8}
        sx={{
          display: isOpen ? 'flex' : 'none',
          flexDirection: 'column',
          position: 'fixed',
          zIndex: 'drawer',
          right: { xs: 0, md: 16 },
          bottom: { xs: 0, md: 16 },
          top: { xs: 60, md: 80 },
          width: { xs: '100%', md: chatWidth },
          maxWidth: { md: 'calc(100vw - 32px)' },
          borderRadius: { xs: 0, md: 3 },
          overflow: 'hidden',
        }}
      >
        <Box
          role="separator"
          aria-label="Resize Ask Wovn chat width"
          aria-orientation="vertical"
          title="Drag to resize chat width"
          onPointerDown={startResize}
          onPointerMove={moveResize}
          onPointerUp={stopResize}
          onPointerCancel={stopResize}
          sx={{
            display: { xs: 'none', md: 'block' },
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: 10,
            zIndex: 1,
            cursor: 'ew-resize',
            touchAction: 'none',
            userSelect: 'none',
            '&:hover': { bgcolor: 'action.hover' },
            '&::after': {
              content: '""',
              position: 'absolute',
              left: 4,
              top: 'calc(50% - 24px)',
              width: 2,
              height: 48,
              borderRadius: 1,
              bgcolor: 'divider',
            },
          }}
        />
        <AskWovnConversation
          key={storageKey(user)}
          user={user}
          onClose={onClose ?? (() => setLocalOpen(false))}
        />
      </Paper>
    </>
  );
}

// Ask Wovn: send a bounded chat history with each question; actions require separate confirmation.
function AskWovnConversation({ user, onClose }) {
  const notify = useNotify();
  const key = storageKey(user);
  const [messages, setMessages] = useState(() => loadMessages(key));
  const [question, setQuestion] = useState('');
  const [suggestionIndex, setSuggestionIndex] = useState(() =>
    Math.floor(Math.random() * (SUGGESTIONS[user?.role]?.length ?? 1)),
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    saveMessages(key, messages);
  }, [key, messages]);

  // Keep the newest message in view: the conversation scrolls inside its own box, the question box stays put.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, sending, error]);

  const suggestions = SUGGESTIONS[user?.role] ?? [];
  const suggestion = suggestions[suggestionIndex] ?? '';
  const suggestedQuestion = messages.length === 0 ? suggestion : '';
  const canSend = (question.trim().length > 0 || Boolean(suggestedQuestion)) && !sending;

  async function send(text) {
    const asked = text.trim();
    if (!asked || sending) return;
    const history = messages
      .filter(
        (message) =>
          (message.from === 'user' || message.from === 'assistant') &&
          String(message.text ?? '').trim(),
      )
      .slice(-MAX_CONTEXT_MESSAGES)
      .map((message) => ({
        type: message.from,
        content: String(message.text ?? '').slice(0, MAX_CONTEXT_LENGTH),
      }));
    setError('');
    setPendingConfirmation(null);
    setConfirmOpen(false);
    setSending(true);
    setQuestion('');
    setMessages((current) => [
      ...current,
      { id: newId(), from: 'user', text: asked, at: Date.now() },
    ]);
    try {
      const data = await askWovn(asked, history);
      const content = answerText(data.answer);
      if (!content) {
        setError('Ask Wovn returned an empty answer. Try again.');
        return;
      }
      const messageId = newId();
      if (data.confirmation?.token && data.confirmation?.summary) {
        setPendingConfirmation({ ...data.confirmation, messageId });
      }
      setMessages((current) => [
        ...current,
        {
          id: messageId,
          from: 'assistant',
          text: content,
          sources: data.sources ?? [],
          at: Date.now(),
        },
      ]);
    } catch (err) {
      const traceId = err.response?.headers?.['x-ask-wovn-trace-id'];
      const message = getErrorMessage(err);
      setError(traceId ? `${message} Reference: ${traceId}` : message);
    } finally {
      setSending(false);
    }
  }

  // A fresh server token is used only after the user confirms the exact proposed change.
  async function confirmAction() {
    if (!pendingConfirmation || confirming) return;
    setConfirming(true);
    setError('');
    try {
      const result = await confirmAskWovn(pendingConfirmation.token);
      setMessages((current) => [
        ...current,
        { id: newId(), from: 'assistant', text: answerText(result.answer), at: Date.now() },
      ]);
      notify.success(result.answer || 'Change completed');
    } catch (err) {
      const message = getErrorMessage(err);
      setError(`${message} Ask Wovn again to prepare a new change.`);
      notify.error(message);
    } finally {
      setPendingConfirmation(null);
      setConfirmOpen(false);
      setConfirming(false);
    }
  }

  function clear() {
    setMessages([]);
    setQuestion('');
    setSuggestionIndex((current) => (current + 1) % suggestions.length);
    setError('');
    setPendingConfirmation(null);
    setConfirmOpen(false);
  }

  return (
    <>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}
      >
        <AutoAwesomeOutlinedIcon color="primary" />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Ask Wovn
          </Typography>
        </Box>
        {messages.length > 0 && (
          <Button
            size="small"
            aria-label="Clear conversation"
            startIcon={<DeleteSweepOutlinedIcon fontSize="small" />}
            onClick={clear}
            disabled={sending}
          >
            Clear
          </Button>
        )}
        <IconButton aria-label="Close Ask Wovn chat" onClick={onClose} size="small">
          <CloseIcon />
        </IconButton>
      </Stack>
      <Stack sx={{ flex: 1, minHeight: 0, px: 2, pt: 2, pb: 1 }}>
        <Stack
          ref={listRef}
          spacing={2.5}
          sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pr: 1, pb: 2 }}
        >
          {messages.length === 0 && (
            <Stack spacing={2} sx={{ my: 'auto', textAlign: 'center' }}>
              <Typography variant="h6">Ask Wovn anything about your work</Typography>
              <Typography variant="body2" color="text.secondary">
                Type a question, or press Enter to ask the suggested question. Changes require
                confirmation.
              </Typography>
            </Stack>
          )}
          {messages.map((message) => {
            const mine = message.from === 'user';
            return (
              <Stack
                key={message.id}
                spacing={0.5}
                sx={{ alignItems: mine ? 'flex-end' : 'flex-start' }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {mine ? 'You' : 'Wovn'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {dayjs(message.at).format('HH:mm')}
                  </Typography>
                </Stack>
                <Stack
                  sx={{
                    maxWidth: mine ? '92%' : '100%',
                    width: mine ? undefined : '100%',
                    px: 2,
                    py: 1.5,
                    borderRadius: mine ? USER_BUBBLE_RADIUS : WOVN_BUBBLE_RADIUS,
                    bgcolor: mine ? 'primary.main' : 'action.hover',
                    color: mine ? 'primary.contrastText' : 'text.primary',
                  }}
                >
                  {mine ? (
                    <Typography sx={{ whiteSpace: 'pre-wrap' }}>{message.text}</Typography>
                  ) : (
                    <AnswerText text={message.text} />
                  )}
                </Stack>
                {message.sources?.length > 0 && (
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                  >
                    <Typography variant="body2" color="text.secondary">
                      Source:
                    </Typography>
                    {message.sources.map((path) => (
                      <Button key={path} size="small" component={RouterLink} to={path}>
                        {sourceLabel(path)}
                      </Button>
                    ))}
                  </Stack>
                )}
                {!mine && pendingConfirmation?.messageId === message.id && (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setConfirmOpen(true)}
                    disabled={sending || confirming}
                  >
                    Review change
                  </Button>
                )}
              </Stack>
            );
          })}
          {sending && (
            <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Wovn
              </Typography>
              <Stack
                sx={{ px: 2, py: 1.5, borderRadius: WOVN_BUBBLE_RADIUS, bgcolor: 'action.hover' }}
              >
                <Typography color="text.secondary">Looking this up...</Typography>
              </Stack>
            </Stack>
          )}
          {error && <InlineAlert severity="error">{error}</InlineAlert>}
        </Stack>

        <Stack
          component="form"
          spacing={1.5}
          onSubmit={(event) => {
            event.preventDefault();
            send(question.trim() ? question : suggestedQuestion);
          }}
          sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'stretch' }}>
            <TextField
              multiline
              maxRows={4}
              placeholder={suggestedQuestion || 'Ask Wovn a question'}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  send(question.trim() ? question : suggestedQuestion);
                }
              }}
              slotProps={{ htmlInput: { maxLength: MAX_LENGTH, 'aria-label': 'Your question' } }}
              sx={{
                flex: 1,
                minWidth: 0,
                '& .MuiOutlinedInput-root': { borderRadius: 3 },
                '& .MuiInputBase-input::placeholder': { color: 'text.secondary', opacity: 1 },
              }}
            />
            <Button
              type="submit"
              variant="contained"
              aria-label="Send"
              disabled={!canSend}
              sx={{ minWidth: 56, width: 56, p: 0, borderRadius: 3 }}
            >
              <SendOutlinedIcon />
            </Button>
          </Stack>
        </Stack>
      </Stack>
      <ConfirmDialog
        open={confirmOpen && Boolean(pendingConfirmation)}
        title="Confirm this change?"
        description={pendingConfirmation?.summary ?? ''}
        confirmLabel="Confirm change"
        loading={confirming}
        onClose={() => setConfirmOpen(false)}
        onConfirm={confirmAction}
      />
    </>
  );
}
