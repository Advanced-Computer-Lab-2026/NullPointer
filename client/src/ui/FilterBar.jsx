import { useEffect, useState } from 'react';
import { Button, InputAdornment, MenuItem, Stack, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FilterAltOffOutlinedIcon from '@mui/icons-material/FilterAltOffOutlined';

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
      sx={{ maxWidth: { md: 320 } }}
    />
  );
}

// The search and filter row above a list. Controlled: the page owns the values (usually via useUrlListState).
//   <FilterBar search={{ value, onChange, placeholder }} filters={[{ name, label, value, onChange, options }]}
//              onReset={reset} showReset={hasFilters} actions={<Button>Add</Button>} />
// options = [{ value, label }] or plain strings. An empty value means "All".
export default function FilterBar({ search, filters = [], onReset, showReset = false, actions }) {
  return (
    <Stack
      direction={{ xs: 'column', md: 'row' }}
      spacing={1.5}
      sx={{ alignItems: { md: 'center' }, flexWrap: 'wrap', rowGap: 1.5 }}
    >
      {search && (
        <SearchBox
          value={search.value}
          onChange={search.onChange}
          placeholder={search.placeholder ?? 'Search'}
        />
      )}
      {filters.map((filter) => (
        <TextField
          key={filter.name}
          select
          label={filter.label}
          value={filter.value}
          onChange={(event) => filter.onChange(event.target.value)}
          sx={{ minWidth: 170, maxWidth: { md: 220 } }}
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
      ))}
      {showReset && onReset && (
        <Button startIcon={<FilterAltOffOutlinedIcon />} onClick={onReset}>
          Clear filters
        </Button>
      )}
      {actions && (
        <Stack direction="row" spacing={1} sx={{ ml: { md: 'auto' } }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}
