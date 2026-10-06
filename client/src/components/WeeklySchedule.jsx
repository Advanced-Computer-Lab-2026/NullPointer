import { Box, Chip, Paper, Typography } from '@mui/material';
import { SLOT_DAYS } from '../utils/constants';

// Weekly timetable, Saturday to Thursday. Days without sessions are shown as days off.
// sessions: [{ key, day, startTime, endTime, title, subtitle, week }] (week: 'A' | 'B' | undefined)
export default function WeeklySchedule({ sessions }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)', lg: 'repeat(6, 1fr)' },
        gap: 1,
      }}
    >
      {SLOT_DAYS.map((day) => {
        const daySessions = sessions
          .filter((s) => s.day === day)
          .sort((a, b) => a.startTime.localeCompare(b.startTime));
        return (
          <Box key={day}>
            <Typography variant="subtitle2" align="center" gutterBottom>
              {day}
            </Typography>
            {daySessions.length === 0 && (
              <Typography variant="body2" color="text.secondary" align="center">
                Day off
              </Typography>
            )}
            {daySessions.map((s) => (
              <Paper key={s.key} variant="outlined" sx={{ p: 1, mb: 1 }}>
                <Typography variant="caption" color="text.secondary">
                  {s.startTime}-{s.endTime}
                </Typography>
                <Typography variant="body2" fontWeight={600}>
                  {s.title}
                </Typography>
                {s.subtitle && (
                  <Typography variant="caption" display="block">
                    {s.subtitle}
                  </Typography>
                )}
                {s.week && <Chip size="small" label={`Week ${s.week}`} sx={{ mt: 0.5 }} />}
              </Paper>
            ))}
          </Box>
        );
      })}
    </Box>
  );
}
