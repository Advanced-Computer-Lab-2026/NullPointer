import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Collapse,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FilterListIcon from '@mui/icons-material/FilterList';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';
import { palette } from './themeVars';

// Every control in the bar (search, selects, buttons) shares this compact height, in px.
const CONTROL_HEIGHT = 34;

// Makes a TextField CONTROL_HEIGHT tall: the box, the text inside it, and where its label sits while it is empty.
const COMPACT_FIELD_SX = {
  '& .MuiOutlinedInput-root': { height: CONTROL_HEIGHT },
  // The input (or a select's display) fills the whole height: with no vertical padding a select only covered its middle
  // 23 px, so near its top and bottom edges the pointer showed a text cursor and a click did not open the list.
  '& .MuiOutlinedInput-input': { paddingBlock: 'calc((34px - 1.4375em) / 2)' },
  '& .MuiSelect-select': { cursor: 'pointer' },
  // While resting inside the box the label stops before the select's arrow, with "..." when it is too long.
  '& .MuiInputLabel-root:not(.MuiInputLabel-shrink)': {
    transform: 'translate(14px, 6px)',
    maxWidth: 'calc(100% - 46px)',
  },
  // The label sits over the box (inside it while empty, on its top edge once moved up); clicks go through it to the
  // field, so the whole box opens a select.
  '& .MuiInputLabel-root': { pointerEvents: 'none' },
};

// Search box that waits until the user stops typing before it calls onChange, so a list is not reloaded per key.
function SearchBox({ value, onChange, placeholder }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value); // the page changed the value (for example "Clear filters"): show it
    setText(value);
  }
  useEffect(() => {
    if (text === value) return undefined;
    const timer = setTimeout(() => onChange(text), 350);
    return () => clearTimeout(timer);
  }, [text, value, onChange]);

  return (
    <TextField
      value={text}
      onChange={(event) => setText(event.target.value)}
      placeholder={placeholder}
      slotProps={{
        htmlInput: { 'aria-label': placeholder },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" />
            </InputAdornment>
          ),
        },
      }}
      // Looks different from the filter selects on purpose: a pill with a tinted fill and no outline until it is
      // focused. Its flex-basis is 0 so it shrinks to make room for the buttons instead of pushing one onto a new row.
      sx={{
        ...COMPACT_FIELD_SX,
        flex: { md: '1 1 0' },
        minWidth: { md: 220 },
        '& .MuiOutlinedInput-root': {
          height: CONTROL_HEIGHT,
          borderRadius: CONTROL_HEIGHT / 2,
          paddingLeft: 2,
          bgcolor: 'action.hover',
          '&.Mui-focused': { bgcolor: 'background.paper' },
        },
        '& .MuiOutlinedInput-root:not(.Mui-focused) .MuiOutlinedInput-notchedOutline': {
          borderColor: 'transparent',
        },
      }}
    />
  );
}

// Short on purpose: the table below re-measures on every frame of the panel's animation, so a long one feels laggy.
const PANEL_ANIMATION_MS = 120;

const isActive = (filter) =>
  filter.value !== '' && filter.value !== null && filter.value !== undefined;

// `inline`: a visible filter in the row (fixed width beside the search); otherwise it fills its panel cell.
function FilterSelect({ filter, inline = false }) {
  return (
    <TextField
      select
      label={filter.label}
      value={filter.value}
      onChange={(event) => filter.onChange(event.target.value)}
      fullWidth={!inline}
      sx={{
        ...COMPACT_FIELD_SX,
        // 150 px that grow to 210 px when there is room: a wrapping row breaks lines at the starting width, so a narrow
        // start is what keeps four filters next to the search at 1280 px instead of pushing one onto a new row.
        ...(inline && { width: { xs: '100%', md: 'auto' }, flex: { md: '1 1 150px' }, maxWidth: { md: 210 } }),
      }}
    >
      <MenuItem value="">All</MenuItem>
      {filter.options.map((option) => {
        const { value, label } =
          typeof option === 'string' ? { value: option, label: option } : option;
        return (
          <MenuItem key={value} value={value}>
            {label}
          </MenuItem>
        );
      })}
    </TextField>
  );
}

// The search and filter row above a list (UI revamp, PM feedback week): a wide search box, the two filters people
// use most, and a "Filters" button that opens a panel with the rest. The button's badge counts the active filters in
// the panel, and the panel starts open when one of them is already set (for example from a shared link), so an
// applied filter is never hidden. Controlled: the page owns the values (usually via useUrlListState).
//   <FilterBar search={{ value, onChange, placeholder }} filters={[{ name, label, value, onChange, options, primary? }]}
//              onReset={reset} showReset={hasFilters} actions={<Button>Add</Button>}
//              extra={<DateRangeFields />} extraActive={1} />
// options = [{ value, label }] or plain strings. An empty value means "All".
// Visible filters: the ones marked `primary: true`, otherwise the first `visibleCount` (2). `extra` holds custom
// controls (date ranges, toggles) shown in the panel; `extraActive` says how many of them are set.
// `count` (optional): the result count ("19 students"), shown at the right end of the row.
// With `visibleCount` at least the number of filters, every filter is in the row and there is no "Filters" button.
// `dateRange` (optional): a From / To pair shown as a full-width second row, the two fields sharing it equally:
//   dateRange={{ from: { label, value, onChange }, to: { label, value, onChange }, error?: 'message under To' }}
export default function FilterBar({
  search,
  filters = [],
  onReset,
  showReset = false,
  actions,
  extra,
  extraActive = 0,
  visibleCount = 2,
  count,
  dateRange,
}) {
  const marked = filters.filter((filter) => filter.primary);
  const visible = marked.length > 0 ? marked : filters.slice(0, visibleCount);
  const hidden = filters.filter((filter) => !visible.includes(filter));
  const hasPanel = hidden.length > 0 || Boolean(extra);
  const hiddenActive = hidden.filter(isActive).length + extraActive;
  const [open, setOpen] = useState(hiddenActive > 0);
  const [seenActive, setSeenActive] = useState(hiddenActive);
  if (hiddenActive !== seenActive) {
    setSeenActive(hiddenActive);
    if (hiddenActive > seenActive && !open) setOpen(true); // a filter in the panel was set from outside: show it
  }

  return (
    <Box>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        useFlexGap
        sx={{ gap: 1, alignItems: { md: 'center' }, flexWrap: 'wrap' }}
      >
        {search && (
          <SearchBox
            value={search.value}
            onChange={search.onChange}
            placeholder={search.placeholder ?? 'Search'}
          />
        )}
        {visible.map((filter) => (
          <FilterSelect key={filter.name} filter={filter} inline />
        ))}
        {hasPanel && (
          <Button
            variant={open ? 'contained' : 'outlined'}
            color={open ? 'primary' : 'inherit'}
            onClick={() => setOpen((current) => !current)}
            aria-expanded={open}
            aria-label={hiddenActive ? `More filters (${hiddenActive} active)` : 'More filters'}
            startIcon={<FilterListIcon />}
            sx={{ flexShrink: 0, borderColor: 'divider', height: CONTROL_HEIGHT, minHeight: CONTROL_HEIGHT }}
          >
            Filters
            {hiddenActive > 0 && (
              // How many filters in the panel are set, as a pill after the label.
              <Box
                component="span"
                aria-hidden="true"
                sx={(t) => ({
                  ml: 1,
                  minWidth: 20,
                  height: 20,
                  px: 0.75,
                  borderRadius: 10,
                  display: 'inline-grid',
                  placeItems: 'center',
                  fontSize: 12,
                  fontWeight: 700,
                  lineHeight: 1,
                  bgcolor: open ? palette(t).background.paper : palette(t).secondary.main,
                  color: open ? palette(t).primary.main : palette(t).secondary.contrastText,
                })}
              >
                {hiddenActive}
              </Box>
            )}
          </Button>
        )}
        {showReset && onReset && (
          <Button
            startIcon={<FilterAltOffOutlinedIcon />}
            onClick={onReset}
            sx={{ flexShrink: 0, height: CONTROL_HEIGHT, minHeight: CONTROL_HEIGHT }}
          >
            Clear filters
          </Button>
        )}
        {(count || actions) && (
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ ml: { md: 'auto' }, alignItems: 'center', flexShrink: 0 }}
          >
            {count && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}
              >
                {count}
              </Typography>
            )}
            {actions}
          </Stack>
        )}
      </Stack>
      {dateRange && (
        <Box
          sx={{
            mt: 1.5,
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
          }}
        >
          {['from', 'to'].map((end) => {
            const field = dateRange[end];
            const other = dateRange[end === 'from' ? 'to' : 'from'];
            return (
              <TextField
                key={end}
                type="date"
                fullWidth
                sx={COMPACT_FIELD_SX}
                label={field.label}
                value={field.value}
                onChange={(event) => field.onChange(event.target.value)}
                error={end === 'to' && Boolean(dateRange.error)}
                helperText={end === 'to' ? dateRange.error || undefined : undefined}
                slotProps={{
                  inputLabel: { shrink: true },
                  htmlInput:
                    end === 'from'
                      ? { max: other.value || undefined }
                      : { min: other.value || undefined },
                }}
              />
            );
          })}
        </Box>
      )}
      {hasPanel && (
        <Collapse in={open} timeout={PANEL_ANIMATION_MS}>
          <Box
            sx={(t) => ({
              mt: 1,
              // Room above each field for its label once it moves up onto the outline (a value is picked).
              px: 1,
              pb: 1,
              pt: 1.5,
              borderRadius: 1,
              border: '1.5px dashed',
              borderColor: palette(t).seam ?? palette(t).divider,
              bgcolor: 'background.paper',
              display: 'grid',
              gap: 1,
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
                lg: 'repeat(3, minmax(0, 1fr))',
              },
              alignItems: 'start',
            })}
          >
            {hidden.map((filter) => (
              <FilterSelect key={filter.name} filter={filter} />
            ))}
            {extra}
          </Box>
        </Collapse>
      )}
    </Box>
  );
}