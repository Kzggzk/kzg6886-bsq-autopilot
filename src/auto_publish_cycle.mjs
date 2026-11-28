#!/usr/bin/env node
/**
 * Single 20-Minute Autopilot Publishing Cycle (GitHub Actions + Local CLI)
 * Order of execution:
 *   1. Kill-switch check (HALT file or env HALT_POSTING=true)
 *   2. Live @KZG6886 spacing (>=18m) & rolling 24h cap (<78/80) check BEFORE heavy work
 *   3. Priority bespoke queue/*.json (auto-skips expired items)
 *   4. Otherwise live multi-source fetch -> 12-detector alpha engine -> cooldown filter
 *      -> dynamic PNG chart generation (~15-18% cadence) -> RSI v5.0 Gatekeeper check
 *   5. Official square-post OpenAPI upload + publish -> persist sent/, state/cooldowns.json, logs/ledger.jsonl
 *
 * Flags:
 *   --dry-run   Generate, render chart if triggered, run full Gatekeeper, DO NOT publish.
 *   --force-chart  Force chart rendering on chart-eligible candidate (for testing).
 */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { CONFIG, fetchLiveProfilePosts, gateCheck } from "./gatekeeper.mjs";
import { fetchAllLiveData } from "./market_data.mjs";
import { generateCandidates } from "./alpha_engine.mjs";
import { publish, resolveApiKey, uploadImage } from "../square-post/scripts/lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const QUEUE_DIR = path.join(ROOT, "queue");
const SENT_DIR = path.join(ROOT, "sent");
const STATE_FILE = path.join(ROOT, "state", "cooldowns.json");
const LEDGER_FILE = path.join(ROOT, "logs", "ledger.jsonl");
const TMP_DIR = path.join(ROOT, "tmp");

for (const d of [QUEUE_DIR, SENT_DIR, path.dirname(STATE_FILE), path.dirname(LEDGER_FILE), TMP_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

const DRY_RUN = process.argv.includes("--dry-run");
const FORCE_CHART = process.argv.includes("--force-chart");

function nowIso() {
  return new Date().toISOString();
}

function bjTime(ms = Date.now()) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " BJ";
}

function logEvent(obj) {
  const line = JSON.stringify({ ts: nowIso(), bj: bjTime(), ...obj });
  if (!DRY_RUN) fs.appendFileSync(LEDGER_FILE, line + "\n");
  console.log(line);
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { posts_since_last_chart: 0, detectors: {}, tickers: {}, variant_cursor: 0 };
  }
}

function saveState(st) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(st, null, 2) + "\n");
}

function isCoolingDown(tsIso, cooldownMin) {
  if (!tsIso || !cooldownMin) return false;
  const elapsedMin = (Date.now() - Date.parse(tsIso)) / 60000;
  return elapsedMin < cooldownMin;
}

function renderDynamicChart(chartSpec) {
  const stamp = Date.now();
  const specPath = path.join(TMP_DIR, `chart_${stamp}.json`);
  const outPath = path.join(TMP_DIR, `chart_${stamp}.png`);
  fs.writeFileSync(specPath, JSON.stringify(chartSpec, null, 2));
  const pyBin = fs.existsSync("/usr/bin/python3") ? "/usr/bin/python3" : "python3";
  execFileSync(pyBin, [path.join(__dirname, "chart_dynamic.py"), specPath, outPath], { stdio: "inherit" });
  return outPath;
}

// 1. Kill switch check
if (process.env.HALT_POSTING === "true" || fs.existsSync(path.join(ROOT, "HALT"))) {
  logEvent({ event: "skipped_halt", reason: "HALT_POSTING=true or HALT file exists" });
  process.exit(0);
}

// 2. Live profile pacing check
const livePosts = await fetchLiveProfilePosts();
const nonSticky = livePosts.filter((p) => !p.sticky);
const nowMs = Date.now();
const last24h = nonSticky.filter((p) => nowMs - p.tsMs <= 24 * 3600 * 1000);
const newest = nonSticky.length ? nonSticky.reduce((a, b) => (a.tsMs >= b.tsMs ? a : b)) : null;
const minsSinceLast = newest ? (nowMs - newest.tsMs) / 60000 : 9999;

if (!DRY_RUN) {
  if (last24h.length >= CONFIG.max_per_24h) {
    logEvent({ event: "skipped_24h_cap", rolling24h: last24h.length, cap: CONFIG.max_per_24h });
    process.exit(0);
  }
  if (minsSinceLast < CONFIG.min_gap_min) {
    logEvent({ event: "skipped_spacing", minsSinceLast: Number(minsSinceLast.toFixed(1)), minGap: CONFIG.min_gap_min });
    process.exit(0);
  }
}

const state = loadState();
if (FORCE_CHART) state.posts_since_last_chart = 99;

let chosen = null;
let queueFileToRemove = null;

// 3. Priority bespoke manual queue (non-expired items)
const qFiles = fs.readdirSync(QUEUE_DIR).filter((f) => f.endsWith(".json")).sort();
for (const f of qFiles) {
  const full = path.join(QUEUE_DIR, f);
  const item = JSON.parse(fs.readFileSync(full, "utf8"));
  if (item.expires_at && Date.parse(item.expires_at) < nowMs) {
    logEvent({ event: "queue_expired_removed", file: f, expires_at: item.expires_at });
    if (!DRY_RUN) fs.unlinkSync(full);
    continue;
  }
  if (item.not_before && Date.parse(item.not_before) > nowMs) continue;
  const gate = await gateCheck(item, { livePosts, ignoreTiming: DRY_RUN });
  if (gate.ok) {
    chosen = { source: "manual_queue", file: f, item, gate };
    queueFileToRemove = full;
    break;
  } else {
    logEvent({ event: "queue_rejected", file: f, errors: gate.errors });
  }
}

// 4. Live autonomous 12-detector alpha engine
if (!chosen) {
  const liveData = await fetchAllLiveData();
  const candidates = generateCandidates(liveData, state);
  const attempts = [];

  for (const pass of ["strict_cooldown", "relaxed_ticker", "relaxed_all"]) {
    if (chosen) break;
    for (const c of candidates) {
      const detCd = CONFIG.detector_cooldown_min?.[c.detector] ?? 180;
      const detCool = isCoolingDown(state.detectors?.[c.detector], detCd);
      const tkrCool = isCoolingDown(state.tickers?.[c.primaryTicker], CONFIG.ticker_cooldown_min ?? 120);

      if (pass === "strict_cooldown" && (detCool || tkrCool)) continue;
      if (pass === "relaxed_ticker" && detCool) continue;

      let images = [];
      if (c.chartSpec) {
        try {
          images = [renderDynamicChart(c.chartSpec)];
        } catch (err) {
          logEvent({ event: "chart_render_fallback_text", detector: c.detector, error: err.message });
          images = [];
        }
      }

      const item = {
        detector: c.detector,
        archetype: c.archetype,
        category: c.category,
        primaryTicker: c.primaryTicker,
        images,
        text: c.text,
      };
      const gate = await gateCheck(item, { livePosts, ignoreTiming: DRY_RUN });
      attempts.push({ detector: c.detector, pass, ok: gate.ok, ev: gate.ev.score, errors: gate.errors });
      if (gate.ok) {
        chosen = { source: `auto_${c.detector}`, file: `${bjTime().slice(0, 16).replace(/[- :]/g, "")}_${c.detector}.json`, item, gate };
        break;
      }
    }
  }

  if (!chosen) {
    logEvent({ event: "no_candidate_passed", attempts: attempts.slice(0, 10) });
    process.exit(0);
  }
}

// 5. Dry-run preview OR live publish
if (DRY_RUN) {
  console.log("\n=== DRY RUN SELECTED CANDIDATE ===");
  console.log("Source:", chosen.source, "| Category:", chosen.item.category, "| EV:", chosen.gate.ev.score, "| Len:", chosen.gate.cleanLen);
  console.log("Tickers:", chosen.gate.tickers.join(", "), "| Images:", chosen.item.images);
  console.log("Live State:", JSON.stringify(chosen.gate.liveState));
  console.log("--- TEXT ---");
  console.log(chosen.gate.text.replace(/\u200b/g, ""));
  console.log("--- END ---");
  process.exit(0);
}

const apiKey = resolveApiKey([]);
const body = { contentType: 1, bodyTextOnly: chosen.gate.text };
if (Array.isArray(chosen.item.images) && chosen.item.images.length > 0) {
  const uploaded = [];
  for (const imgPath of chosen.item.images) {
    uploaded.push(await uploadImage(apiKey, imgPath));
  }
  body.imageList = uploaded;
}

const result = await publish(apiKey, body);
const sentRecord = {
  source: chosen.source,
  detector: chosen.item.detector || "manual",
  archetype: chosen.item.archetype || "general",
  category: chosen.item.category || "general",
  has_image: (chosen.item.images || []).length > 0,
  image_urls: body.imageList || [],
  published_text: chosen.gate.text,
  ev: chosen.gate.ev,
  tickers: chosen.gate.tickers,
  publish_result: result,
  published_at: nowIso(),
  published_bj: bjTime(),
};

const outName = chosen.file.endsWith(".json") ? chosen.file : `${chosen.file}.json`;
fs.writeFileSync(path.join(SENT_DIR, outName), JSON.stringify(sentRecord, null, 2) + "\n");
if (queueFileToRemove && fs.existsSync(queueFileToRemove)) {
  fs.unlinkSync(queueFileToRemove);
}

// Write markdown snippet for GitHub Issue live post feed
const webLink = result?.id ? `https://www.binance.com/zh-CN/square/post/${result.id}` : (result?.shareLink || "N/A");
const cleanText = chosen.gate.text.replace(/\u200b/g, "");
const quoteBody = cleanText.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
const imgSection = (body.imageList || []).length
  ? `\n\n${body.imageList.map((u, idx) => `![chart-${idx + 1}](${u})`).join("\n")}`
  : "";
const issueComment = [
  `### 📮 @KZG6886 实发新帖（${sentRecord.published_bj}）`,
  `- **分类 / 检测器**：${sentRecord.category}（\`${sentRecord.detector}\`）｜EV \`${chosen.gate.ev.score}\`｜标的：${chosen.gate.tickers.join(" ") || "无"}`,
  `- **币安广场链接**：${webLink}`,
  result?.shareLink ? `- **分享短链**：${result.shareLink}` : null,
  "",
  quoteBody + imgSection,
  "",
].filter((x) => x !== null).join("\n");
fs.writeFileSync(path.join(TMP_DIR, "LATEST_PUBLISHED_COMMENT.md"), issueComment);

// Update cooldowns state
state.variant_cursor = Number(state.variant_cursor || 0) + 1;
state.posts_since_last_chart = sentRecord.has_image ? 0 : Number(state.posts_since_last_chart || 0) + 1;
if (chosen.item.detector) {
  state.detectors = state.detectors || {};
  state.detectors[chosen.item.detector] = nowIso();
}
state.tickers = state.tickers || {};
for (const tk of chosen.gate.tickers) {
  state.tickers[tk] = nowIso();
}
saveState(state);

logEvent({
  event: "published_ok",
  source: chosen.source,
  file: outName,
  id: result?.id ?? null,
  shareLink: result?.shareLink ?? null,
  image_urls: body.imageList || [],
  ev: chosen.gate.ev.score,
  tickers: chosen.gate.tickers,
  has_image: sentRecord.has_image,
  rolling24h_before: last24h.length,
});
