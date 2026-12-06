import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PAY_TO = (
  process.env.X402_PAY_TO || '0x2440C7EC6407439Bd123454bc12eDb84BE34EB0b'
).trim();

export const BASE_USDC_ASSET = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

export const FACILITATORS = (
  process.env.X402_FACILITATORS ||
  'https://facilitator.payai.network,https://x402.primer.systems'
)
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const PUBLIC_BASE_URL = (
  process.env.X402_PUBLIC_URL || 'https://x40.620440.xyz'
).replace(/\/+$/, '');

export const UPSTREAM_PROXY_KEY = (process.env.X402_UPSTREAM_KEY || '').trim();

export function hasValidUpstreamKey(req) {
  if (!UPSTREAM_PROXY_KEY) return false;
  const auth = String(req.headers['authorization'] || '').trim();
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const apiKey = String(req.headers['x-api-key'] || req.headers['x-bazaar-key'] || '').trim();
  return bearer === UPSTREAM_PROXY_KEY || apiKey === UPSTREAM_PROXY_KEY;
}

export function buildPaymentRequirements({ resourcePath, description, atomicUsdc, mimeType = 'application/json' }) {
  const fullUrl = `${PUBLIC_BASE_URL}${resourcePath}`;
  const reqV2 = {
    scheme: 'exact',
    network: 'eip155:8453',
    asset: BASE_USDC_ASSET,
    amount: String(atomicUsdc),
    payTo: PAY_TO,
    maxTimeoutSeconds: 300,
    extra: { name: 'USD Coin', version: '2', decimals: 6 },
  };
  const reqV1 = {
    scheme: 'exact',
    network: 'base',
    asset: BASE_USDC_ASSET,
    maxAmountRequired: String(atomicUsdc),
    payTo: PAY_TO,
    maxTimeoutSeconds: 300,
    resource: fullUrl,
    description,
    mimeType,
    extra: { name: 'USD Coin', version: '2', decimals: 6 },
  };
  return {
    x402Version: 2,
    error: 'Payment Required (Base Mainnet USDC via x402)',
    resource: { url: fullUrl, description, mimeType },
    accepts: [reqV2, reqV1],
  };
}

function decodePaymentHeader(rawHeader) {
  const trimmed = String(rawHeader || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed);
  }
  const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
  return JSON.parse(decoded);
}

async function callFacilitator(action, bodyObj) {
  let lastErr = null;
  for (const base of FACILITATORS) {
    try {
      const res = await fetch(`${base}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(12_000),
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text.slice(0, 200) };
      }
      const fromAddr = bodyObj?.paymentPayload?.payload?.authorization?.from || '';
      console.log(`[x402:${action}] ${base} HTTP ${res.status} from=${fromAddr} resp=${text.slice(0, 240)}`);
      if (res.ok && !(action === 'verify' && json?.isValid === false) && !(action === 'settle' && json?.success === false)) {
        return { ok: true, facilitator: base, data: json };
      }
      lastErr = `${base}/${action} HTTP ${res.status}: ${json?.invalidReason || json?.errorReason || text.slice(0, 160)}`;
    } catch (err) {
      console.log(`[x402:${action}] ${base} ERR=${err.message}`);
      lastErr = `${base}/${action} ${err.message}`;
    }
  }
  return { ok: false, error: lastErr || 'All facilitators failed' };
}

function notifyTelegramSale(info) {
  try {
    const envPath = path.join(os.homedir(), '.flop_agent', '.tg_notify.env');
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    const kv = {};
    for (const l of lines) {
      const i = l.indexOf('=');
      if (i > 0) kv[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    }
    if (!kv.TG_BOT_TOKEN || !kv.TG_CHAT_ID) return;
    const usdcAmt = (Number(info.atomicUsdc) / 1e6).toFixed(4);
    const tx = info.transaction || '';
    const txLink = tx ? `\n🔗 https://basescan.org/tx/${tx}` : '';
    const text =
      `💵 x402 API 收到 Base USDC 付款！\n` +
      `• 金额: +$${usdcAmt} USDC\n` +
      `• 接口: ${info.resourcePath}\n` +
      `• 买家: ${info.payer || 'unknown'}${txLink}`;
    fetch(`https://api.telegram.org/bot${kv.TG_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: kv.TG_CHAT_ID, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => {});
  } catch {
    // non-fatal
  }
}

function make402(paymentReqObj, errorMsg = null) {
  const body = errorMsg ? { ...paymentReqObj, error: errorMsg } : paymentReqObj;
  return {
    ok: false,
    paid: false,
    statusCode: 402,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'PAYMENT-REQUIRED': Buffer.from(JSON.stringify(paymentReqObj)).toString('base64'),
      'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE',
    },
    body,
  };
}

export async function verifyX402(req, spec) {
  const paymentReqObj = buildPaymentRequirements(spec);
  const rawHeader =
    req.headers['payment-signature'] ||
    req.headers['x-payment'] ||
    req.headers['x-402-payment'];

  if (!rawHeader) return make402(paymentReqObj);

  let paymentPayload;
  try {
    paymentPayload = decodePaymentHeader(rawHeader);
  } catch (err) {
    return make402(paymentReqObj, `Invalid payment header: ${err.message}`);
  }

  const version = Number(paymentPayload?.x402Version || 2);
  const chosenReq = version === 1 ? paymentReqObj.accepts[1] : paymentReqObj.accepts[0];
  const verifyBody = {
    x402Version: version,
    paymentPayload,
    paymentRequirements: chosenReq,
  };

  const vRes = await callFacilitator('verify', verifyBody);
  if (!vRes.ok || !vRes.data?.isValid) {
    return make402(paymentReqObj, vRes.data?.invalidReason || vRes.error || 'Payment verification failed');
  }

  return { ok: true, paymentReqObj, verifyBody, chosenReq, spec };
}

export async function settleX402(verified) {
  const { paymentReqObj, verifyBody, chosenReq, spec } = verified;
  const sRes = await callFacilitator('settle', verifyBody);
  if (!sRes.ok || sRes.data?.success === false) {
    return make402(paymentReqObj, sRes.data?.errorReason || sRes.error || 'Payment settlement failed');
  }

  const settlement = {
    success: true,
    transaction: sRes.data?.transaction || sRes.data?.txHash || '',
    network: sRes.data?.network || chosenReq.network,
    payer: sRes.data?.payer || '',
    facilitator: sRes.facilitator,
  };

  notifyTelegramSale({ ...settlement, resourcePath: spec.resourcePath, atomicUsdc: spec.atomicUsdc });

  return {
    ok: true,
    paid: true,
    settlement,
    responseHeader: Buffer.from(JSON.stringify(settlement)).toString('base64'),
  };
}

export async function verifyAndSettleX402(req, spec) {
  const v = await verifyX402(req, spec);
  if (!v.ok) return v;
  return settleX402(v);
}
