import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../../api/http';

// Loads data for a page and reloads it whenever `key` changes (or reload() is called).
// State is only set when the request finishes, never synchronously inside the effect, so a page does not render twice
// for nothing (oxlint react/set-state-in-effect). `data` keeps the last result while the next one loads.
//   const { data, loading, error, reload } = useRemoteData(() => getThing(id), id);
export default function useRemoteData(fetcher, key) {
  const [reloads, setReloads] = useState(0);
  const fullKey = `${key}#${reloads}`;
  const [result, setResult] = useState({ key: null, data: undefined, error: '' });
  const latest = useRef(fetcher);

  useEffect(() => {
    latest.current = fetcher;
  });

  useEffect(() => {
    let ignore = false;
    Promise.resolve()
      .then(() => latest.current())
      .then((data) => {
        if (!ignore) setResult({ key: fullKey, data, error: '' });
      })
      .catch((err) => {
        if (!ignore) setResult({ key: fullKey, data: undefined, error: getErrorMessage(err) });
      });
    return () => {
      ignore = true;
    };
  }, [fullKey]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);
  const loading = result.key !== fullKey;
  return { data: result.data, loading, error: loading ? '' : result.error, reload };
}
