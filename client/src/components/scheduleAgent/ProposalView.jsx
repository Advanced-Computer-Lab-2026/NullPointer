import { Box, Stack, Typography } from '@mui/material';
import WeeklySchedule from '../WeeklySchedule';
import { InlineAlert, StatusChip } from '../../ui';

// Schedule agent: one proposed draft, as the advisor reviews it before confirming. The data comes from the server's
// proposal engine, which only builds legal schedules (mandatory first, extra-hours courses, eligible courses, the
// best slots for the student's preferences).

const STATUS = {
  complete: { status: 'completed', label: 'Complete' },
  partial: { status: 'pending', label: 'Partly built' },
  needs_action: { status: 'awaiting', label: 'Needs your action' },
  impossible: { status: 'blocked', label: 'No legal schedule' },
};
const PREFERENCE = {
  met: { status: 'completed', label: 'Met' },
  partly: { status: 'pending', label: 'Partly met' },
  not_met: { status: 'rejected', label: 'Not met' },
};
// "lecture" -> "Lecture".
const typeName = (type) => (type ? `${type.charAt(0).toUpperCase()}${type.slice(1)}` : '');

// A small titled block inside the proposal.
function Block({ title, children }) {
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

// The proposed courses, each with why it is there and its slots.
function CourseList({ courses }) {
  return (
    <Stack spacing={1} component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
      {courses.map((c) => (
        <Box component="li" key={c.code}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {c.code}
            {c.name ? ` ${c.name}` : ''} · {c.creditHours} h · {c.kindLabel}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {c.reason}
          </Typography>
          {c.sessions.map((s) => (
            <Typography key={s.slotId} variant="caption" color="text.secondary" display="block">
              {s.text}
            </Typography>
          ))}
        </Box>
      ))}
    </Stack>
  );
}

export default function ProposalView({ proposal, summary }) {
  const status = STATUS[proposal.status] ?? STATUS.partial;
  const sessions = proposal.courses.flatMap((c) =>
    c.sessions.map((s) => ({
      key: s.slotId,
      day: s.day,
      startTime: s.startTime,
      endTime: s.endTime,
      title: c.code,
      subtitle: `${typeName(s.type)} ${s.groupNumber} - ${s.room}`,
      type: s.type,
      week: s.week ?? undefined,
    })),
  );

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <StatusChip status={status.status} label={status.label} />
        <Typography variant="body2" color="text.secondary">
          {proposal.hours.used} of {proposal.hours.cap} hours
          {proposal.hours.approvedExtra
            ? ` (includes ${proposal.hours.approvedExtra} approved extra)`
            : ''}
        </Typography>
      </Stack>

      {summary && <Typography variant="body2">{summary}</Typography>}

      {proposal.blockers.map((b) => (
        <InlineAlert key={b.message} severity="error" title="Action needed">
          {b.message}
        </InlineAlert>
      ))}

      {proposal.courses.length > 0 && (
        <Block title="Courses">
          <CourseList courses={proposal.courses} />
        </Block>
      )}

      {proposal.removedCodes?.length > 0 && (
        <InlineAlert severity="warning" title="Removed from the draft">
          Saving this proposal removes {proposal.removedCodes.join(', ')} from the draft.
        </InlineAlert>
      )}

      {proposal.skipped.length > 0 && (
        <InlineAlert severity="warning" title="Could not be added">
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {proposal.skipped.map((s) => (
              <li key={s.code}>
                {s.code}: {s.reason}
              </li>
            ))}
          </Box>
        </InlineAlert>
      )}

      {proposal.alternatives.length > 0 && (
        <Block title="You could take instead">
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {proposal.alternatives.map((a) => (
              <Typography component="li" variant="body2" key={`${a.insteadOf}-${a.use}`}>
                {a.use} instead of {a.insteadOf} ({a.creditHours} h): {a.why}
              </Typography>
            ))}
          </Box>
        </Block>
      )}

      <Block title="Student preferences">
        {proposal.preferences.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {proposal.preferencesSubmitted
              ? 'The student submitted only a note.'
              : 'The student submitted no preferences.'}
          </Typography>
        ) : (
          <Stack spacing={0.75}>
            {proposal.preferences.map((p) => {
              const chip = PREFERENCE[p.status] ?? PREFERENCE.not_met;
              return (
                <Box key={p.priority}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <StatusChip status={chip.status} label={chip.label} />
                    <Typography variant="body2">
                      {p.priority}. {p.text}
                    </Typography>
                  </Stack>
                  {p.why.map((w) => (
                    <Typography
                      key={w}
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ pl: 1 }}
                    >
                      {w}
                    </Typography>
                  ))}
                </Box>
              );
            })}
          </Stack>
        )}
        {proposal.studentNote && (
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
            Student note: {proposal.studentNote}
          </Typography>
        )}
      </Block>

      {proposal.warnings.map((w) => (
        <InlineAlert key={w.message} severity="info">
          {w.message}
        </InlineAlert>
      ))}

      {sessions.length > 0 && (
        <Block title="Week">
          <WeeklySchedule sessions={sessions} />
        </Block>
      )}
    </Stack>
  );
}
