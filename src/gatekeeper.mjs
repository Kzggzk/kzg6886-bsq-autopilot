#!/usr/bin/env node
/**
 * RSI v5.1 Pre-Publish Gatekeeper for @KZG6886 (7x24 Heat-Adaptive v3.0 Edition)
 * Enforces OpenAPI limits, zero-width spacing, Lieflat 2.0 voice rules,
 * L0 red lines, live 48h dedup, dynamic heat-adaptive spacing, and 90/24h hard cap.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
export const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "config.json"), "utf8"));

const SENSITIVE_20022_RE = /(赌博|博彩|赌球|体育博彩)/;
const RAW_TOKEN_CARD_RE = /\{(future|spot)\}\([^)]+\)/;
const BAD_HASHTAG_RE = /#[^\s#]*[.%][^\s#]*/g;
const BINARY_FLIP_RE = /不是.{1,26}而是/;
const COLON_SUBHEAD_RE = /(^|\n)\s*(核心逻辑|交易想法|关键观察|市场影响|核心看点|操作建议|总结|结论|情景一|情景二)[：:]/;
const PREACHY_AI_RE = /(老交易员[看从]|专业盘面从不|专业盯盘永远|用\s*Delta\s*思维做单|短线放进自选)/i;
const HYPE_REDLINE_RE = /(必涨|稳赚|稳赢|保本|闭眼梭哈|全仓梭哈|百倍必到|躺赚)/;
const IM_DIVERSION_RE = /(加我微信|加微|vx[:：]|V信|电报群|加tg|私信领|拉群)/i;
const ANTI_BINANCE_RE = /(币安跑路|币安暴雷|币安拔网线|币安割韭菜|币安造假|币安诈骗|币安完蛋)/;

export function normalizeText(raw) {
  let s = String(raw || "").replace(/\r\n/g, "\n").trim();
  s = s.replace(/\n\s*\n+/g, "\n\u200b\n");
  s = s.replace(/(\n\u200b\n)+/g, "\n\u200b\n");
  return s;
}

export function extractTickers(text) {
  const matches = text.match(/\$[A-Za-z][A-Za-z0-9]{1,10}\b/g) || [];
  return [...new Set(matches.map((t) => t.toUpperCase()))];
}

export function extractHashtags(text) {
  return text.match(/#[^\s#]+/g) || [];
}

function charTrigrams(text) {
  const clean = String(text || "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\s\u200b\p{P}\p{S}]+/gu, "")
    .toLowerCase();
  const set = new Set();
  if (clean.length < 3) {
    if (clean) set.add(clean);
    return set;
  }
  for (let i = 0; i <= clean.length - 3; i++) {
    set.add(clean.slice(i, i + 3));
  }
  return set;
}

export function trigramJaccard(a, b) {
  const sa = charTrigrams(a);
  const sb = charTrigrams(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const x of sa) {
    if (sb.has(x)) inter++;
  }
  return inter / (sa.size + sb.size - inter);
}

export function computeEvScore(text, meta = {}) {
  let score = 46;
  const reasons = [];
  const len = text.replace(/\u200b/g, "").length;
  const tickers = extractTickers(text);
  const hashtags = extractHashtags(text);
  const hasZwsp = text.includes("\n\u200b\n");
  const hasImages = Array.isArray(meta.images) && meta.images.length > 0;

  if (len >= 110 && len <= 285) {
    score += 12;
    reasons.push("len_knife(+12)");
  } else if (len > 285 && len <= 420) {
    score += 7;
    reasons.push("len_mid(+7)");
  } else {
    score -= 6;
    reasons.push("len_subopt(-6)");
  }

  if (hasZwsp) {
    score += 10;
    reasons.push("zwsp(+10)");
  }
  if (tickers.length >= 1 && tickers.length <= 3) {
    score += 6 + tickers.length * 2;
    reasons.push(`tickers_${tickers.length}(+${6 + tickers.length * 2})`);
  }
  if (hashtags.length >= 1) {
    score += 10;
    reasons.push("clean_hashtag(+10)");
  }
  if (hasImages) {
    score += 12;
    reasons.push("data_chart(+12)");
  }
  if (/(Top\s?\d+|前[十五三]|排行|榜单|对比|分化|反超|劈叉|背离|各说各话)/i.test(text) || meta.archetype === "ranking") {
    score += 11;
    reasons.push("ranking_or_div(+11)");
  }
  if (/(解锁|悬崖解锁|抛压|流通量|期权|Put\/Call|Deribit|恐惧贪婪|开关|重新计价|第二条腿)/i.test(text) || meta.archetype === "unlock" || meta.archetype === "macro") {
    score += 10;
    reasons.push("catalyst_switch(+10)");
  }
  if (/(费率|贴水|溢价|爆仓|逼空|关口|回踩|支撑|阻力|放量|插针|成交额|日内高|低点|前高|强弱|主动买|多头账户|空头账户|OI|持仓|盈亏比|失效|止损|变盘|蓄力|补涨|VIX|美债|承接|站稳|跌破)/i.test(text)) {
    score += 10;
    reasons.push("trade_prompt(+10)");
  }
  if (/(我拉了|我刚翻了|我算了|我看下来|盯了|顺手拉|我查了|刚扫了一圈|扫一眼|拉了一遍|拉平|刚刷了|我总觉得|我还寻思|我先不赌|没敢跟着|饼子|开关)/.test(text)) {
    score += 6;
    reasons.push("kzg_voice(+6)");
  }
  if (text.endsWith("。")) {
    score -= 8;
    reasons.push("trailing_period(-8)");
  }
  if (BINARY_FLIP_RE.test(text)) {
    score -= 15;
    reasons.push("binary_flip(-15)");
  }
  return { score: Math.min(100, Math.max(0, score)), reasons };
}

export async function fetchLiveProfilePosts(uid = CONFIG.uid, targetCount = CONFIG.live_profile_fetch_limit) {
  const posts = [];
  const seenIds = new Set();
  let timeOffset = -1;
  const maxPages = Math.max(6, Math.ceil(targetCount / 20) + 1);
  for (let page = 0; page < maxPages && posts.length < targetCount; page++) {
    const url = `https://www.binance.com/bapi/composite/v2/friendly/pgc/content/queryUserProfilePageContentsWithFilter?targetSquareUid=${encodeURIComponent(uid)}&timeOffset=${timeOffset}&filterType=ALL&pageSize=30&_t=${Date.now()}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        clienttype: "web",
        lang: "zh-CN",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`Profile API HTTP ${res.status}`);
    const json = await res.json();
    const list = json?.data?.contents || [];
    if (!list.length) break;
    let added = 0;
    for (const v of list) {
      const id = String(v.id || "");
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      added++;
      const rawTs = Number(v.firstReleaseTime || v.createTime || v.latestReleaseTime || 0);
      const tsMs = rawTs > 1e12 ? rawTs : rawTs * 1000;
      posts.push({
        id,
        tsMs,
        sticky: Boolean(v.isStickyToTop),
        body: v.bodyTextOnly || v.body || v.title || "",
        views: Number(v.viewCount || 0),
        likes: Number(v.likeCount || 0),
        comments: Number(v.commentCount || 0),
        shares: Number(v.shareCount || 0),
        quotes: Number(v.quoteCount || 0),
        imageCount: (v.imageList || []).length,
        shareLink: v.webLink || v.shareLink || `https://www.binance.com/zh-CN/square/post/${id}`,
        factCheckStatus: v.factCheckStatus || "clean",
      });
    }
    const nextOffset = json?.data?.timeOffset;
    if (!nextOffset || nextOffset === timeOffset || added === 0) break;
    timeOffset = nextOffset;
  }
  return posts;
}

export function lintItem(item) {
  const errors = [];
  const text = normalizeText(item.text || "");
  const cleanLen = text.replace(/\u200b/g, "").length;
  const tickers = extractTickers(text);
  const badTags = text.match(BAD_HASHTAG_RE) || [];

  if (cleanLen < 85) errors.push(`Text too short (${cleanLen} chars < 85)`);
  if (cleanLen > 520) errors.push(`Short post too long (${cleanLen} chars > 520)`);
  if (SENSITIVE_20022_RE.test(text)) errors.push("Contains 20022 sensitive word");
  if (RAW_TOKEN_CARD_RE.test(text)) errors.push("Contains raw {future}/{spot} markup");
  if (badTags.length) errors.push(`Hashtag contains '.' or '%': ${badTags.join(", ")}`);
  if (tickers.length > CONFIG.max_tickers) errors.push(`Too many distinct $TICKERs (${tickers.length} > ${CONFIG.max_tickers})`);
  if (HYPE_REDLINE_RE.test(text)) errors.push("Violates L0 hype red line");
  if (IM_DIVERSION_RE.test(text)) errors.push("Violates L0 IM diversion red line");
  if (ANTI_BINANCE_RE.test(text)) errors.push("Violates L0 brand safety red line");
  if (BINARY_FLIP_RE.test(text)) errors.push("Lieflat lint: avoid 不是…而是…");
  if (COLON_SUBHEAD_RE.test(text)) errors.push("Lieflat lint: avoid colon subheads");
  if (PREACHY_AI_RE.test(text)) errors.push("KZG voice lint: avoid preachy AI phrasing");
  if (text.endsWith("。")) errors.push("Lieflat lint: remove trailing 。");
  if (!text.includes("\n\u200b\n")) errors.push("Missing zero-width blank lines");

  if (Array.isArray(item.images) && item.images.length > 0) {
    if (item.images.length > 4) errors.push("Max 4 images");
    for (const img of item.images) {
      if (!fs.existsSync(img)) errors.push(`Image not found: ${img}`);
    }
  }

  const ev = computeEvScore(text, item);
  if (ev.score < CONFIG.min_ev_score) {
    errors.push(`EV score ${ev.score} < ${CONFIG.min_ev_score}`);
  }

  return { ok: errors.length === 0, text, cleanLen, tickers, ev, errors };
}

export async function gateCheck(
  item,
  { livePosts = null, ignoreTiming = false, effectiveMax24h = CONFIG.max_per_24h, effectiveMinGapMin = CONFIG.min_gap_min } = {}
) {
  const lint = lintItem(item);
  const errors = [...lint.errors];
  const posts = livePosts || (await fetchLiveProfilePosts());
  const nowMs = Date.now();
  const h24 = 24 * 3600 * 1000;
  const h48 = CONFIG.dedup_window_h * 3600 * 1000;

  const nonSticky = posts.filter((p) => !p.sticky);
  const last24h = nonSticky.filter((p) => nowMs - p.tsMs <= h24);
  const last48h = nonSticky.filter((p) => nowMs - p.tsMs <= h48);
  const newest = nonSticky.length ? nonSticky.reduce((a, b) => (a.tsMs >= b.tsMs ? a : b)) : null;
  const minsSinceLast = newest ? (nowMs - newest.tsMs) / 60000 : 9999;

  if (last24h.length >= effectiveMax24h) {
    errors.push(`Rolling 24h cap reached (${last24h.length}/${effectiveMax24h})`);
  }
  if (!ignoreTiming && minsSinceLast < effectiveMinGapMin) {
    errors.push(`Spacing gate: last live post was ${minsSinceLast.toFixed(1)}m ago (< ${effectiveMinGapMin}m)`);
  }

  let maxSim = 0;
  let simId = null;
  for (const p of last48h) {
    const sim = trigramJaccard(lint.text, p.body);
    if (sim > maxSim) {
      maxSim = sim;
      simId = p.id;
    }
  }
  if (maxSim >= CONFIG.dedup_jaccard_max) {
    errors.push(`48h dedup collision: Jaccard=${maxSim.toFixed(3)} >= ${CONFIG.dedup_jaccard_max} (post ${simId})`);
  }

  return {
    ok: errors.length === 0,
    text: lint.text,
    cleanLen: lint.cleanLen,
    tickers: lint.tickers,
    ev: lint.ev,
    liveState: {
      rolling24h: last24h.length,
      maxPer24h: effectiveMax24h,
      minsSinceLast: Number(minsSinceLast.toFixed(1)),
      minGapMin: effectiveMinGapMin,
      max48hJaccard: Number(maxSim.toFixed(3)),
    },
    errors,
  };
}
