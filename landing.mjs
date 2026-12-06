export function renderLandingHtml(baseUrl, payTo) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Prediction Alpha — x402 Paid API & MCP Server</title>
  <style>
    :root { --bg:#0b0f17; --card:#121826; --border:#1f2937; --text:#e5e7eb; --muted:#9ca3af; --accent:#10b981; --blue:#38bdf8; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.55; }
    .wrap { max-width:980px; margin:0 auto; padding:32px 20px 60px; }
    .badge { display:inline-block; padding:4px 10px; border-radius:999px; background:rgba(16,185,129,.12); color:var(--accent); font-size:12px; font-weight:600; border:1px solid rgba(16,185,129,.3); }
    h1 { font-size:32px; margin:12px 0 8px; letter-spacing:-.02em; }
    .sub { color:var(--muted); margin:0 0 24px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:14px; margin:20px 0; }
    .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; }
    .card h3 { margin:0 0 6px; font-size:16px; display:flex; justify-content:space-between; align-items:center; }
    .price { font-size:12px; padding:2px 8px; border-radius:6px; background:rgba(56,189,248,.12); color:var(--blue); }
    .free { background:rgba(16,185,129,.15); color:var(--accent); }
    .muted { color:var(--muted); font-size:13px; margin:0; }
    code, pre { background:#090d14; border:1px solid var(--border); border-radius:8px; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; }
    code { padding:2px 6px; }
    pre { padding:12px; overflow:auto; margin:8px 0 0; }
    .try-box { display:flex; gap:8px; margin-top:10px; }
    input { flex:1; background:#090d14; border:1px solid var(--border); color:var(--text); padding:9px 12px; border-radius:8px; font-size:14px; }
    button { background:var(--accent); color:#052e16; border:0; border-radius:8px; padding:9px 16px; font-weight:700; cursor:pointer; }
    button:hover { opacity:.9; }
    a { color:var(--blue); text-decoration:none; }
    .links { display:flex; flex-wrap:wrap; gap:14px; margin-top:10px; font-size:13px; }
  </style>
</head>
<body>
  <div class="wrap">
    <span class="badge">x402 v2 • Base Mainnet USDC • Streamable HTTP MCP</span>
    <h1>Prediction Alpha API & MCP</h1>
    <p class="sub">Real-time Polymarket smart money, Kalshi cross-platform arbitrage & perpetual funding-rate alpha for AI agents. No API keys — pay per call in USDC on Base.</p>

    <div class="card">
      <h3>Free Live Demo — Search Prediction Markets <span class="price free">FREE</span></h3>
      <p class="muted">Try the free discovery endpoint right now (searches live Polymarket + Kalshi markets):</p>
      <div class="try-box">
        <input id="q" value="Fed" placeholder="Keyword e.g. Fed, Bitcoin, Trump..." />
        <button onclick="runSearch()">Search</button>
      </div>
      <pre id="out">Click "Search" to query live markets...</pre>
    </div>

    <div class="card" style="margin-top:14px;">
      <h3>Pay-Per-Call Live Test — MetaMask x402 (Zero Gas) <span class="price">$0.005–$0.01 USDC</span></h3>
      <p class="muted">Sign an EIP-3009 USDC authorization directly in MetaMask (private key never leaves your wallet, 0 Base ETH gas needed):</p>
      <div class="try-box">
        <select id="paidEp" style="flex:1;background:#090d14;border:1px solid var(--border);color:var(--text);padding:9px 12px;border-radius:8px;font-size:14px;">
          <option value="/api/v1/smart-money">/api/v1/smart-money ($0.005 USDC)</option>
          <option value="/api/v1/funding-arb?min_apr=10">/api/v1/funding-arb ($0.005 USDC)</option>
          <option value="/api/v1/analyze?query=Fed">/api/v1/analyze?query=Fed ($0.005 USDC)</option>
          <option value="/api/v1/market-pulse">/api/v1/market-pulse ($0.005 USDC)</option>
          <option value="/api/v1/arbitrage">/api/v1/arbitrage ($0.01 USDC)</option>
        </select>
        <button onclick="runPaidCall()" style="background:var(--blue);color:#082f49;">Connect MetaMask &amp; Pay</button>
      </div>
      <pre id="paidOut">Connect a Base wallet holding native USDC (≥$0.01) to test real x402 settlement...</pre>
    </div>

    <div class="grid">
      <div class="card">
        <h3>search_prediction_markets <span class="price free">FREE</span></h3>
        <p class="muted"><code>GET /api/v1/search?query=Fed</code><br/>Keyword search across Polymarket & Kalshi with live probabilities and liquidity.</p>
      </div>
      <div class="card">
        <h3>analyze_market <span class="price">$0.005 USDC</span></h3>
        <p class="muted"><code>GET /api/v1/analyze?query=Bitcoin</code><br/>Deep market snapshot: CLOB best bid/ask depth, recent whale flow & Kalshi match.</p>
      </div>
      <div class="card">
        <h3>get_polymarket_smart_money <span class="price">$0.005 USDC</span></h3>
        <p class="muted"><code>GET /api/v1/smart-money?query=&min_usd=3000</code><br/>Profitable leaderboard wallets & whale trades with implied odds and weekly ROI.</p>
      </div>
      <div class="card">
        <h3>inspect_trader <span class="price">$0.005 USDC</span></h3>
        <p class="muted"><code>GET /api/v1/trader?wallet=0x...</code><br/>Inspect any Polymarket trader's weekly PNL rank, open positions & recent trades.</p>
      </div>
      <div class="card">
        <h3>scan_prediction_arbitrage <span class="price">$0.01 USDC</span></h3>
        <p class="muted"><code>GET /api/v1/arbitrage</code><br/>CLOB binary arbitrage + Polymarket × Kalshi cross-platform spread watchlist.</p>
      </div>
      <div class="card">
        <h3>scan_funding_arbitrage <span class="price">$0.005 USDC</span></h3>
        <p class="muted"><code>GET /api/v1/funding-arb?min_apr=15</code><br/>24/7 Hyperliquid & OKX perpetual funding-rate APR arbitrage opportunities.</p>
      </div>
    </div>

    <div class="card">
      <h3>Connect to Claude / Cursor / AI Agents (Streamable HTTP MCP)</h3>
      <pre>{
  "mcpServers": {
    "prediction-alpha-x402": {
      "url": "${baseUrl}/mcp"
    }
  }
}</pre>
      <div class="links">
        <a href="/links">Links &amp; Pricing (/links)</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="/.well-known/x402.json">x402.json Manifest</a>
        <a href="/.well-known/glama.json">Glama Claim</a>
        <a href="/openapi.json">OpenAPI 3.0 Spec</a>
        <a href="/health">Health Check</a>
        <a href="https://github.com/zwf5458/prediction-alpha-x402-mcp" target="_blank">GitHub Docs</a>
        <span class="muted">PayTo (Base): <code>${payTo}</code></span>
      </div>
      <div class="links" style="margin-top:8px;">
        <span class="muted">Directory Listings:</span>
        <a href="https://glama.ai" target="_blank">Glama (pending)</a>
        <a href="https://smithery.ai" target="_blank">Smithery (pending)</a>
        <a href="https://registry.modelcontextprotocol.io" target="_blank">Official MCP Registry (pending)</a>
        <a href="https://github.com/punkpeye/awesome-mcp-servers/pull/21879" target="_blank">awesome-mcp-servers PR</a>
        <a href="https://github.com/xpaysh/awesome-x402/pull/2510" target="_blank">awesome-x402 PR</a>
      </div>
    </div>
  </div>
  <script>
    async function runSearch() {
      const q = document.getElementById('q').value.trim();
      const out = document.getElementById('out');
      out.textContent = 'Querying live Polymarket & Kalshi...';
      try {
        const r = await fetch('/api/v1/search?limit=4&query=' + encodeURIComponent(q));
        const d = await r.json();
        out.textContent = JSON.stringify(d, null, 2);
      } catch (e) {
        out.textContent = 'Error: ' + e.message;
      }
    }

    async function runPaidCall() {
      const ep = document.getElementById('paidEp').value;
      const out = document.getElementById('paidOut');
      if (!window.ethereum) {
        out.textContent = 'MetaMask not detected. Please open in a browser with MetaMask installed.';
        return;
      }
      try {
        out.textContent = '1/4 Connecting MetaMask...';
        const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
        const from = accounts[0];
        try {
          await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] });
        } catch (swErr) {
          out.textContent = 'Please switch MetaMask network to Base Mainnet (Chain ID 8453) and retry.';
          return;
        }

        out.textContent = '2/4 Fetching HTTP 402 invoice from ' + ep + '...';
        const r1 = await fetch(ep);
        if (r1.status !== 402) {
          out.textContent = 'Unexpected status: HTTP ' + r1.status;
          return;
        }
        const reqHdr = r1.headers.get('payment-required');
        const payReq = reqHdr ? JSON.parse(atob(reqHdr)) : await r1.json();
        const accepted = (payReq.accepts || []).find((a) => a.network === 'eip155:8453') || payReq.accepts[0];
        const valueStr = String(accepted.amount || accepted.maxAmountRequired);
        const nowSec = Math.floor(Date.now() / 1000);
        const rand = new Uint8Array(32);
        crypto.getRandomValues(rand);
        const nonce = '0x' + Array.from(rand).map((b) => b.toString(16).padStart(2, '0')).join('');

        const authorization = {
          from,
          to: accepted.payTo,
          value: valueStr,
          validAfter: '0',
          validBefore: String(nowSec + 300),
          nonce,
        };
        const typedData = {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
              { name: 'verifyingContract', type: 'address' },
            ],
            TransferWithAuthorization: [
              { name: 'from', type: 'address' },
              { name: 'to', type: 'address' },
              { name: 'value', type: 'uint256' },
              { name: 'validAfter', type: 'uint256' },
              { name: 'validBefore', type: 'uint256' },
              { name: 'nonce', type: 'bytes32' },
            ],
          },
          primaryType: 'TransferWithAuthorization',
          domain: {
            name: (accepted.extra && accepted.extra.name) || 'USD Coin',
            version: (accepted.extra && accepted.extra.version) || '2',
            chainId: 8453,
            verifyingContract: accepted.asset,
          },
          message: authorization,
        };

        out.textContent = '3/4 Please sign EIP-3009 USDC authorization ($' + (Number(valueStr) / 1e6).toFixed(4) + ') in MetaMask...';
        const signature = await window.ethereum.request({
          method: 'eth_signTypedData_v4',
          params: [from, JSON.stringify(typedData)],
        });

        const payload = {
          x402Version: 2,
          scheme: 'exact',
          network: 'eip155:8453',
          accepted,
          payload: { signature, authorization },
        };
        const sigHeader = btoa(JSON.stringify(payload));

        out.textContent = '4/4 Settling USDC on Base via Facilitator & fetching live data...';
        const r2 = await fetch(ep, { headers: { 'PAYMENT-SIGNATURE': sigHeader } });
        const text = await r2.text();
        const respHdr = r2.headers.get('payment-response');
        const settlement = respHdr ? JSON.parse(atob(respHdr)) : null;
        if (!r2.ok) {
          out.textContent = 'Settlement failed (HTTP ' + r2.status + '):\n' + text;
          return;
        }
        out.textContent = JSON.stringify({ settlement, data: JSON.parse(text) }, null, 2);
      } catch (e) {
        out.textContent = 'Cancelled / Error: ' + (e.message || e);
      }
    }
  </script>
</body>
</html>`;
}
