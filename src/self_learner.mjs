#!/usr/bin/env node
/**
 * Self-Learning Voice & Performance Feedback Engine for @KZG6886 (v3.0)
 * Learns from ALL live @KZG6886 posts (both human-written winners and autopilot posts),
 * computes live detector/theme priority multipliers, tracks PENDING safety signals,
 * and persists state/voice_memory.json.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SENT_DIR = path.join(ROOT, "sent");
const MEMORY_FILE = path.join(ROOT, "state", "voice_memory.json");

const THEME_PATTERNS = {
  macro_equities: /(道指|标普|纳指|美股|VIX|美债|美元指数|DXY|原油|黄金|关税|PCE|CPI|GDP|美联储|NVDA|财报)/i,
  options_deribit: /(Deribit|期权|put\/call|看跌|看涨|到期|行权|波动率|Gamma)/i,
  fng_sentiment: /(恐惧贪婪|极度恐慌|贪婪指数|情绪|恐慌)/,
  etf_capital_flow: /(ETF|净流出|净流入|稳定币|资金腿|增发|沉淀|现金流|协议收入)/i,
  funding_squeeze: /(负费率|资金费率|基差|逼空|空头|多头|拥挤|OI|持仓)/i,
  intraday_reversal: /(低点|高点|站回|吐回|反抽|回踩|插针|放量|跌穿|突破)/,
};

const DETECTOR_THEMES = {
  switch_callback_verdict: ["intraday_reversal", "etf_capital_flow"],
  world_macro_crypto_divergence: ["macro_equities", "intraday_reversal"],
  deribit_options_pain_delta: ["options_deribit", "funding_squeeze"],
  fng_extreme_positioning_delta: ["fng_sentiment", "funding_squeeze"],
  oi_funding_snapshot_delta: ["funding_squeeze", "intraday_reversal"],
  binance_official_event_alpha: ["etf_capital_flow", "macro_equities"],
  world_headline_desk_take: ["macro_equities", "etf_capital_flow"],
  session_liquidity_clock_delta: ["macro_equities", "intraday_reversal"],
  relative_strength_pair_delta: ["intraday_reversal", "funding_squeeze"],
  intraday_reversal_delta_tape: ["intraday_reversal", "etf_capital_flow"],
  perp_spot_basis_arbitrage: ["funding_squeeze", "intraday_reversal"],
  altcoin_momentum_rotation: ["intraday_reversal", "funding_squeeze"],
  neg_funding_basis: ["funding_squeeze"],
  ls_crowding_radar: ["funding_squeeze"],
  crowded_pos_funding_vs_spot: ["funding_squeeze", "intraday_reversal"],
  volume_dominance_bstocks: ["macro_equities"],
  whale_quiet_volume: ["funding_squeeze", "intraday_reversal"],
  eth_btc_leverage_density: ["funding_squeeze", "intraday_reversal"],
  taker_flow_imbalance: ["intraday_reversal", "funding_squeeze"],
  oversold_capitulation_watch: ["intraday_reversal", "funding_squeeze"],
  defillama_protocol_rev: ["etf_capital_flow"],
  defillama_stablecoin_flow: ["etf_capital_flow"],
  defillama_chain_tvl_rotation: ["etf_capital_flow"],
  cross_asset_macro_tape: ["macro_equities"],
};

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function loadVoiceMemory() {
  try {
    return JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
  } catch {
    return {
      updated_at: null,
      baseline_median_views: 2500,
      theme_multipliers: {},
      detector_boosts: {},
      top_human_themes: [],
      pending_6h: 0,
    };
  }
}

export function learnFromLivePosts(livePosts = [], { persist = true } = {}) {
  const nowMs = Date.now();
  const h6 = 6 * 3600 * 1000;
  const matureMs = 45 * 60 * 1000;

  // Map local sent metadata by post ID
  const sentById = new Map();
  if (fs.existsSync(SENT_DIR)) {
    for (const f of fs.readdirSync(SENT_DIR).filter((x) => x.endsWith(".json"))) {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(SENT_DIR, f), "utf8"));
        const id = String(d.publish_result?.id || "");
        if (id) sentById.set(id, d);
      } catch {}
    }
  }

  const nonSticky = livePosts.filter((p) => !p.sticky);
  const pending6h = nonSticky.filter((p) => nowMs - p.tsMs <= h6 && p.factCheckStatus === "PENDING").length;
  const mature = nonSticky.filter((p) => nowMs - p.tsMs >= matureMs && p.views > 0);
  const baselineMed = Math.max(800, median(mature.map((p) => p.views)));

  // 1. Learn theme performance from ALL @KZG6886 posts (human + autopilot)
  const themeViews = {};
  for (const k of Object.keys(THEME_PATTERNS)) themeViews[k] = [];
  for (const p of mature) {
    const body = p.body || "";
    for (const [theme, re] of Object.entries(THEME_PATTERNS)) {
      if (re.test(body)) themeViews[theme].push(p.views);
    }
  }

  const themeMultipliers = {};
  for (const [theme, vals] of Object.entries(themeViews)) {
    if (vals.length >= 2) {
      const ratio = median(vals) / baselineMed;
      themeMultipliers[theme] = Number(Math.min(1.6, Math.max(0.65, ratio)).toFixed(2));
    } else {
      themeMultipliers[theme] = 1.0;
    }
  }

  const topHumanThemes = Object.entries(themeMultipliers)
    .filter(([, mult]) => mult >= 1.1)
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);

  // 2. Learn detector-specific boosts from mature autopilot posts + theme affinity
  const detViews = {};
  for (const p of mature) {
    const m = sentById.get(p.id);
    if (!m?.detector) continue;
    detViews[m.detector] = detViews[m.detector] || [];
    detViews[m.detector].push(p.views);
  }

  const detectorBoosts = {};
  for (const [det, themes] of Object.entries(DETECTOR_THEMES)) {
    let boost = 0;
    // Theme affinity from user's own high-performing posts
    const themeAvg = themes.reduce((s, t) => s + (themeMultipliers[t] || 1.0), 0) / Math.max(themes.length, 1);
    boost += Math.round((themeAvg - 1.0) * 14); // roughly -5 to +8

    // Direct historical detector feedback if we have >=2 mature samples
    const samples = detViews[det] || [];
    if (samples.length >= 2) {
      const ratio = median(samples) / baselineMed;
      boost += Math.round(Math.min(10, Math.max(-8, (ratio - 1.0) * 12)));
    }
    detectorBoosts[det] = Math.min(14, Math.max(-10, boost));
  }

  // Extract top 3 recent @KZG6886 winners for situational continuity
  const recentWinners = [...mature]
    .sort((a, b) => b.views - a.views)
    .slice(0, 5)
    .map((p) => ({
      id: p.id,
      views: p.views,
      likes: p.likes,
      snippet: (p.body || "").replace(/\s+/g, " ").slice(0, 60),
    }));

  const memory = {
    updated_at: new Date().toISOString(),
    mature_sample_count: mature.length,
    baseline_median_views: baselineMed,
    pending_6h: pending6h,
    theme_multipliers: themeMultipliers,
    top_human_themes: topHumanThemes,
    detector_boosts: detectorBoosts,
    recent_winners: recentWinners,
  };

  if (persist) {
    fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(memory, null, 2) + "\n");
  }
  return memory;
}
