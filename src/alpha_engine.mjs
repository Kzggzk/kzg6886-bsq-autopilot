#!/usr/bin/env node
/**
 * 22-Detector @KZG6886 Authentic Voice + Global Situational Awareness + Delta-Thinking Alpha Engine (v3.1)
 * Modeled directly on @KZG6886's 5K-13K view corpus:
 *   - Cold-open verdict with hard numbers (zero preachy AI openers/closers)
 *   - "价格腿 vs 资金腿" Delta Thinking & colloquial desk skepticism
 *   - Crisp binary "开关" (if-then invalidation & re-pricing triggers)
 *   - Continuous thread callback via state.last_switch (switch_callback_verdict)
 *   - Self-learning priority boosts from ALL 120 live @KZG6886 posts
 */

const P = (...paras) => paras.join("\n\u200b\n");
const BSTOCK_BASES = new Set(["NVDA", "SOXL", "SOXS", "TSLA", "AAPL", "MSFT", "AMZN", "META", "GOOGL", "SNDK", "SKHYNIX", "SPCX", "XAU", "XAG", "XPT", "COST", "UVXY", "CRCL", "AMD", "MU", "INTC", "COIN", "MSTR", "PLTR", "QQQ", "SPY"]);

function fmtPrice(n) {
  if (!Number.isFinite(n)) return "0";
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  if (n >= 10) return n.toFixed(2);
  if (n >= 1) return n.toFixed(3);
  if (n >= 0.01) return n.toFixed(4);
  return n.toFixed(5);
}

function fmtUsdM(volM) {
  if (volM >= 100) return `${(volM / 100).toFixed(2)} 亿美元`;
  return `${Math.round(volM)}00 万美元`;
}

function fmtSigned(n, digits = 2, suffix = "%") {
  if (!Number.isFinite(n)) return "--";
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}${suffix}`;
}

function bjDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function bjHM() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 16);
}

function bjHour() {
  return (new Date().getUTCHours() + 8) % 24;
}

function pick(arr, seed) {
  return arr[Math.abs(seed) % arr.length];
}

function safeCategory(cat) {
  return String(cat || "链上协议").replace(/gambl|bet|casino|prediction/gi, "预测市场").slice(0, 14);
}

function summarizeHeadlineZh(h) {
  const t = h.title || "";
  if (/dow|s&p 500|nasdaq|stock|wall street/i.test(t)) return `华尔街刚甩出一条新盘面：“${t.slice(0, 62)}”`;
  if (/gdp|cpi|pce|fed|inflation|tariff|trump|rate/i.test(t)) return `宏观这边刚冒出新变量：“${t.slice(0, 62)}”`;
  if (/bitcoin|btc|death cross|etf|crypto/i.test(t)) return `海外加密头版都在炒这条：“${t.slice(0, 62)}”`;
  return `外盘刚刷到一条消息：“${t.slice(0, 62)}”`;
}

/**
 * Generate ranked candidate posts from live global + market data snapshot.
 * Applies self-learned boosts from voiceMemory (all 120 live @KZG6886 posts).
 */
export function generateCandidates(data, state = {}, voiceMemory = {}) {
  const candidates = [];
  const seed = Number(state.variant_cursor || 0) + new Date().getUTCHours() * 3 + Math.floor(new Date().getUTCMinutes() / 15);
  const { perps, enrichedMap, stables, protocols, chains, macro = {}, fng, globalCrypto, deribit = {}, announcements = [], headlines = [], deltas, heat } = data;
  const wantChart = Number(state.posts_since_last_chart || 0) >= 3;
  const boosts = voiceMemory?.detector_boosts || {};

  const btc = enrichedMap.get("BTCUSDT");
  const eth = enrichedMap.get("ETHUSDT");
  const sol = enrichedMap.get("SOLUSDT");
  const bnb = enrichedMap.get("BNBUSDT");
  const xrp = enrichedMap.get("XRPUSDT");
  const hype = enrichedMap.get("HYPEUSDT");
  const paxg = enrichedMap.get("PAXGUSDT");
  const nvda = enrichedMap.get("NVDAUSDT") || perps.find((x) => x.symbol === "NVDAUSDT");

  // =========================================================================
  // #0 SIGNATURE @KZG6886 SWITCH CALLBACK DETECTOR (9K-13K view DNA!)
  // =========================================================================
  const sw = state.last_switch;
  if (sw && sw.symbol && sw.ts && sw.levelHigh && sw.levelLow) {
    const ageH = (Date.now() - Date.parse(sw.ts)) / 3600000;
    const live = enrichedMap.get(sw.symbol);
    if (live && ageH >= 1.2 && ageH <= 12) {
      const brokeUp = live.mark >= sw.levelHigh;
      const brokeDn = live.mark <= sw.levelLow;
      const moveFromRef = sw.refPrice ? ((live.mark - sw.refPrice) / sw.refPrice) * 100 : 0;
      if (brokeUp || brokeDn || Math.abs(moveFromRef) >= 1.2) {
        const verdict = brokeUp
          ? `前面留的开关先兑现了一半：${live.ticker} 已经顶过 ${fmtPrice(sw.levelHigh)}，现价 ${fmtPrice(live.mark)}（较当时 ${fmtSigned(moveFromRef)}）`
          : brokeDn
            ? `前面留的开关今天给答案了：${live.ticker} 还是没守住 ${fmtPrice(sw.levelLow)}，直接掉到 ${fmtPrice(live.mark)}（较当时 ${fmtSigned(moveFromRef)}）`
            : `前面留的开关还在磨：${live.ticker} 在 ${fmtPrice(sw.levelLow)}–${fmtPrice(sw.levelHigh)} 里来回晃，现价 ${fmtPrice(live.mark)}（较当时 ${fmtSigned(moveFromRef)}）`;
        const flowCheck = live.takerRatio !== null
          ? `但把资金那条腿翻出来看，1h 主动买卖比 ${live.takerRatio.toFixed(2)}、资金费率 ${fmtSigned(live.fundPct, 4)}、多头账户 ${live.longPct?.toFixed(1) ?? "--"}%，${brokeUp && live.takerRatio < 1.0 ? "价格先弹、资金没跟的老毛病还在，我先不跟着嗨" : brokeDn ? "承接还是没回来，下面区间得重新计价" : "多空还在搁这各说各话"}`
          : `眼下资金费率 ${fmtSigned(live.fundPct, 4)}、合约 OI ${live.oiUsdM ? fmtUsdM(live.oiUsdM) : "--"}，承接真伪还没彻底摊牌`;
        candidates.push({
          detector: "switch_callback_verdict",
          archetype: "trade_tape",
          category: "开关复盘·前帖兑现追踪",
          primaryTicker: live.ticker,
          priority: brokeUp || brokeDn ? 97 : 88,
          switchMeta: { symbol: live.symbol, ticker: live.ticker, refPrice: live.mark, levelHigh: live.high, levelLow: live.low },
          text: P(
            verdict,
            flowCheck,
            `新开关重新划死：放量站稳 ${fmtPrice(live.high)} 才算第二条腿齐，收盘再破 ${fmtPrice(live.low)} 下面直接重新计价，没给答案前我先不赌方向`
          ),
        });
      }
    }
  }

  // =========================================================================
  // WORLD SITUATIONAL AWARENESS + KZG DELTA THINKING DETECTORS
  // =========================================================================

  // A1. Global Macro vs Crypto Cross-Asset Divergence (Chart-eligible: macro_delta!)
  if (btc && eth && macro.sp500 && macro.nasdaq) {
    const sp = macro.sp500;
    const nq = macro.nasdaq;
    const dj = macro.dow;
    const vix = macro.vix;
    const tnx = macro.us10y;
    const dxy = macro.dxy;
    const gold = macro.gold;
    const oil = macro.oil;
    const spread = Number((btc.chgPct - sp.chgPct).toFixed(2));
    const macroRows = [
      { label: "标普500 (SPX)", pct: sp.chgPct, price: fmtPrice(sp.price), note: `日内低点上来 ${fmtSigned(sp.offLowPct)}`, group: "macro" },
      { label: "纳指 (IXIC)", pct: nq.chgPct, price: fmtPrice(nq.price), note: `距日内高点 ${fmtSigned(nq.offHighPct)}`, group: "macro" },
      dj ? { label: "道指 (DJI)", pct: dj.chgPct, price: fmtPrice(dj.price), note: `蓝筹风险偏好温度计`, group: "macro" } : null,
      gold ? { label: "COMEX 黄金", pct: gold.chgPct, price: `$${fmtPrice(gold.price)}`, note: `避险资金锚`, group: "macro" } : null,
      oil ? { label: "WTI 原油", pct: oil.chgPct, price: `$${fmtPrice(oil.price)}`, note: `通胀预期先行指标`, group: "macro" } : null,
      nvda ? { label: "$NVDA 芯片锚", pct: nvda.chgPct, price: `$${fmtPrice(nvda.mark)}`, note: `币安合约 ${fmtUsdM(nvda.volM)}`, group: "macro" } : null,
      { label: "$BTC 饼子", pct: btc.chgPct, price: `$${fmtPrice(btc.mark)}`, note: `多头 ${btc.longPct?.toFixed(1) ?? "--"}% · OI $${btc.oiUsdM ? (btc.oiUsdM / 1000).toFixed(2) + "B" : "--"}`, group: "crypto" },
      { label: "$ETH 以太", pct: eth.chgPct, price: `$${fmtPrice(eth.mark)}`, note: `日内 ${fmtPrice(eth.low)}–${fmtPrice(eth.high)}`, group: "crypto" },
      sol ? { label: "$SOL 索拉纳", pct: sol.chgPct, price: `$${fmtPrice(sol.mark)}`, note: `高 Beta 弹性标的`, group: "crypto" } : null,
      bnb ? { label: "$BNB 平台锚", pct: bnb.chgPct, price: `$${fmtPrice(bnb.mark)}`, note: `相对抗跌度基准`, group: "crypto" } : null,
    ].filter(Boolean);

    const chartSpec = wantChart ? {
      type: "macro_delta",
      title: `全球跨资产实时 Delta 雷达：美股 vs 加密劈叉 ${fmtSigned(spread)}`,
      subtitle: `同步扫描美股三大指数 / 黄金 / 原油 / 芯片与主流币种 · ${bjDate()} ${bjHM()} BJ`,
      kpis: [
        { label: "恐惧贪婪指数 (7日变化)", value: fng ? `${fng.today} (${fng.label})` : "实时情绪", sub: fng ? `较昨日 ${fmtSigned(fng.delta1d, 0, "")} · 较7日前 ${fmtSigned(fng.delta7d, 0, "")}` : "情绪温度计", accent: fng && fng.today <= 25 ? "red" : "gold" },
        { label: "Deribit BTC 期权盘子", value: deribit.btc ? `$${deribit.btc.totalOiUsdB}B` : "--", sub: deribit.btc ? `Put/Call ${deribit.btc.pcRatio} · 看跌 ${deribit.btc.putOi.toLocaleString()} BTC` : "期权定价", accent: "blue" },
        { label: "全球加密总市值 / 市占率", value: globalCrypto ? `$${globalCrypto.mcapT}T (${fmtSigned(globalCrypto.chg24h)})` : "--", sub: globalCrypto ? `BTC 市占 ${globalCrypto.btcDom}% · ETH ${globalCrypto.ethDom}%` : "全网盘子", accent: globalCrypto && globalCrypto.chg24h >= 0 ? "green" : "red" },
      ],
      rows: macroRows,
      footer: `数据源：Yahoo Finance / Binance Futures / Deribit / Alternative.me (${bjDate()} ${bjHM()} BJ)`,
    } : null;

    const opener = spread <= -1.5
      ? `美股已经先走了，标普500 站上 ${fmtPrice(sp.price)}（${fmtSigned(sp.chgPct)}）${dj ? `、道指 ${fmtSigned(dj.chgPct)}` : ""}，饼子 $BTC 却还趴在 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct)}）`
      : spread >= 1.5
        ? `饼子 $BTC 报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct)}），直接甩开标普500（${fmtSigned(sp.chgPct)}）${spread.toFixed(1)} 个点，独立行情先跑出来了`
        : `外盘和加密今天走得贴身，标普500 报 ${fmtPrice(sp.price)}（${fmtSigned(sp.chgPct)}）、纳指 ${fmtSigned(nq.chgPct)}，$BTC 报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct)}）`;

    const macroTail = [
      vix ? `VIX ${vix.price.toFixed(1)}` : null,
      tnx ? `美债10Y ${tnx.price.toFixed(2)}%` : null,
      dxy ? `美元DXY ${dxy.price.toFixed(2)}` : null,
    ].filter(Boolean).join("、");

    const mid = spread <= -1.5
      ? `钱回来了但先回没包袱的资产，加密这边还在内部消化杠杆，跟美股劈叉 ${Math.abs(spread).toFixed(1)} 个点${macroTail ? `；外围 ${macroTail}` : ""}`
      : `外围 ${macroTail || "利率和美元"} 没给出单边破位信号，同期 $ETH 报 ${fmtPrice(eth.mark)}（${fmtSigned(eth.chgPct)}），强弱全写在盘面里`;

    candidates.push({
      detector: "world_macro_crypto_divergence",
      archetype: "macro",
      category: "全球宏观Delta·美股vs加密背离",
      primaryTicker: "$BTC",
      priority: (wantChart ? 99 : 91) + (Math.abs(spread) >= 2 ? 6 : 0),
      chartSpec,
      switchMeta: { symbol: "BTCUSDT", ticker: "$BTC", refPrice: btc.mark, levelHigh: btc.high, levelLow: btc.low },
      text: P(
        opener,
        mid,
        `开关很直白：$BTC 补涨站回 ${fmtPrice(btc.high)} 才算跟队成功，收盘跌破 ${fmtPrice(btc.low)} 那就是真掉队，顺手拿 $ETH（${fmtPrice(eth.mark)}）对照强弱就行`
      ),
    });
  }

  // A2. Deribit Options Positioning & Pain-Trade Delta
  if (deribit.btc && btc) {
    const db = deribit.btc;
    const de = deribit.eth;
    const skewRead = db.pcRatio >= 0.82
      ? `Put/Call 干到 ${db.pcRatio}，底下全是堆着的看跌对冲盘，真往下砸反而容易把防守盘砸成实值回补，我是没敢在底边追空`
      : db.pcRatio <= 0.60
        ? `Put/Call 压到 ${db.pcRatio}，看涨仓位明显偏挤，冲高不带量的话上沿会非常黏，反弹先按超卖修复看`
        : `Put/Call 卡在 ${db.pcRatio}，大资金手里双向保护都没撤，说明真金白银还不信单边能一口气走完`;
    candidates.push({
      detector: "deribit_options_pain_delta",
      archetype: "macro",
      category: "期权定价·Deribit痛点与对冲",
      primaryTicker: "$BTC",
      priority: 92,
      switchMeta: { symbol: "BTCUSDT", ticker: "$BTC", refPrice: btc.mark, levelHigh: btc.high, levelLow: btc.low },
      text: P(
        `Deribit 上 $BTC 期权总持仓堆到 $${db.totalOiUsdB}B（看涨 ${db.callOi.toLocaleString()} 枚、看跌 ${db.putOi.toLocaleString()} 枚）${db.topExpiry ? `，最大到期压在 ${db.topExpiry.code}（$${db.topExpiry.oiUsdB}B）` : ""}`,
        `${skewRead}${de ? `；$ETH 期权盘子同步报 $${de.totalOiUsdB}B（Put/Call ${de.pcRatio}）` : ""}`,
        `饼子现价 ${fmtPrice(btc.mark)}，开关放在日内两头：站稳 ${fmtPrice(btc.high)} 才看抛压卸完后的真突破，收盘跌破 ${fmtPrice(btc.low)} 下面直接重新计价`
      ),
    });
  }

  // A3. Fear & Greed Extreme vs Futures Positioning Divergence
  if (fng && btc && eth) {
    const isFear = fng.today <= 25;
    const isGreed = fng.today >= 72;
    const fngTrend = fng.delta7d < 0 ? `比 7 天前又掉了 ${Math.abs(fng.delta7d)} 点` : fng.delta7d > 0 ? `比 7 天前弹了 +${fng.delta7d} 点` : `跟 7 天前持平`;
    const posDivergence = isFear && btc.longPct && btc.longPct >= 62
      ? `我还寻思恐慌成这样多头早洗干净了呢，结果币安 $BTC 多头账户还占着 ${btc.longPct.toFixed(1)}%（$ETH ${eth.longPct?.toFixed(1) ?? "--"}%），嘴上极度恐慌、手里死扛多单，搁这各说各话呢`
      : isFear
        ? `币安 $BTC 资金费率同步压到 ${fmtSigned(btc.fundPct, 4)}，情绪和合约定价总算站到一边了，但恐慌泡得久不等于承接马上回来`
        : isGreed
          ? `情绪热到高位，币安 $BTC 多头账户 ${btc.longPct?.toFixed(1) ?? "--"}%、费率 ${fmtSigned(btc.fundPct, 4)}，我总觉得这个位置追高还是虚`
          : `情绪落回 ${fng.today} 中性偏冷区，币安 $BTC 合约 OI ${btc.oiUsdM ? fmtUsdM(btc.oiUsdM) : "--"}、多头 ${btc.longPct?.toFixed(1) ?? "--"}%，眼下拼的是筹码谁先松手`;
    candidates.push({
      detector: "fng_extreme_positioning_delta",
      archetype: "macro",
      category: "情绪vs仓位背离·Delta体检",
      primaryTicker: "$BTC",
      priority: (isFear || isGreed) ? 93 : 82,
      switchMeta: { symbol: "BTCUSDT", ticker: "$BTC", refPrice: btc.mark, levelHigh: btc.high, levelLow: btc.low },
      text: P(
        `恐惧贪婪指数掉到 ${fng.today}（${fng.label}），较昨天 ${fmtSigned(fng.delta1d, 0, "")}、${fngTrend}${globalCrypto ? `；全网加密总市值 $${globalCrypto.mcapT}T（24h ${fmtSigned(globalCrypto.chg24h)}），BTC 市占 ${globalCrypto.btcDom}%` : ""}`,
        posDivergence,
        `开关没变：币安 $BTC 守住 ${fmtPrice(btc.low)} 且主动买盘回来，反弹才不是用来卖的；破了 ${fmtPrice(btc.low)} 我先不赌底`
      ),
    });
  }

  // A4. True Snapshot-to-Snapshot ΔOI / ΔFunding / ΔPrice Coil Detector
  if (deltas && deltas.items.length >= 2) {
    const byOiDelta = [...deltas.items]
      .filter((x) => x.dOiUsdM !== null && Math.abs(x.dOiUsdM) >= 8)
      .sort((a, b) => Math.abs(b.dOiUsdM) - Math.abs(a.dOiUsdM));
    const topCoil = byOiDelta[0] || [...deltas.items].sort((a, b) => Math.abs(b.dPricePct) - Math.abs(a.dPricePct))[0];
    if (topCoil && (Math.abs(topCoil.dOiUsdM || 0) >= 8 || Math.abs(topCoil.dPricePct) >= 0.45)) {
      const oiDir = topCoil.dOiUsdM !== null
        ? `合约 OI 净${topCoil.dOiUsdM >= 0 ? "增" : "减"} ${Math.abs(topCoil.dOiUsdM).toFixed(1)}M 美元（${fmtSigned(topCoil.dOiPct)}）`
        : `资金费率挪了 ${fmtSigned(topCoil.dFundBps, 1, " bps")}`;
      const diag = topCoil.dOiUsdM > 10 && Math.abs(topCoil.dPricePct) < 0.6
        ? `价格横在原地几乎没动，仓位先顶上去了——典型的新筹码憋大招，这种盘口一般不给温和走势，要出就是双向扫止损的针`
        : topCoil.dOiUsdM < -10
          ? `价格在晃但 OI 明显在撤，说明是平仓驱动不是增量资金进场，减仓拉出来的反弹持续性一向一般`
          : `价格和持仓一起加速，说明真有资金在切方向，顺着新增筹码走比逆着猜顶底省心`;
      const second = deltas.items.find((x) => x.symbol !== topCoil.symbol && x.dOiUsdM !== null);
      const enTop = enrichedMap.get(topCoil.symbol);
      candidates.push({
        detector: "oi_funding_snapshot_delta",
        archetype: "trade_tape",
        category: "盘口二阶Delta·实时OI变化量",
        primaryTicker: topCoil.ticker,
        priority: 92,
        text: P(
          `比 ${deltas.elapsedMin} 分钟前那份快照变动最扎眼的是 ${topCoil.ticker} ：价只动了 ${fmtSigned(topCoil.dPricePct)} 报 ${fmtPrice(topCoil.mark)}，${oiDir}`,
          `${diag}${second ? `；同期 ${second.ticker} 变动 ${fmtSigned(second.dPricePct)}（OI ${second.dOiUsdM >= 0 ? "+" : ""}${second.dOiUsdM.toFixed(1)}M）` : ""}`,
          `开关看 ${enTop ? `${fmtPrice(enTop.low)} 和 ${fmtPrice(enTop.high)}` : "这波蓄力区间两头"}：哪边放量破就认哪边，中间晃悠先当噪音看`
        ),
      });
    }
  }

  // A5. Intraday Reversal Delta: Price Leg vs Capital Flow Leg (Rotates across top 3 majors!)
  const majors = [btc, eth, sol, bnb, xrp, hype].filter(Boolean);
  const revRanked = [...majors].sort((a, b) => Math.max(b.offLowPct, Math.abs(b.offHighPct)) - Math.max(a.offLowPct, Math.abs(a.offHighPct)));
  const revPick = revRanked[seed % Math.min(3, revRanked.length)];
  if (revPick && (revPick.offLowPct >= 1.2 || Math.abs(revPick.offHighPct) >= 1.2)) {
    const reboundDominant = revPick.offLowPct >= Math.abs(revPick.offHighPct);
    const legCheck = revPick.takerRatio !== null
      ? (reboundDominant && revPick.takerRatio < 0.96
          ? `但我总觉得还是虚：价格那条腿确实弹回来了，资金那条腿压根没动——1h 主动买卖比才 ${revPick.takerRatio.toFixed(2)}，反弹先按空头回补加超卖修复看`
          : reboundDominant && revPick.takerRatio >= 1.05
            ? `这次难得两条腿对上了：1h 主动买卖比顶到 ${revPick.takerRatio.toFixed(2)}，资金费率还压在 ${fmtSigned(revPick.fundPct, 4)}，底下是真的有人在接`
            : `1h 主动买卖比压在 ${revPick.takerRatio.toFixed(2)}、资金费率 ${fmtSigned(revPick.fundPct, 4)}，抛压卸了不等于有人接，前高过不去大概率还得二次回踩`)
      : `当前资金费率 ${fmtSigned(revPick.fundPct, 4)}，多头账户占 ${revPick.longPct?.toFixed(1) ?? "--"}%，承接还没彻底表态`;
    candidates.push({
      detector: "intraday_reversal_delta_tape",
      archetype: "trade_tape",
      category: "日内反转体检·价格腿vs资金腿",
      primaryTicker: revPick.ticker,
      priority: 90,
      switchMeta: { symbol: revPick.symbol, ticker: revPick.ticker, refPrice: revPick.mark, levelHigh: revPick.high, levelLow: revPick.low },
      text: P(
        `${revPick.ticker} 从日内低点 ${fmtPrice(revPick.low)} 拉回来 +${revPick.offLowPct.toFixed(1)}%，现价 ${fmtPrice(revPick.mark)}（24h ${fmtSigned(revPick.chgPct, 1)}），离日内高点 ${fmtPrice(revPick.high)} 还差 ${Math.abs(revPick.offHighPct).toFixed(1)}%`,
        legCheck,
        `开关很简单：放量站稳 ${fmtPrice(revPick.high)} 第二条腿才算齐，回踩破了 ${fmtPrice(revPick.low)} 这波反抽直接作废`
      ),
    });
  }

  // A6. Pro-Desk Relative Strength / Pair-Trade Spread Delta (Rotates across top 2 strong vs weak pairs!)
  const rvPool = [btc, eth, sol, bnb, xrp, hype].filter(Boolean);
  if (rvPool.length >= 4) {
    const sortedRv = [...rvPool].sort((a, b) => b.chgPct - a.chgPct);
    const strong = sortedRv[seed % 2];
    const weak = sortedRv[sortedRv.length - 1 - (Math.floor(seed / 2) % 2)];
    const spreadPct = strong.chgPct - weak.chgPct;
    if (spreadPct >= 1.2 && strong.symbol !== weak.symbol) {
      candidates.push({
        detector: "relative_strength_pair_delta",
        archetype: "ranking",
        category: "强弱配对Delta·多强空弱价差",
        primaryTicker: strong.ticker,
        priority: 87,
        text: P(
          `主流币今天弹得极不均匀，${strong.ticker} 跟 ${weak.ticker} 的 24h 强弱直接拉开 ${spreadPct.toFixed(1)} 个点，钱明显在挑没包袱的走`,
          `领跑的 ${strong.ticker} 报 ${fmtPrice(strong.mark)}（24h ${fmtSigned(strong.chgPct, 1)}，费率 ${fmtSigned(strong.fundPct, 4)}）；垫底的 ${weak.ticker} 报 ${fmtPrice(weak.mark)}（24h ${fmtSigned(weak.chgPct, 1)}，多头账户却还挤着 ${weak.longPct?.toFixed(1) ?? "--"}%）`,
          `大盘 $BTC 方向磨叽的时候，多 ${strong.ticker} 空 ${weak.ticker} 的价差比裸赌单边划算——只要 ${strong.ticker} 回踩不破 ${fmtPrice(strong.low)}，强弱分化大概率继续走`
        ),
      });
    }
  }

  // A7. Global Session Liquidity & Funding Settlement Clock Awareness
  if (btc && eth) {
    const hBj = bjHour();
    const utcH = new Date().getUTCHours();
    const utcM = new Date().getUTCMinutes();
    const nextSettleH = Math.ceil((utcH + utcM / 60) / 8) * 8;
    const minsToFunding = Math.round((nextSettleH - (utcH + utcM / 60)) * 60);
    const sessionName =
      hBj >= 20 || hBj < 4 ? "美盘主力换手时段"
      : hBj >= 15 && hBj < 20 ? "欧洲盘接棒、美股盘前定价窗口"
      : hBj >= 8 && hBj < 15 ? "亚洲盘时段"
      : "美盘尾盘切亚洲盘的低流动性真空期";
    const fundingNote = minsToFunding <= 90
      ? `离币安下一次 8 小时资金费率结算只剩约 ${minsToFunding} 分钟，高负费率和高正费率票在这个窗口最爱拉出平仓插针`
      : `眼下盘面热度 ${heat?.score ?? 50}/100（${heat?.drivers?.slice(0, 2).join(" / ") || "常规换手"}），$BTC 合约 OI 压在 ${btc.oiUsdM ? fmtUsdM(btc.oiUsdM) : "--"}、费率 ${fmtSigned(btc.fundPct, 4)}`;
    candidates.push({
      detector: "session_liquidity_clock_delta",
      archetype: "macro",
      category: "交易时段钟·流动性与结算窗口",
      primaryTicker: "$BTC",
      priority: minsToFunding <= 75 ? 90 : 80,
      text: P(
        `北京时间 ${bjHM()}，正卡在${sessionName}：饼子 $BTC 报 ${fmtPrice(btc.mark)}（日内振幅 ${btc.low > 0 ? (((btc.high - btc.low) / btc.low) * 100).toFixed(1) : "--"}%），$ETH 报 ${fmtPrice(eth.mark)}`,
        fundingNote,
        `薄流动性时段走出来的假突破我一般先打引号，真方向等换手放出来再认：上沿 ${fmtPrice(btc.high)}、下沿 ${fmtPrice(btc.low)}`
      ),
    });
  }

  // A8. Official Binance Announcement / Structural Catalyst Alpha
  if (announcements.length >= 1 && bnb && btc) {
    const ann = announcements[seed % Math.min(2, announcements.length)];
    candidates.push({
      detector: "binance_official_event_alpha",
      archetype: "macro",
      category: "币安官方异动·流动性事件解读",
      primaryTicker: "$BNB",
      priority: ann.ageH <= 6 ? 94 : 84,
      text: P(
        `币安官方 ${ann.ageH <= 1 ? "刚刚" : `${ann.ageH} 小时前`}发了条新公告（${ann.catalog}）：“${ann.title.slice(0, 68)}”`,
        `盘口暂时还没过度定价：$BNB 现报 ${fmtPrice(bnb.mark)}（24h ${fmtSigned(bnb.chgPct, 1)}，费率 ${fmtSigned(bnb.fundPct, 4)}），$BTC 报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct, 1)}）`,
        `这类平台动作真正值钱的是资金流向变化——接下来 1 到 4 小时盯紧相关板块和 $BNB 的成交量跟 OI 能不能放大，没放量就先按情绪噪音处理`
      ),
    });
  }

  // A9. World Macro & Crypto Breaking Headline Pro-Desk Take
  if (headlines.length >= 1 && btc) {
    const h = pick(headlines.slice(0, Math.min(6, headlines.length)), seed);
    const sp = macro.sp500;
    const gold = macro.gold;
    const macroRef = sp
      ? `标普500 报 ${fmtPrice(sp.price)}（${fmtSigned(sp.chgPct)}）${gold ? `、黄金 ${fmtSigned(gold.chgPct)}` : ""}`
      : `${nvda ? `芯片锚 $NVDA 报 ${fmtPrice(nvda.mark)}（${fmtSigned(nvda.chgPct, 1)}）` : `全网总市值 $${globalCrypto?.mcapT ?? "--"}T`}${paxg ? `、黄金 $PAXG ${fmtSigned(paxg.chgPct, 2)}` : ""}`;
    candidates.push({
      detector: "world_headline_desk_take",
      archetype: "macro",
      category: "全球头条交易台·预期差解读",
      primaryTicker: "$BTC",
      priority: h.ageH <= 5 ? 91 : 85,
      text: P(
        `${summarizeHeadlineZh(h)}（${h.source} · ${h.ageH <= 1 ? "刚刚" : `${h.ageH}h 前`}）`,
        `落到盘面上看定价才算数：${macroRef}，饼子 $BTC 现报 ${fmtPrice(btc.mark)}（24h ${fmtSigned(btc.chgPct, 1)}），恐惧贪婪指数还在 ${fng ? fng.today : "--"} 泡着`,
        `落地那一下的恐慌或兴奋从来不是方向——利好推不动 ${fmtPrice(btc.high)} 就是弱，利空砸不穿 ${fmtPrice(btc.low)} 才是真承接，出结果前先不猜`
      ),
    });
  }

  // A10. Perp vs Spot Basis Dislocation Radar (Rotates across top 5 basis spreads!)
  const basisList = [...perps]
    .filter((x) => x.basisPct !== null && x.volM >= 20 && Math.abs(x.basisPct) >= 0.35 && !BSTOCK_BASES.has(x.base))
    .sort((a, b) => Math.abs(b.basisPct) - Math.abs(a.basisPct));
  if (basisList.length >= 2) {
    const b1 = basisList[seed % Math.min(4, basisList.length)];
    const b2 = basisList[(seed + 1) % Math.min(4, basisList.length)];
    const isDiscount = b1.basisPct < 0;
    candidates.push({
      detector: "perp_spot_basis_arbitrage",
      archetype: "trade_tape",
      category: "期现基差劈叉·贴水升水套利",
      primaryTicker: b1.ticker,
      priority: Math.abs(b1.basisPct) >= 1.0 ? 91 : 84,
      text: P(
        `币安期现基差榜刷出明显错价：${b1.ticker} 永续报 ${fmtPrice(b1.mark)}、现货报 ${fmtPrice(b1.spot)}，期现${isDiscount ? "贴水" : "升水"}直接拉开到 ${fmtSigned(b1.basisPct)}`,
        `同期 24h 合约换手 ${fmtUsdM(b1.volM)}、资金费率 ${fmtSigned(b1.fundPct, 4)}；排在旁边的 ${b2.ticker} 基差也挂在 ${fmtSigned(b2.basisPct)}（24h ${fmtSigned(b2.chgPct, 1)}），合约盘和现货盘明显各玩各的`,
        `${isDiscount ? "深贴水说明合约空头砸得比现货狠，往往卡着逼空反抽赔率" : "高升水说明杠杆多头抢跑太急，现货不接棒随时回撤"}——开关盯紧 ${b1.ticker} 基差收敛前别逆着现货盘硬扛，低点锚定 ${fmtPrice(b1.low)}`
      ),
    });
  }

  // A11. Rotating High-Velocity Altcoin Momentum & Breakout Watch (Rotates #1-#8 active movers!)
  const hotAlts = [...perps]
    .filter((x) => !["BTC", "ETH", "SOL", "BNB"].includes(x.base) && !BSTOCK_BASES.has(x.base) && x.volM >= 35 && Math.abs(x.chgPct) >= 7)
    .sort((a, b) => b.volM - a.volM);
  if (hotAlts.length >= 2) {
    const a1 = hotAlts[seed % Math.min(8, hotAlts.length)];
    const isUp = a1.chgPct >= 0;
    const posCheck = isUp && a1.offHighPct <= -4
      ? `日内冲到 ${fmtPrice(a1.high)} 后已经吐回 ${Math.abs(a1.offHighPct).toFixed(1)}%，第一波追高盘正被挂在山坡上，现在去接力盈亏比很差`
      : isUp
        ? `现价贴在日内高点 ${fmtPrice(a1.high)} 下方 ${Math.abs(a1.offHighPct).toFixed(1)}% 附近强横盘，资金费率 ${fmtSigned(a1.fundPct, 4)}，多头还没明显松口`
        : `从日内低点 ${fmtPrice(a1.low)} 反抽了 +${a1.offLowPct.toFixed(1)}%，但资金费率 ${fmtSigned(a1.fundPct, 4)}，真承接还是死猫跳得看放量二次回踩`;
    candidates.push({
      detector: "altcoin_momentum_rotation",
      archetype: "trade_tape",
      category: "活跃异动轮动·山寨量价结构",
      primaryTicker: a1.ticker,
      priority: 88,
      text: P(
        `活跃换手榜里今天动静不小的还有 ${a1.ticker} ：24h ${fmtSigned(a1.chgPct, 1)} 报 ${fmtPrice(a1.mark)}，币安合约直接干出 ${fmtUsdM(a1.volM)} 成交额`,
        posCheck,
        `山寨高波动票开关只认两条线：放量站稳 ${fmtPrice(a1.high)} 才看第二段加速，跌破 ${fmtPrice(a1.low)} 直接放弃幻想`
      ),
    });
  }

  // =========================================================================
  // CORE 12 LIVE BINANCE + DEFILLAMA DETECTORS (KZG Tone v3.1 refined)
  // =========================================================================

  // 1. Extreme Negative Funding / Basis Dislocation (Rotates across top 4 negative-funding pairs!)
  const negSorted = [...perps].filter((x) => x.volM >= 18 && x.fundPct <= -0.06).sort((a, b) => a.fundPct - b.fundPct);
  if (negSorted.length >= 2) {
    const idxA = seed % Math.min(4, negSorted.length);
    const idxB = (idxA + 1) % Math.min(4, negSorted.length);
    const a = negSorted[idxA];
    const b = negSorted[idxB];
    const basisNote = a.basisPct !== null && Math.abs(a.basisPct) >= 0.5
      ? `，期现基差拉开到 ${a.basisPct.toFixed(2)}%`
      : `，24h 合约放量 ${fmtUsdM(a.volM)}`;
    candidates.push({
      detector: "neg_funding_basis",
      archetype: "trade_tape",
      category: "极端负费率·防逼空插针",
      primaryTicker: a.ticker,
      priority: Math.abs(a.fundPct) >= 0.25 ? 95 : 85,
      text: P(
        `币安合约资金费率榜刷出极端负值，${a.ticker} 直接跌穿 ${a.fundPct.toFixed(3)}%（现价 ${fmtPrice(a.mark)}，24h ${fmtSigned(a.chgPct, 1)}）${basisNote}`,
        `紧跟着的 ${b.ticker} 同样打到 ${b.fundPct.toFixed(3)}%（24h ${fmtSigned(b.chgPct, 1)}，成交 ${fmtUsdM(b.volM)}），空头正贴着高额费率排队往里挤`,
        `深负费率盘口在结算前最容易拉出暴力逼空针，想做空别硬扛费率——开关放在费率收敛或放量跌破日内低点 ${fmtPrice(a.low)}，这之前我宁可旁观`
      ),
    });
  }

  // 2. Retail vs Whale Long/Short Crowding Divergence (Chart-eligible: ls_radar!)
  const enrichedList = [...enrichedMap.values()].filter((x) => x.longPct !== null && x.oiUsdM !== null);
  const mostLong = [...enrichedList].sort((a, b) => b.longPct - a.longPct)[0];
  const mostShort = [...enrichedList].sort((a, b) => a.longPct - b.longPct)[0];
  if (mostLong && mostShort && mostLong.longPct >= 66 && mostShort.longPct <= 48) {
    const sortedByLong = [...enrichedList].sort((a, b) => b.longPct - a.longPct);
    const topLongs = sortedByLong.slice(0, 6);
    const botShorts = sortedByLong.slice(-4);
    const mergedMap = new Map();
    for (const item of [...topLongs, ...botShorts]) mergedMap.set(item.symbol, item);
    const chartRows = [...mergedMap.values()]
      .sort((a, b) => b.longPct - a.longPct)
      .slice(0, 10)
      .map((x) => ({
        ticker: x.ticker,
        longPct: Number(x.longPct.toFixed(1)),
        oi: x.oiUsdM >= 1000 ? `$${(x.oiUsdM / 1000).toFixed(2)}B` : `$${Math.round(x.oiUsdM)}M`,
        fundPct: x.fundPct,
        fundStr: `${x.fundPct >= 0 ? "+" : ""}${x.fundPct.toFixed(4)}%`,
        note: `${fmtSigned(x.chgPct, 1)} · ${x.longPct >= 72 ? "散户多头偏挤" : x.longPct <= 46 ? "空头扎堆防逼空" : "多空相对均衡"}`,
      }));
    const chartSpec = wantChart ? {
      type: "ls_radar",
      title: `币安合约多空人数 vs 资金费率背离雷达`,
      subtitle: `以 50% 为中轴（左偏空 / 右偏多）· 对照实时 OI 与资金费率 · ${bjDate()} ${bjHM()} BJ`,
      kpis: [
        { label: "最拥挤散户多头", value: `${mostLong.base} ${mostLong.longPct.toFixed(1)}% 多`, sub: `资金费率 ${fmtSigned(mostLong.fundPct, 4)} · OI $${Math.round(mostLong.oiUsdM)}M`, accent: "gold" },
        { label: "最拥挤空头账户", value: `${mostShort.base} ${(100 - mostShort.longPct).toFixed(1)}% 空`, sub: `24h ${fmtSigned(mostShort.chgPct, 1)} · 防逼空加速`, accent: "green" },
        { label: "饼子多空结构锚", value: btc ? `BTC ${btc.longPct.toFixed(1)}% 多` : "实时监控", sub: btc ? `OI $${(btc.oiUsdM / 1000).toFixed(2)}B · 费率 ${fmtSigned(btc.fundPct, 4)}` : "实时盘口", accent: "red" },
      ],
      rows: chartRows,
      footer: `数据源：Binance Futures 实时多空人数比 (1h) / OI / 资金费率 (${bjDate()} ${bjHM()} BJ)`,
    } : null;

    candidates.push({
      detector: "ls_crowding_radar",
      archetype: "ranking",
      category: "多空背离雷达·拥挤度对比",
      primaryTicker: mostLong.ticker,
      priority: wantChart ? 98 : 88,
      chartSpec,
      text: P(
        `币安合约实时多空人数比直接劈成两半，盘口拥挤度反差极大`,
        `最挤的多头在 ${mostLong.ticker} ：高达 ${mostLong.longPct.toFixed(1)}% 账户站在多头侧（OI ${fmtUsdM(mostLong.oiUsdM)}），资金费率却只有 ${fmtSigned(mostLong.fundPct, 4)}，典型车重难拉`,
        `另一头 ${mostShort.ticker} 仍有 ${(100 - mostShort.longPct).toFixed(1)}% 账户押空（24h ${fmtSigned(mostShort.chgPct, 1)}），这俩放一起看开关很清晰：${mostShort.ticker} 防逼空延续，${mostLong.ticker} 先看 ${fmtPrice(mostLong.low)} 下方承接够不够硬`
      ),
    });
  }

  // 3. Crowded Positive Funding Warning vs Healthy Low-Funding Breakout (Rotates top gainers & crowded pos!)
  const gainers = [...perps].filter((x) => x.volM >= 22 && x.chgPct >= 6 && !BSTOCK_BASES.has(x.base)).sort((a, b) => b.chgPct - a.chgPct);
  const crowdedPos = [...perps].filter((x) => x.volM >= 18 && x.fundPct >= 0.02).sort((a, b) => b.fundPct - a.fundPct);
  const cleanGainers = gainers.filter((g) => g.fundPct <= 0.012);
  const cleanGainer = cleanGainers[seed % Math.max(1, Math.min(4, cleanGainers.length))];
  const cPick = crowdedPos.find((x) => x.symbol !== cleanGainer?.symbol) || crowdedPos[0];
  if (cleanGainer && cPick && cleanGainer.symbol !== cPick.symbol) {
    const c = cPick;
    candidates.push({
      detector: "crowded_pos_funding_vs_spot",
      archetype: "ranking",
      category: "涨幅榜解剖·费率体检",
      primaryTicker: cleanGainer.ticker,
      priority: 87,
      text: P(
        `同样放量异动，翻一眼资金费率就能分清谁是真买盘、谁在塞杠杆`,
        `${cleanGainer.ticker} 24h 涨 ${cleanGainer.chgPct.toFixed(1)}% 至 ${fmtPrice(cleanGainer.mark)}（合约成交 ${fmtUsdM(cleanGainer.volM)}），资金费率却压在 ${fmtSigned(cleanGainer.fundPct, 4)}，追高情绪克制`,
        `反观 ${c.ticker} 资金费率飙到 +${c.fundPct.toFixed(4)}%（24h ${fmtSigned(c.chgPct, 1)}，成交 ${fmtUsdM(c.volM)}），高正费率下多头太挤，我宁可看 ${cleanGainer.ticker} 回踩强弱也不去接高费率接力棒`
      ),
    });
  }

  // 4. Volume Dominance: US Stock/Commodity Perps vs Crypto Majors
  const topVol = [...perps].sort((a, b) => b.volM - a.volM).slice(0, 10);
  const tradPerps = topVol.filter((x) => BSTOCK_BASES.has(x.base));
  if (tradPerps.length >= 2 && btc && sol) {
    const tradSumM = tradPerps.reduce((s, x) => s + x.volM, 0);
    const t1 = tradPerps[0];
    const t2 = tradPerps[1];
    candidates.push({
      detector: "volume_dominance_bstocks",
      archetype: "ranking",
      category: "成交榜结构·美股大宗合约分流",
      primaryTicker: t1.ticker,
      priority: 86,
      text: P(
        `币安合约 24h 成交前十里，美股和大宗标的直接抢走 ${tradPerps.length} 个席位，合计干出 ${fmtUsdM(tradSumM)} 换手`,
        `打头的 ${t1.base} 成交 ${fmtUsdM(t1.volM)}（24h ${fmtSigned(t1.chgPct, 1)}）、${t2.base} 成交 ${fmtUsdM(t2.volM)}（${fmtSigned(t2.chgPct, 1)}），把大部分山寨流动性直接抽干`,
        `同期 $BTC 报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct, 1)}）、$SOL 报 ${fmtPrice(sol.mark)}，场内钱被 TradFi 吸走的时候，山寨假突破率翻倍，先看 ${t1.ticker} 情绪拐点`
      ),
    });
  }

  // 5. Silent Whale Altcoin Volume Anomaly
  const altVol = [...perps]
    .filter((x) => !["BTC", "ETH", "SOL", "BNB"].includes(x.base) && !BSTOCK_BASES.has(x.base) && x.volM >= 140)
    .sort((a, b) => b.volM - a.volM);
  if (altVol.length >= 2) {
    const pickAlt = altVol[seed % Math.min(4, altVol.length)];
    const en = enrichedMap.get(pickAlt.symbol);
    const oiTxt = en?.oiUsdM ? `，实时 OI 顶到 ${fmtUsdM(en.oiUsdM)}` : "";
    const lsTxt = en?.longPct ? `，多头账户占 ${en.longPct.toFixed(1)}%` : "";
    candidates.push({
      detector: "whale_quiet_volume",
      archetype: "trade_tape",
      category: "巨鲸换手·高成交山寨异动",
      primaryTicker: pickAlt.ticker,
      priority: 85,
      text: P(
        `全网都在盯饼子，币安山寨合约里换手最猛的暗流其实在 ${pickAlt.ticker} ：24h 成交冲到 ${fmtUsdM(pickAlt.volM)}${oiTxt}`,
        `现价卡在 ${fmtPrice(pickAlt.mark)}（24h ${fmtSigned(pickAlt.chgPct, 1)}），日内高低 ${fmtPrice(pickAlt.low)}–${fmtPrice(pickAlt.high)}${lsTxt}，资金费率 ${fmtSigned(pickAlt.fundPct, 4)}`,
        `亿级换手区从来不是散户能托起来的，开关就看 ${fmtPrice(pickAlt.high)} 放量破位还是 ${fmtPrice(pickAlt.low)} 失守，没出区间前先不动手`
      ),
    });
  }

  // 6. BTC vs ETH Real-Time Leverage Density & Key Pivots
  if (btc && eth && btc.oiUsdM && eth.oiUsdM) {
    const ratio = ((eth.oiUsdM / btc.oiUsdM) * 100).toFixed(0);
    candidates.push({
      detector: "eth_btc_leverage_density",
      archetype: "trade_tape",
      category: "主流杠杆差·BTC与ETH关键位",
      primaryTicker: "$ETH",
      priority: 84,
      text: P(
        `币安实时持仓有个很刺眼的比例：$BTC 合约 OI ${fmtUsdM(btc.oiUsdM)}，$ETH 合约 OI 却干到 ${fmtUsdM(eth.oiUsdM)}，接近饼子体量的 ${ratio}%`,
        `单位市值杠杆重这么多，以太一遇波动就容易放大插针：现价 $ETH 报 ${fmtPrice(eth.mark)}（日内 ${fmtPrice(eth.low)}–${fmtPrice(eth.high)}），多头 ${eth.longPct?.toFixed(1) ?? "--"}%、费率 ${fmtSigned(eth.fundPct, 4)}`,
        `饼子 $BTC 守好 ${fmtPrice(btc.low)}–${fmtPrice(btc.high)} 当锚，事件窗口期用 BTC 扛趋势、拿 ETH 盯插针回补，两边的盈亏比完全不是一回事`
      ),
    });
  }

  // 7. Live Taker Buy/Sell Order-Flow Imbalance
  const withTaker = [...enrichedMap.values()].filter((x) => x.takerRatio !== null && ["BTC", "ETH", "SOL", "XRP", "BNB", "HYPE", "ZEC"].includes(x.base));
  if (withTaker.length >= 2) {
    const strongestBuy = [...withTaker].sort((a, b) => b.takerRatio - a.takerRatio)[0];
    const strongestSell = [...withTaker].sort((a, b) => a.takerRatio - b.takerRatio)[0];
    if (strongestBuy.symbol !== strongestSell.symbol) {
      candidates.push({
        detector: "taker_flow_imbalance",
        archetype: "trade_tape",
        category: "主动买卖比·主力市价流向",
        primaryTicker: strongestBuy.ticker,
        priority: 83,
        text: P(
          `币安主流 1 小时合约主动买卖比（Taker Buy/Sell）刚拉出一轮分化，市价资金正在挑边站`,
          `主动吃单最硬的是 ${strongestBuy.ticker} ，买卖比抬到 ${strongestBuy.takerRatio.toFixed(2)}（现价 ${fmtPrice(strongestBuy.mark)}，24h ${fmtSigned(strongestBuy.chgPct, 1)}）`,
          `主动砸盘最重的是 ${strongestSell.ticker} ，买卖比压到 ${strongestSell.takerRatio.toFixed(2)}（现价 ${fmtPrice(strongestSell.mark)}），顺着主动资金配对强弱就行，逆着市价流硬扛没必要`
        ),
      });
    }
  }

  // 8. Oversold / Capitulation Watch
  const losers = [...perps].filter((x) => x.volM >= 25 && x.chgPct <= -4 && !BSTOCK_BASES.has(x.base)).sort((a, b) => a.chgPct - b.chgPct);
  if (losers.length >= 1) {
    const l = losers[seed % Math.min(2, losers.length)];
    const fundDiag = l.fundPct < -0.01
      ? `好在资金费率已经打成 ${l.fundPct.toFixed(4)}%，恐慌空头开始扎堆，真放量收针有逼空反抽条件`
      : `麻烦的是资金费率还悬在 ${fmtSigned(l.fundPct, 4)}，说明左侧抄底盘压根没洗透，跌势还没走干净`;
    candidates.push({
      detector: "oversold_capitulation_watch",
      archetype: "trade_tape",
      category: "跌幅榜体检·超跌还是接飞刀",
      primaryTicker: l.ticker,
      priority: 81,
      text: P(
        `币安高成交跌幅榜前排砸出了 ${l.ticker} ：24h 重挫 ${l.chgPct.toFixed(1)}% 报 ${fmtPrice(l.mark)}，合约放量 ${fmtUsdM(l.volM)}`,
        fundDiag,
        `日内低点卡在 ${fmtPrice(l.low)}，高波动回撤票最忌半山腰盲目补仓——等 15 分钟级别放量收针且费率拐头再看赔率`
      ),
    });
  }

  // 9. DefiLlama 7d Protocol Revenue Top 10 (Chart-eligible: protocol_rev!)
  if (protocols.length >= 8) {
    const t1 = protocols[0];
    const t2 = protocols[1];
    const app1 = protocols[2];
    const app2 = protocols[3];
    const app3 = protocols[4];
    const top10Sum = protocols.slice(0, 10).reduce((s, p) => s + p.rev7dM, 0);
    const top2Share = Math.round(((t1.rev7dM + t2.rev7dM) / top10Sum) * 100);
    const chartSpec = wantChart ? {
      type: "protocol_rev",
      title: "全链协议 7 日真实收入 Top 10：谁在震荡市真正印钞",
      subtitle: `口径：DefiLlama 7 日协议净收入 (USD) · 数据实时抓取 ${bjDate()} ${bjHM()} BJ`,
      kpis: [
        { label: `#1 ${t1.name}`, value: `$${t1.rev7dM.toFixed(1)}M`, sub: "7 日净收入稳居全链第一", accent: "gold" },
        { label: `#2 ${t2.name}`, value: `$${t2.rev7dM.toFixed(1)}M`, sub: `前二合计吃掉 Top10 ${top2Share}% 份额`, accent: "blue" },
        { label: `#3 应用层龙头 · ${app1.name}`, value: `$${app1.rev7dM.toFixed(2)}M`, sub: `是 #4 ${app2.name} 的 ${(app1.rev7dM / Math.max(app2.rev7dM, 0.1)).toFixed(1)} 倍`, accent: "green" },
      ],
      rows: protocols.slice(2, 10).map((p, i) => ({
        label: `#${i + 3}  ${p.name.slice(0, 18)}`,
        rev7dM: p.rev7dM,
        chgStr: p.chg7dPct !== null ? fmtSigned(p.chg7dPct, 1) : "稳健",
        note: safeCategory(p.category),
        color: i === 0 ? "gold" : (p.chg7dPct !== null && p.chg7dPct > 0 ? "green" : (p.chg7dPct !== null && p.chg7dPct < -10 ? "red" : "blue")),
      })),
      footer: `数据源：DefiLlama Protocol Revenue 实时追踪 (${bjDate()} ${bjHM()} BJ) · 现金流是最硬护城河`,
    } : null;

    candidates.push({
      detector: "defillama_protocol_rev",
      archetype: "ranking",
      category: "现金流Top10·强弱配对",
      primaryTicker: "$HYPE",
      priority: wantChart ? 96 : 80,
      chartSpec,
      text: P(
        `我刚拉了一遍 DefiLlama 全链 7 日真实协议收入 Top 10，去掉补贴叙事，能持续印钞的现金牛其实就那几家`,
        `${t1.name}（${t1.rev7dM.toFixed(1)}M）和 ${t2.name}（${t2.rev7dM.toFixed(1)}M）直接吃掉前十 ${top2Share}% 利润；应用层 ${app1.name} 以 ${app1.rev7dM.toFixed(2)}M 断层第三，领先 ${app2.name}（${app2.rev7dM.toFixed(2)}M）与 ${app3.name}（${app3.rev7dM.toFixed(2)}M）`,
        `熊市和震荡市选标的我只认真实收入：做强弱配对看 $HYPE ${hype ? `(${fmtPrice(hype.mark)})` : ""} 和 $TRX 相对 $ETH 的抗跌溢价最直观`
      ),
    });
  }

  // 10. DefiLlama Stablecoin 30d/7d Net Flow Divergence (Chart-eligible: stablecoin_flow! 13K-view DNA!)
  if (stables.length >= 8) {
    const totalB = stables.reduce((s, x) => s + x.mcapB, 0);
    const net30B = stables.reduce((s, x) => s + x.chg30dB, 0);
    const topGain = [...stables].sort((a, b) => b.chg30dPct - a.chg30dPct)[0];
    const topDrop = [...stables].sort((a, b) => a.chg30dPct - b.chg30dPct)[0];
    const usdt = stables.find((x) => x.symbol === "USDT");
    const chartSpec = wantChart ? {
      type: "stablecoin_flow",
      title: `稳定币 30 日资金流向大分化：大盘净变动 ${net30B >= 0 ? "+" : "-"}$${Math.abs(net30B).toFixed(2)}B`,
      subtitle: `市值 > $500M 美元稳定币 30 日涨跌幅 (%) 与净增减 · ${bjDate()} ${bjHM()} BJ`,
      kpis: [
        { label: "美元稳定币总盘子 (> $500M)", value: `$${totalB.toFixed(2)}B`, sub: `30 日净流向 ${net30B >= 0 ? "+" : "-"}$${Math.abs(net30B).toFixed(2)}B`, accent: net30B >= 0 ? "green" : "red" },
        { label: "最大涨跌幅分化", value: `${topDrop.symbol} ${topDrop.chg30dPct.toFixed(1)}%`, sub: `USDT 30日 ${usdt ? (usdt.chg30dB >= 0 ? "+" : "") + "$" + usdt.chg30dB.toFixed(2) + "B" : "--"}`, accent: "gold" },
        { label: "逆势扩张领跑者", value: `${topGain.symbol} +${topGain.chg30dPct.toFixed(1)}%`, sub: `现市值 $${topGain.mcapB.toFixed(2)}B`, accent: "green" },
      ],
      rows: [...stables].slice(0, 10).sort((a, b) => b.chg30dPct - a.chg30dPct).map((x) => ({
        symbol: x.symbol,
        label: `${x.symbol} (${x.name.slice(0, 10)})`,
        pct: x.chg30dPct,
        net30: `${x.chg30dB >= 0 ? "+" : "-"}$${Math.abs(x.chg30dB).toFixed(2)}B`,
        mcap: `$${x.mcapB.toFixed(2)}B`,
        net7: `7日 ${x.chg7dB >= 0 ? "+" : "-"}$${Math.abs(x.chg7dB).toFixed(2)}B`,
      })),
      footer: `数据源：DefiLlama Stablecoins 实时追踪 (${bjDate()} ${bjHM()} BJ)`,
    } : null;

    candidates.push({
      detector: "defillama_stablecoin_flow",
      archetype: "ranking",
      category: "链上真钱·稳定币流向榜",
      primaryTicker: "$USDT",
      priority: wantChart ? 96 : 82,
      chartSpec,
      text: P(
        `我刚拉了一遍 DefiLlama 美元稳定币 30 日资金流向榜：市值超 5 亿的盘子合计 ${totalB.toFixed(1)}B，近 30 日净${net30B >= 0 ? "流入" : "流出"} ${Math.abs(net30B).toFixed(2)}B，背后藏着极其刺眼的分化`,
        `${topDrop.symbol} 30 日直接缩水 ${Math.abs(topDrop.chg30dPct).toFixed(1)}%（现 ${topDrop.mcapB.toFixed(2)}B），另一头 ${topGain.symbol} 逆势扩张 +${topGain.chg30dPct.toFixed(1)}% 至 ${topGain.mcapB.toFixed(2)}B`,
        `开关很硬：$USDT（7日 ${usdt ? (usdt.chg7dB >= 0 ? "+" : "") + usdt.chg7dB.toFixed(2) + "B" : "--"}）和 $USDC 一天不从净流出切回净增发，饼子 $BTC 的反弹第二条腿就还是空话`
      ),
    });
  }

  // 11. DefiLlama Chain TVL Rotation
  if (chains.length >= 6) {
    const topNonEth = chains.filter((c) => c.name !== "Ethereum").slice(0, 4);
    if (topNonEth.length >= 3) {
      candidates.push({
        detector: "defillama_chain_tvl_rotation",
        archetype: "ranking",
        category: "公链TVL座次·资金滞留榜",
        primaryTicker: "$SOL",
        priority: 76,
        text: P(
          `除以太坊外，全链真正还锁着大钱的公链梯队其实越来越集中`,
          `DefiLlama 实时 TVL 前排分别是 ${topNonEth[0].name}（$${topNonEth[0].tvlB.toFixed(2)}B）、${topNonEth[1].name}（$${topNonEth[1].tvlB.toFixed(2)}B）和 ${topNonEth[2].name}（$${topNonEth[2].tvlB.toFixed(2)}B），存量钱正在向高流动生态抱团`,
          `缩量博弈期空气链的反弹基本都是用来卖的，中线主战场还是盯着 $SOL 、$BNB 和 $ETH 这几个真金白银沉淀最厚的池子`
        ),
      });
    }
  }

  // 12. Cross-Asset Macro Tape: Gold (PAXG) vs BTC vs Tech/Semi Perp
  if (btc && paxg && nvda) {
    candidates.push({
      detector: "cross_asset_macro_tape",
      archetype: "macro",
      category: "跨资产风向·黄金vs芯片vs大饼",
      primaryTicker: "$PAXG",
      priority: 83,
      text: P(
        `同一时刻拉平三条全球资金温度计，资金往哪边走一眼看穿`,
        `风险端 $NVDA 报 ${fmtPrice(nvda.mark)}（24h ${fmtSigned(nvda.chgPct, 1)}，币安合约成交 ${fmtUsdM(nvda.volM)}），避险端黄金 $PAXG 稳在 ${fmtPrice(paxg.mark)}（${fmtSigned(paxg.chgPct, 2)}）`,
        `夹在中间的饼子 $BTC 现报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct, 1)}）——芯片和黄金都不弱、大饼却还在磨，开关放 ${fmtPrice(btc.high)} 补涨确认与 ${fmtPrice(btc.low)} 破位失效`
      ),
    });
  }

  // Apply self-learned boosts from ALL 120 live @KZG6886 posts
  for (const c of candidates) {
    const b = Number(boosts[c.detector] || 0);
    c.learnedBoost = b;
    c.priority = c.priority + b;
  }

  return candidates.sort((a, b) => b.priority - a.priority);
}
