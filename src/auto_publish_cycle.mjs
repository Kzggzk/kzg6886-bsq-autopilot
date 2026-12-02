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
import { detectLlmProvider, generateCloudLlmCandidate } from "./llm_newsroom.mjs";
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

async function hydrateLivePlaceholders(text, liveData) {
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
    } else if (kind === "HEAT") {
      val = liveData.heat?.score != null ? String(liveData.heat.score) : null;
    } else if (sym) {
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
    if (val !== null) {
      out = out.split(token).join(val);
    } else {
      unresolved.push(token);
    }
  }
  return { text: out, unresolved: [...new Set(unresolved)] };
}

function checkThesisGuard(item, liveData) {
  const g = item.thesisGuard;
  if (!g || !g.symbol) return { ok: true };
  const a = findLiveAsset(g.symbol, liveData);
  if (!a || !Number.isFinite(a.mark)) return { ok: true };
  if (Number.isFinite(g.minPrice) && a.mark < g.minPrice) {
    return { ok: false, reason: `${g.symbol} live ${a.mark} < minPrice ${g.minPrice}` };
  }
  if (Number.isFinite(g.maxPrice) && a.mark > g.maxPrice) {
    return { ok: false, reason: `${g.symbol} live ${a.mark} > maxPrice ${g.maxPrice}` };
  }
  return { ok: true };
}

// 3. Priority bespoke Antigravity / manual queue (non-expired, live-hydrated items)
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

  const guard = checkThesisGuard(item, liveData);
  if (!guard.ok) {
    logEvent({ event: "queue_thesis_invalidated", file: f, reason: guard.reason });
    if (!DRY_RUN) fs.unlinkSync(full);
    continue;
  }

  const hydrated = await hydrateLivePlaceholders(item.text, liveData);
  if (hydrated.unresolved.length > 0) {
    logEvent({ event: "queue_placeholder_unresolved", file: f, unresolved: hydrated.unresolved });
    continue;
  }
  item.text = hydrated.text;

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

// 4. Tier-2 Cloud Multi-Pass Frontier LLM Editorial Engine (runs automatically when queue/ empties & any LLM API key is configured)
const llmCfg = detectLlmProvider();
const STRICT_LLM_ONLY = process.env.STRICT_LLM_ONLY === "true";

if (!chosen && llmCfg) {
  try {
    chosen = await generateCloudLlmCandidate(liveData, livePosts, state, voiceMemory, {
      minGapMin,
      maxPer24h,
      ignoreTiming: DRY_RUN,
      renderDynamicChart,
    });
    if (!chosen) {
      logEvent({ event: "cloud_llm_no_valid_candidate", provider: llmCfg.provider, model: llmCfg.model });
    }
  } catch (err) {
    logEvent({ event: "cloud_llm_error", provider: llmCfg.provider, model: llmCfg.model, error: err.message });
  }
}

// 5. Tier-3 template fallback is PERMANENTLY KILLED when allow_template_fallback=false or STRICT_LLM_ONLY=true
if (!chosen && (STRICT_LLM_ONLY || CONFIG.allow_template_fallback === false)) {
  logEvent({
    event: "skipped_anti_ai_no_template_fallback",
    reason: "queue/ empty and Cloud LLM unavailable; JS template engine permanently killed to prevent AI slop",
    llm_configured: Boolean(llmCfg),
  });
  process.exit(0);
}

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

// 6. Dry-run preview OR live publish
if (DRY_RUN) {
  console.log("\n=== DRY RUN SELECTED CANDIDATE (v4.1 3-Tier) ===");
  console.log("Heat:", JSON.stringify(liveData.heat), "| Adaptive Pacing:", { minGapMin, maxPer24h });
  console.log("Voice Memory Top Themes:", voiceMemory.top_human_themes, "| Baseline Med Views:", voiceMemory.baseline_median_views);
  console.log("Tier-2 Cloud LLM:", llmCfg ? `${llmCfg.provider}/${llmCfg.model}` : "not_configured", "| STRICT_LLM_ONLY:", STRICT_LLM_ONLY);
  console.log("Source:", chosen.source, "| Category:", chosen.item.category, "| EV:", chosen.gate.ev.score, "| LearnedBoost:", chosen.learnedBoost || 0, "| Len:", chosen.gate.cleanLen);
  console.log("Tickers:", chosen.gate.tickers.join(", "), "| Images:", chosen.item.images);
  if (chosen.llmMeta) console.log("LLM Meta:", JSON.stringify(chosen.llmMeta));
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
  ...(chosen.llmMeta ? { llm_meta: chosen.llmMeta } : {}),
  publish_result: result,
  published_at: nowIso(),
  published_bj: bjTime(),
};

const outName = chosen.file.endsWith(".json") ? chosen.file : `${chosen.file}.json`;
fs.writeFileSync(path.join(SENT_DIR, outName), JSON.stringify(sentRecord, null, 2) + "\n");
if (queueFileToRemove && fs.existsSync(queueFileToRemove)) {
  fs.unlinkSync(queueFileToRemove);
}

// Track queue health & emit low-water alert so there is NEVER silent degradation
const remainingQueue = fs.readdirSync(QUEUE_DIR).filter((x) => x.endsWith(".json")).length;
const runwayHours = Number(((remainingQueue * minGapMin) / 60).toFixed(1));
const queueHealth = {
  remaining_queue: remainingQueue,
  runway_hours: runwayHours,
  low_water_threshold: 12,
  llm_api_configured: Boolean(llmCfg),
  llm_provider: llmCfg ? `${llmCfg.provider}/${llmCfg.model}` : null,
  strict_llm_only: STRICT_LLM_ONLY,
  updated_at: nowIso(),
  updated_bj: bjTime(),
};
fs.writeFileSync(path.join(ROOT, "state", "queue_health.json"), JSON.stringify(queueHealth, null, 2) + "\n");

const lowWaterCooldownOk = !state.last_low_water_alert_at || (Date.now() - Date.parse(state.last_low_water_alert_at)) >= 6 * 3600 * 1000;
if (remainingQueue <= 12 && !llmCfg && lowWaterCooldownOk) {
  state.last_low_water_alert_at = nowIso();
  const alertMd = [
    `### ⚠️ 弹药低水位预警（${bjTime()}）`,
    `- 当前 \`queue/\` 仅剩 **${remainingQueue} 条** Antigravity 前沿原创（预计续航 **~${runwayHours} 小时**），且未配置 Tier-2 云端大模型 API Key。`,
    `- **防退化建议（任选其一）**：`,
    `  1. 在 Antigravity 输入 \`/goal\` 或触发 \`kzg6886-antigravity-newsroom\` 补弹 35–50 条（\$0 额外费用，继续纯烧 Antigravity 额度）；`,
    `  2. 或在 GitHub Repo Secrets 添加 \`GEMINI_API_KEY\`（支持原生 Google 实时搜索）/ \`ANTHROPIC_API_KEY\` / \`OPENAI_API_KEY\` / \`OPENROUTER_API_KEY\`，队列耗尽后自动切换为 **3-Pass 云端大模型多轮写作**，365 天 0 模板退化。`,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(TMP_DIR, "LOW_WATER_ALERT.md"), alertMd);
}

// Write markdown snippet for GitHub Issue #2 live post feed
const webLink = result?.id ? `https://www.binance.com/zh-CN/square/post/${result.id}` : (result?.shareLink || "N/A");
const cleanText = chosen.gate.text.replace(/\u200b/g, "");
const quoteBody = cleanText.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
const imgSection = (body.imageList || []).length
  ? `\n\n${body.imageList.map((u, idx) => `![chart-${idx + 1}](${u})`).join("\n")}`
  : "";
const srcStr = String(chosen.source || "");
const engineBadge = srcStr.startsWith("antigravity_")
  ? "🧠 Antigravity 前沿原创"
  : srcStr.startsWith("cloud_llm_")
    ? `🤖 云端大模型多轮原创 (${chosen.llmMeta?.model || "LLM"} · ${chosen.llmMeta?.tokens?.total || 0} tok)`
    : "⚡ 云端实时雷达兜底";
const issueComment = [
  `### 📮 @KZG6886 实发新帖（${sentRecord.published_bj}）｜${engineBadge}`,
  `- **分类 / 来源**：${sentRecord.category}（\`${sentRecord.source}\`）｜X拟真 \`${chosen.gate.ev.xFidelity ?? chosen.gate.ev.score}\`｜AI味 \`${chosen.gate.ev.aiSmell ?? 0}\`｜热度 \`${liveData.heat.score}/100 (${liveData.heat.regime})\`｜队列余量：\`${remainingQueue}\``,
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
  remaining_queue: remainingQueue,
  ...(chosen.llmMeta ? { llm_tokens: chosen.llmMeta.tokens, llm_model: chosen.llmMeta.model } : {}),
  rolling24h_before: last24h.length,
});
