#!/usr/bin/env node
/**
 * Every-6-Hour Performance Analytics & RSI Review Engine for @KZG6886
 * Pulls live metrics for ALL @KZG6886 posts in the last 6h and 24h windows,
 * joins with sent/ metadata (detector, archetype, EV, image), computes lift,
 * saves reports/LATEST_6H_REPORT.md + timestamped archives + ISSUE_BODY.md.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { CONFIG, fetchLiveProfilePosts } from "./gatekeeper.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SENT_DIR = path.join(ROOT, "sent");
const REPORT_DIR = path.join(ROOT, "reports");
fs.mkdirSync(REPORT_DIR, { recursive: true });

function bjStr(ms = Date.now()) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
}

function bjStamp(ms = Date.now()) {
  const s = new Date(ms + 8 * 3600 * 1000).toISOString();
  return s.slice(0, 10).replace(/-/g, "") + "_" + s.slice(11, 16).replace(":", "");
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

const nowMs = Date.now();
const h6 = 6 * 3600 * 1000;
const h24 = 24 * 3600 * 1000;

// Load local sent metadata map by post id
const metaById = new Map();
if (fs.existsSync(SENT_DIR)) {
  for (const f of fs.readdirSync(SENT_DIR).filter((x) => x.endsWith(".json"))) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(SENT_DIR, f), "utf8"));
      const id = String(d.publish_result?.id || "");
      if (id) metaById.set(id, { file: f, ...d });
    } catch {}
  }
}

const livePosts = (await fetchLiveProfilePosts(CONFIG.uid, 120)).filter((p) => !p.sticky);

const enriched = livePosts.map((p) => {
  const m = metaById.get(p.id);
  const cleanLen = p.body.replace(/\u200b/g, "").length;
  const eng = p.likes + p.comments + p.shares + p.quotes;
  return {
    id: p.id,
    tsMs: p.tsMs,
    published_bj: bjStr(p.tsMs) + " BJ",
    views: p.views,
    likes: p.likes,
    comments: p.comments,
    shares: p.shares,
    quotes: p.quotes,
    eng,
    engRatePct: p.views > 0 ? Number(((eng / p.views) * 100).toFixed(3)) : 0,
    factCheck: p.factCheckStatus || "clean",
    hasImage: p.imageCount > 0 || Boolean(m?.has_image),
    len: cleanLen,
    category: m?.category || "live_post",
    detector: m?.detector || "external_or_manual",
    ev: m?.ev?.score ?? null,
    snippet: p.body.replace(/\s+/g, " ").slice(0, 42),
    webLink: p.shareLink,
  };
});

const w6 = enriched.filter((x) => nowMs - x.tsMs <= h6);
const w24 = enriched.filter((x) => nowMs - x.tsMs <= h24);

function agg(arr) {
  const views = arr.map((x) => x.views);
  const totalViews = views.reduce((a, b) => a + b, 0);
  const over5k = arr.filter((x) => x.views >= 5000).length;
  const pending = arr.filter((x) => x.factCheck === "PENDING").length;
  return {
    count: arr.length,
    totalViews,
    avgViews: arr.length ? Math.round(totalViews / arr.length) : 0,
    medViews: median(views),
    likes: arr.reduce((a, b) => a + b.likes, 0),
    comments: arr.reduce((a, b) => a + b.comments, 0),
    shares: arr.reduce((a, b) => a + b.shares, 0),
    over5k,
    over5kPct: arr.length ? Number(((over5k / arr.length) * 100).toFixed(1)) : 0,
    pending,
  };
}

const s6 = agg(w6);
const s24 = agg(w24);
const img24 = agg(w24.filter((x) => x.hasImage));
const txt24 = agg(w24.filter((x) => !x.hasImage));
const top5 = [...w24].sort((a, b) => b.views - a.views).slice(0, 5);
const bot3 = [...w24].filter((x) => nowMs - x.tsMs >= 45 * 60000).sort((a, b) => a.views - b.views).slice(0, 3);

const md = [];
md.push(`# 📊 @KZG6886 每 6 小时发帖数据总结（${bjStr(nowMs)} BJ）`);
md.push("");
md.push("## 1. 核心流量与健康指标");
md.push(`| 统计窗口 | 实发条数 | 总阅读 | 均阅读 | 中位阅读 | >=5K 爆款 | 赞 / 评 / 转 | PENDING 限流 |`);
md.push(`|---|---:|---:|---:|---:|---:|---:|---:|`);
md.push(`| **近 6 小时** | ${s6.count} | ${s6.totalViews.toLocaleString()} | ${s6.avgViews.toLocaleString()} | ${s6.medViews.toLocaleString()} | ${s6.over5k} (${s6.over5kPct}%) | ${s6.likes} / ${s6.comments} / ${s6.shares} | ${s6.pending} |`);
md.push(`| **近 24 小时** | ${s24.count} / 80 | ${s24.totalViews.toLocaleString()} | ${s24.avgViews.toLocaleString()} | ${s24.medViews.toLocaleString()} | ${s24.over5k} (${s24.over5kPct}%) | ${s24.likes} / ${s24.comments} / ${s24.shares} | ${s24.pending} |`);
md.push(`| ↳ 24h 带图帖 | ${img24.count} | ${img24.totalViews.toLocaleString()} | ${img24.avgViews.toLocaleString()} | ${img24.medViews.toLocaleString()} | ${img24.over5k} | ${img24.likes} / ${img24.comments} / ${img24.shares} | ${img24.pending} |`);
md.push(`| ↳ 24h 纯文短刀 | ${txt24.count} | ${txt24.totalViews.toLocaleString()} | ${txt24.avgViews.toLocaleString()} | ${txt24.medViews.toLocaleString()} | ${txt24.over5k} | ${txt24.likes} / ${txt24.comments} / ${txt24.shares} | ${txt24.pending} |`);
md.push("");

if (top5.length) {
  md.push("## 2. 近 24 小时 Top 5 高流量帖子");
  md.push(`| 时间 (BJ) | 形态 | 阅读 | 赞/评/转 | 摘要 | 链接 |`);
  md.push(`|---|---|---:|---:|---|---|`);
  for (const r of top5) {
    md.push(`| ${r.published_bj.slice(5, 16)} | ${r.hasImage ? "图+文" : "纯文"} (${r.category}) | **${r.views.toLocaleString()}** | ${r.likes}/${r.comments}/${r.shares} | ${r.snippet}… | [查看](${r.webLink}) |`);
  }
  md.push("");
}

if (w6.length) {
  md.push("## 3. 近 6 小时逐条明细");
  md.push(`| 时间 (BJ) | 形态 | 字数 | 阅读 | 赞/评/转 | 风控 | 摘要 | 链接 |`);
  md.push(`|---|---|---:|---:|---:|---|---|---|`);
  for (const r of w6) {
    md.push(`| ${r.published_bj.slice(5, 16)} | ${r.hasImage ? "图+文" : "纯文"} | ${r.len} | **${r.views.toLocaleString()}** | ${r.likes}/${r.comments}/${r.shares} | ${r.factCheck} | ${r.snippet}… | [查看](${r.webLink}) |`);
  }
  md.push("");
}

md.push("## 4. RSI 自动诊断与下个 6 小时调优");
if (s24.pending > 0) {
  md.push(`- ⚠️ **风控告警**：24h 内出现 ${s24.pending} 条 \`PENDING\`，建议检查间隔或适当拉长 \`min_gap_min\` 至 22–25 分钟。`);
} else {
  md.push(`- ✅ **风控健康**：24h 内 0 条 \`PENDING\`，当前发帖节拍与防重策略稳定。`);
}
if (s24.count < 40) {
  md.push(`- 📈 **产能提示**：近 24h 累计 ${s24.count} 条（目标 40–80 条超高质量/日），Autopilot 每 20 分钟自动触发将稳步拉升至 48–68 条/日。`);
} else if (s24.count >= 74) {
  md.push(`- 🛡️ **限额保护**：近 24h 已达 ${s24.count}/78，接近安全红线，后续自动限速保安全。`);
}
if (img24.count > 0 && txt24.count > 0 && img24.avgViews > txt24.avgViews * 1.4) {
  md.push(`- 🖼️ **配图增益显著**：带原创数据图均阅读 ${img24.avgViews.toLocaleString()} vs 纯文 ${txt24.avgViews.toLocaleString()}（${(img24.avgViews / Math.max(txt24.avgViews, 1)).toFixed(1)}x），继续保持每 5 条配 1 张实时雷达/榜单图。`);
}
if (bot3.length) {
  md.push(`- 🔍 **低流量样本观察（发布超 45 分钟后）**：最低阅读 ${bot3[0].views}（\`${bot3[0].category}\`），持续监控该类触发器表现。`);
}

const stamp = bjStamp(nowMs);
const mdText = md.join("\n") + "\n";
const jsonObj = { generated_at_bj: bjStr(nowMs) + " BJ", window_6h: s6, window_24h: s24, img24, txt24, top5, recent_6h: w6 };

fs.writeFileSync(path.join(REPORT_DIR, `report_${stamp}.md`), mdText);
fs.writeFileSync(path.join(REPORT_DIR, `report_${stamp}.json`), JSON.stringify(jsonObj, null, 2) + "\n");
fs.writeFileSync(path.join(REPORT_DIR, "LATEST_6H_REPORT.md"), mdText);
fs.writeFileSync(path.join(REPORT_DIR, "ISSUE_BODY.md"), mdText);

console.log(mdText);
console.log(`[SAVED] reports/report_${stamp}.md & reports/LATEST_6H_REPORT.md`);
