import { useCallback, useMemo, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';
import { NotifyContext } from './notifyContext';

// Wrap the app once (main.jsx). Shows one message at a time at the bottom centre.
export default function NotifyProvider({ children }) {
  const [message, setMessage] = useState(null);

  const show = useCallback(
    (severity) => (text) => setMessage({ severity, text, key: Date.now() }),
    [],
  );
  const api = useMemo(
    () => ({
      success: show('success'),
      error: show('error'),
      info: show('info'),
      warning: show('warning'),
    }),
    [show],
  );

  const close = (_event, reason) => {
    if (reason !== 'clickaway') setMessage(null);
  };

  return (
    <NotifyContext.Provider value={api}>
      {children}
      <Snackbar
        key={message?.key}
        open={!!message}
        autoHideDuration={message?.severity === 'error' ? 8000 : 4000}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {message ? (
          <Alert
            severity={message.severity}
            variant="filled"
            onClose={close}
            sx={{ width: '100%' }}
          >
            {message.text}
          </Alert>
        ) : undefined}
      </Snackbar>
    </NotifyContext.Provider>
  );
}
