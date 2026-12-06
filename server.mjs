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
  verifyAndSettleX402,
} from './x402_gateway.mjs';
import {
  getSmartMoneyFeed,
  getMarketPulse,
  getArbitrageScan,
} from './data_engine.mjs';

const PORT = Number(process.env.PORT || 8100);
const HOST = process.env.IP || '0.0.0.0';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PAID_ENDPOINTS = {
  '/api/v1/smart-money': {
    toolName: 'get_polymarket_smart_money',
    title: 'Polymarket Smart Money Feed',
    atomicUsdc: '5000', // $0.005 USDC
    priceUsd: '$0.005',
    description: 'High-signal Polymarket profitable smart-money & whale trades (sports filtered, with implied odds & weekly ROI)',
    handler: () => getSmartMoneyFeed(20),
  },
  '/api/v1/arbitrage': {
    toolName: 'scan_prediction_arbitrage',
    title: 'Prediction Market Arbitrage Scanner',
    atomicUsdc: '10000', // $0.01 USDC
    priceUsd: '$0.01',
    description: 'Real-time Polymarket CLOB order-book arbitrage opportunities with live depth verification',
    handler: () => getArbitrageScan(),
  },
  '/api/v1/market-pulse': {
    toolName: 'get_prediction_market_pulse',
    title: 'Prediction Market Pulse',
    atomicUsdc: '5000', // $0.005 USDC
    priceUsd: '$0.005',
    description: 'Top 20 non-sports high-liquidity prediction markets snapshot across Polymarket & Kalshi',
    handler: () => getMarketPulse(20),
  },
};

const TOOL_TO_PATH = Object.fromEntries(
  Object.entries(PAID_ENDPOINTS).map(([p, spec]) => [spec.toolName, p])
);

const MCP_TOOLS = Object.entries(PAID_ENDPOINTS).map(([p, spec]) => ({
  name: spec.toolName,
  title: spec.title,
  description: `${spec.description} [x402 paid: ${spec.priceUsd} USDC on Base mainnet]`,
  inputSchema: {
    type: 'object',
    properties: {},
    additionalProperties: false,
  },
  x402: {
    network: 'eip155:8453',
    asset: BASE_USDC_ASSET,
    amount: spec.atomicUsdc,
    payTo: PAY_TO,
    endpoint: `${PUBLIC_BASE_URL}${p}`,
  },
}));

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, X-Bazaar-Key, PAYMENT-SIGNATURE, X-PAYMENT, X-402-PAYMENT',
    'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE',
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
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
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function buildDiscoveryManifest() {
  return {
    name: 'Prediction Alpha x402 API & MCP',
    version: '1.0.0',
    x402Version: 2,
    payTo: PAY_TO,
    network: 'eip155:8453',
    asset: BASE_USDC_ASSET,
    facilitators: FACILITATORS,
    mcpEndpoint: `${PUBLIC_BASE_URL}/mcp`,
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

function buildLinksPage() {
  const rows = Object.entries(PAID_ENDPOINTS)
    .map(
      ([p, spec]) =>
        `<tr><td><code>${spec.toolName}</code></td><td><code>GET ${p}</code></td><td>${spec.priceUsd} USDC</td><td>${spec.description}</td></tr>`
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prediction Alpha x402 API &amp; MCP</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;max-width:760px;margin:2em auto;padding:0 1em;line-height:1.6;color:#222}a{color:#0b5fff}code{background:#f2f2f2;padding:0 .3em;border-radius:3px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:.4em .6em;text-align:left;font-size:.9em}.muted{color:#666}</style>
</head>
<body>
<h1>Prediction Alpha x402 API &amp; MCP</h1>
<p>Real-time Polymarket + Kalshi prediction-market intelligence, sold per call with x402 micropayments in USDC on Base mainnet. No API keys, no subscriptions.</p>
<p>实时 Polymarket + Kalshi 预测市场情报，按次通过 x402 微支付（Base 主网 USDC）结算，无需 API Key、无月费。</p>
<h2>Links / 链接</h2>
<ul>
<li><a href="https://github.com/zwf5458/prediction-alpha-x402-mcp">GitHub 仓库 / Source code</a></li>
<li><a href="/.well-known/x402.json">x402 Discovery Manifest</a></li>
<li><a href="/openapi.json">OpenAPI 3.0 Spec</a></li>
<li><a href="/health">Health Check</a></li>
<li><a href="/mcp">MCP Endpoint (Streamable HTTP, POST)</a> — initialize / tools/list 免费，tools/call 按次收费</li>
</ul>
<h2>Pricing / 定价</h2>
<table>
<tr><th>MCP Tool</th><th>REST API</th><th>Price</th><th>Description</th></tr>
${rows}
</table>
<h2>Directory Listings / 目录收录</h2>
<ul>
<li>Glama — <span class="muted">listing pending / 收录申请中</span> (<a href="https://glama.ai">glama.ai</a>)</li>
<li>Smithery — <span class="muted">listing pending / 收录申请中</span> (<a href="https://smithery.ai">smithery.ai</a>)</li>
<li>Official MCP Registry — <span class="muted">listing pending / 收录申请中</span> (<a href="https://registry.modelcontextprotocol.io">registry.modelcontextprotocol.io</a>)</li>
</ul>
<p class="muted">Pay-per-call · Base mainnet USDC · payTo <code>0x2440C7EC6407439Bd123454bc12eDb84BE34EB0b</code></p>
</body>
</html>`;
}

async function handleMcp(req, res) {
  let rpc;
  try {
    rpc = await readJsonBody(req);
  } catch (err) {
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
        serverInfo: { name: 'prediction-alpha-x402', version: '1.0.0' },
      },
    });
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    return sendJson(res, 200, { jsonrpc: '2.0', id, result: {} });
  }

  if (method === 'tools/list') {
    return sendJson(res, 200, {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === 'tools/call') {
    const toolName = rpc?.params?.name;
    const mappedPath = TOOL_TO_PATH[toolName];
    if (!mappedPath) {
      return sendJson(res, 404, {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      });
    }

    const spec = PAID_ENDPOINTS[mappedPath];
    const payCheck = await verifyAndSettleX402(req, {
      resourcePath: `/mcp#${toolName}`,
      description: spec.description,
      atomicUsdc: spec.atomicUsdc,
    });

    if (!payCheck.paid) {
      return sendJson(res, 402, payCheck.body, payCheck.headers);
    }

    try {
      const payload = await spec.handler();
      return sendJson(
        res,
        200,
        {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload) }],
            settlement: payCheck.settlement,
          },
        },
        { 'PAYMENT-RESPONSE': payCheck.responseHeader }
      );
    } catch (err) {
      return sendJson(res, 502, {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: `Upstream error: ${err.message}` },
      });
    }
  }

  return sendJson(res, 400, {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Unsupported method: ${method}` },
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {});
  }

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/' || pathname === '/.well-known/x402.json') {
    return sendJson(res, 200, buildDiscoveryManifest());
  }

  if (pathname === '/openapi.json') {
    return sendJson(res, 200, {
      openapi: '3.0.3',
      info: {
        title: 'Prediction Alpha x402 API',
        version: '1.0.0',
        description: 'Real-time Polymarket smart-money whale alerts, CLOB arbitrage scanner, and Polymarket + Kalshi non-sports market pulse.',
      },
      servers: [{ url: PUBLIC_BASE_URL }],
      paths: Object.fromEntries(
        Object.entries(PAID_ENDPOINTS).map(([p, spec]) => [
          p,
          {
            get: {
              summary: spec.toolName,
              description: spec.description,
              responses: { '200': { description: 'JSON response payload' } },
            },
          },
        ])
      ),
    });
  }

  if (pathname === '/health') {
    return sendJson(res, 200, {
      status: 'ok',
      service: 'prediction-alpha-x402',
      payTo: PAY_TO,
      network: 'eip155:8453',
      uptimeSec: Math.round(process.uptime()),
    });
  }

  if (pathname === '/.well-known/glama.json' && req.method === 'GET') {
    try {
      const raw = fs.readFileSync(path.join(__dirname, 'glama.json'), 'utf8');
      return sendJson(res, 200, JSON.parse(raw));
    } catch {
      return sendJson(res, 404, { error: 'Not Found' });
    }
  }

  if (pathname === '/links' && req.method === 'GET') {
    return sendHtml(res, 200, buildLinksPage());
  }

  if (pathname === '/mcp' && req.method === 'POST') {
    return handleMcp(req, res);
  }

  const paidSpec = PAID_ENDPOINTS[pathname];
  if (paidSpec && (req.method === 'GET' || req.method === 'HEAD')) {
    if (hasValidUpstreamKey(req)) {
      try {
        const data = await paidSpec.handler();
        return sendJson(res, 200, data, { 'X-Served-Via': 'x402-upstream-proxy' });
      } catch (err) {
        return sendJson(res, 502, { error: `Upstream fetch error: ${err.message}` });
      }
    }
    const payCheck = await verifyAndSettleX402(req, {
      resourcePath: pathname,
      description: paidSpec.description,
      atomicUsdc: paidSpec.atomicUsdc,
    });
    if (!payCheck.paid) {
      return sendJson(res, 402, payCheck.body, payCheck.headers);
    }
    try {
      const data = await paidSpec.handler();
      return sendJson(res, 200, data, { 'PAYMENT-RESPONSE': payCheck.responseHeader });
    } catch (err) {
      return sendJson(res, 502, { error: `Upstream fetch error: ${err.message}` });
    }
  }

  return sendJson(res, 404, {
    error: 'Not Found',
    docs: `${PUBLIC_BASE_URL}/`,
    manifest: `${PUBLIC_BASE_URL}/.well-known/x402.json`,
    mcp: `${PUBLIC_BASE_URL}/mcp`,
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[x402] Prediction Alpha API & MCP listening on http://${HOST}:${PORT} | payTo=${PAY_TO}`);
});
