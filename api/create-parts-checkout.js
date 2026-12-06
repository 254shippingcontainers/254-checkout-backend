import { randomUUID } from 'node:crypto';
import { stripeClient } from '../lib/stripe-checkout.js';
import { setCors } from '../lib/pricing.js';

export function partsParameters(reference, origin, quantity = 1) {
  return {
    mode: 'payment',
    payment_method_types: ['card'],
    payment_method_options: { card: { request_three_d_secure: 'automatic' } },
    line_items: [{ price_data: { currency: 'usd', unit_amount: 5000, product_data: { name: 'Easy-Open Shipping Container Door Handle Kit' } }, quantity }],
    shipping_address_collection: { allowed_countries: ['US'] },
    shipping_options: [{ shipping_rate_data: { type: 'fixed_amount', fixed_amount: { amount: 1500 * quantity, currency: 'usd' }, display_name: 'Flat-rate shipping' } }],
    billing_address_collection: 'required',
    phone_number_collection: { enabled: true },
    automatic_tax: { enabled: true },
    metadata: { application: '254-parts-checkout', order_reference: reference, sku: 'easy-open-handle', quantity: String(quantity) },
    payment_intent_data: { metadata: { application: '254-parts-checkout', order_reference: reference } },
    success_url: origin + '/easy-open-handle.html?checkout=returned',
    cancel_url: origin + '/easy-open-handle.html?checkout=cancelled'
  };
}

export function makeHandler(getStripe = stripeClient) {
  return async (req, res) => {
    const allowed = setCors(req, res);
    if (req.method === 'OPTIONS') return res.status(allowed ? 204 : 403).end();
    if (!allowed) return res.status(403).json({ error: 'Origin not allowed.' });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    const key = process.env.STRIPE_SECRET_KEY || '';
    const sandbox = process.env.VERCEL_ENV === 'preview' && /^(sk|rk)_test_/.test(key);
    const live = process.env.VERCEL_ENV === 'production' && process.env.STRIPE_CHECKOUT_ENABLED === 'true' && /^(sk|rk)_live_/.test(key);
    if (!sandbox && !live) return res.status(503).json({ error: 'Parts checkout is in sandbox development.' });
    const quantity = req.body?.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 200) return res.status(400).json({ error: 'Quantity must be between 1 and 200.' });
    const origin = live ? 'https://www.254shippingcontainers.com' : req.headers?.origin;
    if (!origin || !origin.startsWith('https://')) return res.status(400).json({ error: 'Valid website origin required.' });
    try {
      const reference = 'PARTS-' + randomUUID();
      const session = await getStripe().checkout.sessions.create(partsParameters(reference, origin, quantity), { idempotencyKey: reference });
      const url = new URL(session.url);
      if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Invalid checkout URL');
      return res.status(200).json({ checkoutUrl: session.url, orderReference: reference });
    } catch {
      return res.status(502).json({ error: 'Unable to start checkout.' });
    }
  };
}
export default makeHandler();
