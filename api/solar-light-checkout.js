import { randomUUID } from 'node:crypto';
import { stripeClient } from '../lib/stripe-checkout.js';

const path = '/solar-container-light.html';
const sku = 'solar-container-light';
const liveOrigin = 'https://www.254shippingcontainers.com';
const endpoint = '/api/solar-light-checkout';
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const previewOrigin = 'https://254-shipping-containers-home-git-c1740e-254-shipping-containers.vercel.app';

function render(res, status, title, body, script = '') {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Referrer-Policy', 'no-referrer');
  return res.status(status).send(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | 254 Shipping Containers</title>
<style>body{font:1rem/1.55 system-ui,sans-serif;background:#f7f6f2;color:#222;margin:0}main{max-width:36rem;margin:12vh auto;padding:2rem}a{color:#a11b1b}</style>
<main><h1>${title}</h1>${body}</main>${script}</html>`);
}

export function solarParameters(reference, origin, quantity, checkoutOrigin) {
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
    success_url: checkoutOrigin + endpoint + '?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + path + '?checkout=cancelled&qty=' + quantity
  };
}

export function makeHandler(getStripe = stripeClient) {
  return async (req, res) => {
    const preview = process.env.VERCEL_ENV === 'preview';
    const production = process.env.VERCEL_ENV === 'production';
    const siteOrigin = preview ? previewOrigin : liveOrigin;
    const expectedHosts = preview
      ? new Set([process.env.VERCEL_URL, '254-checkout-backend-git-solar-l-48c1de-254-shipping-containers.vercel.app'])
      : new Set(['254-checkout-backend.vercel.app']);
    const host = req.headers?.host;
    const checkoutOrigin = 'https://' + host;
    res.setHeader('Cache-Control', 'no-store');
    if (!host || !expectedHosts.has(host)) return res.status(403).json({ error: 'Host not allowed.' });
    const back = `<p><a href="${siteOrigin + path}">Return to solar light kits</a></p>`;
    const key = process.env.STRIPE_SECRET_KEY || '';
    const ready = preview ? /^(sk|rk)_test_/.test(key) :
      production && process.env.STRIPE_CHECKOUT_ENABLED === 'true' && /^(sk|rk)_live_/.test(key);
    if (!ready) return render(res, 503, 'Checkout is temporarily unavailable', back);

    if (req.method === 'GET') {
      const id = req.query?.session_id;
      if (id === undefined) {
        const value = req.query?.qty;
        const quantity = typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : 0;
        if (quantity < 1 || quantity > 200) return render(res, 400, 'Choose between 1 and 200 kits', back);
        return render(res, 200, 'Opening secure checkout',
          '<p id="status" role="status">Connecting to Stripe…</p>' + back,
          `<script>
          (async () => {
            try {
              const response = await fetch('${endpoint}', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ quantity: ${quantity} })
              });
              if (!response.ok) throw new Error();
              const url = new URL((await response.json()).checkoutUrl);
              if (url.origin !== 'https://checkout.stripe.com') throw new Error();
              location.replace(url.href);
            } catch {
              document.getElementById('status').textContent = 'Checkout is temporarily unavailable. Return to the product page to try again.';
            }
          })();
          </script>`);
      }
      const prefix = preview ? 'cs_test_' : 'cs_live_';
      if (typeof id !== 'string' || !id.startsWith(prefix) || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(id)) {
        return render(res, 400, 'Invalid checkout reference', back);
      }
      try {
        const session = await getStripe().checkout.sessions.retrieve(id);
        if (session.metadata?.application !== '254-parts-checkout' || session.metadata?.sku !== sku ||
            session.livemode !== production || session.mode !== 'payment') {
          return render(res, 404, 'Checkout not found', back);
        }
        if (session.status !== 'complete' || session.payment_status !== 'paid') {
          return render(res, 200, 'Payment is unconfirmed',
            '<p>Contact Mason before trying another payment.</p>' + back);
        }
        const reference = session.client_reference_id;
        if (!/^SOLAR-[a-f0-9-]{36}$/.test(reference) || !Number.isSafeInteger(session.amount_total)) {
          throw new Error('Invalid order details');
        }
        return render(res, 200, preview ? 'Test payment confirmed' : 'Payment confirmed',
          `<p>Order ${reference}</p><p>Total paid ${dollars.format(session.amount_total / 100)}</p>` + back);
      } catch {
        return render(res, 502, 'Payment could not be verified', '<p>Contact Mason before trying another payment.</p>' + back);
      }
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    if (req.headers.origin !== checkoutOrigin) return res.status(403).json({ error: 'Origin not allowed.' });
    const quantity = req.body?.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 200) {
      return res.status(400).json({ error: 'Quantity must be between 1 and 200.' });
    }
    try {
      const reference = 'SOLAR-' + randomUUID();
      const session = await getStripe().checkout.sessions.create(solarParameters(reference, siteOrigin, quantity, checkoutOrigin), {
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
