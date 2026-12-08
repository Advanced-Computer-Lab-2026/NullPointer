import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Button, Stack, TextField, Typography } from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import { askWovn, confirmAskWovn } from '../../api/askWovn';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import {
  ConfirmDialog,
  EmptyState,
  InlineAlert,
  PageContainer,
  PageHeader,
  SectionCard,
  useNotify,
} from '../../ui';
import AnswerText from './AnswerText';

const MAX_LENGTH = 1000;
const MAX_SAVED_MESSAGES = 50;
const MAX_CONTEXT_MESSAGES = 12;
const MAX_CONTEXT_LENGTH = 2000;
const MIN_CHAT_HEIGHT = 440; // never shorter than this; on a short window the page scrolls instead
const BOTTOM_GAP = 56; // the card's own padding and the page's bottom space; a bigger number makes the chat shorter

const STUDENT_QUESTIONS = ['When is my next lab, and where?', 'Do I have new notifications?'];
const SUGGESTIONS = {
  [ROLES.NORMAL_STUDENT]: STUDENT_QUESTIONS,
  [ROLES.ADVISING_STUDENT]: STUDENT_QUESTIONS,
  [ROLES.ADVISOR]: ['Which of my students are blocked on payment?', 'Do I have new notifications?'],
  [ROLES.COORDINATOR]: [
    "What's waiting for me today?",
    'Which students are awaiting action?',
    'Show the latest extra-hours financial records.',
  ],
  [ROLES.ADMINISTRATOR]: [
    'Show the latest extra-hours financial records.',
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
    return Array.isArray(parsed) ? parsed : [];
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

// Makes the chat as tall as what is left of the window below its top edge, so the question box sits at the bottom.
// `watch` re-measures when the content above it changes size (the Clear button appearing).
function useFillHeight(watch) {
  const [node, setNode] = useState(null);
  const [height, setHeight] = useState(null);
  useLayoutEffect(() => {
    if (!node) return undefined;
    const measure = () => {
      const top = node.getBoundingClientRect().top;
      setHeight(Math.max(MIN_CHAT_HEIGHT, Math.floor(window.innerHeight - top - BOTTOM_GAP)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [node, watch]);
  return [setNode, height];
}

// Mount a fresh chat for each signed-in account so proposals never cross accounts.
export default function AskWovnPage() {
  const { user } = useAuth();
  return <AskWovnConversation key={storageKey(user)} user={user} />;
}

// Ask Wovn: send a bounded chat history with each question; actions require separate confirmation.
function AskWovnConversation({ user }) {
  const notify = useNotify();
  const key = storageKey(user);
  const [messages, setMessages] = useState(() => loadMessages(key));
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const listRef = useRef(null);
  const [chatRef, chatHeight] = useFillHeight(messages.length > 0);

  useEffect(() => {
    saveMessages(key, messages);
  }, [key, messages]);

  // Keep the newest message in view: the conversation scrolls inside its own box, the question box stays put.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, sending, error]);

  const suggestions = SUGGESTIONS[user?.role] ?? [];
  const canSend = question.trim().length > 0 && !sending;

  async function send(text) {
    const asked = text.trim();
    if (!asked || sending) return;
    const history = messages
      .filter((message) => message.from === 'user' || message.from === 'assistant')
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
      const messageId = newId();
      if (data.confirmation?.token && data.confirmation?.summary) {
        setPendingConfirmation({ ...data.confirmation, messageId });
      }
      setMessages((current) => [
        ...current,
        {
          id: messageId,
          from: 'assistant',
          text: answerText(data.answer),
          sources: data.sources ?? [],
          at: Date.now(),
        },
      ]);
    } catch (err) {
      setError(getErrorMessage(err));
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
    setError('');
    setPendingConfirmation(null);
    setConfirmOpen(false);
  }

  // One set of suggested questions: centred in the empty state, in a row above the box once the chat has started.
  const renderSuggestions = (centered) =>
    suggestions.length > 0 ? (
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: 'wrap', justifyContent: centered ? 'center' : 'flex-start' }}
      >
        {suggestions.map((text) => (
          <Button
            key={text}
            variant="outlined"
            color="inherit"
            disabled={sending}
            onClick={() => send(text)}
            sx={{ borderColor: 'divider' }}
          >
            {text}
          </Button>
        ))}
      </Stack>
    ) : null;

  return (
    <PageContainer>
      <PageHeader
        title="Ask Wovn"
        description="Ask about the information and actions available to your role. Answers link to their source pages, and changes require your confirmation."
        actions={
          messages.length > 0 ? (
            <Button
              variant="outlined"
              color="inherit"
              startIcon={<DeleteSweepOutlinedIcon />}
              onClick={clear}
              disabled={sending}
              sx={{ borderColor: 'divider' }}
            >
              Clear conversation
            </Button>
          ) : undefined
        }
      />
      <SectionCard>
        <Stack ref={chatRef} sx={{ height: chatHeight ?? MIN_CHAT_HEIGHT }}>
          <Stack
            ref={listRef}
            spacing={2.5}
            sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pr: 1, pb: 2 }}
          >
            {messages.length === 0 && (
              <EmptyState
                title="Ask Wovn anything about your work"
                description="Pick a question below or type your own. Wovn can read data you are allowed to see and ask you to confirm a proposed change."
                action={renderSuggestions(true)}
              />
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
                      maxWidth: { xs: '92%', md: '72%' },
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
              send(question);
            }}
            sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}
          >
            {messages.length > 0 && renderSuggestions(false)}
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
              <TextField
                fullWidth
                multiline
                maxRows={4}
                placeholder="Ask Wovn a question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    send(question);
                  }
                }}
                slotProps={{ htmlInput: { maxLength: MAX_LENGTH, 'aria-label': 'Your question' } }}
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 3 } }}
              />
              <Button
                type="submit"
                variant="contained"
                endIcon={<SendOutlinedIcon />}
                disabled={!canSend}
                sx={{ minHeight: 56, px: 3, borderRadius: 3 }}
              >
                Send
              </Button>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              Enter sends, Shift+Enter adds a new line. Up to {MAX_LENGTH} characters.
            </Typography>
          </Stack>
        </Stack>
      </SectionCard>
      <ConfirmDialog
        open={confirmOpen && Boolean(pendingConfirmation)}
        title="Confirm this change?"
        description={pendingConfirmation?.summary ?? ''}
        confirmLabel="Confirm change"
        loading={confirming}
        onClose={() => setConfirmOpen(false)}
        onConfirm={confirmAction}
      />
    </PageContainer>
  );
}
