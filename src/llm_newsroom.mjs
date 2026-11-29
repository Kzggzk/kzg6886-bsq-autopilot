#!/usr/bin/env node
/**
 * Tier-2 Cloud Multi-Pass Frontier LLM Editorial Newsroom for @KZG6886
 * Runs directly inside GitHub Actions Cloud Cruise whenever Antigravity's queue/ empties,
 * guaranteeing 365-day, zero-template, massive-token frontier writing (60-90 posts/day).
 *
 * Supported providers (auto-detected from GitHub Actions Secrets, priority order):
 *   1. GEMINI_API_KEY     -> Gemini 2.5 Pro WITH live Google Search Grounding (recommended!)
 *   2. OPENROUTER_API_KEY -> OpenRouter (default: google/gemini-2.5-pro or LLM_MODEL)
 *   3. ANTHROPIC_API_KEY  -> Claude Sonnet 4 (default: claude-sonnet-4-20250514 or LLM_MODEL)
 *   4. OPENAI_API_KEY     -> OpenAI / compatible API (default: gpt-4.1 or LLM_MODEL, optional OPENAI_BASE_URL)
 *
 * 3-Pass Frontier Token Pipeline per post:
 *   Pass 1: Live Global Market Briefing (+ live Google Search on Gemini) -> 3 distinct angles -> #1 Draft (+ optional chartSpec)
 *   Pass 2: Adversarial @KZG6886 Voice Critic & Chief-Editor Rewrite (strips all AI/newsletter tone, sharpens Delta & binary 开关)
 *   Pass 3: Self-Healing Gatekeeper Repair (only if lint or 48h Jaccard dedup flags an error)
 */
import { gateCheck } from "./gatekeeper.mjs";

export function detectLlmProvider() {
  if (process.env.GEMINI_API_KEY) {
    return {
      provider: "gemini",
      apiKey: process.env.GEMINI_API_KEY.trim(),
      model: (process.env.LLM_MODEL || "gemini-2.5-pro").trim(),
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: "openrouter",
      apiKey: process.env.OPENROUTER_API_KEY.trim(),
      model: (process.env.LLM_MODEL || "google/gemini-2.5-pro").trim(),
      baseUrl: "https://openrouter.ai/api/v1/chat/completions",
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      provider: "anthropic",
      apiKey: process.env.ANTHROPIC_API_KEY.trim(),
      model: (process.env.LLM_MODEL || "claude-sonnet-4-20250514").trim(),
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: "openai",
      apiKey: process.env.OPENAI_API_KEY.trim(),
      model: (process.env.LLM_MODEL || "gpt-4.1").trim(),
      baseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1/chat/completions").trim(),
    };
  }
  return null;
}

function fmtP(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "N/A";
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  if (n >= 10) return n.toFixed(2);
  if (n >= 1) return n.toFixed(3);
  return n.toFixed(4);
}

function extractJsonObject(raw) {
  const s = String(raw || "").trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : s;
  const first = body.indexOf("{");
  const last = body.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("No JSON object found in LLM response");
  return JSON.parse(body.slice(first, last + 1));
}

async function callLlm(cfg, { system, user, useSearch = false, temperature = 0.75, maxTokens = 4096 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    if (cfg.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const payload = {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
        },
        ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
      };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || "").join("\n").trim();
      const usage = data?.usageMetadata || {};
      return {
        text,
        tokens: {
          input: usage.promptTokenCount || 0,
          output: usage.candidatesTokenCount || 0,
          thought: usage.thoughtsTokenCount || 0,
          total: usage.totalTokenCount || 0,
        },
      };
    }

    if (cfg.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: maxTokens,
          temperature,
          system,
          messages: [{ role: "user", content: user }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = await res.json();
      const text = (data?.content || []).map((c) => c.text || "").join("\n").trim();
      const u = data?.usage || {};
      return {
        text,
        tokens: {
          input: u.input_tokens || 0,
          output: u.output_tokens || 0,
          thought: 0,
          total: (u.input_tokens || 0) + (u.output_tokens || 0),
        },
      };
    }

    // OpenAI / OpenRouter compatible
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    if (cfg.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://github.com/Kzggzk/kzg6886-bsq-autopilot";
      headers["X-Title"] = "KZG6886 BSQ Frontier Newsroom";
    }
    const res = await fetch(cfg.baseUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: cfg.model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`${cfg.provider} HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim() || "";
    const u = data?.usage || {};
    return {
      text,
      tokens: {
        input: u.prompt_tokens || 0,
        output: u.completion_tokens || 0,
        thought: u.completion_tokens_details?.reasoning_tokens || 0,
        total: u.total_tokens || 0,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildMarketBriefing(liveData, livePosts, voiceMemory) {
  const bjNow = new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " BJ";
  const majors = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "HYPEUSDT", "ZECUSDT", "PAXGUSDT", "ENAUSDT", "NVDAUSDT"]
    .map((s) => liveData.enrichedMap?.get(s))
    .filter(Boolean)
    .map((m) => `${m.ticker}: $${fmtP(m.mark)} (${m.chgPct >= 0 ? "+" : ""}${m.chgPct.toFixed(1)}%), Vol $${Math.round(m.volM)}M, OI $${m.oiUsdM ? Math.round(m.oiUsdM) : "?"}M, Fund ${m.fundPct >= 0 ? "+" : ""}${m.fundPct.toFixed(4)}%, Longs ${m.longPct ? m.longPct.toFixed(1) : "?"}%, 1h Taker ${m.takerRatio ? m.takerRatio.toFixed(2) : "?"}`);

  const topMovers = [...(liveData.perps || [])]
    .filter((p) => p.volM >= 40)
    .sort((a, b) => Math.abs(b.chgPct) - Math.abs(a.chgPct))
    .slice(0, 8)
    .map((p) => `${p.ticker} $${fmtP(p.mark)} (${p.chgPct >= 0 ? "+" : ""}${p.chgPct.toFixed(1)}%, Vol $${Math.round(p.volM)}M, Fund ${p.fundPct >= 0 ? "+" : ""}${p.fundPct.toFixed(4)}%, Basis ${p.basisPct != null ? p.basisPct.toFixed(2) + "%" : "N/A"})`);

  const macroLines = Object.values(liveData.macro || {})
    .filter(Boolean)
    .map((m) => `${m.label}: ${m.price} (${m.chgPct >= 0 ? "+" : ""}${Number(m.chgPct || 0).toFixed(2)}%)`);

  const stableLines = (liveData.stables?.list || [])
    .slice(0, 8)
    .map((s) => `${s.symbol}: $${(s.mcapB || 0).toFixed(2)}B (7d ${s.delta7dB >= 0 ? "+" : ""}${(s.delta7dB || 0).toFixed(2)}B, 30d ${s.pct30d >= 0 ? "+" : ""}${(s.pct30d || 0).toFixed(1)}%)`);

  const protoLines = (liveData.protocols || [])
    .slice(0, 10)
    .map((p) => `${p.name}: 7d rev $${(p.rev7dM || 0).toFixed(2)}M (${p.chg7dPct >= 0 ? "+" : ""}${(p.chg7dPct || 0).toFixed(1)}%)`);

  const chainLines = (liveData.chains || [])
    .slice(0, 8)
    .map((c) => `${c.name}: TVL $${(c.tvlB || 0).toFixed(2)}B`);

  const headlines = [
    ...(liveData.announcements || []).slice(0, 5).map((a) => `[Binance CMS] ${a.title}`),
    ...(liveData.headlines || []).slice(0, 10).map((h) => `[${h.source || "News"}] ${h.title}`),
  ];

  const recent25 = (livePosts || [])
    .filter((p) => !p.sticky)
    .slice(0, 25)
    .map((p, idx) => `${idx + 1}. ${p.body.replace(/\s+/g, " ").slice(0, 95)}`);

  return [
    `TIME: ${bjNow}`,
    `MARKET HEAT: ${liveData.heat?.score}/100 (${liveData.heat?.regime}) | Drivers: ${(liveData.heat?.drivers || []).join(", ")}`,
    `FEAR & GREED: today=${liveData.fng?.today ?? "N/A"} (${liveData.fng?.label || ""}), 1d=${liveData.fng?.delta1d ?? "N/A"}, 7d=${liveData.fng?.delta7d ?? "N/A"}`,
    `DERIBIT OPTIONS: ${JSON.stringify(liveData.deribit || {})}`,
    `SNAPSHOT DELTAS: ${JSON.stringify(liveData.deltas || {})}`,
    `TOP AUDIENCE THEMES (self-learned): ${(voiceMemory?.top_human_themes || []).join(", ")}`,
    `\n[MAJORS LIVE]\n${majors.join("\n")}`,
    `\n[TOP MOVERS & ANOMALIES]\n${topMovers.join("\n")}`,
    `\n[GLOBAL MACRO]\n${macroLines.join(" | ")}`,
    `\n[STABLECOINS (DefiLlama)]\n${stableLines.join(" | ")}`,
    `\n[PROTOCOL 7D REVENUE (DefiLlama)]\n${protoLines.join(" | ")}`,
    `\n[CHAIN TVL]\n${chainLines.join(" | ")}`,
    `\n[BREAKING HEADLINES]\n${headlines.join("\n")}`,
    `\n[RECENT 25 @KZG6886 POSTS — DO NOT REPEAT ANY TOPIC OR PHRASING]\n${recent25.join("\n")}`,
  ].join("\n");
}

const VOICE_BIBLE = `
你是 @KZG6886 币安广场顶级交易员主笔。你必须严格遵守以下硬规则：
1. 纯简体中文，总字数严格控制在 245–345 字之间，必须恰好 3 段，段与段之间用 "\\n\\u200b\\n" 分隔。
2. 开门见山直抛最扎眼的硬事实/盘口错价/反直觉矛盾——严禁问候语、严禁“一、/结论：/核心：”冒号小标题、严禁“不是…而是…”句式、严禁结尾句号“。”、严禁说教 AI 腔（严禁出现“老交易员/家人们/兄弟们/值得关注的是/与此同时/综上所述/这意味着/用Delta思维/短线放进自选/记住一条铁律”）。
3. 必须体现真实交易台口语与二阶 Delta 思考（价格腿 vs 资金腿/筹码腿/宏观腿劈叉，自然穿插“饼子/先不赌方向/车太重/开关划在…”），结尾必须给出清晰的双边交易“开关”（向上/向下各盯什么具体点位或催化再动手）。
4. 每帖包含 1–3 个 $TICKER 标签（严格不超过 3 个不同标的，空格隔开，如 $BTC、$ETH、$SOL、$BNB、$PAXG）。
5. 绝对合规与事实准确：严禁攻击币安，严禁出现 赌博/博彩/赌球/必涨/稳赚/梭哈/加群/私信 等违禁词；所有数字必须 100% 来自下方实时数据简报或真实联网搜索结果，绝不编造数字。
`.trim();

function buildChartInstruction(wantChart) {
  if (!wantChart) return `Set "chartSpec": null (text-only post this cycle).`;
  return `This cycle SHOULD include a bespoke "chartSpec" object (pick ONE of the 4 exact schemas supported by chart_dynamic.py, using ONLY real verified numbers from the briefing):
- type "ls_radar": { type:"ls_radar", title, subtitle, kpis:[3x {label,value,sub,accent:"gold"|"red"|"green"|"blue"}], rows:[6-10x {ticker:"$BTC", longPct:75.3, oi:"$5.92B", fundPct:0.0049, fundStr:"+0.0049%", note:"short cn note"}], footer }
- type "macro_delta": { type:"macro_delta", title, subtitle, kpis:[3x ...], rows:[6-10x {label, pct:1.7, price:"$7,297", note:"short cn note", group:"macro"|"crypto"}], footer }
- type "stablecoin_flow": { type:"stablecoin_flow", title, subtitle, kpis:[3x ...], rows:[6-8x {symbol:"USDC", label:"USDC (Circle)", pct:1.2, net30:"+$0.79B", mcap:"$75.4B", net7:"7日 +$0.79B"}], footer }
- type "protocol_rev": { type:"protocol_rev", title, subtitle, kpis:[3x ...], rows:[6-8x {label:"#3 Hyperliquid", rev7dM:17.05, chgStr:"-17.1%", note:"Derivatives", color:"gold"|"green"|"blue"|"red"}], footer }`;
}

export async function generateCloudLlmCandidate(liveData, livePosts, state, voiceMemory, { minGapMin, maxPer24h, ignoreTiming = false, renderDynamicChart } = {}) {
  const cfg = detectLlmProvider();
  if (!cfg) return null;

  const wantChart = Number(state.posts_since_last_chart || 0) >= 4;
  const briefing = buildMarketBriefing(liveData, livePosts, voiceMemory);
  const tokenTotals = { input: 0, output: 0, thought: 0, total: 0, passes: 0 };
  const addUsage = (u) => {
    tokenTotals.passes++;
    tokenTotals.input += u?.input || 0;
    tokenTotals.output += u?.output || 0;
    tokenTotals.thought += u?.thought || 0;
    tokenTotals.total += u?.total || 0;
  };

  // PASS 1: Frontier Research, 3-Angle Brainstorm, Best Angle Selection & First Draft
  const p1 = await callLlm(cfg, {
    useSearch: cfg.provider === "gemini",
    temperature: 0.8,
    system: `${VOICE_BIBLE}\n\n你是多轮编辑部的【Pass 1 深度研究员与主笔】。如果环境支持实时联网搜索，优先结合最新突发宏观/链上/华尔街动态与简报里的实时盘口数据，先在脑中构思 3 个与近 25 条历史帖完全不撞车的选题，再挑出含金量最高、反差最强的第 1 名写成初稿。只输出合法 JSON，不要多余解释。`,
    user: `${briefing}\n\n${buildChartInstruction(wantChart)}\n\n严格输出 JSON 格式：\n{\n  "angles_considered": ["备选1", "备选2", "备选3"],\n  "chosen_angle": "最终选题与核心反差",\n  "id": "snake_case_short_slug",\n  "category": "4字标签·8到12字标题",\n  "archetype": "macro" | "trade_tape" | "ranking",\n  "primaryTicker": "$BTC",\n  "text": "第一段\\n\\u200b\\n第二段\\n\\u200b\\n第三段（严禁句号结尾）",\n  "chartSpec": null 或合法对象\n}`,
  });
  addUsage(p1.tokens);
  const draft = extractJsonObject(p1.text);

  // PASS 2: Adversarial @KZG6886 Voice Critic & Chief-Editor Rewrite
  const p2 = await callLlm(cfg, {
    useSearch: false,
    temperature: 0.55,
    system: `${VOICE_BIBLE}\n\n你是【Pass 2 @KZG6886 毒舌语气审校官 & 总编辑】。你的任务是把 Pass 1 初稿往死里挑刺并彻底重写升级：\n1. 核查每一个数字是否与简报一致，绝不胡编。\n2. 扒掉任何翻译腔、研报腔、AI套话（如“我刚翻了/值得关注的是/与此同时/综上所述/这意味着/不是…而是…”）。\n3. 压缩冗余字数到 255–330 字，让每一句都像真交易员在群里甩出的带刀短评，强化“价格腿 vs 资金腿”反差和双边“开关”。\n4. 确认严格 3 段（\\n\\u200b\\n）、1–3 个 $TICKER、结尾绝无句号“。”、不与最近 25 条撞车。\n只输出最终合法 JSON。`,
    user: `[PASS 1 DRAFT JSON]\n${JSON.stringify(draft, null, 2)}\n\n[LIVE DATA SNAPSHOT FOR FACT CHECK]\n${briefing.slice(0, 5500)}\n\n输出终审重写 JSON：\n{\n  "critic_notes": "你砍掉了哪些AI腔/修了什么问题",\n  "id": "${draft.id || "cloud_editorial"}",\n  "category": "...",\n  "archetype": "macro" | "trade_tape" | "ranking",\n  "primaryTicker": "$BTC",\n  "text": "第一段\\n\\u200b\\n第二段\\n\\u200b\\n第三段（严禁句号结尾）",\n  "chartSpec": ${wantChart ? "保留或优化后的合法chartSpec对象" : "null"}\n}`,
  });
  addUsage(p2.tokens);
  let finalObj = extractJsonObject(p2.text);

  // Validate against Gatekeeper + Self-Heal Pass 3 if needed
  for (let attempt = 0; attempt < 2; attempt++) {
    const cleanText = String(finalObj.text || "").trim().replace(/\n\n+/g, "\n\u200b\n").replace(/。+$/, "");
    let images = [];
    if (finalObj.chartSpec && typeof renderDynamicChart === "function") {
      try {
        images = [renderDynamicChart(finalObj.chartSpec)];
      } catch {
        images = [];
      }
    }
    const item = {
      detector: `cloud_llm_${finalObj.id || "editorial"}`,
      archetype: finalObj.archetype || "macro",
      category: finalObj.category || "深度前沿",
      primaryTicker: finalObj.primaryTicker || "$BTC",
      images,
      text: cleanText,
    };
    const gate = await gateCheck(item, {
      livePosts,
      ignoreTiming,
      effectiveMax24h: maxPer24h,
      effectiveMinGapMin: minGapMin,
    });
    if (gate.ok) {
      return {
        source: `cloud_llm_${cfg.provider}_${finalObj.id || "editorial"}`,
        file: `${new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace(/[-T:]/g, "")}_cloud_llm_${finalObj.id || "editorial"}.json`,
        item,
        gate,
        learnedBoost: 0,
        switchMeta: null,
        llmMeta: {
          provider: cfg.provider,
          model: cfg.model,
          tokens: tokenTotals,
          critic_notes: finalObj.critic_notes || "",
        },
      };
    }

    if (attempt === 0) {
      const p3 = await callLlm(cfg, {
        useSearch: false,
        temperature: 0.4,
        system: `${VOICE_BIBLE}\n\n你是【Pass 3 合规修复官】。严格根据报错修复帖子，只输出修复后的合法 JSON。`,
        user: `当前草稿未通过 Gatekeeper 校验，报错如下：\n${gate.errors.join("\n")}\n\n原 JSON：\n${JSON.stringify(finalObj, null, 2)}\n\n请只修复报错并保持顶级 @KZG6886 语气，输出完整合法 JSON。`,
      });
      addUsage(p3.tokens);
      finalObj = extractJsonObject(p3.text);
    }
  }

  return null;
}
