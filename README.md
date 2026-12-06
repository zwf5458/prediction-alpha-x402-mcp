# Prediction Alpha v2.0 — x402 Paid API & MCP Server

Real-time **Polymarket**, **Kalshi**, and **Perpetual Funding-Rate** intelligence for autonomous AI agents, trading bots, and quant researchers — powered by **HTTP 402 (x402 v2)** pay-per-call micropayments in **USDC on Base Mainnet** (`eip155:8453`) and **Streamable HTTP MCP**.

No API keys. No monthly subscriptions. Pay-after-verify safety (settlement runs only after valid upstream data is retrieved).

---

## Live Endpoints & Tools (7 Tools: 1 Free + 6 Paid)

| Tool / REST Endpoint | Auth / Price (Base USDC) | Description |
| :--- | :---: | :--- |
| **`search_prediction_markets`**<br>`GET /api/v1/search?query=Fed&limit=10` | **FREE** | Keyword search across live Polymarket & Kalshi markets (probabilities, 24h volume, liquidity, slugs). |
| **`analyze_market`**<br>`GET /api/v1/analyze?query=Fed` | **`$0.005`** | Deep market analysis: CLOB best bid/ask depth, recent whale flow, and comparable Kalshi odds. |
| **`get_polymarket_smart_money`**<br>`GET /api/v1/smart-money?query=&min_usd=3000` | **`$0.005`** | Profitable leaderboard wallets (`PNL >= $25k`) & whale trades with implied odds and weekly ROI. |
| **`inspect_trader`**<br>`GET /api/v1/trader?wallet=0x...` | **`$0.005`** | Inspect any 0x Polymarket trader's weekly PNL rank, open positions, and recent trades. |
| **`scan_prediction_arbitrage`**<br>`GET /api/v1/arbitrage` | **`$0.01`** | Live Polymarket CLOB binary arbitrage + Polymarket × Kalshi cross-platform spread watchlist. |
| **`scan_funding_arbitrage`**<br>`GET /api/v1/funding-arb?min_apr=10` | **`$0.005`** | 24/7 Hyperliquid & OKX perpetual funding-rate APR arbitrage ranked by annualized yield. |
| **`get_prediction_market_pulse`**<br>`GET /api/v1/market-pulse?limit=20` | **`$0.005`** | Top non-sports high-liquidity prediction markets snapshot across Polymarket & Kalshi. |

- **Interactive Web Console & Live Free Demo**: `https://x40.620440.xyz/`
- **x402 Discovery Manifest**: `https://x40.620440.xyz/.well-known/x402.json`
- **OpenAPI 3.0 Spec**: `https://x40.620440.xyz/openapi.json`
- **Streamable HTTP MCP**: `https://x40.620440.xyz/mcp`

---

## Quick Start (Claude Desktop / Cursor / AI Agents)

```json
{
  "mcpServers": {
    "prediction-alpha-x402": {
      "url": "https://x40.620440.xyz/mcp"
    }
  }
}
```

### Try the Free Endpoint Immediately

```bash
curl -sS "https://x40.620440.xyz/api/v1/search?query=Bitcoin&limit=3"
```

---

## Settlement Details

- **Protocol**: x402 v2 / v1 (`PAYMENT-SIGNATURE` or `X-PAYMENT`)
- **Network**: Base Mainnet (`eip155:8453`)
- **Asset**: USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
- **Facilitators**: PayAI (`https://facilitator.payai.network`) with automatic fallback to Primer (`https://x402.primer.systems`)

## License

MIT
