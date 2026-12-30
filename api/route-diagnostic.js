import { buildQuote, publicQuote, BUSINESS_RULES } from '../lib/pricing.js';

export default async function handler(req, res) {
  if (process.env.VERCEL_ENV !== 'preview' || req.method !== 'GET') return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  const zip = req.query.zip;
  if (!['76638','76712','76457'].includes(zip)) return res.status(400).end();
  const grade = req.query.grade === '1trip' ? '1trip' : 'cw';
  const attempts = [];
  const safe = value => typeof value === 'string' && /^[A-Z_0-9]{1,80}$/.test(value) ? value : undefined;
  const observe = async (url, options) => {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    const origin = JSON.parse(options.body).origin.address === BUSINESS_RULES.originAddress ? 'hico' : 'depot';
    const message = String(data?.error?.message || '');
    const diagnostics = [];
    if (/billing/i.test(message)) diagnostics.push('billing');
    if (/payment|credit card|suspended/i.test(message)) diagnostics.push('payment_or_suspension');
    if (/api key.*(invalid|not valid|expired)/i.test(message)) diagnostics.push('key_invalid');
    if (/not (authorized|enabled)|has not been used|is disabled|enable it/i.test(message)) diagnostics.push('api_not_enabled_or_authorized');
    if (/refer(r)?er|ip address|restriction|not allowed|blocked/i.test(message)) diagnostics.push('key_restriction');
    if (/quota|limit exceeded|resource exhausted/i.test(message)) diagnostics.push('quota');
    const redacted = message.replace(/AIza[\w-]+/g, '[REDACTED]').replace(/\b\d{5,}\b/g, '[ID]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[IP]').slice(0,500);
    attempts.push({origin, status:response.status, providerStatus:safe(data?.error?.status), diagnostics, message:redacted,
      reasons:(Array.isArray(data?.error?.details)?data.error.details:[]).map(x=>safe(x?.reason)).filter(Boolean),
      routeCount:Array.isArray(data?.routes)?data.routes.length:0,
      distanceMeters:Number.isFinite(data?.routes?.[0]?.distanceMeters)?data.routes[0].distanceMeters:undefined});
    return {ok:response.ok,status:response.status,json:async()=>data};
  };
  try {
    const quote = await buildQuote({size:'20',grade,color:'beige',qty:1,zip,taxExempt:false,paymentMethod:'ach'},observe);
    return res.status(200).json({quote:publicQuote(quote),attempts});
  } catch (e) {
    return res.status(200).json({error:e.code || 'SERVER_ERROR',attempts});
  }
}
