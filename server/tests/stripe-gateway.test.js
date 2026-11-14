import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env } from '../src/config/env.js';
import {
  createCheckoutSession,
  expireCheckoutSession,
  getCheckoutSession,
  toMinorUnits,
} from '../src/services/stripeGateway.js';

// REQ-091: what the server asks Stripe for, and how Stripe's answer is read. The Stripe library is mocked, so no
// network or key is needed.

const { create, retrieve, expire } = vi.hoisted(() => ({
  create: vi.fn(),
  retrieve: vi.fn(),
  expire: vi.fn(),
}));
vi.mock('stripe', () => ({
  default: vi.fn(function Stripe() {
    this.checkout = { sessions: { create, retrieve, expire } };
  }),
}));

const ARGS = {
  amount: 2400,
  description: 'Extra credit hours, Winter 2026/2027 (3 hours)',
  requestId: 'r1',
  studentId: 's1',
  successUrl: 'http://localhost:5173/extra-hours-settlement/r1?payment=done',
  cancelUrl: 'http://localhost:5173/extra-hours-settlement/r1?payment=cancelled',
};

let savedKey;
beforeEach(() => {
  vi.clearAllMocks();
  savedKey = env.stripe.secretKey;
  env.stripe.secretKey = 'sk_test_123';
});
afterEach(() => {
  env.stripe.secretKey = savedKey;
});

describe('stripeGateway (REQ-091)', () => {
  it('counts Egyptian pounds in piastres', () => {
    expect(toMinorUnits(2400)).toBe(240000);
    expect(toMinorUnits(12.5)).toBe(1250);
  });

  it('opens a Checkout page in EGP without Link, and never sends payment_method_types', async () => {
    create.mockResolvedValue({
      id: 'cs_test_1',
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
    });
    expect(await createCheckoutSession(ARGS)).toEqual({
      id: 'cs_test_1',
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
    });
    const [params] = create.mock.calls[0];
    expect(params).toMatchObject({
      mode: 'payment',
      wallet_options: { link: { display: 'never' } },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'egp',
            unit_amount: 240000,
            product_data: { name: ARGS.description },
          },
        },
      ],
      client_reference_id: 'r1',
      metadata: { requestId: 'r1', studentId: 's1' },
      success_url: ARGS.successUrl,
      cancel_url: ARGS.cancelUrl,
    });
    // Stripe refuses payment_method_types (the Dashboard decides the methods); no student details are sent
    expect(params).not.toHaveProperty('payment_method_types');
    expect(params).not.toHaveProperty('customer_email');
  });

  it('refuses to contact Stripe without a test key, and with a live key', async () => {
    env.stripe.secretKey = '';
    await expect(createCheckoutSession(ARGS)).rejects.toMatchObject({ statusCode: 503 });
    env.stripe.secretKey = 'sk_live_123';
    await expect(createCheckoutSession(ARGS)).rejects.toMatchObject({ statusCode: 503 });
    expect(create).not.toHaveBeenCalled();
  });

  it('logs the reason from Stripe and tells the student nothing was charged when Stripe refuses', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    create.mockRejectedValue(
      Object.assign(new Error('The payment_method_types parameter is no longer supported'), {
        type: 'StripeInvalidRequestError',
      }),
    );
    await expect(createCheckoutSession(ARGS)).rejects.toMatchObject({
      statusCode: 502,
      message:
        'Could not start the card payment at the payment gateway. Nothing was charged. Try again',
    });
    expect(log).toHaveBeenCalledWith(
      'Stripe Checkout was refused: StripeInvalidRequestError The payment_method_types parameter is no longer supported',
    );
    log.mockRestore();
  });

  it('reads a paid session with its payment id', async () => {
    retrieve.mockResolvedValue({
      id: 'cs_test_1',
      payment_status: 'paid',
      status: 'complete',
      amount_total: 240000,
      currency: 'egp',
      metadata: { requestId: 'r1', studentId: 's1' },
      payment_intent: { id: 'pi_1', last_payment_error: null },
    });
    expect(await getCheckoutSession('cs_test_1')).toEqual({
      id: 'cs_test_1',
      paid: true,
      status: 'complete',
      amount: 2400,
      currency: 'egp',
      metadata: { requestId: 'r1', studentId: 's1' },
      paymentIntentId: 'pi_1',
      declineMessage: null,
    });
    expect(retrieve).toHaveBeenCalledWith('cs_test_1', {
      expand: ['payment_intent', 'payment_intent.latest_charge'],
    });
  });

  it('reads the decline reason of an unpaid session', async () => {
    retrieve.mockResolvedValue({
      id: 'cs_test_1',
      payment_status: 'unpaid',
      status: 'open',
      amount_total: 240000,
      currency: 'egp',
      metadata: {},
      payment_intent: { id: 'pi_1', last_payment_error: { message: 'Your card was declined.' } },
    });
    const session = await getCheckoutSession('cs_test_1');
    expect(session.paid).toBe(false);
    expect(session.declineMessage).toBe('Your card was declined.');
  });

  it('reads the decline reason from the failed charge once the session is closed', async () => {
    // Closing the session cancels its payment and Stripe clears last_payment_error (REQ-093).
    retrieve.mockResolvedValue({
      id: 'cs_test_1',
      payment_status: 'unpaid',
      status: 'expired',
      amount_total: 240000,
      currency: 'egp',
      metadata: {},
      payment_intent: {
        id: 'pi_1',
        status: 'canceled',
        last_payment_error: null,
        latest_charge: { status: 'failed', failure_message: 'Your card was declined.' },
      },
    });
    expect((await getCheckoutSession('cs_test_1')).declineMessage).toBe('Your card was declined.');
  });

  it('answers 404 for an unknown session', async () => {
    retrieve.mockRejectedValue(Object.assign(new Error('No such session'), { statusCode: 404 }));
    await expect(getCheckoutSession('cs_test_x')).rejects.toMatchObject({ statusCode: 404 });
  });

  // REQ-093
  it('closes an open session and reads it back', async () => {
    expire.mockResolvedValue({});
    retrieve.mockResolvedValue({
      id: 'cs_test_1',
      payment_status: 'unpaid',
      status: 'expired',
      amount_total: 240000,
      currency: 'egp',
      metadata: {},
      payment_intent: null,
    });
    const session = await expireCheckoutSession('cs_test_1');
    expect(expire).toHaveBeenCalledWith('cs_test_1');
    expect(session).toMatchObject({ status: 'expired', paid: false, paymentIntentId: null });
  });

  it('reads the session again when Stripe refuses to close it (already complete or expired)', async () => {
    expire.mockRejectedValue(Object.assign(new Error('already complete'), { statusCode: 400 }));
    retrieve.mockResolvedValue({
      id: 'cs_test_1',
      payment_status: 'paid',
      status: 'complete',
      amount_total: 240000,
      currency: 'egp',
      metadata: {},
      payment_intent: { id: 'pi_1', last_payment_error: null },
    });
    expect((await expireCheckoutSession('cs_test_1')).paid).toBe(true);
  });

  it('answers 404 when the session to close does not exist', async () => {
    expire.mockRejectedValue(Object.assign(new Error('No such session'), { statusCode: 404 }));
    await expect(expireCheckoutSession('cs_test_x')).rejects.toMatchObject({ statusCode: 404 });
    expect(retrieve).not.toHaveBeenCalled();
  });
});
