import { randomUUID } from 'node:crypto';
import { stripeClient } from '../lib/stripe-checkout.js';

const path = '/solar-container-light.html';
const sku = 'solar-container-light';
const liveOrigins = new Set([
  'https://www.254shippingcontainers.com',
  'https://254shippingcontainers.com'
]);
const previewOrigin = 'https://254-shipping-containers-home-git-c1740e-254-shipping-containers.vercel.app';

export function solarParameters(reference, origin, quantity) {
  const metadata = {
    application: '254-parts-checkout',
    order_reference: reference,
    sku,
    quantity: String(quantity)
  };
  return {
    mode: 'payment',
    payment_method_types: ['card'],
    payment_method_options: { card: { request_three_d_secure: 'automatic' } },
    line_items: [{
      price_data: {
        currency: 'usd',
        unit_amount: 5995,
        product_data: { name: 'Solar-Powered LED Shipping Container Light Kit' }
      },
      quantity
    }],
    shipping_address_collection: { allowed_countries: ['US'] },
    shipping_options: [{
      shipping_rate_data: {
        type: 'fixed_amount',
        fixed_amount: { amount: 699 * quantity, currency: 'usd' },
        display_name: 'US shipping'
      }
    }],
    billing_address_collection: 'required',
    phone_number_collection: { enabled: true },
    automatic_tax: { enabled: true },
    client_reference_id: reference,
    metadata,
    payment_intent_data: { metadata },
    success_url: origin + path + '?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + path + '?checkout=cancelled&qty=' + quantity
  };
}

export function makeHandler(getStripe = stripeClient) {
  return async (req, res) => {
    const origin = req.headers?.origin;
    const preview = process.env.VERCEL_ENV === 'preview';
    const production = process.env.VERCEL_ENV === 'production';
    const allowed = preview ? origin === previewOrigin : production && liveOrigins.has(origin);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    if (!allowed) return res.status(403).json({ error: 'Origin not allowed.' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(204).end();

    const key = process.env.STRIPE_SECRET_KEY || '';
    const ready = preview ? /^(sk|rk)_test_/.test(key) :
      production && process.env.STRIPE_CHECKOUT_ENABLED === 'true' && /^(sk|rk)_live_/.test(key);
    if (!ready) return res.status(503).json({ error: 'Solar light checkout is temporarily unavailable.' });

    if (req.method === 'GET') {
      const id = req.query?.session_id;
      const prefix = preview ? 'cs_test_' : 'cs_live_';
      if (typeof id !== 'string' || !id.startsWith(prefix) || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(id)) {
        return res.status(400).json({ error: 'Invalid checkout reference.' });
      }
      try {
        const session = await getStripe().checkout.sessions.retrieve(id);
        if (session.metadata?.application !== '254-parts-checkout' || session.metadata?.sku !== sku ||
            session.livemode !== production || session.mode !== 'payment') {
          return res.status(404).json({ error: 'Checkout not found.' });
        }
        if (session.status !== 'complete' || session.payment_status !== 'paid') {
          return res.status(200).json({ paid: false });
        }
        return res.status(200).json({
          paid: true,
          orderReference: session.client_reference_id,
          totalCents: session.amount_total,
          testMode: !session.livemode
        });
      } catch {
        return res.status(502).json({ error: 'Payment could not be verified.' });
      }
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    const quantity = req.body?.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 200) {
      return res.status(400).json({ error: 'Quantity must be between 1 and 200.' });
    }
    try {
      const reference = 'SOLAR-' + randomUUID();
      const session = await getStripe().checkout.sessions.create(solarParameters(reference, origin, quantity), {
        idempotencyKey: reference
      });
      const url = new URL(session.url);
      if (url.origin !== 'https://checkout.stripe.com') throw new Error('Invalid checkout URL');
      return res.status(200).json({ checkoutUrl: session.url });
    } catch {
      return res.status(502).json({ error: 'Unable to start checkout.' });
    }
  };
}

export default makeHandler();
