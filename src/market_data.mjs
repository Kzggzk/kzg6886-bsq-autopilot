#!/usr/bin/env node
/**
 * Multi-Source Global Situational Awareness & Market Data Fetcher for @KZG6886 (v3.0)
 * Fetches live Binance Spot/Perps/OI/L-S/Taker + DefiLlama + Global Macro (Yahoo Finance)
 * + Deribit Options OI & Put/Call + Fear & Greed (7d delta) + CoinGecko Global
 * + Official Binance Announcements + CoinDesk/CNBC Breaking Headlines
 * + Computes Real Snapshot-to-Snapshot Deltas and Live Market Heat Index (0-100).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SNAPSHOT_FILE = path.join(ROOT, "state", "market_snapshot.json");
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

async function safeJson(url, timeoutMs = 10000, ua = UA) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": ua },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchYahooSequential(symbols) {
  const out = {};
  for (let i = 0; i < symbols.length; i++) {
    const [key, sym, label] = symbols[i];
    const host = i % 2 === 0 ? "query1.finance.yahoo.com" : "query2.finance.yahoo.com";
    const raw = await safeJson(`https://${host}/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=5d`, 6000, "Mozilla/5.0");
    out[key] = parseYahooQuote(raw, key, label);
    if (i < symbols.length - 1) await new Promise((r) => setTimeout(r, 120));
  }
  return out;
}

async function safeText(url, timeoutMs = 10000) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function decodeHtml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function parseRss(xml, source, maxAgeHours = 20) {
  if (!xml) return [];
  const now = Date.now();
  const items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const b = m[1];
    const title = decodeHtml(b.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/)?.[1] || "");
    const pubStr = (b.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || "").trim();
    const ts = pubStr ? Date.parse(pubStr) : NaN;
    const ageH = Number.isFinite(ts) ? (now - ts) / 3600000 : 99;
    if (!title || ageH > maxAgeHours || ageH < -1) continue;
    items.push({ source, title, pubDate: pubStr, ageH: Number(ageH.toFixed(1)) });
    if (items.length >= 6) break;
  }
  return items;
}

function parseYahooQuote(raw, key, label) {
  const meta = raw?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice || 0);
  const prev = Number(meta?.previousClose || meta?.chartPreviousClose || 0);
  if (!price || !prev) return null;
  const dayHigh = Number(meta?.regularMarketDayHigh || price);
  const dayLow = Number(meta?.regularMarketDayLow || price);
  const chgPct = ((price - prev) / prev) * 100;
  const offLowPct = dayLow > 0 ? ((price - dayLow) / dayLow) * 100 : 0;
  const offHighPct = dayHigh > 0 ? ((price - dayHigh) / dayHigh) * 100 : 0;
  return {
    key,
    label,
    price,
    prevClose: prev,
    dayHigh,
    dayLow,
    chgPct: Number(chgPct.toFixed(2)),
    offLowPct: Number(offLowPct.toFixed(2)),
    offHighPct: Number(offHighPct.toFixed(2)),
  };
}

function parseDeribitOptions(raw, currency) {
  const list = Array.isArray(raw?.result) ? raw.result : [];
  if (!list.length) return null;
  let callOi = 0;
  let putOi = 0;
  let vol24h = 0;
  let underlying = 0;
  const byExpiry = new Map();
  for (const o of list) {
    const oi = Number(o.open_interest || 0);
    const name = String(o.instrument_name || "");
    if (name.endsWith("-C")) callOi += oi;
    else if (name.endsWith("-P")) putOi += oi;
    vol24h += Number(o.volume || 0);
    if (!underlying && o.underlying_price) underlying = Number(o.underlying_price);
    const parts = name.split("-");
    if (parts.length >= 2 && oi > 0) {
      const exp = parts[1];
      byExpiry.set(exp, (byExpiry.get(exp) || 0) + oi);
    }
  }
  const totalOi = callOi + putOi;
  const topExpiry = [...byExpiry.entries()].sort((a, b) => b[1] - a[1])[0] || null;
  return {
    currency,
    callOi: Math.round(callOi),
    putOi: Math.round(putOi),
    totalOi: Math.round(totalOi),
    pcRatio: Number((putOi / Math.max(callOi, 1)).toFixed(2)),
    totalOiUsdB: Number(((totalOi * underlying) / 1e9).toFixed(2)),
    vol24hCoins: Math.round(vol24h),
    underlying,
    topExpiry: topExpiry ? { code: topExpiry[0], oiUsdB: Number(((topExpiry[1] * underlying) / 1e9).toFixed(2)) } : null,
  };
}

export function loadPrevSnapshot() {
  try {
    return JSON.parse(fs.readFileSync(SNAPSHOT_FILE, "utf8"));
  } catch {
    return null;
  }
}

export function saveSnapshot(data) {
  const majors = {};
  for (const sym of ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "HYPEUSDT", "PAXGUSDT"]) {
    const e = data.enrichedMap.get(sym);
    if (!e) continue;
    majors[sym] = {
      mark: e.mark,
      oiUsdM: e.oiUsdM,
      fundPct: e.fundPct,
      longPct: e.longPct,
      takerRatio: e.takerRatio,
      volM: e.volM,
    };
  }
  const snap = {
    ts: data.fetchedAt,
    fng: data.fng?.today ?? null,
    deribitBtcPc: data.deribit?.btc?.pcRatio ?? null,
    majors,
  };
  fs.mkdirSync(path.dirname(SNAPSHOT_FILE), { recursive: true });
  fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(snap, null, 2) + "\n");
}

function computeDeltas(prev, enrichedMap) {
  if (!prev?.ts || !prev?.majors) return null;
  const elapsedMin = Math.round((Date.now() - Date.parse(prev.ts)) / 60000);
  if (elapsedMin < 8 || elapsedMin > 240) return null;
  const items = [];
  for (const [sym, old] of Object.entries(prev.majors)) {
    const cur = enrichedMap.get(sym);
    if (!cur || !old.mark || !cur.mark) continue;
    const dPricePct = ((cur.mark - old.mark) / old.mark) * 100;
    const dOiUsdM = cur.oiUsdM !== null && old.oiUsdM !== null ? cur.oiUsdM - old.oiUsdM : null;
    const dOiPct = cur.oiUsdM !== null && old.oiUsdM > 0 ? ((cur.oiUsdM - old.oiUsdM) / old.oiUsdM) * 100 : null;
    const dFundBps = (cur.fundPct - old.fundPct) * 100; // in basis points of funding rate
    const dLongPp = cur.longPct !== null && old.longPct !== null ? cur.longPct - old.longPct : null;
    items.push({
      symbol: sym,
      base: cur.base,
      ticker: cur.ticker,
      mark: cur.mark,
      oiUsdM: cur.oiUsdM,
      fundPct: cur.fundPct,
      longPct: cur.longPct,
      dPricePct: Number(dPricePct.toFixed(2)),
      dOiUsdM: dOiUsdM !== null ? Number(dOiUsdM.toFixed(1)) : null,
      dOiPct: dOiPct !== null ? Number(dOiPct.toFixed(2)) : null,
      dFundBps: Number(dFundBps.toFixed(2)),
      dLongPp: dLongPp !== null ? Number(dLongPp.toFixed(2)) : null,
    });
  }
  return { elapsedMin, items };
}

function computeMarketHeat({ perps, enrichedMap, macro, fng, headlines, announcements }) {
  let score = 20;
  const drivers = [];

  const btc = enrichedMap.get("BTCUSDT");
  const eth = enrichedMap.get("ETHUSDT");
  if (btc) {
    const btcAbs = Math.abs(btc.chgPct);
    const btcRange = btc.low > 0 ? ((btc.high - btc.low) / btc.low) * 100 : 0;
    const pts = Math.min(22, Math.round(btcAbs * 2.5 + btcRange * 1.8));
    score += pts;
    if (btcAbs >= 3 || btcRange >= 4.5) drivers.push(`BTC波动${btcRange.toFixed(1)}%`);
  }
  if (eth) {
    const ethAbs = Math.abs(eth.chgPct);
    score += Math.min(10, Math.round(ethAbs * 1.4));
  }

  const bigMovers = perps.filter((x) => x.volM >= 30 && Math.abs(x.chgPct) >= 10).length;
  score += Math.min(18, bigMovers * 2);
  if (bigMovers >= 5) drivers.push(`${bigMovers}个活跃币波动>=10%`);

  const extFund = perps.filter((x) => x.volM >= 20 && Math.abs(x.fundPct) >= 0.08).length;
  score += Math.min(12, extFund * 3);
  if (extFund >= 2) drivers.push(`${extFund}个极端费率`);

  const sp = macro.sp500;
  const vix = macro.vix;
  if (sp && Math.abs(sp.chgPct) >= 1.0) {
    score += 10;
    drivers.push(`标普${sp.chgPct >= 0 ? "+" : ""}${sp.chgPct}%`);
  }
  if (vix && vix.price >= 20) {
    score += 8;
    drivers.push(`VIX ${vix.price.toFixed(1)}`);
  }

  if (fng && (fng.today <= 20 || fng.today >= 75)) {
    score += 10;
    drivers.push(`恐贪${fng.today}`);
  }

  const freshNews = (headlines || []).filter((h) => h.ageH <= 4).length + (announcements || []).filter((a) => a.ageH <= 6).length;
  score += Math.min(10, freshNews * 3);
  if (freshNews >= 2) drivers.push(`突发消息${freshNews}条`);

  score = Math.min(100, Math.max(0, score));
  const regime = score >= 65 ? "hot" : score >= 36 ? "normal" : "quiet";
  return { score, regime, drivers };
}

export async function fetchAllLiveData() {
  const [
    spotRaw,
    fundRaw,
    futTickRaw,
    stablesRaw,
    revRaw,
    chainsRaw,
    fngRaw,
    cgRaw,
    derBtcRaw,
    derEthRaw,
    annRaw,
    macro,
    cdRss,
    cnbcRss,
  ] = await Promise.all([
    safeJson("https://www.binance.com/bapi/asset/v2/public/asset-service/product/get-products"),
    safeJson("https://www.binance.com/fapi/v1/premiumIndex"),
    safeJson("https://www.binance.com/fapi/v1/ticker/24hr"),
    safeJson("https://stablecoins.llama.fi/stablecoins?includePrices=true", 14000),
    safeJson("https://api.llama.fi/overview/fees?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyRevenue", 14000),
    safeJson("https://api.llama.fi/v2/chains", 14000),
    safeJson("https://api.alternative.me/fng/?limit=7", 8000, "Mozilla/5.0"),
    safeJson("https://api.coingecko.com/api/v3/global", 8000, "Mozilla/5.0"),
    safeJson("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option", 10000, "Mozilla/5.0"),
    safeJson("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=ETH&kind=option", 10000, "Mozilla/5.0"),
    safeJson("https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&pageNo=1&pageSize=10", 9000),
    fetchYahooSequential([
      ["sp500", "^GSPC", "标普500"],
      ["dow", "^DJI", "道指"],
      ["nasdaq", "^IXIC", "纳指"],
      ["vix", "^VIX", "VIX"],
      ["dxy", "DX-Y.NYB", "美元DXY"],
      ["us10y", "^TNX", "美债10Y"],
      ["gold", "GC=F", "黄金"],
      ["oil", "CL=F", "WTI原油"],
    ]),
    safeText("https://www.coindesk.com/arc/outboundfeeds/rss/", 8000),
    safeText("https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114", 8000),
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
    const offLowPct = t.low > 0 ? ((mark - t.low) / t.low) * 100 : 0;
    const offHighPct = t.high > 0 ? ((mark - t.high) / t.high) * 100 : 0;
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
      offLowPct: Number(offLowPct.toFixed(2)),
      offHighPct: Number(offHighPct.toFixed(2)),
    });
  }

  // Enrich top liquid majors + top anomalies with OI, L/S ratio, and Taker ratio
  const coreSyms = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "HYPEUSDT", "ZECUSDT", "PAXGUSDT", "ENAUSDT", "TRXUSDT", "NVDAUSDT"];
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

  // macro already populated by fetchYahooSequential

  // Parse Fear & Greed (7d delta)
  const fngArr = Array.isArray(fngRaw?.data) ? fngRaw.data : [];
  const fng = fngArr.length >= 2 ? {
    today: Number(fngArr[0].value),
    yesterday: Number(fngArr[1].value),
    weekAgo: Number(fngArr[fngArr.length - 1].value),
    delta1d: Number(fngArr[0].value) - Number(fngArr[1].value),
    delta7d: Number(fngArr[0].value) - Number(fngArr[fngArr.length - 1].value),
    label: fngArr[0].value_classification || "",
  } : null;

  // Parse CoinGecko Global
  const cgData = cgRaw?.data;
  const globalCrypto = cgData?.total_market_cap?.usd ? {
    mcapT: Number((cgData.total_market_cap.usd / 1e12).toFixed(2)),
    chg24h: Number((cgData.market_cap_change_percentage_24h_usd || 0).toFixed(2)),
    btcDom: Number((cgData.market_cap_percentage?.btc || 0).toFixed(1)),
    ethDom: Number((cgData.market_cap_percentage?.eth || 0).toFixed(1)),
    vol24hB: Number(((cgData.total_volume?.usd || 0) / 1e9).toFixed(1)),
  } : null;

  // Parse Deribit Options
  const deribit = {
    btc: parseDeribitOptions(derBtcRaw, "BTC"),
    eth: parseDeribitOptions(derEthRaw, "ETH"),
  };

  // Parse Binance Official Announcements (< 24h old)
  const nowMs = Date.now();
  const announcements = [];
  for (const cat of annRaw?.data?.catalogs || []) {
    if (!/New Cryptocurrency Listing|Latest Binance News|Delisting/i.test(cat.catalogName || "")) continue;
    for (const art of (cat.articles || []).slice(0, 3)) {
      const ts = Number(art.releaseDate || 0);
      const ageH = ts ? (nowMs - ts) / 3600000 : 999;
      if (ageH >= 0 && ageH <= 24) {
        announcements.push({
          catalog: cat.catalogName,
          title: art.title,
          ageH: Number(ageH.toFixed(1)),
        });
      }
    }
  }
  announcements.sort((a, b) => a.ageH - b.ageH);

  // Parse World & Crypto RSS headlines
  const headlines = [
    ...parseRss(cdRss, "CoinDesk", 20),
    ...parseRss(cnbcRss, "CNBC", 20),
  ].sort((a, b) => a.ageH - b.ageH);

  // Compute real deltas vs previous cycle snapshot
  const prevSnapshot = loadPrevSnapshot();
  const deltas = computeDeltas(prevSnapshot, enrichedMap);

  // Compute live Market Heat Index (0-100)
  const heat = computeMarketHeat({ perps, enrichedMap, macro, fng, headlines, announcements });

  return {
    fetchedAt: new Date().toISOString(),
    spotMap,
    perps,
    enrichedMap,
    stables,
    protocols,
    chains,
    macro,
    fng,
    globalCrypto,
    deribit,
    announcements,
    headlines,
    deltas,
    heat,
  };
}
