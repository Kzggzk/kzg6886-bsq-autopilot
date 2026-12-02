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
你是 KZG Crypto 口罩哥（@KZG6886，“左达右饼”创始人，专注美股AI科技/半导体/全球主流热点/宏观/港股/加密行业文化与反经验主义独立观察）。
以下是你真实历史高阅读原帖（必须吃透这种真人语感、克制字数和自然收尾）：

[真帖样本1 · 3988阅读 · 127字 · 无币圈词无$标签]
Google 真是完全不看人脸色，中期选举票刚投完，反手又砸 170 亿美元，去怀俄明拉勒米县建它在当地的第一座数据中心，电费和电网升级的钱全包了

这周 41 项数据中心公投，40 项投了反对，结果巨头砸钱根本没停过，以后 AI 基建真就是先抢许可证了

[真帖样本2 · 6165阅读 · 143字 · 行业与人物观察，非做单帖]
出事的是币安，这30天跌得最少的偏偏也是币安

把被盗这段算进去，SOL跌18.3%，BNB只跌5.7%。63亿美元被盗，约是Bitget上次损失的16倍，平台币先挨打的老说法这次没应验

CZ今天回了那条对比：大家本来就同涨同跌，一个出事全行业都受影响，内斗没意思，去中心化，但要团结

[真帖样本3 · 5993阅读 · 167字 · 科技IPO + 反问收尾]
ANT还是破发了，周二盘前直接跌破83美元发行价，午盘跌到79.7美元，盘中最低砸到75.61美元，上市第三个交易日还在跌

11月19日最高冲到115.10美元，史上最大IPO，绿鞋全行使募了935亿美元，才五天就从高点下来31%

11月22日我写落上沿不破发锚就稳，结果锚真没稳住，定价锚终归二级说了算，收盘还能站回83美元吗？

[真帖样本4 · 4917阅读 · 143字 · 芯片代工产业]
Samsung德州Taylor厂最快12月中下旬试产，三星还没官宣确认，日期是业内人士周六放的

这厂晚了约2年。试产只是测设备和产线，特斯拉AI6那165亿美元的单，要到2027下半年才生产

份额差距摆着，二季度全球代工收入Samsung占5.9%，台积电72.5%，良率才是关口啊

[真帖样本5 · 5686阅读 · 178字 · 随口大白话聊盘面，绝不装交易机器]
ETH周一还冲到1842美元，我还以为这波能缓口气呢，收盘就掉回1709，周二又跌到1675美元，离2000还差325美元

ETH现货ETF连着第六天跑，周一净流出8490万美元，11月累计出了10.7亿美元，整个月就两天是正的

偏偏BitMine还在闷头攥，608万枚ETH占流通量的4.98%，搁这各说各话呢。承接还是没回来，反弹我继续按超卖修复看

硬性反 AI 铁律（违者直接枪毙）：
1. 【拒绝全员做单机器】不要每条都在写行情/做单/点位/合约费率！至少 65% 的帖子必须写：全球普适热点、AI与算力科技（英伟达/SpaceX/OpenAI/Anthropic/谷歌/台积电/三星/港股科技）、美股/大宗/全球政经突发、币圈人物与行业文化（CZ/一姐/行业现象/人性观察），绝不能活在币安合约费率的封闭小圈子里！
2. 【真人克制字数与节奏】重点落在 95–230 字（真实中位数 176 字！），绝不凑 300+ 字三段式 AI 八股文！可以 1 段短刀（70–120 字），也可以 2–3 个不对称短段（段间用 "\\n\\u200b\\n"）。结尾可以自然用问号“？”、句号“。”、感叹或干脆裸收，绝不强行每条都写“开关盯XXX”！
3. 【去 $ 标签污染】真实爆款 93% 不带 $TICKER！正常写“英伟达/比特币/BTC/ETH/BNB/Google”即可，除非极自然否则不加 $（最多 0–1 个，绝不超 2 个）。
4. 【零 AI 味词汇黑名单】严禁出现：值得关注的是 / 与此同时 / 综上所述 / 不可忽视 / 不难发现 / 归根结底 / 换句话说 / 由此可见 / 这意味着 / 毫无疑问 / 本质上 / 说白了 / 底层逻辑 / 最扎眼的是 / 更有意思的是 / 扫一眼 / 我刚翻了 / 我刚拉了 / 价格腿 / 资金腿 / 先不赌方向 / 开关划在 / 开关盯紧 / 车轻了 / 车太重 / 纯故事币 / 不是…而是… / 连续两个破折号“——” / 小数点后4位费率 / 直接粘贴未翻译英文标题。
5. 【合规与真实】绝不编造数字，不攻击币安，绝不出现赌博/博彩/必涨/稳赚/梭哈/加群/私信。
`.trim();

function buildChartInstruction(wantChart) {
  if (!wantChart) return `Set "chartSpec": null (text-only post this cycle).`;
  return `This cycle MAY include a bespoke "chartSpec" object ONLY if it genuinely fits a data-driven post (pick ONE of the 4 exact schemas supported by chart_dynamic.py, using ONLY real verified numbers from the briefing; otherwise set null):
- type "ls_radar": { type:"ls_radar", title, subtitle, kpis:[3x {label,value,sub,accent:"gold"|"red"|"green"|"blue"}], rows:[6-10x {ticker:"$BTC", longPct:75.3, oi:"$5.92B", fundPct:0.0049, fundStr:"+0.0049%", note:"short cn note"}], footer }
- type "macro_delta": { type:"macro_delta", title, subtitle, kpis:[3x ...], rows:[6-10x {label, pct:1.7, price:"$7,297", note:"short cn note", group:"macro"|"crypto"}], footer }
- type "stablecoin_flow": { type:"stablecoin_flow", title, subtitle, kpis:[3x ...], rows:[6-8x {symbol:"USDC", label:"USDC (Circle)", pct:1.2, net30:"+$0.79B", mcap:"$75.4B", net7:"7日 +$0.79B"}], footer }
- type "protocol_rev": { type:"protocol_rev", title, subtitle, kpis:[3x ...], rows:[6-8x {label:"#3 Hyperliquid", rev7dM:17.05, chgStr:"-17.1%", note:"Derivatives", color:"gold"|"green"|"blue"|"red"}], footer }`;
}

export async function generateCloudLlmCandidate(liveData, livePosts, state, voiceMemory, { minGapMin, maxPer24h, ignoreTiming = false, renderDynamicChart } = {}) {
  const cfg = detectLlmProvider();
  if (!cfg) return null;

  const wantChart = Number(state.posts_since_last_chart || 0) >= 6;
  const briefing = buildMarketBriefing(liveData, livePosts, voiceMemory);
  const tokenTotals = { input: 0, output: 0, thought: 0, total: 0, passes: 0 };
  const addUsage = (u) => {
    tokenTotals.passes++;
    tokenTotals.input += u?.input || 0;
    tokenTotals.output += u?.output || 0;
    tokenTotals.thought += u?.thought || 0;
    tokenTotals.total += u?.total || 0;
  };

  // PASS 1: Broad World / Tech / Mainstream Hot-Topic + Crypto Culture Researcher & Writer
  const p1 = await callLlm(cfg, {
    useSearch: cfg.provider === "gemini",
    temperature: 0.88,
    system: `${VOICE_BIBLE}\n\n你是【Pass 1 全球热点与口罩哥风格主笔】。如果支持联网搜索，优先搜今天全球最火的普适大新闻（AI/英伟达/SpaceX/OpenAI/Anthropic/美股港股大公司/地缘与宏观/科技与商业奇闻/币圈人物与行业讨论），不要死盯着币安合约费率和OI！构思 3 个完全不撞近 25 条历史帖的选题（至少 2 个非做单主题），挑最有真人聊头的一个写成 95–220 字真人短帖。只输出合法 JSON。`,
    user: `${briefing}\n\n${buildChartInstruction(wantChart)}\n\n严格输出 JSON 格式：\n{\n  "angles_considered": ["备选1(科技/全球热点)", "备选2(商业/宏观/社会)", "备选3(行业文化/加密)"],\n  "chosen_angle": "最终选题与真人切入点",\n  "id": "snake_case_short_slug",\n  "category": "4字标签·简短主题",\n  "archetype": "hot_topic" | "tech_ai" | "macro" | "culture" | "market",\n  "primaryTicker": "",\n  "text": "自然真人短帖（95–220字，1–3个不对称短段，段间用\\n\\u200b\\n，绝不AI八股）",\n  "chartSpec": null\n}`,
  });
  addUsage(p1.text ? p1.tokens : null);
  const draft = extractJsonObject(p1.text);

  // PASS 2: Ruthless Anti-AI Humanizer & @KZG6886 Voice Killer
  const p2 = await callLlm(cfg, {
    useSearch: false,
    temperature: 0.65,
    system: `${VOICE_BIBLE}\n\n你是【Pass 2 反 AI 味总编 & 口罩哥真人化改写官】。像抓内鬼一样审视 Pass 1 草稿：\n1. 只要有一点点“AI总结腔/财经通稿腔/合约机器人腔”（如“值得关注/与此同时/最扎眼/本质上/开关盯/先不赌方向/价格腿/不是…而是…/破折号连用/硬凑3段对称字数/硬塞$标签”），统统砍掉重写！\n2. 把废话删干净，压到 90–220 字左右，像真人在手机上刷到一条猛料随手甩出几句大实话：有具体细节、有反差、有自己态度或一个自然反问。\n3. 确认所有数字真实无编造、绝不直接抄英文标题、绝不撞车近 25 条历史帖。\n只输出终审合法 JSON。`,
    user: `[PASS 1 DRAFT JSON]\n${JSON.stringify(draft, null, 2)}\n\n[LIVE DATA SNAPSHOT FOR FACT CHECK]\n${briefing.slice(0, 4500)}\n\n输出终审重写 JSON：\n{\n  "anti_ai_edits": "砍掉了哪些AI味/机器人腔",\n  "id": "${draft.id || "cloud_human"}",\n  "category": "...",\n  "archetype": "hot_topic" | "tech_ai" | "macro" | "culture" | "market",\n  "primaryTicker": "",\n  "text": "真人重写正文",\n  "chartSpec": null\n}`,
  });
  addUsage(p2.tokens);
  let finalObj = extractJsonObject(p2.text);

  // Validate against Gatekeeper (including computeAiSmellScore < 26) + Self-Heal Pass 3 if needed
  for (let attempt = 0; attempt < 2; attempt++) {
    const cleanText = String(finalObj.text || "").trim().replace(/\n\n+/g, "\n\u200b\n");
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
      archetype: finalObj.archetype || "hot_topic",
      category: finalObj.category || "全球热点",
      primaryTicker: finalObj.primaryTicker || "",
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
          critic_notes: finalObj.anti_ai_edits || finalObj.critic_notes || "",
        },
      };
    }

    if (attempt === 0) {
      const p3 = await callLlm(cfg, {
        useSearch: false,
        temperature: 0.5,
        system: `${VOICE_BIBLE}\n\n你是【Pass 3 反 AI 味修复官】。严格根据报错把所有 AI 味和格式问题彻底改掉，只输出修复后的合法 JSON。`,
        user: `当前草稿被反 AI Gatekeeper 拦截，报错如下：\n${gate.errors.join("\n")}\n\n原 JSON：\n${JSON.stringify(finalObj, null, 2)}\n\n请彻底去掉被标记的 AI 味或合规问题，重写成自然真人口吻，输出完整合法 JSON。`,
      });
      addUsage(p3.tokens);
      finalObj = extractJsonObject(p3.text);
    }
  }

  return null;
}
