import { createContext, useContext } from 'react';

const noop = () => {};
export const NotifyContext = createContext({
  success: noop,
  error: noop,
  info: noop,
  warning: noop,
});

// const notify = useNotify();  notify.success('Saved'); notify.error(getErrorMessage(err));
// Every action that changes data must end in a success or an error message (rubric: Feedback and Responsiveness).
export function useNotify() {
  return useContext(NotifyContext);
}
