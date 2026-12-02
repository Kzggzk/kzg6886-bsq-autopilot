#!/usr/bin/env node
/**
 * RSI v6.0 Human-First Anti-AI Gatekeeper for @KZG6886
 * Calibrated directly against 364 authentic pre-automation @KZG6886 posts
 * (median 176 chars, 93% zero-$TICKER natural prose, "左达右饼" AI/Tech/Stocks + World Hot Topics + Crypto Culture).
 *
 * Enforces:
 *   - Hard Anti-AI Smell Killer (computeAiSmellScore >= max_ai_smell -> REJECTED)
 *   - L0 brand safety & compliance redlines
 *   - Natural length & structure diversity (allows 55–340 chars, 1–3 paragraphs, natural ？/。)
 *   - Live 48h trigram Jaccard dedup + heat-adaptive 40-60/day pacing + PENDING safety brake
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
const BINARY_FLIP_RE = /不是.{1,24}而是/;
const COLON_SUBHEAD_RE = /(^|\n)\s*(核心逻辑|交易想法|关键观察|市场影响|核心看点|操作建议|总结|结论|情景一|情景二|一句话总结|核心观点)[：:]/;
const HYPE_REDLINE_RE = /(必涨|稳赚|稳赢|保本|闭眼梭哈|全仓梭哈|百倍必到|躺赚)/;
const IM_DIVERSION_RE = /(加我微信|加微|vx[:：]|V信|电报群|加tg|私信领|拉群)/i;
const ANTI_BINANCE_RE = /(币安跑路|币安暴雷|币安拔网线|币安割韭菜|币安造假|币安诈骗|币安完蛋)/;

// Instant-kill bot/template signatures (the exact slop patterns that dropped views to 24-92)
const INSTANT_KILL_BOT_RE = new RegExp(
  [
    "比\\s*\\d+\\s*分钟前那份快照",
    "北京时间\\s*\\d{1,2}:\\d{2}，正卡在",
    "眼下盘面热度\\s*\\d+\\/100",
    "活跃换手榜里今天动静",
    "币安高成交跌幅榜前排",
    "币安主流\\s*1\\s*小时合约主动",
    "币安实时持仓有个很刺眼",
    "华尔街刚甩出一条新盘面",
    "宏观这边刚冒出新变量",
    "同样放量异动，翻一眼",
    "除以太坊外，全链真正还锁着",
    "前面留的开关还在磨",
    "全网都在盯饼子，币安山寨",
    "币安期现基差榜刷出",
    "主流币今天弹得极不均匀",
    "翻了一遍\\s*DefiLlama",
    "扫一眼币安合约实时",
    "从日内低点\\s*[\\d.,]+\\s*拉回来",
    "币安合约实时多空人数比",
    "币安合约资金费率榜刷出",
    "恐惧贪婪指数掉到\\s*\\d+（Extreme",
    "币安合约\\s*24h\\s*成交前十里",
    "美股已经先走了，标普500",
    "外盘和加密今天走得贴身",
    "盘口拥挤度反差极大",
    "同一时刻拉平三条全球资金温度计",
  ].join("|"),
  "i"
);

// Raw untranslated English headline scraped verbatim into Chinese quotes
const RAW_EN_HEADLINE_RE = /[“"][A-Za-z0-9 ,':;&$%\-/]{22,}[”"]/;

// High-AI Chinese LLM clichés
const AI_LLM_CLICHES = [
  /值得关注的是/g,
  /与此同时/g,
  /综上所述/g,
  /不可忽视/g,
  /不难发现/g,
  /归根结底/g,
  /换句话说/g,
  /总而言之/g,
  /由此可见/g,
  /这意味着/g,
  /毫无疑问/g,
  /不仅如此/g,
  /一方面.{2,35}另一方面/g,
  /短期来看.{2,35}长期来看/g,
  /本质上/g,
  /说白了/g,
  /底层逻辑/g,
  /核心逻辑在于/g,
  /释放了.{1,10}信号/g,
  /折射出/g,
  /背后的逻辑/g,
  /引发市场广泛关注/g,
  /成为市场焦点/g,
  /值得注意的是/g,
  /需要指出的是/g,
  /显而易见/g,
];

// Overused trading-bot formula clichés (our old v3/v4 bot tells!)
const AI_BOT_CLICHES = [
  /价格那条腿|资金那条腿|价格腿|资金腿/g,
  /先不赌方向/g,
  /开关划在|开关盯紧|双边开关|宏观开关|短线开关/g,
  /最扎眼的是/g,
  /更有意思的是/g,
  /盘口拆开很扎眼/g,
  /数据摆这儿/g,
  /扫一眼/g,
  /我刚翻了|我刚拉了|刚拉了一遍|刚扫了一圈/g,
  /车轻了|车太重|人多车重/g,
  /纯故事币/g,
  /老交易员[看从]|专业盘面从不|用\s*Delta\s*思维|短线放进自选/gi,
  /情绪盘/g,
  /接上避险叙事/g,
  /超跌反抽第一条铁律/g,
  /多杀多空间/g,
  /筹码干净得多/g,
  /被动挨打位置/g,
];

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

/**
 * Computes an empirical AI-Smell Score (0 = pure human, 100 = blatant AI/template bot).
 * Any post scoring >= CONFIG.max_ai_smell (default 28) is KILLED before publishing.
 */
export function computeAiSmellScore(text) {
  let smell = 0;
  const flags = [];
  const clean = String(text || "").replace(/\u200b/g, "").trim();

  if (INSTANT_KILL_BOT_RE.test(clean)) {
    smell += 55;
    flags.push("bot_template_opener(+55)");
  }
  if (RAW_EN_HEADLINE_RE.test(clean)) {
    smell += 40;
    flags.push("raw_english_rss_quote(+40)");
  }
  if (BINARY_FLIP_RE.test(clean)) {
    smell += 20;
    flags.push("binary_flip_formula(+20)");
  }
  if (COLON_SUBHEAD_RE.test(clean)) {
    smell += 30;
    flags.push("colon_subhead(+30)");
  }

  let llmHits = 0;
  for (const re of AI_LLM_CLICHES) {
    const m = clean.match(re);
    if (m) {
      llmHits += m.length;
      flags.push(`ai_cliche:${m[0]}(+15)`);
    }
  }
  smell += llmHits * 15;

  let botHits = 0;
  for (const re of AI_BOT_CLICHES) {
    const m = clean.match(re);
    if (m) {
      botHits += m.length;
      flags.push(`bot_cliche:${m[0]}(+18)`);
    }
  }
  smell += botHits * 18;

  // Em-dash overuse (classic Chinese LLM tell)
  const emDashes = (clean.match(/——/g) || []).length;
  if (emDashes >= 2) {
    smell += 24;
    flags.push(`em_dash_spam_${emDashes}(+24)`);
  } else if (emDashes === 1) {
    smell += 6;
    flags.push("em_dash_1(+6)");
  }

  // Cashtag spam (93% of real @KZG6886 posts have 0 $TICKERs)
  const tickers = extractTickers(clean);
  if (tickers.length >= 3) {
    smell += 22;
    flags.push(`cashtag_spam_${tickers.length}(+22)`);
  } else if (tickers.length === 2 && clean.length < 180) {
    smell += 8;
    flags.push("cashtag_dense(+8)");
  }

  // Funding-rate 4-decimal API vomit & excessive % stuffing
  if (/[+-]?\d+\.\d{4}%/.test(clean)) {
    smell += 20;
    flags.push("4dec_api_vomit(+20)");
  }
  const pctCount = (clean.match(/%/g) || []).length;
  if (pctCount >= 7) {
    smell += 18;
    flags.push(`pct_stuffing_${pctCount}(+18)`);
  }

  // Symmetrical bloated 3-paragraph AI essay wall
  const paras = clean.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (clean.length > 305 && paras.length === 3) {
    const lens = paras.map((p) => p.length);
    const ratio = Math.max(...lens) / Math.max(1, Math.min(...lens));
    if (Math.min(...lens) >= 85 && ratio <= 1.38) {
      smell += 18;
      flags.push("uniform_ai_3para_essay(+18)");
    }
  }

  // Overuse of "开关" in generic way
  const swCount = (clean.match(/开关/g) || []).length;
  if (swCount >= 2) {
    smell += 20;
    flags.push("switch_overuse(+20)");
  }

  return { score: Math.min(100, smell), flags };
}

export function computeEvScore(text, meta = {}) {
  let score = 50;
  const reasons = [];
  const clean = text.replace(/\u200b/g, "").trim();
  const len = clean.length;
  const tickers = extractTickers(clean);
  const hashtags = extractHashtags(clean);
  const hasImages = Array.isArray(meta.images) && meta.images.length > 0;
  const ai = computeAiSmellScore(clean);

  // Calibrated to @KZG6886's real 364 posts (p25=143, med=176, p75=227)
  if (len >= 85 && len <= 260) {
    score += 18;
    reasons.push("len_kzg_sweetspot(+18)");
  } else if ((len >= 45 && len < 85) || (len > 260 && len <= 340)) {
    score += 10;
    reasons.push("len_good_variety(+10)");
  } else {
    score -= 10;
    reasons.push("len_bloated_or_tiny(-10)");
  }

  // Anti-AI cleanliness is the #1 quality signal
  if (ai.score === 0) {
    score += 22;
    reasons.push("zero_ai_smell(+22)");
  } else if (ai.score <= 12) {
    score += 14;
    reasons.push("low_ai_smell(+14)");
  } else if (ai.score <= 24) {
    score += 4;
    reasons.push("mild_ai_smell(+4)");
  } else {
    score -= 35;
    reasons.push(`high_ai_smell_${ai.score}(-35)`);
  }

  // Authentic human cadence (questions, colloquial turns, real source grounding)
  if (/[？?]/.test(clean)) {
    score += 6;
    reasons.push("human_question(+6)");
  }
  if (/(偏偏|结果|还以为|其实|离谱|先当悬案|搁这|真就|压根|反而|终归|居然|简直|挺准|笑死|好起来|确实|说实话|说到底)/.test(clean)) {
    score += 8;
    reasons.push("human_colloquial(+8)");
  }
  if (/(路透|彭博|FT|CNBC|华尔街|财报|公告|纪要|大摩|摩根|高盛|商务部|参议院|美联储|央行|CZ|一姐|英伟达|谷歌|Google|苹果|微软|特斯拉|OpenAI|Anthropic|SpaceX|台积电|三星|腾讯|阿里|港股|美股|黄金|原油)/i.test(clean)) {
    score += 8;
    reasons.push("broad_world_grounding(+8)");
  }
  if (/\d/.test(clean)) {
    score += 6;
    reasons.push("concrete_fact(+6)");
  }
  if (hasImages) {
    score += 8;
    reasons.push("visual_asset(+8)");
  }
  if (hashtags.length >= 1 && hashtags.length <= 2) {
    score += 4;
    reasons.push("clean_hashtag(+4)");
  }
  if (tickers.length > 2) {
    score -= 10;
    reasons.push("too_many_tickers(-10)");
  }

  return { score: Math.min(100, Math.max(0, score)), aiSmell: ai.score, aiFlags: ai.flags, reasons };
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
  const maxAiSmell = CONFIG.max_ai_smell ?? 26;

  if (cleanLen < 45) errors.push(`Text too short (${cleanLen} chars < 45)`);
  if (cleanLen > 420) errors.push(`Short post too long (${cleanLen} chars > 420)`);
  if (SENSITIVE_20022_RE.test(text)) errors.push("Contains 20022 sensitive word");
  if (RAW_TOKEN_CARD_RE.test(text)) errors.push("Contains raw {future}/{spot} markup");
  if (badTags.length) errors.push(`Hashtag contains '.' or '%': ${badTags.join(", ")}`);
  if (tickers.length > (CONFIG.max_tickers ?? 2)) errors.push(`Too many distinct $TICKERs (${tickers.length} > ${CONFIG.max_tickers ?? 2})`);
  if (HYPE_REDLINE_RE.test(text)) errors.push("Violates L0 hype red line");
  if (IM_DIVERSION_RE.test(text)) errors.push("Violates L0 IM diversion red line");
  if (ANTI_BINANCE_RE.test(text)) errors.push("Violates L0 brand safety red line");
  if (COLON_SUBHEAD_RE.test(text)) errors.push("Anti-AI lint: avoid colon subheads");

  // Multi-paragraph spacing check only for longer posts (> 145 chars)
  if (cleanLen > 145 && !text.includes("\n\u200b\n")) {
    errors.push("Missing paragraph break on post > 145 chars");
  }

  if (Array.isArray(item.images) && item.images.length > 0) {
    if (item.images.length > 4) errors.push("Max 4 images");
    for (const img of item.images) {
      if (!fs.existsSync(img)) errors.push(`Image not found: ${img}`);
    }
  }

  const ev = computeEvScore(text, item);
  if (ev.aiSmell >= maxAiSmell) {
    errors.push(`ANTI-AI KILL: aiSmell=${ev.aiSmell} >= ${maxAiSmell} (${ev.aiFlags.join(", ")})`);
  }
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
