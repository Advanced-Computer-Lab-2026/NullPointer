import Stripe from 'stripe';
import { env, isStripeConfigured } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

// REQ-091, 093: the only file that talks to Stripe (the sandbox payment gateway). Card details are typed on Stripe's
// hosted Checkout page and never reach this server; we keep only Stripe's references and the result.
// Tests mock this file. Owner: Omar Ahmed.

let client = null;

function stripe() {
  if (!isStripeConfigured()) {
    throw new ApiError(
      503,
      'Card payment is not set up on this server yet. Pay with your wallet or try again later',
    );
  }
  if (!client) client = new Stripe(env.stripe.secretKey);
  return client;
}

// Stripe counts Egyptian pounds in piastres: EGP 2,400 -> 240000.
export const toMinorUnits = (amount) => Math.round(amount * 100);
export const fromMinorUnits = (minor) => minor / 100;

// The shortest lifetime Stripe allows for a Checkout session, so an abandoned page soon stops accepting payment.
const SESSION_LIFETIME_SECONDS = 30 * 60;

// Starts a hosted Checkout page for one amount in EGP. Returns { id, url }: the browser is sent to `url`.
export async function createCheckoutSession({
  amount,
  description,
  requestId,
  studentId,
  successUrl,
  cancelUrl,
}) {
  try {
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      // No Link (Stripe's saved-card wallet). Stripe no longer accepts payment_method_types here: which methods show
      // (card, Apple Pay, Google Pay) is set only in the Stripe Dashboard (Settings > Payment methods).
      wallet_options: { link: { display: 'never' } },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'egp',
            unit_amount: toMinorUnits(amount),
            product_data: { name: description },
          },
        },
      ],
      client_reference_id: requestId,
      metadata: { requestId, studentId },
      success_url: successUrl,
      cancel_url: cancelUrl,
      expires_at: Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS,
    });
    return { id: session.id, url: session.url };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Stripe's own reason goes to the server log (it never contains the key); the student gets a plain message.
    console.error(`Stripe Checkout was refused: ${err?.type ?? 'Error'} ${err?.message ?? ''}`);
    throw new ApiError(
      502,
      'Could not start the card payment at the payment gateway. Nothing was charged. Try again',
    );
  }
}

// Asks Stripe how a Checkout session ended. Only Stripe's answer is trusted, never the browser's.
export async function getCheckoutSession(sessionId) {
  let session;
  try {
    session = await stripe().checkout.sessions.retrieve(sessionId, {
      expand: ['payment_intent', 'payment_intent.latest_charge'],
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.statusCode === 404 || err?.code === 'resource_missing') {
      throw ApiError.notFound('This card payment was not found');
    }
    throw new ApiError(502, 'Could not reach the payment gateway. Try again in a moment');
  }
  const intent = typeof session.payment_intent === 'object' ? session.payment_intent : null;
  const charge = typeof intent?.latest_charge === 'object' ? intent.latest_charge : null;
  return {
    id: session.id,
    paid: session.payment_status === 'paid',
    status: session.status, // open, complete or expired
    amount: fromMinorUnits(session.amount_total ?? 0),
    currency: session.currency,
    metadata: session.metadata ?? {},
    paymentIntentId: intent?.id ?? session.payment_intent ?? null,
    // Closing the session cancels its payment, and Stripe then clears last_payment_error; the failed charge keeps
    // the reason, so it is read first.
    declineMessage:
      (charge?.status === 'failed' ? charge.failure_message : null) ??
      intent?.last_payment_error?.message ??
      null,
  };
}

// REQ-093: closes a Checkout session the student left without paying, so it can no longer be paid once its attempt is
// recorded as failed or cancelled, and returns how the session stands afterwards. When Stripe refuses because the
// session is already complete or expired, the session is simply read again (it may have been paid at the last moment).
export async function expireCheckoutSession(sessionId) {
  try {
    await stripe().checkout.sessions.expire(sessionId);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.statusCode === 404 || err?.code === 'resource_missing') {
      throw ApiError.notFound('This card payment was not found');
    }
  }
  return getCheckoutSession(sessionId);
}
