import { useEffect, useState } from 'react';

// Returns `value` after it stopped changing for `delay` ms. Use it so typing in a search box does not call the API per key.
export default function useDebouncedValue(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
