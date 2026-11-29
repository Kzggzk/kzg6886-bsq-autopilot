#!/usr/bin/env node
/**
 * Single Heat-Adaptive 15-Minute Autopilot Publishing Cycle (v3.0 Pro-Trading Edition)
 * Order of execution:
 *   1. Kill-switch check (HALT file or env HALT_POSTING=true)
 *   2. Fetch live @KZG6886 posts -> self-learn voice/theme/detector multipliers (state/voice_memory.json)
 *   3. Fetch global situational awareness + market data -> compute Market Heat Index (0-100) + Snapshot Deltas
 *   4. Compute dynamic heat-adaptive pacing (60-90/day: hot=14m/90, normal=16m/78, quiet=20m/64, PENDING brake=24m)
 *   5. Priority bespoke queue/*.json -> otherwise 21-detector pro-trading Delta Thinking engine
 *      -> dynamic dark chart (~1-in-5) -> RSI v5.1 Gatekeeper -> Binance Square OpenAPI publish
 *   6. Save state/cooldowns.json, state/market_snapshot.json, sent/*.json, logs/ledger.jsonl,
 *      tmp/LATEST_PUBLISHED_COMMENT.md (Issue #2), and auto-run 6h report (Issue #1) whenever a 6h BJ window crosses!
 */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { CONFIG, fetchLiveProfilePosts, gateCheck } from "./gatekeeper.mjs";
import { fetchAllLiveData, saveSnapshot } from "./market_data.mjs";
import { generateCandidates } from "./alpha_engine.mjs";
import { learnFromLivePosts } from "./self_learner.mjs";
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

function currentBj6hSlot(ms = Date.now()) {
  const d = new Date(ms + 8 * 3600 * 1000);
  const dateStr = d.toISOString().slice(0, 10);
  const slot = Math.floor(d.getUTCHours() / 6) * 6; // 0, 6, 12, 18
  return `${dateStr}_H${String(slot).padStart(2, "0")}`;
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
    return { posts_since_last_chart: 0, detectors: {}, tickers: {}, variant_cursor: 0, last_6h_report_slot: null };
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

function maybeRun6hReport(state) {
  if (DRY_RUN) return;
  const slot = currentBj6hSlot();
  if (state.last_6h_report_slot === slot) return;
  try {
    execFileSync(process.execPath, [path.join(__dirname, "report_6h.mjs")], { stdio: "inherit" });
    state.last_6h_report_slot = slot;
    saveState(state);
    fs.writeFileSync(path.join(TMP_DIR, "REPORT_6H_DUE"), slot + "\n");
  } catch (err) {
    logEvent({ event: "auto_report_6h_error", error: err.message });
  }
}

function computeAdaptivePacing(heat, pending6h) {
  const hp = CONFIG.heat_pacing || {};
  let minGapMin = CONFIG.min_gap_min || 16;
  let maxPer24h = CONFIG.max_per_24h || 80;
  if (heat.regime === "hot") {
    minGapMin = hp.hot_gap_min ?? 14;
    maxPer24h = hp.hot_cap_24h ?? 90;
  } else if (heat.regime === "normal") {
    minGapMin = hp.normal_gap_min ?? 16;
    maxPer24h = hp.normal_cap_24h ?? 78;
  } else {
    minGapMin = hp.quiet_gap_min ?? 20;
    maxPer24h = hp.quiet_cap_24h ?? 64;
  }
  if (pending6h > 0) {
    minGapMin = Math.max(minGapMin, hp.pending_safety_gap_min ?? 24);
  }
  return { minGapMin, maxPer24h };
}

// 1. Kill switch check
if (process.env.HALT_POSTING === "true" || fs.existsSync(path.join(ROOT, "HALT"))) {
  logEvent({ event: "skipped_halt", reason: "HALT_POSTING=true or HALT file exists" });
  process.exit(0);
}

const state = loadState();
if (FORCE_CHART) state.posts_since_last_chart = 99;

// 2. Fetch live profile + global market data in parallel so we always learn, snapshot deltas, and measure heat
const [livePosts, liveData] = await Promise.all([
  fetchLiveProfilePosts(),
  fetchAllLiveData(),
]);

const voiceMemory = learnFromLivePosts(livePosts, { persist: !DRY_RUN });
if (!DRY_RUN) saveSnapshot(liveData);

const { minGapMin, maxPer24h } = computeAdaptivePacing(liveData.heat, voiceMemory.pending_6h);

const nonSticky = livePosts.filter((p) => !p.sticky);
const nowMs = Date.now();
const last24h = nonSticky.filter((p) => nowMs - p.tsMs <= 24 * 3600 * 1000);
const newest = nonSticky.length ? nonSticky.reduce((a, b) => (a.tsMs >= b.tsMs ? a : b)) : null;
const minsSinceLast = newest ? (nowMs - newest.tsMs) / 60000 : 9999;

// Even if spacing skips a post, check if the 6-hour report window crossed
maybeRun6hReport(state);

if (!DRY_RUN) {
  if (last24h.length >= maxPer24h) {
    logEvent({ event: "skipped_24h_cap", rolling24h: last24h.length, cap: maxPer24h, heat: liveData.heat });
    process.exit(0);
  }
  if (minsSinceLast < minGapMin) {
    logEvent({
      event: "skipped_spacing",
      minsSinceLast: Number(minsSinceLast.toFixed(1)),
      minGap: minGapMin,
      heat: liveData.heat,
    });
    process.exit(0);
  }
}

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
  if (item.chartSpec && (!Array.isArray(item.images) || item.images.length === 0)) {
    try {
      item.images = [renderDynamicChart(item.chartSpec)];
    } catch (err) {
      logEvent({ event: "queue_chart_fallback_text", file: f, error: err.message });
      item.images = [];
    }
  }
  const gate = await gateCheck(item, {
    livePosts,
    ignoreTiming: DRY_RUN,
    effectiveMax24h: maxPer24h,
    effectiveMinGapMin: minGapMin,
  });
  if (gate.ok) {
    chosen = { source: item.source || "antigravity_queue", file: f, item, gate, switchMeta: item.switchMeta || null };
    queueFileToRemove = full;
    break;
  } else {
    logEvent({ event: "queue_rejected", file: f, errors: gate.errors });
  }
}

// 4. Live autonomous 21-detector pro-trading & global situational awareness engine
if (!chosen) {
  const candidates = generateCandidates(liveData, state, voiceMemory);
  const attempts = [];

  for (const pass of ["strict_cooldown", "relaxed_ticker", "relaxed_all"]) {
    if (chosen) break;
    for (const c of candidates) {
      const detCd = CONFIG.detector_cooldown_min?.[c.detector] ?? 150;
      const detCool = isCoolingDown(state.detectors?.[c.detector], detCd);
      const tkrCool = isCoolingDown(state.tickers?.[c.primaryTicker], CONFIG.ticker_cooldown_min ?? 75);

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
      const gate = await gateCheck(item, {
        livePosts,
        ignoreTiming: DRY_RUN,
        effectiveMax24h: maxPer24h,
        effectiveMinGapMin: minGapMin,
      });
      attempts.push({ detector: c.detector, pass, ok: gate.ok, ev: gate.ev.score, learnedBoost: c.learnedBoost || 0, errors: gate.errors });
      if (gate.ok) {
        chosen = {
          source: `auto_${c.detector}`,
          file: `${bjTime().slice(0, 16).replace(/[- :]/g, "")}_${c.detector}.json`,
          item,
          gate,
          learnedBoost: c.learnedBoost || 0,
          switchMeta: c.switchMeta || null,
        };
        break;
      }
    }
  }

  if (!chosen) {
    logEvent({ event: "no_candidate_passed", heat: liveData.heat, attempts: attempts.slice(0, 12) });
    process.exit(0);
  }
}

// 5. Dry-run preview OR live publish
if (DRY_RUN) {
  console.log("\n=== DRY RUN SELECTED CANDIDATE (v3.0) ===");
  console.log("Heat:", JSON.stringify(liveData.heat), "| Adaptive Pacing:", { minGapMin, maxPer24h });
  console.log("Voice Memory Top Themes:", voiceMemory.top_human_themes, "| Baseline Med Views:", voiceMemory.baseline_median_views);
  console.log("Source:", chosen.source, "| Category:", chosen.item.category, "| EV:", chosen.gate.ev.score, "| LearnedBoost:", chosen.learnedBoost || 0, "| Len:", chosen.gate.cleanLen);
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
  learned_boost: chosen.learnedBoost || 0,
  market_heat: liveData.heat,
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

// Write markdown snippet for GitHub Issue #2 live post feed
const webLink = result?.id ? `https://www.binance.com/zh-CN/square/post/${result.id}` : (result?.shareLink || "N/A");
const cleanText = chosen.gate.text.replace(/\u200b/g, "");
const quoteBody = cleanText.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
const imgSection = (body.imageList || []).length
  ? `\n\n${body.imageList.map((u, idx) => `![chart-${idx + 1}](${u})`).join("\n")}`
  : "";
const issueComment = [
  `### 📮 @KZG6886 实发新帖（${sentRecord.published_bj}）`,
  `- **分类 / 检测器**：${sentRecord.category}（\`${sentRecord.detector}\`）｜EV \`${chosen.gate.ev.score}\`｜热度 \`${liveData.heat.score}/100 (${liveData.heat.regime})\`｜标的：${chosen.gate.tickers.join(" ") || "无"}`,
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
if (chosen.switchMeta) {
  state.last_switch = { ...chosen.switchMeta, ts: nowIso(), postId: result?.id ?? null };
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
  heat: liveData.heat,
  pacing: { minGapMin, maxPer24h },
  tickers: chosen.gate.tickers,
  has_image: sentRecord.has_image,
  rolling24h_before: last24h.length,
});
