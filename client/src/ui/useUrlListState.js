import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

// Keeps the search text, filters and page of a list in the URL (?q=ali&status=Draft&page=2), so a refresh, the Back
// button or a shared link shows the same list. `defaults` = { q: '', status: '' } lists every filter key you use.
//   const { values, page, setValue, setPage, reset, hasFilters } = useUrlListState({ q: '', status: '' });
export default function useUrlListState(defaults = {}) {
  const [params, setParams] = useSearchParams();
  const defaultsKey = JSON.stringify(defaults);

  const values = useMemo(() => {
    const base = JSON.parse(defaultsKey);
    return Object.fromEntries(
      Object.entries(base).map(([key, fallback]) => [key, params.get(key) ?? fallback]),
    );
  }, [params, defaultsKey]);

  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);

  const update = useCallback(
    (changes, { resetPage = true } = {}) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(changes)) {
            if (value === '' || value === null || value === undefined) next.delete(key);
            else next.set(key, String(value));
          }
          if (resetPage) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setValue = useCallback((key, value) => update({ [key]: value }), [update]);
  const setPage = useCallback(
    (nextPage) => update({ page: nextPage > 1 ? nextPage : '' }, { resetPage: false }),
    [update],
  );
  const reset = useCallback(() => {
    const cleared = Object.fromEntries(
      Object.keys(JSON.parse(defaultsKey)).map((key) => [key, '']),
    );
    update(cleared);
  }, [update, defaultsKey]);

  const hasFilters = Object.entries(values).some(
    ([key, value]) => value !== JSON.parse(defaultsKey)[key],
  );

  return { values, page, setValue, setPage, reset, hasFilters };
}
