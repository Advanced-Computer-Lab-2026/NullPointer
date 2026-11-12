import { useEffect, useState } from 'react';

// Loads one piece of home-page data. Each tile and section loads on its own, so one failing request never blanks
// the whole page: { loading, data, error, status }.
export default function useHomeData(load) {
  const [state, setState] = useState({ loading: true, data: null, error: null, status: null });
  useEffect(() => {
    let active = true;
    load()
      .then((data) => active && setState({ loading: false, data, error: null, status: 200 }))
      .catch((error) => active && setState({ loading: false, data: null, error, status: error?.response?.status ?? null }));
    return () => {
      active = false;
    };
    // `load` is a stable module-level function per call site.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}
