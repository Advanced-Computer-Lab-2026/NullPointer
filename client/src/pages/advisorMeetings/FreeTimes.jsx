import { Button, Stack, Typography } from '@mui/material';
import { formatDay } from './format';

// The advisor's free 15-minute times for the next days, one line per date with its times as buttons.
// `selected` is the startAt of the chosen time; `onPick(slot, day)` is called with the clicked one.
export default function FreeTimes({ days, selected, onPick, disabled = false }) {
  return (
    <Stack spacing={1.5}>
      {days.map((day) => (
        <Stack
          key={day.date}
          direction={{ xs: 'column', sm: 'row' }}
          spacing={{ xs: 0.75, sm: 2 }}
          sx={{ alignItems: { sm: 'baseline' } }}
        >
          <Typography variant="subtitle2" component="h3" sx={{ width: { sm: 160 }, flexShrink: 0 }}>
            {formatDay(day.date)}
          </Typography>
          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
            {day.slots.map((slot) => {
              const isSelected = selected === slot.startAt;
              return (
                <Button
                  key={slot.startAt}
                  size="small"
                  variant={isSelected ? 'contained' : 'outlined'}
                  aria-pressed={isSelected}
                  aria-label={`${formatDay(day.date)} ${slot.time}`}
                  disabled={disabled}
                  onClick={() => onPick(slot, day)}
                >
                  {slot.time}
                </Button>
              );
            })}
          </Stack>
        </Stack>
      ))}
    </Stack>
  );
}
