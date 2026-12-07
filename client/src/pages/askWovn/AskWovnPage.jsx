import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import { Button, Stack, TextField, Typography } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import { askWovn } from '../../api/askWovn';
import { getErrorMessage } from '../../api/http';
import useAuth from '../../hooks/useAuth';
import { ROLES } from '../../utils/constants';
import { InlineAlert, PageContainer, PageHeader } from '../../ui';
import AnswerText from './AnswerText';

const MAX_LENGTH = 1000;
const MAX_SAVED_MESSAGES = 50;
const MIN_CHAT_HEIGHT = 440; // never shorter than this; on a short window the page scrolls instead
const BOTTOM_GAP = 32; // the page's bottom space; a bigger number makes the chat shorter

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
function useFillHeight() {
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
  }, [node]);
  return [setNode, height];
}

// Ask Wovn: the role-aware assistant. One question per request, no memory on the server; every answer links to
// the page it came from. Read only: the backend calls existing services as the logged-in user.
export default function AskWovnPage() {
  const { user } = useAuth();
  const key = storageKey(user);
  const [messages, setMessages] = useState(() => loadMessages(key));
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const [chatRef, chatHeight] = useFillHeight();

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
    setError('');
    setSending(true);
    setQuestion('');
    setMessages((current) => [
      ...current,
      { id: newId(), from: 'user', text: asked, at: Date.now() },
    ]);
    try {
      const data = await askWovn(asked);
      setMessages((current) => [
        ...current,
        {
          id: newId(),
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

  function clear() {
    setMessages([]);
    setError('');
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
        description="Ask about your schedule, notifications or pending work. Answers come from the pages you already have access to, and each one links back to its page."
      />

      {/* One chat window: its own top bar, the messages, and the question box pinned at the bottom. */}
      <Stack
        ref={chatRef}
        sx={{
          height: chatHeight ?? MIN_CHAT_HEIGHT,
          bgcolor: 'background.paper',
          border: 1,
          borderColor: 'divider',
          borderRadius: 3,
          overflow: 'hidden',
        }}
      >
        <Stack
          direction="row"
          sx={{
            alignItems: 'center',
            justifyContent: 'space-between',
            px: 2.5,
            py: 1.5,
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Stack
              sx={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
              }}
            >
              <AutoAwesomeOutlinedIcon fontSize="small" />
            </Stack>
            <Stack>
              <Typography sx={{ fontWeight: 700, lineHeight: 1.2 }}>Wovn assistant</Typography>
              <Typography variant="caption" color="text.secondary">
                Read only. Every answer links to the page it came from.
              </Typography>
            </Stack>
          </Stack>
          {messages.length > 0 && (
            <Button
              size="small"
              color="inherit"
              startIcon={<DeleteSweepOutlinedIcon />}
              onClick={clear}
              disabled={sending}
            >
              Clear conversation
            </Button>
          )}
        </Stack>

        <Stack
          ref={listRef}
          spacing={2.5}
          sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2.5, py: 2.5 }}
        >
          {messages.length === 0 && (
            <Stack
              spacing={2}
              sx={{ flex: 1, alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}
            >
              <Stack
                sx={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bgcolor: 'action.hover',
                  color: 'primary.main',
                }}
              >
                <AutoAwesomeOutlinedIcon />
              </Stack>
              <Stack spacing={0.5}>
                <Typography variant="h6">Ask Wovn anything about your work</Typography>
                <Typography color="text.secondary">
                  Pick a question below or type your own. Wovn only reads data you are allowed to
                  see.
                </Typography>
              </Stack>
              {renderSuggestions(true)}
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
          sx={{ borderTop: 1, borderColor: 'divider', px: 2.5, py: 2 }}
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
    </PageContainer>
  );
}
