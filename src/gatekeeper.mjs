#!/usr/bin/env node
/**
 * RSI v7.0 X-Native Anti-AI & Anti-Weibo-Hype Gatekeeper for @KZG6886
 * Calibrated empirically against 370 real X-synced @KZG6886 posts (state/x_style_dna.json):
 *   - Length: p25=144, median=178, p75=229, p90=268
 *   - Endings: 53.2% bare, 43.2% period (。), 3.5% question (？), 0.0% exclamation (!)
 *   - Cashtags: 92.4% zero-$TICKER natural prose
 *   - Tone: 0.0% Weibo/Douyin clickbait slang; 32.4% explicit source grounding; 34.1% falsifiable / next-check
 *   - Topic Mix: 43% AI/Semis/US-HK Tech ("左达"), 25% Crypto Industry/People/ETF, 15% US Macro/Politics, 15% World/Asia/Commodities, <=3% pure crypto price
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
const AI_ESSAY_FLIP_RE = /不是.{6,26}，\s*而是/;
const COLON_SUBHEAD_RE = /(^|\n)\s*(核心逻辑|交易想法|关键观察|市场影响|核心看点|操作建议|总结|结论|情景一|情景二|一句话总结|核心观点)[：:]/;
const HYPE_REDLINE_RE = /(必涨|稳赚|稳赢|保本|闭眼梭哈|全仓梭哈|百倍必到|躺赚)/;
const IM_DIVERSION_RE = /(加我微信|加微|vx[:：]|V信|电报群|加tg|私信领|拉群)/i;
const ANTI_BINANCE_RE = /(币安跑路|币安暴雷|币安拔网线|币安割韭菜|币安造假|币安诈骗|币安完蛋)/;

// Instant-kill bot/template signatures (100% kill on legacy template slop)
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

// Weibo/Douyin emotional clickbait slang (0.0% in 370 real X @KZG6886 posts!)
const WEIBO_HYPE_SLANG_RE = /(气笑了|你站哪边|谁扛得住|服了|真会演|够魔幻|玩得太熟|笑死|绝绝子|家人们|冲鸭|格局打开|细思极恐|破防了|杀疯了|炸裂|彻底疯了|直接起飞|太炸了|太狠了|真香|惊呆了)/g;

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

// Overused trading-bot clichés
const AI_BOT_CLICHES = [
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

// Real X @KZG6886 signal patterns (mined from 370 real X posts)
const SOURCE_GROUND_RE = /(路透|彭博|FT|CNBC|纽时|华尔街日报|WSJ|BBC|CNN|AP|NBC|大摩|摩根|高盛|汇丰|美银|野村|KB证券|Omdia|Adobe|公司材料|财报|公告|纪要|FedWatch|Glassnode|Finnhub|Polymarket|Kalshi|商务部|证监会|SEC|SFC|央行|立法会|众议院|参议院|法庭|文件|披露|白宫|日经|世邦魏理仕)/i;
const FALSIFY_NEXT_RE = /(失效|作废|重新计价|落空|悬案|再结算|看收盘|真考在|就看|站回|跌破|破发|才算|才定|下周看|周[一二三四五六日]看|明天看|明年看|解禁|听证|落地|验货|兑现|证伪)/;
const MECHANISM_RE = /(定价|估值|锚|折价|溢价|产能|良率|现金流|库存|资本开支|capex|供给|需求|利率|收益率|利差|通胀|流通|筹码|净流出|净流入|成本|毛利|份额|传导|监管|管制|合规|套利|债务|亏损|税|财政|预算|租金|按揭|流动性)/i;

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
 * Empirical AI & Weibo-Hype Smell Detector (0 = authentic clinical X voice, 100 = blatant AI/bot slop).
 * Any post scoring >= CONFIG.max_ai_smell (default 26) is KILLED.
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
  if (AI_ESSAY_FLIP_RE.test(clean)) {
    smell += 18;
    flags.push("ai_essay_flip(+18)");
  }
  if (COLON_SUBHEAD_RE.test(clean)) {
    smell += 30;
    flags.push("colon_subhead(+30)");
  }

  // Weibo/Douyin emotional hype slang (0/370 in real X corpus!)
  const weiboMatches = clean.match(WEIBO_HYPE_SLANG_RE);
  if (weiboMatches) {
    smell += weiboMatches.length * 28;
    flags.push(`weibo_hype:${weiboMatches.join(",")}(+${weiboMatches.length * 28})`);
  }

  // Exclamation ending (0/370 in real X corpus!)
  if (/[！!]$/.test(clean)) {
    smell += 20;
    flags.push("bang_ending(+20)");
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

  // Em-dash overuse
  const emDashes = (clean.match(/——/g) || []).length;
  if (emDashes >= 2) {
    smell += 24;
    flags.push(`em_dash_spam_${emDashes}(+24)`);
  } else if (emDashes === 1) {
    smell += 6;
    flags.push("em_dash_1(+6)");
  }

  // Cashtag stuffing (92.4% of real X posts have 0 $TICKERs)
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

  // Repeated "开关" crutch
  const swCount = (clean.match(/开关/g) || []).length;
  if (swCount >= 2) {
    smell += 20;
    flags.push("switch_overuse(+20)");
  }

  return { score: Math.min(100, smell), flags };
}

/**
 * Measures fidelity to @KZG6886's real 370-post X voice DNA (0-100).
 */
export function computeXStyleFidelity(text, ai = null) {
  const clean = String(text || "").replace(/\u200b/g, "").trim();
  const aiRes = ai || computeAiSmellScore(clean);
  let fid = 44;
  const traits = [];
  const len = clean.length;

  // Real X length quartiles: p25=144, med=178, p75=229, p90=268
  if (len >= 115 && len <= 265) {
    fid += 18;
    traits.push("x_len_core(+18)");
  } else if ((len >= 75 && len < 115) || (len > 265 && len <= 320)) {
    fid += 11;
    traits.push("x_len_ok(+11)");
  } else {
    fid -= 8;
    traits.push("x_len_out(-8)");
  }

  // Zero AI & zero Weibo hype
  if (aiRes.score === 0) {
    fid += 16;
    traits.push("zero_ai(+16)");
  } else if (aiRes.score <= 10) {
    fid += 8;
    traits.push("low_ai(+8)");
  } else {
    fid -= Math.min(40, aiRes.score);
    traits.push(`ai_penalty(-${Math.min(40, aiRes.score)})`);
  }

  // Source grounding (FT报的/彭博/路透/大摩/公司材料/财报/SEC...)
  if (SOURCE_GROUND_RE.test(clean)) {
    fid += 8;
    traits.push("source_grounded(+8)");
  }

  // Mechanism-first thinking (定价/估值/产能/良率/现金流/利率/库存/监管...)
  if (MECHANISM_RE.test(clean)) {
    fid += 8;
    traits.push("mechanism_depth(+8)");
  }

  // Falsifiable or next-verification anchor (若…就失效 / 周四看 / 先当悬案...)
  if (FALSIFY_NEXT_RE.test(clean)) {
    fid += 8;
    traits.push("falsifiable_anchor(+8)");
  }

  // Concrete numbers/facts
  if (/\d/.test(clean)) {
    fid += 5;
    traits.push("concrete_data(+5)");
  }

  // Natural calm X ending (96.5% of real X posts end with bare or 。, 0% with !)
  if (!/[！!]$/.test(clean)) {
    if (!/[？?]$/.test(clean)) {
      fid += 4;
      traits.push("calm_x_ending(+4)");
    }
  }

  // Zero or minimal cashtags (92.4% of real X posts use 0 $TICKER)
  const tickers = extractTickers(clean);
  if (tickers.length === 0) {
    fid += 4;
    traits.push("clean_no_cashtag(+4)");
  } else if (tickers.length > 1) {
    fid -= 6;
    traits.push("multi_cashtag(-6)");
  }

  return { score: Math.min(100, Math.max(0, fid)), traits };
}

export function computeEvScore(text, meta = {}) {
  const clean = text.replace(/\u200b/g, "").trim();
  const ai = computeAiSmellScore(clean);
  const xFid = computeXStyleFidelity(clean, ai);
  let score = xFid.score;
  const reasons = [...xFid.traits];
  if (Array.isArray(meta.images) && meta.images.length > 0) {
    score = Math.min(100, score + 6);
    reasons.push("visual_asset(+6)");
  }
  return {
    score: Math.min(100, Math.max(0, score)),
    aiSmell: ai.score,
    aiFlags: ai.flags,
    xFidelity: xFid.score,
    reasons,
  };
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
    errors.push(`X-Fidelity EV score ${ev.score} < ${CONFIG.min_ev_score}`);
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
