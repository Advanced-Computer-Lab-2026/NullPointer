import { isAxiosError } from 'axios';
import { getErrorMessage } from '../api/http';

// Like getErrorMessage, but never shows a raw technical text. A missing route (the server is older than the page) and
// a server that cannot be reached get plain words that say what to do next.
export function friendlyError(error) {
  if (isAxiosError(error)) {
    if (!error.response) return 'Could not reach the server. Check your connection and try again.';
    const message = String(error.response.data?.message ?? '');
    if (error.response.status === 404 && message.startsWith('Route not found')) {
      return 'This page is not available yet. Try again later, or tell the team if it keeps happening.';
    }
    if (error.response.status >= 500) return 'The server had a problem. Try again in a moment.';
  }
  return getErrorMessage(error);
}
