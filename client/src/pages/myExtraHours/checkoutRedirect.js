// REQ-091: leaves the app for Stripe's hosted payment page. Kept in its own file so tests can replace it.
export const goToCheckout = (url) => window.location.assign(url);
