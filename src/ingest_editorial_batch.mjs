#!/usr/bin/env node
/**
 * Antigravity Multi-Agent Frontier Editorial Batch Validator & Queue Ingestor
 * - Reads one or more Desk JSON files (arrays of editorial post objects)
 * - Smartly interleaves desks (Macro -> Capital Flows -> Derivatives/Alpha)
 *   and enforces chart spacing (~1 in 4-5 posts, never consecutive)
 * - Dry-hydrates live {{PRICE:SYM}} / {{CHG:SYM}} / {{OI:SYM}} / {{FUND:SYM}} / {{LS:SYM}} / {{FNG}}
 *   placeholders against live Binance/Alternative.me data to guarantee zero unresolved tokens
 * - Enforces RSI Gatekeeper lint, KZG voice rules, <=3 tickers, 48h live dedup, existing queue dedup,
 *   and intra-batch Jaccard dedup (< 0.26)
 * - Writes validated items to queue/ with clean monotonic prefixes and expires_at windows
 *
 * Usage:
 *   node src/ingest_editorial_batch.mjs [--append] [--hours 30] [--dry-run] desk1.json desk2.json desk3.json
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { fetchLiveProfilePosts, lintItem, trigramJaccard } from "./gatekeeper.mjs";
import { fetchAllLiveData } from "./market_data.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const QUEUE_DIR = path.join(ROOT, "queue");
fs.mkdirSync(QUEUE_DIR, { recursive: true });

const args = process.argv.slice(2);
const APPEND = args.includes("--append");
const DRY_RUN = args.includes("--dry-run");
let HOURS = 30;
const hIdx = args.indexOf("--hours");
if (hIdx >= 0 && args[hIdx + 1]) HOURS = Math.max(4, Number(args[hIdx + 1]) || 30);
const files = args.filter((a, i) => !a.startsWith("--") && (hIdx < 0 || i !== hIdx + 1));

if (!files.length) {
  console.error("Usage: node src/ingest_editorial_batch.mjs [--append] [--hours 30] [--dry-run] <desk1.json> [desk2.json ...]");
  process.exit(1);
}

function fmtPriceSmart(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  if (n >= 10) return n.toFixed(2);
  if (n >= 1) return n.toFixed(3);
  if (n >= 0.01) return n.toFixed(4);
  return n.toFixed(6);
}

function fmtUsdCn(usdM) {
  const n = Number(usdM);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 100) return `${(n / 100).toFixed(2)}亿美元`;
  return `${Math.round(n * 100).toLocaleString("en-US")}万美元`;
}

function findLiveAsset(symRaw, liveData) {
  const sym = String(symRaw || "").toUpperCase().replace(/^\$/, "");
  const pair = sym.endsWith("USDT") ? sym : `${sym}USDT`;
  const pair1000 = `1000${pair}`;
  const enriched = liveData.enrichedMap?.get(pair) || liveData.enrichedMap?.get(pair1000) || null;
  if (enriched) return enriched;
  const perp = (liveData.perps || []).find((p) => p.symbol === pair || p.symbol === pair1000 || p.base === sym);
  if (perp) return perp;
  const sp = liveData.spotMap?.get(pair) || liveData.spotMap?.get(pair1000);
  if (sp) return { symbol: sp.symbol, base: sp.base, mark: sp.close, chgPct: sp.chgPct, volM: sp.volM };
  return null;
}

async function fetchMissingMetric(symbol, kind, mark) {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    let url = "";
    if (kind === "OI") url = `https://www.binance.com/fapi/v1/openInterest?symbol=${symbol}`;
    else if (kind === "LS") url = `https://www.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol}&period=1h&limit=1`;
    else if (kind === "TAKER") url = `https://www.binance.com/futures/data/takerlongshortRatio?symbol=${symbol}&period=1h&limit=1`;
    else return null;
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "Mozilla/5.0" } });
    clearTimeout(t);
    if (!res.ok) return null;
    const d = await res.json();
    if (kind === "OI" && d?.openInterest && mark) return fmtUsdCn((Number(d.openInterest) * mark) / 1e6);
    if (kind === "LS" && d?.[0]?.longAccount) return `${(Number(d[0].longAccount) * 100).toFixed(1)}%`;
    if (kind === "TAKER" && d?.[0]?.buySellRatio) return Number(d[0].buySellRatio).toFixed(2);
  } catch {}
  return null;
}

async function dryHydrate(text, liveData) {
  if (!text || !text.includes("{{")) return { text, unresolved: [] };
  const matches = [...text.matchAll(/\{\{([A-Z]+)(?::([A-Z0-9]+))?\}\}/g)];
  let out = text;
  const unresolved = [];
  for (const m of matches) {
    const [token, kind, sym] = m;
    let val = null;
    if (kind === "FNG") {
      const fv = liveData.fng?.today ?? liveData.fng?.value;
      val = fv != null ? String(fv) : null;
    } else if (kind === "HEAT") val = liveData.heat?.score != null ? String(liveData.heat.score) : null;
    else if (sym) {
      const a = findLiveAsset(sym, liveData);
      if (a) {
        if (kind === "PRICE") val = fmtPriceSmart(a.mark);
        else if (kind === "CHG" && Number.isFinite(a.chgPct)) val = `${a.chgPct >= 0 ? "+" : ""}${a.chgPct.toFixed(1)}%`;
        else if (kind === "FUND" && Number.isFinite(a.fundPct)) val = `${a.fundPct >= 0 ? "+" : ""}${a.fundPct.toFixed(4)}%`;
        else if (kind === "VOL" && Number.isFinite(a.volM)) val = fmtUsdCn(a.volM);
        else if (kind === "OI") val = Number.isFinite(a.oiUsdM) ? fmtUsdCn(a.oiUsdM) : await fetchMissingMetric(a.symbol, "OI", a.mark);
        else if (kind === "LS") val = Number.isFinite(a.longPct) ? `${a.longPct.toFixed(1)}%` : await fetchMissingMetric(a.symbol, "LS", a.mark);
        else if (kind === "TAKER") val = Number.isFinite(a.takerRatio) ? a.takerRatio.toFixed(2) : await fetchMissingMetric(a.symbol, "TAKER", a.mark);
      }
    }
    if (val !== null) out = out.split(token).join(val);
    else unresolved.push(token);
  }
  return { text: out, unresolved: [...new Set(unresolved)] };
}

function validateChartSpec(cs) {
  if (!cs) return null;
  const validTypes = new Set(["macro_delta", "stablecoin_flow", "protocol_rev", "ls_radar"]);
  if (!validTypes.has(cs.type)) return `invalid chartSpec.type: ${cs.type}`;
  if (!cs.title || !cs.subtitle || !Array.isArray(cs.kpis) || cs.kpis.length < 1 || !Array.isArray(cs.rows) || cs.rows.length < 3 || !cs.footer) {
    return `chartSpec missing required fields (${cs.type})`;
  }
  for (const r of cs.rows) {
    if (cs.type === "macro_delta" && (r.label == null || r.pct == null || r.price == null || r.note == null)) return "macro_delta row missing keys";
    if (cs.type === "stablecoin_flow" && (r.symbol == null || r.label == null || r.pct == null || r.net30 == null || r.mcap == null || r.net7 == null)) return "stablecoin_flow row missing keys";
    if (cs.type === "protocol_rev" && (r.label == null || r.rev7dM == null || r.chgStr == null || r.note == null)) return "protocol_rev row missing keys";
    if (cs.type === "ls_radar" && (r.ticker == null || r.longPct == null || r.oi == null || r.fundPct == null || r.fundStr == null || r.note == null)) return "ls_radar row missing keys";
  }
  return null;
}

// Load desk batches & round-robin interleave
const deskArrays = files.map((fp) => {
  const arr = JSON.parse(fs.readFileSync(fp, "utf8"));
  if (!Array.isArray(arr)) throw new Error(`${fp} must contain a JSON array`);
  return arr;
});
const interleaved = [];
const maxLen = Math.max(...deskArrays.map((a) => a.length));
for (let i = 0; i < maxLen; i++) {
  for (const arr of deskArrays) {
    if (arr[i]) interleaved.push(arr[i]);
  }
}

// Space charts nicely so no two charts appear within 3 posts of each other
const chartItems = interleaved.filter((x) => x.chartSpec);
const textItems = interleaved.filter((x) => !x.chartSpec);
const ordered = [];
let ci = 0;
let ti = 0;
const stride = chartItems.length > 0 ? Math.max(4, Math.floor(interleaved.length / chartItems.length)) : 999;
let slot = 0;
while (ci < chartItems.length || ti < textItems.length) {
  if (ci < chartItems.length && (slot % stride === 2 || ti >= textItems.length)) {
    ordered.push(chartItems[ci++]);
  } else if (ti < textItems.length) {
    ordered.push(textItems[ti++]);
  }
  slot++;
}

const [livePosts, liveData] = await Promise.all([
  fetchLiveProfilePosts(),
  fetchAllLiveData(),
]);

const nowMs = Date.now();
const h48 = 48 * 3600 * 1000;
const recentLive = livePosts.filter((p) => !p.sticky && nowMs - p.tsMs <= h48);

// Existing queue items (when --append)
const existingQueueFiles = fs.readdirSync(QUEUE_DIR).filter((x) => x.endsWith(".json")).sort();
const existingTexts = [];
let startSeq = 1;
if (APPEND) {
  for (const f of existingQueueFiles) {
    try {
      const obj = JSON.parse(fs.readFileSync(path.join(QUEUE_DIR, f), "utf8"));
      if (obj.text) existingTexts.push(obj.text);
      const m = f.match(/^\d{8}_(\d{2,3})_/);
      if (m) startSeq = Math.max(startSeq, Number(m[1]) + 1);
    } catch {}
  }
} else if (!DRY_RUN) {
  for (const f of existingQueueFiles) fs.unlinkSync(path.join(QUEUE_DIR, f));
}

const bjDate = new Date(nowMs + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
const expiresIso = new Date(nowMs + HOURS * 3600 * 1000).toISOString();

let written = 0;
let rejected = 0;
const acceptedTexts = [...existingTexts];
let seq = startSeq;

for (const p of ordered) {
  const errs = [];
  if (!p.id || !p.text) {
    errs.push("missing id or text");
  }
  const normalizedText = String(p.text || "").trim().replace(/\n\n+/g, "\n\u200b\n");
  const { text: hydratedText, unresolved } = await dryHydrate(normalizedText, liveData);
  if (unresolved.length) errs.push(`unresolved placeholders: ${unresolved.join(",")}`);

  const chartErr = validateChartSpec(p.chartSpec);
  if (chartErr) errs.push(chartErr);

  const lint = lintItem({
    text: hydratedText,
    archetype: p.archetype || "macro",
    images: [],
  });
  if (!lint.ok) errs.push(...lint.errors);

  let maxLiveJac = 0;
  for (const lp of recentLive) {
    const j = trigramJaccard(hydratedText, lp.body);
    if (j > maxLiveJac) maxLiveJac = j;
  }
  if (maxLiveJac >= 0.30) errs.push(`live_dup(jac=${maxLiveJac.toFixed(3)})`);

  let maxSelfJac = 0;
  for (const at of acceptedTexts) {
    const j = trigramJaccard(hydratedText, at);
    if (j > maxSelfJac) maxSelfJac = j;
  }
  if (maxSelfJac >= 0.28) errs.push(`queue_dup(jac=${maxSelfJac.toFixed(3)})`);

  const ok = errs.length === 0;
  console.log(
    `#${String(seq).padStart(2, "0")} ${String(p.id).padEnd(36)} | ok=${String(ok).padEnd(5)} | xFid=${String(lint.ev.xFidelity ?? lint.ev.score).padStart(3)} | ai=${String(lint.ev.aiSmell ?? 0).padStart(2)} | len=${String(lint.cleanLen).padStart(3)} | tkr=${(lint.tickers.join(",") || "-").padEnd(10)} | liveJ=${maxLiveJac.toFixed(3)} | qJ=${maxSelfJac.toFixed(3)} | chart=${(p.chartSpec?.type || "-").padEnd(12)} | ${errs.join("; ")}`
  );

  if (!ok) {
    rejected++;
    continue;
  }

  acceptedTexts.push(hydratedText);
  const outObj = {
    source: `antigravity_newsroom_${p.id}`,
    detector: `ag_newsroom_${p.id}`,
    archetype: p.archetype || "hot_topic",
    category: p.category || "全球热点",
    primaryTicker: p.primaryTicker || lint.tickers[0] || "",
    expires_at: p.expires_at || expiresIso,
    text: normalizedText,
    ...(p.thesisGuard ? { thesisGuard: p.thesisGuard } : {}),
    ...(p.chartSpec ? { chartSpec: p.chartSpec } : {}),
    ...(p.sources ? { sources: p.sources } : {}),
  };

  const fname = `${bjDate}_${String(seq).padStart(2, "0")}_${p.id}.json`;
  if (!DRY_RUN) {
    fs.writeFileSync(path.join(QUEUE_DIR, fname), JSON.stringify(outObj, null, 2) + "\n");
  }
  seq++;
  written++;
}

console.log(`\nSUMMARY: INPUT=${ordered.length} WRITTEN=${written} REJECTED=${rejected} DRY_RUN=${DRY_RUN} APPEND=${APPEND}`);
if (rejected > 0) process.exitCode = 2;
