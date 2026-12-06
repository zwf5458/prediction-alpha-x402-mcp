const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const CLOB_BASE = 'https://clob.polymarket.com';
const DATA_BASE = 'https://data-api.polymarket.com';
const KALSHI_BASE = 'https://api.elections.kalshi.com/trade-api/v2';
const HYPERLIQUID_URL = 'https://api.hyperliquid.xyz/info';
const OKX_FUNDING_URL = 'https://www.okx.com/api/v5/public/funding-rate';

const CACHE_TTL_MS = 30_000;
const cache = new Map();

const SPORTS_RE = /\b(nba|nfl|nhl|mlb|ncaa|ufc|atp|wta|fifa|uefa|epl|laliga|serie a|bundesliga|counter-strike|cs2|dota|valorant|league of legends|map \d+ winner|vs\.|fc win|spread|over\/under|o\/u|moneyline)\b/i;
const STOP_WORDS = new Set(['will', 'the', 'be', 'in', 'of', 'to', 'a', 'an', 'on', 'for', 'by', 'at', 'is', 'are', 'or', 'and', 'before', 'after', 'who', 'what', 'when', 'yes', 'no']);

function extractRows(res) {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  return [];
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { Accept: 'application/json', 'User-Agent': 'prediction-alpha-x402/2.0', ...(opts.headers || {}) },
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

function parseJsonArr(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return []; }
  }
  return [];
}

function tokenize(text) {
  return new Set(
    String(text || '').toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9.%$]+/g, ' ')
      .trim().split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
  );
}

function jaccard(a, b) {
  if (a.size < 2 || b.size < 2) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function bestLevel(levels, isAsk) {
  if (!Array.isArray(levels) || !levels.length) return null;
  let best = null;
  for (const x of levels) {
    const p = Number(x.price), s = Number(x.size);
    if (!Number.isFinite(p) || !Number.isFinite(s) || p <= 0 || s <= 0) continue;
    if (!best || (isAsk ? p < best.price : p > best.price)) best = { price: p, depthUsd: p * s };
  }
  return best;
}

async function getActiveEventsPool() {
  return cached('pm_events_pool', 45_000, () =>
    fetchJson(`${GAMMA_BASE}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=60`)
  );
}

async function getKalshiEventsPool() {
  return cached('kalshi_events_pool', 120_000, () =>
    fetchJson(`${KALSHI_BASE}/events?status=open&with_nested_markets=true&limit=100`).catch(() => ({ events: [] }))
  );
}

export async function searchPredictionMarkets({ query = '', limit = 10 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const lim = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const [pmEvents, kData] = await Promise.all([getActiveEventsPool(), getKalshiEventsPool()]);

  const pmMatches = [];
  for (const ev of extractRows(pmEvents)) {
    const title = String(ev.title || '');
    const slug = String(ev.slug || '');
    if (q && !title.toLowerCase().includes(q) && !slug.toLowerCase().includes(q)) continue;
    if (!q && SPORTS_RE.test(title)) continue;
    const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
    const prices = parseJsonArr(m0?.outcomePrices);
    pmMatches.push({
      platform: 'polymarket',
      title,
      slug,
      yesPrice: prices[0] !== undefined ? Number(Number(prices[0]).toFixed(4)) : null,
      volume24hUsd: Number((Number(ev.volume24hr) || 0).toFixed(2)),
      liquidityUsd: Number((Number(ev.liquidity) || 0).toFixed(2)),
      url: `https://polymarket.com/event/${slug}`,
    });
    if (pmMatches.length >= lim) break;
  }

  const kalshiMatches = [];
  for (const ev of Array.isArray(kData?.events) ? kData.events : []) {
    const title = String(ev.title || '');
    if (q && !title.toLowerCase().includes(q) && !String(ev.category || '').toLowerCase().includes(q)) continue;
    if (!q && (ev.category === 'Sports' || ev.category === 'Entertainment')) continue;
    const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
    if (!m0) continue;
    kalshiMatches.push({
      platform: 'kalshi',
      category: ev.category,
      ticker: m0.ticker,
      title,
      yesAsk: Number(m0.yes_ask_dollars) || null,
      noAsk: Number(m0.no_ask_dollars) || null,
      volume: Number((Number(m0.volume_fp ?? m0.volume) || 0).toFixed(2)),
    });
    if (kalshiMatches.length >= lim) break;
  }

  return {
    generatedAt: new Date().toISOString(),
    query: query || null,
    polymarketCount: pmMatches.length,
    kalshiCount: kalshiMatches.length,
    polymarket: pmMatches,
    kalshi: kalshiMatches,
  };
}

export async function getSmartMoneyFeed({ query = '', min_usd = 3000, limit = 20 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const minUsd = Math.max(Number(min_usd) || 3000, 500);
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 40);

  return cached(`smart_money_${q}_${minUsd}_${lim}`, CACHE_TTL_MS, async () => {
    const [lbRes, tradesRes] = await Promise.all([
      fetchJson(`${DATA_BASE}/v2/leaderboard?timePeriod=WEEK&orderBy=PNL&limit=50`),
      fetchJson(`${DATA_BASE}/v2/trades?filterType=CASH&filterAmount=${Math.round(minUsd)}&limit=100`),
    ]);

    const lbMap = new Map();
    for (const item of extractRows(lbRes)) {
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
    for (const t of extractRows(tradesRes)) {
      const title = String(t.title || '');
      if (q) {
        if (!title.toLowerCase().includes(q) && !String(t.slug || '').toLowerCase().includes(q)) continue;
      } else if (SPORTS_RE.test(title)) {
        continue;
      }
      const price = Number(t.price) || 0;
      const size = Number(t.size) || 0;
      const notional = price * size;
      if (price < 0.05 || price > 0.95 || notional < minUsd) continue;
      const wallet = String(t.proxy_wallet || t.proxyWallet || t.maker_address || '').toLowerCase();
      const sm = lbMap.get(wallet);
      if (!q && !sm && notional < 15_000) continue;

      const slug = t.event_slug || t.eventSlug || t.slug || null;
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
        url: slug ? `https://polymarket.com/event/${slug}` : 'https://polymarket.com',
        timestamp: t.timestamp ? new Date(Number(t.timestamp) * 1000).toISOString() : null,
      });
      if (signals.length >= lim) break;
    }

    return {
      generatedAt: new Date().toISOString(),
      filter: { query: query || null, minUsd },
      trackedProfitableWallets: lbMap.size,
      count: signals.length,
      signals,
    };
  });
}

export async function analyzeMarket({ query = '' } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Parameter "query" is required (e.g. "Fed", "Bitcoin", or event slug)');

  const qLower = q.toLowerCase();
  const [pmEvents, kData, tradesRes] = await Promise.all([
    getActiveEventsPool(),
    getKalshiEventsPool(),
    cached('recent_cash_trades', CACHE_TTL_MS, () =>
      fetchJson(`${DATA_BASE}/v2/trades?filterType=CASH&filterAmount=1000&limit=100`)
    ),
  ]);

  let matchedEv = extractRows(pmEvents).find((ev) =>
    String(ev.slug || '').toLowerCase() === qLower || String(ev.title || '').toLowerCase().includes(qLower)
  );
  if (!matchedEv) {
    matchedEv = extractRows(pmEvents)[0];
  }

  const markets = [];
  const tokenIds = [];
  for (const m of Array.isArray(matchedEv?.markets) ? matchedEv.markets.slice(0, 6) : []) {
    if (m.closed) continue;
    const tids = parseJsonArr(m.clobTokenIds);
    if (tids.length >= 2) tokenIds.push(tids[0], tids[1]);
    markets.push({
      question: m.question || matchedEv.title,
      outcomes: parseJsonArr(m.outcomes),
      outcomePrices: parseJsonArr(m.outcomePrices).map((x) => Number(Number(x).toFixed(4))),
      liquidityUsd: Number((Number(m.liquidityNum || m.liquidity || 0)).toFixed(2)),
      tokenIds: tids,
    });
  }

  const books = tokenIds.length
    ? await fetchJson(`${CLOB_BASE}/books`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tokenIds.map((id) => ({ token_id: id }))),
      }).catch(() => [])
    : [];
  const bookMap = new Map();
  for (const b of Array.isArray(books) ? books : []) if (b?.asset_id) bookMap.set(String(b.asset_id), b);

  for (const m of markets) {
    if (m.tokenIds.length >= 2) {
      const yb = bookMap.get(String(m.tokenIds[0]));
      const nb = bookMap.get(String(m.tokenIds[1]));
      m.orderBook = {
        yesBestAsk: bestLevel(yb?.asks, true),
        yesBestBid: bestLevel(yb?.bids, false),
        noBestAsk: bestLevel(nb?.asks, true),
        noBestBid: bestLevel(nb?.bids, false),
      };
    }
    delete m.tokenIds;
  }

  const evTitleTokens = tokenize(matchedEv?.title || q);
  const kalshiComparable = [];
  for (const ev of Array.isArray(kData?.events) ? kData.events : []) {
    const title = String(ev.title || '');
    if (!title.toLowerCase().includes(qLower) && jaccard(evTitleTokens, tokenize(title)) < 0.35) continue;
    const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
    if (!m0) continue;
    kalshiComparable.push({
      ticker: m0.ticker,
      title,
      yesAsk: Number(m0.yes_ask_dollars) || null,
      noAsk: Number(m0.no_ask_dollars) || null,
      volume: Number((Number(m0.volume_fp ?? m0.volume) || 0).toFixed(2)),
    });
    if (kalshiComparable.length >= 3) break;
  }

  const relatedTrades = extractRows(tradesRes)
    .filter((t) => String(t.title || '').toLowerCase().includes(qLower) || (matchedEv?.slug && String(t.event_slug || t.slug || '') === matchedEv.slug))
    .slice(0, 8)
    .map((t) => ({
      side: t.side,
      outcome: t.outcome,
      price: Number(Number(t.price || 0).toFixed(4)),
      notionalUsd: Number(((Number(t.price) || 0) * (Number(t.size) || 0)).toFixed(2)),
      wallet: String(t.proxy_wallet || t.proxyWallet || '').toLowerCase(),
    }));

  return {
    generatedAt: new Date().toISOString(),
    query: q,
    matchedEvent: matchedEv
      ? {
          title: matchedEv.title,
          slug: matchedEv.slug,
          volume24hUsd: Number((Number(matchedEv.volume24hr) || 0).toFixed(2)),
          liquidityUsd: Number((Number(matchedEv.liquidity) || 0).toFixed(2)),
          url: `https://polymarket.com/event/${matchedEv.slug}`,
          markets,
        }
      : null,
    kalshiComparable,
    recentLargeTrades: relatedTrades,
  };
}

export async function inspectTrader({ wallet = '', limit = 10 } = {}) {
  const addr = String(wallet || '').trim().toLowerCase();
  if (!/^0x[a-f0-9]{40}$/.test(addr)) {
    throw new Error('Valid 0x EVM wallet address is required (42 chars)');
  }
  const lim = Math.min(Math.max(Number(limit) || 10, 1), 25);

  const [posRes, trRes, lbRes] = await Promise.all([
    fetchJson(`${DATA_BASE}/v2/positions?user=${addr}&limit=${lim}`).catch(() => ({ data: [] })),
    fetchJson(`${DATA_BASE}/v2/trades?user=${addr}&limit=${lim}`).catch(() => ({ data: [] })),
    cached('lb_top50', 300_000, () => fetchJson(`${DATA_BASE}/v2/leaderboard?timePeriod=WEEK&orderBy=PNL&limit=50`)).catch(() => ({ data: [] })),
  ]);

  const lbEntry = extractRows(lbRes).find((x) => String(x.user_id || '').toLowerCase() === addr);
  const positions = extractRows(posRes).map((p) => ({
    title: p.title || p.market_slug || p.condition_id,
    outcome: p.outcome || null,
    size: Number((Number(p.current_size) || 0).toFixed(2)),
    avgPrice: Number((Number(p.avg_price) || 0).toFixed(4)),
    currentPrice: Number((Number(p.current_price) || 0).toFixed(4)),
    costUsd: Number((Number(p.total_cost_usdc) || 0).toFixed(2)),
    cashPnlUsd: p.cash_pnl_usdc !== undefined ? Number(Number(p.cash_pnl_usdc).toFixed(2)) : null,
  }));
  const recentTrades = extractRows(trRes).map((t) => ({
    title: t.title,
    side: t.side,
    outcome: t.outcome,
    price: Number((Number(t.price) || 0).toFixed(4)),
    notionalUsd: Number(((Number(t.price) || 0) * (Number(t.size) || 0)).toFixed(2)),
    timestamp: t.timestamp ? new Date(Number(t.timestamp) * 1000).toISOString() : null,
  }));

  return {
    generatedAt: new Date().toISOString(),
    wallet: addr,
    weeklyLeaderboard: lbEntry
      ? {
          rank: lbEntry.rank,
          userName: lbEntry.user_name,
          weeklyPnlUsd: Number((Number(lbEntry.pnl) || 0).toFixed(2)),
          weeklyVolumeUsd: Number((Number(lbEntry.volume) || 0).toFixed(2)),
        }
      : null,
    positionsCount: positions.length,
    positions,
    recentTradesCount: recentTrades.length,
    recentTrades,
  };
}

export async function getArbitrageScan({ min_edge_pct = 1.0 } = {}) {
  const minEdge = Math.max(Number(min_edge_pct) || 1.0, 0.2);
  return cached(`arb_scan_${minEdge}`, CACHE_TTL_MS, async () => {
    const [events, kData] = await Promise.all([getActiveEventsPool(), getKalshiEventsPool()]);
    const tokenIds = [];
    const candidates = [];

    for (const ev of extractRows(events)) {
      for (const m of Array.isArray(ev.markets) ? ev.markets : []) {
        if (m.closed || !m.active) continue;
        const tids = parseJsonArr(m.clobTokenIds);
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
    for (const b of Array.isArray(books) ? books : []) if (b?.asset_id) bookMap.set(String(b.asset_id), b);

    const kalshiList = [];
    for (const ev of Array.isArray(kData?.events) ? kData.events : []) {
      if (ev.category === 'Sports' || ev.category === 'Entertainment') continue;
      const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
      if (!m0) continue;
      const ya = Number(m0.yes_ask_dollars) || 0;
      const na = Number(m0.no_ask_dollars) || 0;
      if (ya <= 0.02 || ya >= 0.98 || na <= 0.02 || na >= 0.98) continue;
      kalshiList.push({ ticker: m0.ticker, title: ev.title, yesAsk: ya, noAsk: na, tokens: tokenize(ev.title) });
    }

    const opportunities = [];
    const watchlist = [];

    for (const c of candidates) {
      const ya = bestLevel(bookMap.get(String(c.tokenIds[0]))?.asks, true);
      const na = bestLevel(bookMap.get(String(c.tokenIds[1]))?.asks, true);
      if (!ya || !na) continue;
      const sum = ya.price + na.price;
      const edgePct = (1 - sum) * 100;
      const minDepth = Math.min(ya.depthUsd, na.depthUsd);

      if (edgePct >= minEdge && minDepth >= 100) {
        opportunities.push({
          type: 'POLYMARKET_BINARY_ASK_ARB',
          title: c.title,
          yesAsk: Number(ya.price.toFixed(4)),
          noAsk: Number(na.price.toFixed(4)),
          sumCost: Number(sum.toFixed(4)),
          grossEdgePct: Number(edgePct.toFixed(2)),
          minDepthUsd: Number(minDepth.toFixed(2)),
          url: `https://polymarket.com/event/${c.slug}`,
        });
      }

      // 跨平台匹配与准套利监控列表
      const pmTokens = tokenize(c.title);
      let bestK = null;
      for (const km of kalshiList) {
        const sim = jaccard(pmTokens, km.tokens);
        if (sim >= 0.5 && (!bestK || sim > bestK.sim)) bestK = { km, sim };
      }
      if (bestK) {
        const costA = ya.price + bestK.km.noAsk;
        const costB = na.price + bestK.km.yesAsk;
        const bestCost = Math.min(costA, costB);
        const xEdge = (1 - bestCost) * 100;
        const rec = {
          type: 'CROSS_PLATFORM_POLY_KALSHI',
          pmTitle: c.title,
          kalshiTicker: bestK.km.ticker,
          kalshiTitle: bestK.km.title,
          matchScore: Number(bestK.sim.toFixed(2)),
          bestCombinedCost: Number(bestCost.toFixed(4)),
          grossEdgePct: Number(xEdge.toFixed(2)),
          url: `https://polymarket.com/event/${c.slug}`,
        };
        if (xEdge >= 2.0 && xEdge <= 35 && minDepth >= 100) opportunities.push(rec);
        else watchlist.push(rec);
      }
    }

    opportunities.sort((a, b) => b.grossEdgePct - a.grossEdgePct);
    watchlist.sort((a, b) => b.grossEdgePct - a.grossEdgePct);

    return {
      generatedAt: new Date().toISOString(),
      scannedBinaryMarkets: candidates.length,
      kalshiMarketsCompared: kalshiList.length,
      opportunityCount: opportunities.length,
      opportunities,
      topCrossPlatformWatchlist: watchlist.slice(0, 5),
    };
  });
}

export async function scanFundingArbitrage({ min_apr = 10, limit = 15 } = {}) {
  const minApr = Math.max(Number(min_apr) || 0, 0);
  const lim = Math.min(Math.max(Number(limit) || 15, 1), 30);

  return cached(`funding_arb_${minApr}_${lim}`, 60_000, async () => {
    const [hlData, okxBtc, okxEth, okxSol] = await Promise.all([
      fetchJson(HYPERLIQUID_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
      }),
      fetchJson(`${OKX_FUNDING_URL}?instId=BTC-USDT-SWAP`).catch(() => null),
      fetchJson(`${OKX_FUNDING_URL}?instId=ETH-USDT-SWAP`).catch(() => null),
      fetchJson(`${OKX_FUNDING_URL}?instId=SOL-USDT-SWAP`).catch(() => null),
    ]);

    const universe = hlData?.[0]?.universe || [];
    const ctxs = hlData?.[1] || [];
    const items = [];

    for (let i = 0; i < universe.length && i < ctxs.length; i++) {
      const sym = universe[i]?.name;
      const c = ctxs[i];
      if (!sym || !c) continue;
      const rate1h = Number(c.funding) || 0;
      const aprPct = rate1h * 24 * 365 * 100;
      const dayVol = Number(c.dayNtlVlm) || 0;
      if (dayVol < 250_000 || Math.abs(aprPct) < minApr) continue;

      items.push({
        exchange: 'Hyperliquid',
        symbol: sym,
        markPrice: Number(c.markPx) || 0,
        funding1hPct: Number((rate1h * 100).toFixed(5)),
        annualizedAprPct: Number(aprPct.toFixed(2)),
        strategy: rate1h >= 0 ? 'Short Perp / Long Spot' : 'Long Perp / Short Spot',
        dayVolumeUsd: Number(dayVol.toFixed(0)),
      });
    }

    items.sort((a, b) => Math.abs(b.annualizedAprPct) - Math.abs(a.annualizedAprPct));

    const okxBenchmarks = [okxBtc, okxEth, okxSol]
      .map((r) => r?.data?.[0])
      .filter(Boolean)
      .map((d) => {
        const r8h = Number(d.fundingRate) || 0;
        return {
          instId: d.instId,
          funding8hPct: Number((r8h * 100).toFixed(5)),
          annualizedAprPct: Number((r8h * 3 * 365 * 100).toFixed(2)),
        };
      });

    return {
      generatedAt: new Date().toISOString(),
      minAprFilterPct: minApr,
      count: Math.min(items.length, lim),
      topOpportunities: items.slice(0, lim),
      okxMajorBenchmarks: okxBenchmarks,
    };
  });
}

export async function getMarketPulse({ limit = 20 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 30);
  return cached(`pulse_${lim}`, CACHE_TTL_MS, async () => {
    const [pmEvents, kData] = await Promise.all([getActiveEventsPool(), getKalshiEventsPool()]);

    const polymarket = [];
    for (const ev of extractRows(pmEvents)) {
      if (SPORTS_RE.test(String(ev.title || ''))) continue;
      const m0 = Array.isArray(ev.markets) ? ev.markets[0] : null;
      const prices = parseJsonArr(m0?.outcomePrices);
      polymarket.push({
        title: ev.title,
        slug: ev.slug,
        volume24hUsd: Number((Number(ev.volume24hr) || 0).toFixed(2)),
        liquidityUsd: Number((Number(ev.liquidity) || 0).toFixed(2)),
        topMarketQuestion: m0?.question || ev.title,
        yesPrice: prices[0] !== undefined ? Number(Number(prices[0]).toFixed(4)) : null,
        url: `https://polymarket.com/event/${ev.slug}`,
      });
      if (polymarket.length >= lim) break;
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
      if (kalshi.length >= lim) break;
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
