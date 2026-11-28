#!/usr/bin/env node
/**
 * Multi-Source Live Market & On-Chain Data Fetcher for @KZG6886 Autopilot
 * Works cleanly from cloud / GitHub Actions runners using www.binance.com + DefiLlama.
 */

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

async function safeJson(url, timeoutMs = 12000) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchAllLiveData() {
  const [spotRaw, fundRaw, futTickRaw, stablesRaw, revRaw, chainsRaw] = await Promise.all([
    safeJson("https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products"),
    safeJson("https://www.binance.com/fapi/v1/premiumIndex"),
    safeJson("https://www.binance.com/fapi/v1/ticker/24hr"),
    safeJson("https://stablecoins.llama.fi/stablecoins?includePrices=true", 15000),
    safeJson("https://api.llama.fi/overview/fees?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyRevenue", 15000),
    safeJson("https://api.llama.fi/v2/chains", 15000),
  ]);

  // Build Spot map
  const spotMap = new Map();
  for (const x of spotRaw?.data || []) {
    if (x.q !== "USDT") continue;
    const o = Number(x.o || 0);
    const c = Number(x.c || 0);
    spotMap.set(x.s, {
      symbol: x.s,
      base: x.b,
      close: c,
      open: o,
      high: Number(x.h || 0),
      low: Number(x.l || 0),
      chgPct: o ? ((c - o) / o) * 100 : 0,
      volM: Number(x.qv || 0) / 1e6,
    });
  }

  // Build Futures map
  const futTickMap = new Map();
  for (const x of Array.isArray(futTickRaw) ? futTickRaw : []) {
    futTickMap.set(x.symbol, {
      volM: Number(x.quoteVolume || 0) / 1e6,
      chgPct: Number(x.priceChangePercent || 0),
      high: Number(x.highPrice || 0),
      low: Number(x.lowPrice || 0),
      last: Number(x.lastPrice || 0),
    });
  }

  const perps = [];
  for (const x of Array.isArray(fundRaw) ? fundRaw : []) {
    if (!x.symbol?.endsWith("USDT")) continue;
    const t = futTickMap.get(x.symbol);
    if (!t || t.volM < 10) continue;
    const sp = spotMap.get(x.symbol);
    const mark = Number(x.markPrice || t.last || 0);
    const basisPct = sp && sp.close > 0 ? ((mark - sp.close) / sp.close) * 100 : null;
    const base = x.symbol.replace(/USDT$/, "");
    perps.push({
      symbol: x.symbol,
      base,
      ticker: `$${base.replace(/^1000/, "")}`,
      rawTicker: `$${base}`,
      mark,
      spot: sp?.close ?? null,
      spotVolM: sp?.volM ?? 0,
      basisPct,
      fundPct: Number(x.lastFundingRate || 0) * 100,
      volM: t.volM,
      chgPct: t.chgPct,
      high: t.high,
      low: t.low,
    });
  }

  // Pick top liquid majors + top anomalies to enrich with OI, L/S ratio, and Taker ratio
  const coreSyms = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "HYPEUSDT", "ZECUSDT", "PAXGUSDT", "ENAUSDT", "TRXUSDT"];
  const topNeg = [...perps].sort((a, b) => a.fundPct - b.fundPct).slice(0, 3).map((x) => x.symbol);
  const topVol = [...perps].filter((x) => !coreSyms.includes(x.symbol)).sort((a, b) => b.volM - a.volM).slice(0, 4).map((x) => x.symbol);
  const topGain = [...perps].filter((x) => x.volM >= 25).sort((a, b) => b.chgPct - a.chgPct).slice(0, 3).map((x) => x.symbol);
  const enrichSyms = [...new Set([...coreSyms, ...topNeg, ...topVol, ...topGain])].filter((s) => perps.some((p) => p.symbol === s));

  const enrichedMap = new Map();
  await Promise.all(
    enrichSyms.map(async (s) => {
      const p = perps.find((x) => x.symbol === s);
      const [oi, ls, taker] = await Promise.all([
        safeJson(`https://www.binance.com/fapi/v1/openInterest?symbol=${s}`, 8000),
        safeJson(`https://www.binance.com/futures/data/globalLongShortAccountRatio?symbol=${s}&period=1h&limit=1`, 8000),
        safeJson(`https://www.binance.com/futures/data/takerlongshortRatio?symbol=${s}&period=1h&limit=1`, 8000),
      ]);
      const oiUsdM = oi?.openInterest ? (Number(oi.openInterest) * p.mark) / 1e6 : null;
      const longPct = ls?.[0]?.longAccount ? Number(ls[0].longAccount) * 100 : null;
      const lsRatio = ls?.[0]?.longShortRatio ? Number(ls[0].longShortRatio) : null;
      const takerRatio = taker?.[0]?.buySellRatio ? Number(taker[0].buySellRatio) : null;
      enrichedMap.set(s, { ...p, oiUsdM, longPct, lsRatio, takerRatio });
    })
  );

  // Parse DefiLlama Stablecoins (> $500M USD-pegged)
  const stables = [];
  for (const a of stablesRaw?.peggedAssets || []) {
    if (a.pegType !== "peggedUSD") continue;
    const cur = Number(a.circulating?.peggedUSD || 0);
    const prev7 = Number(a.circulatingPrevWeek?.peggedUSD || 0);
    const prev30 = Number(a.circulatingPrevMonth?.peggedUSD || 0);
    if (cur < 5e8 || prev30 <= 0) continue;
    stables.push({
      name: a.name,
      symbol: a.symbol,
      mcapB: cur / 1e9,
      chg7dB: prev7 ? (cur - prev7) / 1e9 : 0,
      chg30dB: (cur - prev30) / 1e9,
      chg30dPct: ((cur - prev30) / prev30) * 100,
    });
  }
  stables.sort((a, b) => b.mcapB - a.mcapB);

  // Parse DefiLlama 7d Protocol Revenue Top 12
  const protocols = (revRaw?.protocols || [])
    .filter((p) => Number(p.total7d || 0) > 1e6)
    .map((p) => ({
      name: p.displayName || p.name,
      rev7dM: Number(p.total7d || 0) / 1e6,
      rev24hM: Number(p.total24h || 0) / 1e6,
      chg7dPct: p.change_7dover7d !== null && p.change_7dover7d !== undefined ? Number(p.change_7dover7d) : null,
      category: p.category || "",
    }))
    .sort((a, b) => b.rev7dM - a.rev7dM)
    .slice(0, 12);

  // Parse DefiLlama Chain TVL (> $500M)
  const chains = (Array.isArray(chainsRaw) ? chainsRaw : [])
    .filter((c) => Number(c.tvl || 0) >= 5e8)
    .map((c) => ({
      name: c.name,
      symbol: c.tokenSymbol || "",
      tvlB: Number(c.tvl || 0) / 1e9,
    }))
    .sort((a, b) => b.tvlB - a.tvlB)
    .slice(0, 12);

  return {
    fetchedAt: new Date().toISOString(),
    spotMap,
    perps,
    enrichedMap,
    stables,
    protocols,
    chains,
  };
}
