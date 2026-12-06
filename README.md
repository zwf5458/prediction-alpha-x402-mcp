# Prediction Alpha — x402 Paid API & MCP Server (Polymarket + Kalshi)

Real-time prediction market intelligence for autonomous AI agents, trading bots, and quant developers — powered by **HTTP 402 (x402 v2)** pay-per-call micropayments in **USDC on Base Mainnet** (`eip155:8453`) and **Streamable HTTP MCP**.

No API keys. No monthly subscriptions. Pay only per call via x402.

---

## Live Endpoints

| Service | Endpoint | Auth / Pricing |
| :--- | :--- | :--- |
| **Discovery Manifest** | `GET https://x40.620440.xyz/.well-known/x402.json` | Free |
| **OpenAPI 3.0 Spec** | `GET https://x40.620440.xyz/openapi.json` | Free |
| **Health Check** | `GET https://x40.620440.xyz/health` | Free |
| **MCP Server (Streamable HTTP)** | `POST https://x40.620440.xyz/mcp` | `initialize` & `tools/list` Free; `tools/call` x402 Paid |
| **Smart Money & Whale Feed** | `GET https://x40.620440.xyz/api/v1/smart-money` | **`$0.005 USDC`** (Base) |
| **CLOB Arbitrage Scanner** | `GET https://x40.620440.xyz/api/v1/arbitrage` | **`$0.01 USDC`** (Base) |
| **Polymarket + Kalshi Pulse** | `GET https://x40.620440.xyz/api/v1/market-pulse` | **`$0.005 USDC`** (Base) |

---

## Available MCP Tools

1. **`get_polymarket_smart_money`** (`$0.005 USDC`)
   - Tracks profitable weekly leaderboard wallets (`PNL >= $25k`) and large whale trades on Polymarket.
   - Automatically filters out sports/esports noise and extreme tail settlements (`< 0.05` / `> 0.95`).
   - Returns trade direction, notional USD, implied payout multiplier, and trader weekly PNL/ROI.
2. **`scan_prediction_arbitrage`** (`$0.01 USDC`)
   - Scans live Polymarket CLOB order books for binary `YES bestAsk + NO bestAsk < 1` pricing inefficiencies with verified order-book depth.
3. **`get_prediction_market_pulse`** (`$0.005 USDC`)
   - Returns a real-time snapshot of the top 20 non-sports, high-liquidity prediction markets across **Polymarket** and **Kalshi**.

---

## Quick Start (MCP Client Configuration)

Add the Streamable HTTP MCP server to Claude Desktop, Cursor, or any MCP-compatible agent:

```json
{
  "mcpServers": {
    "prediction-alpha-x402": {
      "url": "https://x40.620440.xyz/mcp"
    }
  }
}
```

### Inspect Available Tools (Free)

```bash
curl -sS -X POST https://x40.620440.xyz/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Check x402 Payment Requirements

```bash
curl -i https://x40.620440.xyz/api/v1/smart-money
```

Returns `HTTP/2 402 Payment Required` with standard Base64-encoded `PAYMENT-REQUIRED` header (supporting both x402 v2 `eip155:8453` and v1 `base`).

---

## Payment Settlement Details

- **Protocol**: x402 v2 / v1 (`PAYMENT-SIGNATURE` or `X-PAYMENT` header)
- **Network**: Base Mainnet (`eip155:8453`)
- **Asset**: USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`)
- **Facilitators**: PayAI (`https://facilitator.payai.network`) with automatic fallback to Primer (`https://x402.primer.systems`)

## License

MIT
