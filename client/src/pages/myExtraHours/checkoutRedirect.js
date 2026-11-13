// REQ-091: leaves the app for Stripe's hosted payment page. Kept in its own file so tests can replace it.
export const goToCheckout = (url) => window.location.assign(url);

// REQ-093: Stripe adds the session id only to the success link, so the page remembers it in this tab before leaving.
// When the student comes back without paying, the attempt is recorded with it. Storage can be blocked (private
// windows), so every call is guarded; without it the page just says that nothing was charged.
const key = (requestId) => `wovn.cardCheckout.${requestId}`;

export function rememberCheckout(requestId, sessionId) {
  try {
    window.sessionStorage.setItem(key(requestId), sessionId);
  } catch {
    // storage blocked: the attempt is simply not recorded
  }
}

export function readCheckout(requestId) {
  try {
    return window.sessionStorage.getItem(key(requestId));
  } catch {
    return null;
  }
}

export function forgetCheckout(requestId) {
  try {
    window.sessionStorage.removeItem(key(requestId));
  } catch {
    // nothing to clean up
  }
}
