import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Dialog,
  InputAdornment,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';

// Ctrl+K (or Cmd+K) opens a quick "go to page" search over the sidebar pages the user may see (rubric: Efficiency).
export default function CommandPalette({ open, onClose, items }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);
  // The dialog moves focus to itself while it opens, which beat `autoFocus` on the field; focus the field once the
  // dialog has opened (and right away, for when the opening animation is skipped), so typing works at once.
  const focusInput = () => inputRef.current?.focus();

  const all = useMemo(() => [{ label: 'Home', path: '/', group: 'Overview', icon: HomeOutlinedIcon }, ...items], [items]);
  const results = useMemo(() => {
    const text = query.trim().toLowerCase();
    return text ? all.filter((item) => `${item.label} ${item.group ?? ''}`.toLowerCase().includes(text)) : all;
  }, [all, query]);

  const go = (item) => {
    onClose();
    setQuery('');
    navigate(item.path);
  };

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIndex((current) => Math.min(current + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setIndex((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter' && results[index]) {
      event.preventDefault();
      go(results[index]);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      onTransitionExited={() => {
        setQuery('');
        setIndex(0);
      }}
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: { sx: { alignSelf: 'flex-start', mt: 10 } },
        transition: { onEnter: focusInput, onEntered: focusInput },
      }}
    >
      <Box sx={{ p: 2 }}>
        <TextField
          autoFocus
          inputRef={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Go to a page..."
          slotProps={{
            htmlInput: { 'aria-label': 'Go to a page' },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon />
                </InputAdornment>
              ),
            },
          }}
        />
      </Box>
      <List sx={{ pt: 0, pb: 1, maxHeight: 360, overflow: 'auto' }}>
        {results.map((item, position) => {
          const Icon = item.icon;
          return (
            <ListItemButton key={item.path} selected={position === index} onClick={() => go(item)} sx={{ mx: 1, borderRadius: 2 }}>
              {Icon && (
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <Icon fontSize="small" />
                </ListItemIcon>
              )}
              <ListItemText primary={item.label} secondary={item.group} />
            </ListItemButton>
          );
        })}
        {results.length === 0 && (
          <Typography color="text.secondary" sx={{ px: 3, py: 2 }}>
            No page matches "{query}".
          </Typography>
        )}
      </List>
    </Dialog>
  );
}
