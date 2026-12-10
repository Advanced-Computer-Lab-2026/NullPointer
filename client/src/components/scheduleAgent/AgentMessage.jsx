import { Box, Stack, Typography } from '@mui/material';
import { StatusChip } from '../../ui';
import ProposalView from './ProposalView';

// Schedule agent: one message of the conversation. The advisor's messages sit on the right; the agent's structured
// answers show a yes/no verdict, the rules involved and a next step; proposals show the full proposed draft.

const VERDICT = {
  yes: { status: 'eligible', label: 'Yes' },
  no: { status: 'not eligible', label: 'No' },
  out_of_scope: { status: 'outside scope', label: 'Outside my scope' },
};

// The agent's answer: verdict, short paragraph, the rules (explained in plain words) and a suggested next step.
function Answer({ answer }) {
  const verdict = VERDICT[answer.verdict];
  return (
    <Stack spacing={0.75}>
      {verdict && (
        <Box>
          <StatusChip status={verdict.status} label={verdict.label} />
        </Box>
      )}
      <Typography variant="body2">{answer.answer}</Typography>
      {answer.reasons?.length > 0 && (
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {answer.reasons.map((r) => (
            <Typography component="li" variant="body2" key={`${r.rule}-${r.detail}`}>
              {r.rule && <strong>{r.rule}: </strong>}
              {r.detail}
            </Typography>
          ))}
        </Box>
      )}
      {answer.suggestion && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Next: {answer.suggestion}
        </Typography>
      )}
    </Stack>
  );
}

export default function AgentMessage({ message }) {
  if (message.kind === 'notice') {
    return (
      <Typography
        variant="caption"
        sx={{ color: 'text.secondary', textAlign: 'center', display: 'block' }}
      >
        {message.text}
      </Typography>
    );
  }
  const mine = message.role === 'advisor';
  return (
    <Box sx={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
      <Box
        sx={{
          maxWidth: mine ? '85%' : '100%',
          width: mine ? 'auto' : '100%',
          px: 1.5,
          py: 1,
          borderRadius: 1,
          bgcolor: mine ? 'action.selected' : 'background.paper',
          border: 1,
          borderColor: 'divider',
        }}
      >
        {mine && <Typography variant="body2">{message.text}</Typography>}
        {!mine && message.kind === 'answer' && message.data?.answer && (
          <Answer answer={message.data.answer} />
        )}
        {!mine && message.kind === 'proposal' && message.data?.proposal && (
          <ProposalView proposal={message.data.proposal} summary={message.text} />
        )}
        {!mine && !['answer', 'proposal'].includes(message.kind) && (
          <Typography variant="body2">{message.text}</Typography>
        )}
      </Box>
    </Box>
  );
}
