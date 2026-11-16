import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../../api/http';

// Loads data and reloads it whenever `key` changes or reload() is called (used by the pending-work and the
// schedule-activity pages). State is only set when the request finishes, never synchronously inside the effect
// (oxlint react/set-state-in-effect). Pass `skip` to not call the server at all (for example an invalid filter).
//   const { data, loading, error, reload } = useLoad(() => getThing(params), JSON.stringify(params));
export default function useLoad(fetcher, key, { skip = false } = {}) {
  const [reloads, setReloads] = useState(0);
  const fullKey = `${key}#${reloads}`;
  const [result, setResult] = useState({ key: null, data: undefined, error: '' });
  const latest = useRef(fetcher);

  useEffect(() => {
    latest.current = fetcher;
  });

  useEffect(() => {
    if (skip) return undefined;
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
  }, [fullKey, skip]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);
  if (skip) return { data: undefined, loading: false, error: '', reload };
  const loading = result.key !== fullKey;
  return { data: loading ? undefined : result.data, loading, error: loading ? '' : result.error, reload };
}
