const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const CLOB_BASE = 'https://clob.polymarket.com';
const DATA_BASE = 'https://data-api.polymarket.com';
const KALSHI_BASE = 'https://api.elections.kalshi.com/trade-api/v2';

const CACHE_TTL_MS = 30_000;
const cache = new Map();

const SPORTS_RE = /\b(nba|nfl|nhl|mlb|ncaa|ufc|atp|wta|fifa|uefa|epl|laliga|serie a|bundesliga|counter-strike|cs2|dota|valorant|league of legends|map \d+ winner|vs\.|fc win|spread|over\/under|o\/u|moneyline)\b/i;

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { Accept: 'application/json', 'User-Agent': 'prediction-alpha-x402/1.0', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url.slice(0, 60)})`);
  return res.json();
}

async function cached(key, ttlMs, fn) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.ts < ttlMs) return hit.val;
  const val = await fn();
  cache.set(key, { ts: now, val });
  return val;
}

export async function getSmartMoneyFeed(limit = 20) {
  return cached(`smart_money_${limit}`, CACHE_TTL_MS, async () => {
    const [lb, trades] = await Promise.all([
      fetchJson(`${DATA_BASE}/v2/leaderboard?timePeriod=WEEK&orderBy=PNL&limit=50`),
      fetchJson(`${DATA_BASE}/v2/trades?filterType=CASH&filterAmount=3000&limit=100`),
    ]);
    const lbMap = new Map();
    for (const item of Array.isArray(lb) ? lb : []) {
      const pnl = Number(item.pnl) || 0;
      if (pnl < 25_000) continue;
      const addr = String(item.user_id || '').toLowerCase();
      if (!addr) continue;
      const vol = Number(item.volume) || 0;
      lbMap.set(addr, {
        rank: item.rank,
        userName: item.user_name || addr.slice(0, 10),
        weeklyPnlUsd: Number(pnl.toFixed(2)),
        weeklyVolumeUsd: Number(vol.toFixed(2)),
        weeklyRoiPct: vol > 0 ? Number(((pnl / vol) * 100).toFixed(2)) : null,
      });
    }

    const signals = [];
    for (const t of Array.isArray(trades) ? trades : []) {
      const title = String(t.title || '');
      if (SPORTS_RE.test(title)) continue;
      const price = Number(t.price) || 0;
      const size = Number(t.size) || 0;
      const notional = price * size;
      if (price < 0.05 || price > 0.95) continue;
      const wallet = String(t.proxyWallet || t.maker_address || '').toLowerCase();
      const sm = lbMap.get(wallet);
      if (!sm && notional < 15_000) continue;

      signals.push({
        type: sm ? 'SMART_MONEY' : 'WHALE_TRADE',
        title,
        outcome: t.outcome || 'Yes',
        side: t.side || 'BUY',
        price: Number(price.toFixed(4)),
        impliedPayoutMultiplier: Number((1 / price).toFixed(2)),
        notionalUsd: Number(notional.toFixed(2)),
        wallet,
        smartMoney: sm || null,
        eventSlug: t.eventSlug || null,
        url: t.eventSlug ? `https://polymarket.com/event/${t.eventSlug}` : 'https://polymarket.com',
        timestamp: t.timestamp ? new Date(Number(t.timestamp) * 1000).toISOString() : null,
      });
      if (signals.length >= limit) break;
    }

    return {
      generatedAt: new Date().toISOString(),
      trackedProfitableWallets: lbMap.size,
      count: signals.length,
      signals,
    };
  });
}

export async function getMarketPulse(limit = 20) {
  return cached(`pulse_${limit}`, CACHE_TTL_MS, async () => {
    const [pmEvents, kData] = await Promise.all([
      fetchJson(`${GAMMA_BASE}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=30`),
      fetchJson(`${KALSHI_BASE}/events?status=open&with_nested_markets=true&limit=50`).catch(() => ({ events: [] })),
    ]);

    const polymarket = [];
    for (const ev of Array.isArray(pmEvents) ? pmEvents : []) {
      if (SPORTS_RE.test(String(ev.title || ''))) continue;
      const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
      let prices = [];
      try {
        prices = typeof m0?.outcomePrices === 'string' ? JSON.parse(m0.outcomePrices) : (m0?.outcomePrices || []);
      } catch {}
      polymarket.push({
        title: ev.title,
        slug: ev.slug,
        volume24hUsd: Number((Number(ev.volume24hr) || 0).toFixed(2)),
        liquidityUsd: Number((Number(ev.liquidity) || 0).toFixed(2)),
        topMarketQuestion: m0?.question || ev.title,
        yesPrice: prices[0] !== undefined ? Number(Number(prices[0]).toFixed(4)) : null,
        url: `https://polymarket.com/event/${ev.slug}`,
      });
      if (polymarket.length >= limit) break;
    }

    const kalshi = [];
    for (const ev of Array.isArray(kData?.events) ? kData.events : []) {
      if (ev.category === 'Sports' || ev.category === 'Entertainment') continue;
      const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
      if (!m0) continue;
      const vol = Number(m0.volume_fp ?? m0.volume) || 0;
      if (vol < 5000) continue;
      kalshi.push({
        category: ev.category,
        ticker: m0.ticker,
        title: ev.title,
        yesAsk: Number(m0.yes_ask_dollars) || null,
        noAsk: Number(m0.no_ask_dollars) || null,
        volume: Number(vol.toFixed(2)),
      });
      if (kalshi.length >= limit) break;
    }

    return {
      generatedAt: new Date().toISOString(),
      polymarketCount: polymarket.length,
      kalshiCount: kalshi.length,
      polymarket,
      kalshi,
    };
  });
}

export async function getArbitrageScan() {
  return cached('arb_scan', CACHE_TTL_MS, async () => {
    const events = await fetchJson(`${GAMMA_BASE}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=30`);
    const tokenIds = [];
    const candidates = [];

    for (const ev of Array.isArray(events) ? events : []) {
      for (const m of Array.isArray(ev.markets) ? ev.markets : []) {
        if (m.closed || !m.active) continue;
        let tids = [];
        try {
          tids = typeof m.clobTokenIds === 'string' ? JSON.parse(m.clobTokenIds) : (m.clobTokenIds || []);
        } catch {}
        if (tids.length !== 2) continue;
        tokenIds.push(tids[0], tids[1]);
        candidates.push({
          title: m.question || ev.title,
          slug: ev.slug,
          liquidityUsd: Number(m.liquidityNum || m.liquidity || 0),
          tokenIds: tids,
        });
      }
      if (candidates.length >= 40) break;
    }

    const books = tokenIds.length
      ? await fetchJson(`${CLOB_BASE}/books`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(tokenIds.slice(0, 80).map((id) => ({ token_id: id }))),
        }).catch(() => [])
      : [];

    const bookMap = new Map();
    for (const b of Array.isArray(books) ? books : []) {
      if (b?.asset_id) bookMap.set(String(b.asset_id), b);
    }

    const bestAsk = (b) => {
      if (!b?.asks?.length) return null;
      return b.asks.reduce((acc, x) => {
        const p = Number(x.price), s = Number(x.size);
        if (!p || !s) return acc;
        return !acc || p < acc.price ? { price: p, depthUsd: p * s } : acc;
      }, null);
    };

    const opportunities = [];
    for (const c of candidates) {
      const ya = bestAsk(bookMap.get(String(c.tokenIds[0])));
      const na = bestAsk(bookMap.get(String(c.tokenIds[1])));
      if (!ya || !na) continue;
      const sum = ya.price + na.price;
      const edgePct = (1 - sum) * 100;
      if (edgePct >= 1.0 && Math.min(ya.depthUsd, na.depthUsd) >= 100) {
        opportunities.push({
          type: 'POLYMARKET_BINARY_ASK_ARB',
          title: c.title,
          yesAsk: Number(ya.price.toFixed(4)),
          noAsk: Number(na.price.toFixed(4)),
          sumCost: Number(sum.toFixed(4)),
          grossEdgePct: Number(edgePct.toFixed(2)),
          minDepthUsd: Number(Math.min(ya.depthUsd, na.depthUsd).toFixed(2)),
          url: `https://polymarket.com/event/${c.slug}`,
        });
      }
    }

    opportunities.sort((a, b) => b.grossEdgePct - a.grossEdgePct);
    return {
      generatedAt: new Date().toISOString(),
      scannedBinaryMarkets: candidates.length,
      orderBooksLoaded: bookMap.size,
      opportunityCount: opportunities.length,
      opportunities,
    };
  });
}
