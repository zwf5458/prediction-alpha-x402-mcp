import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PAY_TO,
  BASE_USDC_ASSET,
  PUBLIC_BASE_URL,
  FACILITATORS,
  hasValidUpstreamKey,
  verifyX402,
  settleX402,
} from './x402_gateway.mjs';
import {
  searchPredictionMarkets,
  getSmartMoneyFeed,
  analyzeMarket,
  inspectTrader,
  getArbitrageScan,
  scanFundingArbitrage,
  getMarketPulse,
} from './data_engine.mjs';
import { renderLandingHtml } from './landing.mjs';

const PORT = Number(process.env.PORT || 8100);
const HOST = process.env.IP || '0.0.0.0';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const FREE_ENDPOINTS = {
  '/api/v1/search': {
    toolName: 'search_prediction_markets',
    title: 'Search Prediction Markets (Free)',
    description: 'FREE: Search live Polymarket & Kalshi markets by keyword, returning current probabilities, liquidity, and slugs.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword (e.g. Fed, Bitcoin, Election)' },
        limit: { type: 'number', description: 'Max results per platform (1-25, default 10)' },
      },
      additionalProperties: false,
    },
    handler: (params) => searchPredictionMarkets(params),
  },
};

const PAID_ENDPOINTS = {
  '/api/v1/analyze': {
    toolName: 'analyze_market',
    title: 'Deep Market Analyzer',
    atomicUsdc: '5000',
    priceUsd: '$0.005',
    description: 'Deep market analysis by keyword or slug: CLOB best bid/ask depth, recent whale flow, and comparable Kalshi odds.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Market keyword or Polymarket event slug (e.g. Fed, Bitcoin)' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    handler: (params) => analyzeMarket(params),
  },
  '/api/v1/smart-money': {
    toolName: 'get_polymarket_smart_money',
    title: 'Polymarket Smart Money Feed',
    atomicUsdc: '5000',
    priceUsd: '$0.005',
    description: 'Profitable Polymarket smart-money & whale trades (optional keyword & min USD filter, with implied odds & weekly ROI).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword filter' },
        min_usd: { type: 'number', description: 'Minimum notional USD (default 3000)' },
        limit: { type: 'number', description: 'Max signals (1-40, default 20)' },
      },
      additionalProperties: false,
    },
    handler: (params) => getSmartMoneyFeed(params),
  },
  '/api/v1/trader': {
    toolName: 'inspect_trader',
    title: 'Polymarket Trader Profiler',
    atomicUsdc: '5000',
    priceUsd: '$0.005',
    description: 'Inspect any 0x Polymarket trader: weekly PNL rank, open positions with unrealized PnL, and recent trades.',
    inputSchema: {
      type: 'object',
      properties: {
        wallet: { type: 'string', description: '0x EVM wallet address' },
        limit: { type: 'number', description: 'Max positions/trades (1-25, default 10)' },
      },
      required: ['wallet'],
      additionalProperties: false,
    },
    handler: (params) => inspectTrader(params),
  },
  '/api/v1/arbitrage': {
    toolName: 'scan_prediction_arbitrage',
    title: 'Prediction Arbitrage & Cross-Platform Scanner',
    atomicUsdc: '10000',
    priceUsd: '$0.01',
    description: 'Scan Polymarket CLOB binary arbitrage + Polymarket vs Kalshi cross-platform spread watchlist.',
    inputSchema: {
      type: 'object',
      properties: {
        min_edge_pct: { type: 'number', description: 'Minimum gross edge % (default 1.0)' },
      },
      additionalProperties: false,
    },
    handler: (params) => getArbitrageScan(params),
  },
  '/api/v1/funding-arb': {
    toolName: 'scan_funding_arbitrage',
    title: 'Perpetual Funding Rate Arbitrage',
    atomicUsdc: '5000',
    priceUsd: '$0.005',
    description: '24/7 Hyperliquid & OKX perpetual funding-rate APR arbitrage opportunities ranked by annualized yield.',
    inputSchema: {
      type: 'object',
      properties: {
        min_apr: { type: 'number', description: 'Minimum absolute annualized APR % (default 10)' },
        limit: { type: 'number', description: 'Max opportunities (1-30, default 15)' },
      },
      additionalProperties: false,
    },
    handler: (params) => scanFundingArbitrage(params),
  },
  '/api/v1/market-pulse': {
    toolName: 'get_prediction_market_pulse',
    title: 'Prediction Market Pulse',
    atomicUsdc: '5000',
    priceUsd: '$0.005',
    description: 'Top non-sports high-liquidity prediction markets snapshot across Polymarket & Kalshi.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max markets per platform (1-30, default 20)' },
      },
      additionalProperties: false,
    },
    handler: (params) => getMarketPulse(params),
  },
};

const TOOL_TO_ROUTE = {
  ...Object.fromEntries(Object.entries(FREE_ENDPOINTS).map(([p, s]) => [s.toolName, { path: p, spec: s, free: true }])),
  ...Object.fromEntries(Object.entries(PAID_ENDPOINTS).map(([p, s]) => [s.toolName, { path: p, spec: s, free: false }])),
};

const MCP_TOOLS = [
  ...Object.values(FREE_ENDPOINTS).map((spec) => ({
    name: spec.toolName,
    title: spec.title,
    description: spec.description,
    inputSchema: spec.inputSchema,
  })),
  ...Object.entries(PAID_ENDPOINTS).map(([p, spec]) => ({
    name: spec.toolName,
    title: spec.title,
    description: `${spec.description} [x402 paid: ${spec.priceUsd} USDC on Base mainnet]`,
    inputSchema: spec.inputSchema,
    x402: {
      network: 'eip155:8453',
      asset: BASE_USDC_ASSET,
      amount: spec.atomicUsdc,
      payTo: PAY_TO,
      endpoint: `${PUBLIC_BASE_URL}${p}`,
    },
  })),
];

function sendJson(res, status, obj, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, X-Bazaar-Key, PAYMENT-SIGNATURE, X-PAYMENT, X-402-PAYMENT',
    'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE',
    ...extraHeaders,
  });
  res.end(JSON.stringify(obj, null, 2));
}

function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(html);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 128 * 1024) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

function queryToParams(searchParams) {
  const out = {};
  for (const [k, v] of searchParams.entries()) out[k] = v;
  return out;
}

function buildLlmsTxt() {
  const freeLines = Object.entries(FREE_ENDPOINTS)
    .map(([p, s]) => `- GET ${PUBLIC_BASE_URL}${p} (FREE): ${s.description}`)
    .join('\n');
  const paidLines = Object.entries(PAID_ENDPOINTS)
    .map(([p, s]) => `- GET ${PUBLIC_BASE_URL}${p} (${s.priceUsd} USDC on Base): ${s.description}`)
    .join('\n');
  return [
    '# Prediction Alpha x402 API & MCP',
    '',
    '> Real-time Polymarket smart money, Kalshi cross-platform arbitrage & perpetual funding-rate alpha for AI agents via HTTP 402 (x402 v2) on Base Mainnet USDC (eip155:8453) and Streamable HTTP MCP.',
    '',
    '## Discovery & Specs',
    `- Web Console: ${PUBLIC_BASE_URL}/`,
    `- MCP Endpoint (Streamable HTTP POST): ${PUBLIC_BASE_URL}/mcp`,
    `- x402 Manifest: ${PUBLIC_BASE_URL}/.well-known/x402.json`,
    `- OpenAPI 3.0 Spec: ${PUBLIC_BASE_URL}/openapi.json`,
    `- Source & Docs: https://github.com/zwf5458/prediction-alpha-x402-mcp`,
    '',
    '## Free Endpoints',
    freeLines,
    '',
    '## Paid Endpoints (x402 Base Mainnet USDC)',
    paidLines,
    '',
    '## Payment Settlement',
    `- Network: eip155:8453 (Base Mainnet)`,
    `- Asset: ${BASE_USDC_ASSET} (USDC)`,
    `- PayTo: ${PAY_TO}`,
    `- Facilitators: ${FACILITATORS.join(', ')}`,
    '',
  ].join('\n');
}

function buildDiscoveryManifest() {
  return {
    name: 'Prediction Alpha x402 API & MCP',
    version: '2.0.0',
    x402Version: 2,
    payTo: PAY_TO,
    network: 'eip155:8453',
    asset: BASE_USDC_ASSET,
    facilitators: FACILITATORS,
    mcpEndpoint: `${PUBLIC_BASE_URL}/mcp`,
    openapiUrl: `${PUBLIC_BASE_URL}/openapi.json`,
    freeEndpoints: Object.entries(FREE_ENDPOINTS).map(([p, spec]) => ({
      url: `${PUBLIC_BASE_URL}${p}`,
      method: 'GET',
      description: spec.description,
    })),
    resources: Object.entries(PAID_ENDPOINTS).map(([p, spec]) => ({
      url: `${PUBLIC_BASE_URL}${p}`,
      method: 'GET',
      description: spec.description,
      priceUsd: spec.priceUsd,
      scheme: 'exact',
      network: 'eip155:8453',
      asset: BASE_USDC_ASSET,
      maxAmountRequired: spec.atomicUsdc,
      payTo: PAY_TO,
      mimeType: 'application/json',
    })),
  };
}

function buildOpenApiSpec() {
  const all = { ...FREE_ENDPOINTS, ...PAID_ENDPOINTS };
  return {
    openapi: '3.0.3',
    info: {
      title: 'Prediction Alpha x402 API',
      version: '2.0.0',
      description: 'Real-time Polymarket smart money, Kalshi cross-platform arbitrage & perpetual funding-rate alpha.',
    },
    servers: [{ url: PUBLIC_BASE_URL }],
    paths: Object.fromEntries(
      Object.entries(all).map(([p, spec]) => {
        const props = spec.inputSchema?.properties || {};
        const requiredSet = new Set(spec.inputSchema?.required || []);
        const parameters = Object.entries(props).map(([name, schema]) => ({
          name,
          in: 'query',
          required: requiredSet.has(name),
          description: schema.description || '',
          schema: { type: schema.type || 'string' },
        }));
        return [
          p,
          {
            get: {
              summary: spec.title || spec.toolName,
              description: spec.description,
              parameters,
              responses: { '200': { description: 'JSON payload' } },
            },
          },
        ];
      })
    ),
  };
}

async function executePaidWithSafety(req, spec, resourcePath, params) {
  if (hasValidUpstreamKey(req)) {
    const data = await spec.handler(params);
    return { ok: true, data, headers: { 'X-Served-Via': 'x402-upstream-proxy' }, settlement: null };
  }
  const verified = await verifyX402(req, {
    resourcePath,
    description: spec.description,
    atomicUsdc: spec.atomicUsdc,
  });
  if (!verified.ok) return { ok: false, status: verified.statusCode, body: verified.body, headers: verified.headers };

  // 先成功拿到数据再结算扣款，确保上游故障绝不扣买家钱
  const data = await spec.handler(params);
  const settled = await settleX402(verified);
  if (!settled.ok) return { ok: false, status: settled.statusCode, body: settled.body, headers: settled.headers };
  return { ok: true, data, headers: { 'PAYMENT-RESPONSE': settled.responseHeader }, settlement: settled.settlement };
}

async function handleMcp(req, res) {
  let rpc;
  try { rpc = await readJsonBody(req); } catch (err) {
    return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } });
  }
  const id = rpc?.id ?? null;
  const method = rpc?.method || '';

  if (method === 'initialize') {
    return sendJson(res, 200, {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'prediction-alpha-x402', version: '2.0.0' },
      },
    });
  }
  if (method === 'notifications/initialized' || method === 'ping') {
    return sendJson(res, 200, { jsonrpc: '2.0', id, result: {} });
  }
  if (method === 'tools/list') {
    return sendJson(res, 200, { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
  }
  if (method === 'tools/call') {
    const toolName = rpc?.params?.name;
    const args = rpc?.params?.arguments || {};
    const route = TOOL_TO_ROUTE[toolName];
    if (!route) {
      return sendJson(res, 404, { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${toolName}` } });
    }
    try {
      if (route.free) {
        const payload = await route.spec.handler(args);
        return sendJson(res, 200, { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } });
      }
      const resExec = await executePaidWithSafety(req, route.spec, `/mcp#${toolName}`, args);
      if (!resExec.ok) return sendJson(res, resExec.status, resExec.body, resExec.headers);
      return sendJson(
        res,
        200,
        {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(resExec.data) }],
            ...(resExec.settlement ? { settlement: resExec.settlement } : {}),
          },
        },
        resExec.headers
      );
    } catch (err) {
      return sendJson(res, 400, { jsonrpc: '2.0', id, error: { code: -32602, message: err.message } });
    }
  }
  return sendJson(res, 400, { jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported method: ${method}` } });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/') {
    const accept = String(req.headers['accept'] || '');
    if (accept.includes('text/html') && !urlObj.searchParams.has('json')) {
      return sendHtml(res, 200, renderLandingHtml(PUBLIC_BASE_URL, PAY_TO));
    }
    return sendJson(res, 200, buildDiscoveryManifest());
  }
  if (pathname === '/llms.txt' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    return res.end(buildLlmsTxt());
  }
  if (pathname === '/.well-known/x402.json') return sendJson(res, 200, buildDiscoveryManifest());
  if (pathname === '/.well-known/glama.json' && req.method === 'GET') {
    try {
      const raw = fs.readFileSync(path.join(__dirname, 'glama.json'), 'utf8');
      return sendJson(res, 200, JSON.parse(raw));
    } catch {
      return sendJson(res, 200, {
        $schema: 'https://glama.ai/mcp/schemas/connector.json',
        maintainers: ['zwf5458'],
      });
    }
  }
  if (pathname === '/links' && req.method === 'GET') {
    return sendHtml(res, 200, renderLandingHtml(PUBLIC_BASE_URL, PAY_TO));
  }
  if (pathname === '/openapi.json') return sendJson(res, 200, buildOpenApiSpec());
  if (pathname === '/health') {
    return sendJson(res, 200, {
      status: 'ok',
      service: 'prediction-alpha-x402',
      version: '2.0.0',
      payTo: PAY_TO,
      network: 'eip155:8453',
      uptimeSec: Math.round(process.uptime()),
    });
  }
  if (pathname === '/mcp' && req.method === 'POST') return handleMcp(req, res);

  const params = queryToParams(urlObj.searchParams);
  const freeSpec = FREE_ENDPOINTS[pathname];
  if (freeSpec && req.method === 'GET') {
    try {
      return sendJson(res, 200, await freeSpec.handler(params));
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  const paidSpec = PAID_ENDPOINTS[pathname];
  if (paidSpec && (req.method === 'GET' || req.method === 'HEAD')) {
    try {
      const resExec = await executePaidWithSafety(req, paidSpec, pathname, params);
      if (!resExec.ok) return sendJson(res, resExec.status, resExec.body, resExec.headers);
      return sendJson(res, 200, resExec.data, resExec.headers);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  return sendJson(res, 404, {
    error: 'Not Found',
    manifest: `${PUBLIC_BASE_URL}/.well-known/x402.json`,
    openapi: `${PUBLIC_BASE_URL}/openapi.json`,
    mcp: `${PUBLIC_BASE_URL}/mcp`,
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[x402 v2.0] Prediction Alpha API & MCP listening on http://${HOST}:${PORT} | payTo=${PAY_TO}`);
});
