#!/usr/bin/env node
/**
 * 21-Detector Global Situational Awareness + Pro-Trading Delta-Thinking Alpha Engine (v3.0)
 * Tailored to @KZG6886's signature voice:
 *   - World macro/equities/rates/options/sentiment situational awareness
 *   - Pro-trading Delta Thinking (price leg vs flow leg, snapshot ΔOI/ΔFunding, pain trade, invalidation levels)
 *   - Self-learning priority boosts from @KZG6886's live top-performing posts
 *   - Dynamic Bloomberg-grade dark charts (ls_radar | protocol_rev | stablecoin_flow | macro_delta)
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
  if (/dow|s&p 500|nasdaq|stock|wall street/i.test(t)) return `华尔街风向刚更新：“${t.slice(0, 62)}”`;
  if (/gdp|cpi|pce|fed|inflation|tariff|trump|rate/i.test(t)) return `全球宏观刚刷出重磅变量：“${t.slice(0, 62)}”`;
  if (/bitcoin|btc|death cross|etf|crypto/i.test(t)) return `海外加密头版正在炒这条：“${t.slice(0, 62)}”`;
  return `外盘刚刷出新动态：“${t.slice(0, 62)}”`;
}

/**
 * Generate ranked candidate posts from live global + market data snapshot.
 * Applies self-learned boosts from voiceMemory (all @KZG6886 live posts).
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
  // NEW v3.0 DETECTORS: WORLD SITUATIONAL AWARENESS + PRO-TRADING DELTA THINKING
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
      { label: "$BTC 大饼", pct: btc.chgPct, price: `$${fmtPrice(btc.mark)}`, note: `多头 ${btc.longPct?.toFixed(1) ?? "--"}% · OI $${btc.oiUsdM ? (btc.oiUsdM / 1000).toFixed(2) + "B" : "--"}`, group: "crypto" },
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

    const divNote = spread <= -1.5
      ? `风险偏好这条腿美股已经先走了，加密这边明显滞涨劈叉 ${Math.abs(spread).toFixed(1)} 个点，典型的“外部没崩、内部去杠杆”错杀格局`
      : spread >= 1.5
        ? `加密跑赢标普 ${spread.toFixed(1)} 个点，独立行情走出来了，但得防美股开盘后把高 Beta 拖回均值`
        : `美股和加密节奏贴得很紧，眼下决定方向的是宏观利率和美元脸色`;
    const macroTail = [
      vix ? `VIX ${vix.price.toFixed(1)}` : null,
      tnx ? `美债10Y ${tnx.price.toFixed(2)}%` : null,
      dxy ? `美元DXY ${dxy.price.toFixed(2)}` : null,
    ].filter(Boolean).join("、");

    candidates.push({
      detector: "world_macro_crypto_divergence",
      archetype: "macro",
      category: "全球宏观Delta·美股vs加密背离",
      primaryTicker: "$BTC",
      priority: (wantChart ? 99 : 91) + (Math.abs(spread) >= 2 ? 6 : 0),
      chartSpec,
      text: P(
        `把全球盘面拉平对照一下：标普500 报 ${fmtPrice(sp.price)}（${fmtSigned(sp.chgPct)}）、纳指 ${fmtSigned(nq.chgPct)}${dj ? `、道指 ${fmtSigned(dj.chgPct)}` : ""}，同期 $BTC 报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct)}）`,
        `${divNote}${macroTail ? `；外围锚定 ${macroTail}` : ""}`,
        `用 Delta 思维做单别只盯一根 K 线：$BTC 上沿盯 ${fmtPrice(btc.high)} 补涨确认，下沿 ${fmtPrice(btc.low)} 破位才是真失效，顺带对照 $ETH（${fmtPrice(eth.mark)}）的强弱弹性做配对更划算`
      ),
    });
  }

  // A2. Deribit Options Positioning & Pain-Trade Delta
  if (deribit.btc && btc) {
    const db = deribit.btc;
    const de = deribit.eth;
    const skewRead = db.pcRatio >= 0.85
      ? `Put/Call 干到 ${db.pcRatio}，机构手里握着大量看跌保护单，向下真砸反倒容易触发做市商 Gamma 回补，别在恐慌谷底追空`
      : db.pcRatio <= 0.60
        ? `Put/Call 压到 ${db.pcRatio}，看涨期权明显偏挤，冲高不放量的话上沿压力会非常黏`
        : `Put/Call 落在 ${db.pcRatio} 的中性偏防御区间，说明大资金嘴上保守、手里仍在用期权对冲双向波动`;
    candidates.push({
      detector: "deribit_options_pain_delta",
      archetype: "macro",
      category: "期权定价·Deribit痛点与对冲",
      primaryTicker: "$BTC",
      priority: 92,
      text: P(
        `刚翻了 Deribit 实时期权全盘：$BTC 期权总持仓高达 $${db.totalOiUsdB}B（看涨 ${db.callOi.toLocaleString()} 枚 vs 看跌 ${db.putOi.toLocaleString()} 枚），Put/Call 比报 ${db.pcRatio}${db.topExpiry ? `，最大到期压在 ${db.topExpiry.code}（$${db.topExpiry.oiUsdB}B）` : ""}`,
        `${skewRead}${de ? `；$ETH 期权总 OI 同步报 $${de.totalOiUsdB}B（Put/Call ${de.pcRatio}）` : ""}`,
        `专业盘面从不猜涨跌只算赔率：合约现价 ${fmtPrice(btc.mark)}（日内 ${fmtPrice(btc.low)}–${fmtPrice(btc.high)}），期权大仓位压顶期，区间两头假突破猎杀止损的概率远高于单边直冲`
      ),
    });
  }

  // A3. Fear & Greed Extreme vs Futures Positioning Divergence (Delta Thinking!)
  if (fng && btc && eth) {
    const isFear = fng.today <= 25;
    const isGreed = fng.today >= 72;
    const fngTrend = fng.delta7d < 0 ? `较 7 天前又掉了 ${Math.abs(fng.delta7d)} 点` : fng.delta7d > 0 ? `较 7 天前回升了 +${fng.delta7d} 点` : `和 7 天前持平`;
    const posDivergence = isFear && btc.longPct && btc.longPct >= 62
      ? `但滑稽的是币安 $BTC 多头账户占比仍高达 ${btc.longPct.toFixed(1)}%（$ETH ${eth.longPct?.toFixed(1) ?? "--"}%），典型的“嘴上极度恐慌、手里还在硬扛多单”，杠杆还没真正出清`
      : isFear
        ? `同时币安 $BTC 资金费率压到 ${fmtSigned(btc.fundPct, 4)}，恐慌情绪和合约定价终于同步见底，左侧分批博弈赔率开始大于右侧追空`
        : isGreed
          ? `市场情绪冲到高位，币安 $BTC 多头账户 ${btc.longPct?.toFixed(1) ?? "--"}%、费率 ${fmtSigned(btc.fundPct, 4)}，高贪婪区宁可收紧止盈也别加杠杆追高`
          : `情绪处于 ${fng.today} 中性偏弱区，币安 $BTC 合约 OI ${btc.oiUsdM ? fmtUsdM(btc.oiUsdM) : "--"}、多头 ${btc.longPct?.toFixed(1) ?? "--"}%，行情更吃筹码结构而不是情绪口号`;
    candidates.push({
      detector: "fng_extreme_positioning_delta",
      archetype: "macro",
      category: "情绪vs仓位背离·Delta体检",
      primaryTicker: "$BTC",
      priority: (isFear || isGreed) ? 93 : 82,
      text: P(
        `今天恐惧贪婪指数打到 ${fng.today}（${fng.label}），较昨天 ${fmtSigned(fng.delta1d, 0, "")}、${fngTrend}${globalCrypto ? `；全网加密总市值 $${globalCrypto.mcapT}T（24h ${fmtSigned(globalCrypto.chg24h)}），BTC 市占率 ${globalCrypto.btcDom}%` : ""}`,
        posDivergence,
        `做交易最怕情绪和仓位看反了：盯死 $BTC 日内低点 ${fmtPrice(btc.low)} 和上沿 ${fmtPrice(btc.high)}，没看到放量洗出真止损前，仓位宁轻勿重`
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
        : `资金费率变动 ${fmtSigned(topCoil.dFundBps, 1, " bps")}`;
      const diag = topCoil.dOiUsdM > 10 && Math.abs(topCoil.dPricePct) < 0.6
        ? `价格横着几乎没动、持仓先往上堆，典型的“弹簧蓄力”结构，接下来极易出一根清洗双向止损的大阳或大阴`
        : topCoil.dOiUsdM < -10
          ? `持仓快速撤退说明获利盘或恐慌盘正在离场，减仓引发的波动往往持续性弱，追单极易吃回头草`
          : `价格与资金流同步异动，短线动量正在切档，顺着放量方向设好硬止损比猜顶底靠谱得多`;
      const second = deltas.items.find((x) => x.symbol !== topCoil.symbol && x.dOiUsdM !== null);
      candidates.push({
        detector: "oi_funding_snapshot_delta",
        archetype: "trade_tape",
        category: "盘口二阶Delta·实时OI变化量",
        primaryTicker: topCoil.ticker,
        priority: 92,
        text: P(
          `对照 ${deltas.elapsedMin} 分钟前的实时快照，盘口变化量最扎眼的是 ${topCoil.ticker} ：价格变动 ${fmtSigned(topCoil.dPricePct)} 至 ${fmtPrice(topCoil.mark)}，但 ${oiDir}`,
          `${diag}${second ? `；同期 ${second.ticker} 变动 ${fmtSigned(second.dPricePct)}（OI ${second.dOiUsdM >= 0 ? "+" : ""}${second.dOiUsdM.toFixed(1)}M）` : ""}`,
          `专业盯盘永远看“变化量”而不是静态报价：把 ${topCoil.ticker} 切到 5 分钟图，等这波新增筹码选出方向后再顺势吃中段`
        ),
      });
    }
  }

  // A5. Intraday Reversal Delta: Price Leg vs Capital Flow Leg (Mirrors @KZG6886's 5k+ view style!)
  const majors = [btc, eth, sol, bnb, xrp].filter(Boolean);
  const revPick = [...majors].sort((a, b) => Math.max(b.offLowPct, Math.abs(b.offHighPct)) - Math.max(a.offLowPct, Math.abs(a.offHighPct)))[0];
  if (revPick && (revPick.offLowPct >= 1.8 || Math.abs(revPick.offHighPct) >= 1.8)) {
    const reboundDominant = revPick.offLowPct >= Math.abs(revPick.offHighPct);
    const legCheck = revPick.takerRatio !== null
      ? (reboundDominant && revPick.takerRatio < 0.96
          ? `我总觉得这波反抽有点虚：价格从低点上来 ${revPick.offLowPct.toFixed(1)}%，但 1h 主动买卖比才 ${revPick.takerRatio.toFixed(2)}，说明价格腿回来了、市价买盘腿还没真正跟上`
          : reboundDominant && revPick.takerRatio >= 1.05
            ? `难得的是这次价格腿和资金腿对上了：1h 主动买卖比抬到 ${revPick.takerRatio.toFixed(2)}，费率仅 ${fmtSigned(revPick.fundPct, 4)}，承接盘是真的在吃货`
            : `盘口 1h 主动买卖比压在 ${revPick.takerRatio.toFixed(2)}、资金费率 ${fmtSigned(revPick.fundPct, 4)}，反弹如果过不了前高，空头大概率还会二次回踩`)
      : `当前资金费率 ${fmtSigned(revPick.fundPct, 4)}，多头账户占 ${revPick.longPct?.toFixed(1) ?? "--"}%，筹码换手仍未彻底分出胜负`;
    candidates.push({
      detector: "intraday_reversal_delta_tape",
      archetype: "trade_tape",
      category: "日内反转体检·价格腿vs资金腿",
      primaryTicker: revPick.ticker,
      priority: 89,
      text: P(
        `拆一下 ${revPick.ticker} 今天的日内振幅：现价 ${fmtPrice(revPick.mark)}（24h ${fmtSigned(revPick.chgPct, 1)}），已经从日内低点 ${fmtPrice(revPick.low)} 拉回来 +${revPick.offLowPct.toFixed(1)}%，距日内高点 ${fmtPrice(revPick.high)} 还差 ${Math.abs(revPick.offHighPct).toFixed(1)}%`,
        legCheck,
        `短线盈亏比最肥的位置永远在区间边缘：回踩不破 ${fmtPrice(revPick.low)} 才看右侧承接，放量站稳 ${fmtPrice(revPick.high)} 再谈趋势延续，中间位置乱开单全是给市场交手续费`
      ),
    });
  }

  // A6. Pro-Desk Relative Strength / Pair-Trade Spread Delta
  const rvPool = [btc, eth, sol, bnb, xrp, hype].filter(Boolean);
  if (rvPool.length >= 4) {
    const sortedRv = [...rvPool].sort((a, b) => b.chgPct - a.chgPct);
    const strong = sortedRv[0];
    const weak = sortedRv[sortedRv.length - 1];
    const spreadPct = strong.chgPct - weak.chgPct;
    if (spreadPct >= 1.5 && strong.symbol !== weak.symbol) {
      candidates.push({
        detector: "relative_strength_pair_delta",
        archetype: "ranking",
        category: "强弱配对Delta·多强空弱价差",
        primaryTicker: strong.ticker,
        priority: 87,
        text: P(
          `主流盘面做单最怕在震荡市赌单边方向，拉一眼 24h 强弱梯度，今天的配对价差已经拉开 ${spreadPct.toFixed(1)} 个点`,
          `领跑的 ${strong.ticker} 报 ${fmtPrice(strong.mark)}（24h ${fmtSigned(strong.chgPct, 1)}，费率 ${fmtSigned(strong.fundPct, 4)}），垫底的 ${weak.ticker} 报 ${fmtPrice(weak.mark)}（24h ${fmtSigned(weak.chgPct, 1)}，多头账户仍挤着 ${weak.longPct?.toFixed(1) ?? "--"}%）`,
          `遇到大盘方向不明时，多强空弱的 Delta 对冲往往比裸押 $BTC 更稳：盯紧 ${strong.ticker} 回踩不破 ${fmtPrice(strong.low)} 的强势延续，同时警惕 ${weak.ticker} 弱势反抽无力后的二次领跌`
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
      hBj >= 20 || hBj < 4 ? "美股与华尔街主力交易时段"
      : hBj >= 15 && hBj < 20 ? "欧洲盘接棒、美股盘前定价窗口"
      : hBj >= 8 && hBj < 15 ? "亚洲盘流动性主战场"
      : "美盘尾盘切换亚洲盘的低流动性真空期";
    const fundingNote = minsToFunding <= 90
      ? `距离下一次币安 8 小时资金费率结算只剩约 ${minsToFunding} 分钟，高负费率和高正费率标的极易在结算前后出现集中平仓插针`
      : `当前进入${sessionName}，市场热度指数 ${heat?.score ?? 50}/100（${heat?.drivers?.slice(0, 2).join(" / ") || "常规博弈"}）`;
    candidates.push({
      detector: "session_liquidity_clock_delta",
      archetype: "macro",
      category: "交易时段钟·流动性与结算窗口",
      primaryTicker: "$BTC",
      priority: minsToFunding <= 75 ? 90 : 80,
      text: P(
        `现在是北京时间 ${bjHM()}，盘面正处在${sessionName}：$BTC 卡在 ${fmtPrice(btc.mark)}（日内振幅 ${btc.low > 0 ? (((btc.high - btc.low) / btc.low) * 100).toFixed(1) : "--"}%），$ETH 报 ${fmtPrice(eth.mark)}`,
        `${fundingNote}；$BTC 当前合约 OI ${btc.oiUsdM ? fmtUsdM(btc.oiUsdM) : "--"}，费率 ${fmtSigned(btc.fundPct, 4)}`,
        `不同时段的假突破规律完全不同：换手低谷期别轻信突破单，真正放量换手往往发生在美盘开盘和资金费率结算窗口，把关键位挂好预警再动手`
      ),
    });
  }

  // A8. Official Binance Announcement / Structural Catalyst Alpha
  if (announcements.length >= 1 && bnb && btc) {
    const ann = announcements[0];
    candidates.push({
      detector: "binance_official_event_alpha",
      archetype: "macro",
      category: "币安官方异动·流动性事件解读",
      primaryTicker: "$BNB",
      priority: ann.ageH <= 6 ? 94 : 84,
      text: P(
        `刚刷到币安官方 ${ann.ageH <= 1 ? "刚刚" : `${ann.ageH} 小时前`}发的新公告（${ann.catalog}）：“${ann.title.slice(0, 68)}”`,
        `同步看一眼盘口反应：$BNB 现报 ${fmtPrice(bnb.mark)}（24h ${fmtSigned(bnb.chgPct, 1)}，费率 ${fmtSigned(bnb.fundPct, 4)}），$BTC 稳在 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct, 1)}）`,
        `老交易员看交易所公告从不只看标题，看的是新流动性往哪边切、存量资金会被从哪个板块抽走——盯紧公告相关板块和 $BNB 接下来 1–4 小时的成交量与 OI 放大斜率`
      ),
    });
  }

  // A9. World Macro & Crypto Breaking Headline Pro-Desk Take
  if (headlines.length >= 1 && btc) {
    const h = pick(headlines.slice(0, Math.min(4, headlines.length)), seed);
    const sp = macro.sp500;
    const gold = macro.gold;
    const macroRef = sp
      ? `眼下标普500 报 ${fmtPrice(sp.price)}（${fmtSigned(sp.chgPct)}）${gold ? `、黄金 ${fmtSigned(gold.chgPct)}` : ""}`
      : `${nvda ? `美股芯片锚 $NVDA 报 ${fmtPrice(nvda.mark)}（${fmtSigned(nvda.chgPct, 1)}）` : `全网总市值 $${globalCrypto?.mcapT ?? "--"}T`}${paxg ? `、黄金 $PAXG ${fmtSigned(paxg.chgPct, 2)}` : ""}`;
    candidates.push({
      detector: "world_headline_desk_take",
      archetype: "macro",
      category: "全球头条交易台·预期差解读",
      primaryTicker: "$BTC",
      priority: h.ageH <= 5 ? 91 : 85,
      text: P(
        `${summarizeHeadlineZh(h)}（${h.source} · ${h.ageH <= 1 ? "刚刚" : `${h.ageH}h 前`}）`,
        `消息落到真金白银的定价上才算数：${macroRef}，而 $BTC 报 ${fmtPrice(btc.mark)}（24h ${fmtSigned(btc.chgPct, 1)}），情绪恐贪指数 ${fng ? fng.today : "--"}`,
        `做宏观事件交易的核心是“预期差”：利好出尽不涨就是弱，利空砸不穿日内低点 ${fmtPrice(btc.low)} 就是强，让价格在关键位自己表态再扣扳机`
      ),
    });
  }

  // =========================================================================
  // CORE 12 LIVE BINANCE + DEFILLAMA DETECTORS (v3.0 refined pro-desk voice)
  // =========================================================================

  // 1. Extreme Negative Funding / Basis Dislocation
  const negSorted = [...perps].filter((x) => x.volM >= 18 && x.fundPct <= -0.08).sort((a, b) => a.fundPct - b.fundPct);
  if (negSorted.length >= 2) {
    const a = negSorted[0];
    const b = negSorted[1];
    const basisNote = a.basisPct !== null && Math.abs(a.basisPct) >= 0.5
      ? `，期现基差拉开到 ${a.basisPct.toFixed(2)}%`
      : `，24h 合约放量 ${fmtUsdM(a.volM)}`;
    const openers = [
      `刚扫了一圈币安合约资金费率榜，最极端的负费率异动在 ${a.ticker} ：费率直接打到 ${a.fundPct.toFixed(3)}%${basisNote}`,
      `币安合约刚刷出极端负费率信号，${a.ticker} 资金费率跌穿 ${a.fundPct.toFixed(3)}%（现价 ${fmtPrice(a.mark)}，24h ${fmtSigned(a.chgPct, 1)}）${basisNote}`,
    ];
    candidates.push({
      detector: "neg_funding_basis",
      archetype: "trade_tape",
      category: "极端负费率·防逼空插针",
      primaryTicker: a.ticker,
      priority: Math.abs(a.fundPct) >= 0.25 ? 95 : 84,
      text: P(
        pick(openers, seed),
        `排在第二的 ${b.ticker} 同样给出 ${b.fundPct.toFixed(3)}% 负费率（24h ${fmtSigned(b.chgPct, 1)}，成交 ${fmtUsdM(b.volM)}），空头正贴着高额费率排队下注`,
        `这种深负费率盘口在结算窗口前极易拉出暴力逼空针，想做空别硬扛费率，等费率收敛或放量破日内低点 ${fmtPrice(a.low)} 再动手更稳`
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
        { label: "大饼多空结构锚", value: btc ? `BTC ${btc.longPct.toFixed(1)}% 多` : "实时监控", sub: btc ? `OI $${(btc.oiUsdM / 1000).toFixed(2)}B · 费率 ${fmtSigned(btc.fundPct, 4)}` : "实时盘口", accent: "red" },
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
        `扫一眼币安合约实时多空人数比，盘口拥挤度直接拉开冰火两重天`,
        `最挤的多头在 ${mostLong.ticker} ：高达 ${mostLong.longPct.toFixed(1)}% 账户站在多头侧（OI ${fmtUsdM(mostLong.oiUsdM)}），资金费率却只有 ${fmtSigned(mostLong.fundPct, 4)}，车重难拉的特征非常明显`,
        `另一头 ${mostShort.ticker} 仍有 ${(100 - mostShort.longPct).toFixed(1)}% 账户押空（24h ${fmtSigned(mostShort.chgPct, 1)}），短线盯紧 ${mostShort.ticker} ${mostShort.chgPct >= 0 ? "逼空延续" : "空头拥挤后的超跌反抽"} 与 ${mostLong.ticker} ${fmtPrice(mostLong.low)} 下方回踩承接`
      ),
    });
  }

  // 3. Crowded Positive Funding Warning vs Healthy Low-Funding Breakout
  const gainers = [...perps].filter((x) => x.volM >= 25 && x.chgPct >= 8 && !BSTOCK_BASES.has(x.base)).sort((a, b) => b.chgPct - a.chgPct);
  const crowdedPos = [...perps].filter((x) => x.volM >= 20 && x.fundPct >= 0.025).sort((a, b) => b.fundPct - a.fundPct);
  const cleanGainer = gainers.find((g) => g.fundPct <= 0.01 && g.symbol !== crowdedPos[0]?.symbol);
  if (cleanGainer && crowdedPos[0]) {
    const c = crowdedPos[0];
    candidates.push({
      detector: "crowded_pos_funding_vs_spot",
      archetype: "ranking",
      category: "涨幅榜解剖·费率体检",
      primaryTicker: cleanGainer.ticker,
      priority: 87,
      text: P(
        `同样放量异动，翻一眼资金费率就能分清谁是真买盘、谁在塞杠杆`,
        `${cleanGainer.ticker} 24h 涨 ${cleanGainer.chgPct.toFixed(1)}% 至 ${fmtPrice(cleanGainer.mark)}（合约成交 ${fmtUsdM(cleanGainer.volM)}），资金费率却压在 ${fmtSigned(cleanGainer.fundPct, 4)}，追高情绪克制`,
        `反观 ${c.ticker} 资金费率飙到 +${c.fundPct.toFixed(4)}%（24h ${fmtSigned(c.chgPct, 1)}，成交 ${fmtUsdM(c.volM)}），高正费率下杠杆多头过于拥挤，短线宁可盯 ${cleanGainer.ticker} 回踩强弱也别硬追高费率`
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
        `刚拉了一遍币安合约 24h 成交前十，美股和大宗商品标的竟然抢走了 ${tradPerps.length} 个席位，合计干出 ${fmtUsdM(tradSumM)} 换手`,
        `排头兵 ${t1.base} 成交 ${fmtUsdM(t1.volM)}（24h ${fmtSigned(t1.chgPct, 1)}）、${t2.base} 成交 ${fmtUsdM(t2.volM)}（${fmtSigned(t2.chgPct, 1)}），直接把大部分山寨流动性吸干`,
        `同期 $BTC 报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct, 1)}）、$SOL 报 ${fmtPrice(sol.mark)}，跨市场资金分流期做币圈波段，务必同步盯紧美股风向与 ${t1.ticker} 情绪拐点`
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
    const oiTxt = en?.oiUsdM ? `，实时 OI 高达 ${fmtUsdM(en.oiUsdM)}` : "";
    const lsTxt = en?.longPct ? `，多头账户占 ${en.longPct.toFixed(1)}%` : "";
    candidates.push({
      detector: "whale_quiet_volume",
      archetype: "trade_tape",
      category: "巨鲸换手·高成交山寨异动",
      primaryTicker: pickAlt.ticker,
      priority: 85,
      text: P(
        `全网盯着大饼时，币安山寨合约里换手最猛的暗流在 ${pickAlt.ticker} ：24h 成交冲到 ${fmtUsdM(pickAlt.volM)}${oiTxt}`,
        `现价卡在 ${fmtPrice(pickAlt.mark)}（24h ${fmtSigned(pickAlt.chgPct, 1)}），日内高低区间 ${fmtPrice(pickAlt.low)}–${fmtPrice(pickAlt.high)}${lsTxt}，资金费率 ${fmtSigned(pickAlt.fundPct, 4)}`,
        `亿级换手区从来不是散户撑起来的，短线放进自选盯紧 ${fmtPrice(pickAlt.high)} 放量突破或 ${fmtPrice(pickAlt.low)} 失守后的趋势加速`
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
        `拉一眼币安实时持仓结构，$BTC 合约 OI ${fmtUsdM(btc.oiUsdM)}，$ETH 合约 OI 高达 ${fmtUsdM(eth.oiUsdM)}，接近大饼体量的 ${ratio}%`,
        `单位市值杠杆明显更重导致以太波动率持续放大：当前 $ETH 报 ${fmtPrice(eth.mark)}（日内 ${fmtPrice(eth.low)}–${fmtPrice(eth.high)}），多头账户 ${eth.longPct?.toFixed(1) ?? "--"}%、费率 ${fmtSigned(eth.fundPct, 4)}`,
        `$BTC 盯紧 ${fmtPrice(btc.low)} 支撑与 ${fmtPrice(btc.high)} 压力，事件窗口期用 BTC 扛趋势、用 ETH 抓插针回补的盈亏比截然不同`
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
          `刚拉了一遍币安主流 1 小时合约主动买卖比（Taker Buy/Sell），市价资金正在明显挑边站`,
          `主动吃单买盘最强的是 ${strongestBuy.ticker} ，买卖比达到 ${strongestBuy.takerRatio.toFixed(2)}（现价 ${fmtPrice(strongestBuy.mark)}，24h ${fmtSigned(strongestBuy.chgPct, 1)}）`,
          `主动砸盘最重的是 ${strongestSell.ticker} ，买卖比压到 ${strongestSell.takerRatio.toFixed(2)}（现价 ${fmtPrice(strongestSell.mark)}），短线强弱配对紧盯这两个标的的延续度，别逆着主动流向硬扛`
        ),
      });
    }
  }

  // 8. Oversold / Capitulation Watch
  const losers = [...perps].filter((x) => x.volM >= 25 && x.chgPct <= -4 && !BSTOCK_BASES.has(x.base)).sort((a, b) => a.chgPct - b.chgPct);
  if (losers.length >= 1) {
    const l = losers[seed % Math.min(2, losers.length)];
    const fundDiag = l.fundPct < -0.01
      ? `好消息是资金费率已经打成 ${l.fundPct.toFixed(4)}%，恐慌空头开始拥挤，存在超跌逼空反抽条件`
      : `但风险点在于资金费率仍维持在 ${fmtSigned(l.fundPct, 4)}，说明左侧抄底盘还没洗透`;
    candidates.push({
      detector: "oversold_capitulation_watch",
      archetype: "trade_tape",
      category: "跌幅榜体检·超跌还是接飞刀",
      primaryTicker: l.ticker,
      priority: 81,
      text: P(
        `今天币安高成交跌幅榜前列有 ${l.ticker} ：24h 重挫 ${l.chgPct.toFixed(1)}% 报 ${fmtPrice(l.mark)}，合约放量 ${fmtUsdM(l.volM)}`,
        fundDiag,
        `日内低点卡在 ${fmtPrice(l.low)}，高波动回撤票最忌半山腰盲目补仓，等 15 分钟级别放量收针且费率拐头再看博弈盈亏比`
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
        `刚刷了 DefiLlama 全链 7 日真实协议收入 Top 10，去掉补贴叙事后，能持续印钞的现金牛一目了然`,
        `${t1.name}（${t1.rev7dM.toFixed(1)}M）与 ${t2.name}（${t2.rev7dM.toFixed(1)}M）包揽前二吃掉 ${top2Share}% 利润；应用层 ${app1.name} 以 ${app1.rev7dM.toFixed(2)}M 断层第三，领先 ${app2.name}（${app2.rev7dM.toFixed(2)}M）与 ${app3.name}（${app3.rev7dM.toFixed(2)}M）`,
        `震荡市选标的只认真实收入，做强弱配对盯紧 $HYPE ${hype ? `(${fmtPrice(hype.mark)})` : ""} 与 $TRX 相对 $ETH 的抗跌溢价`
      ),
    });
  }

  // 10. DefiLlama Stablecoin 30d/7d Net Flow Divergence (Chart-eligible: stablecoin_flow!)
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
      priority: wantChart ? 95 : 79,
      chartSpec,
      text: P(
        `刚拉了一遍 DefiLlama 美元稳定币实时盘子：市值超 5 亿的稳定币合计 ${totalB.toFixed(1)}B，近 30 日净${net30B >= 0 ? "流入" : "流出"} ${Math.abs(net30B).toFixed(2)}B`,
        `内部换仓极其撕裂：${topDrop.symbol} 30 日缩水 ${Math.abs(topDrop.chg30dPct).toFixed(1)}%（现 ${topDrop.mcapB.toFixed(2)}B），而 ${topGain.symbol} 逆势扩张 +${topGain.chg30dPct.toFixed(1)}% 至 ${topGain.mcapB.toFixed(2)}B`,
        `$USDT（7日 ${usdt ? (usdt.chg7dB >= 0 ? "+" : "") + usdt.chg7dB.toFixed(2) + "B" : "--"}）和 $USDC 何时从净流出切回净增发，才是判断 $BTC 场外活水回归最硬的先行指标`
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
          `扫一眼 DefiLlama 全链实时 TVL 座次，除以太坊外真正锁住大钱的公链梯队非常清晰`,
          `前排分别是 ${topNonEth[0].name}（$${topNonEth[0].tvlB.toFixed(2)}B）、${topNonEth[1].name}（$${topNonEth[1].tvlB.toFixed(2)}B）和 ${topNonEth[2].name}（$${topNonEth[2].tvlB.toFixed(2)}B），资金正高度向头部高流动生态集中`,
          `存量博弈阶段别碰没 TVL 支撑的空气公链，中线波段只盯 $SOL 、$BNB 和 $ETH 这类真实沉淀资金最多的主战场`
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
        `同一时刻拉平三条全球资金温度计，跨市场轮动逻辑一目了然`,
        `风险端 $NVDA 报 ${fmtPrice(nvda.mark)}（24h ${fmtSigned(nvda.chgPct, 1)}，币安合约成交 ${fmtUsdM(nvda.volM)}），避险端黄金 $PAXG 稳在 ${fmtPrice(paxg.mark)}（${fmtSigned(paxg.chgPct, 2)}）`,
        `夹在中间的 $BTC 现报 ${fmtPrice(btc.mark)}（${fmtSigned(btc.chgPct, 1)}），当芯片和黄金同时走强而大饼滞涨时，盯紧大饼补涨突破 ${fmtPrice(btc.high)} 或失守 ${fmtPrice(btc.low)} 的方向确认`
      ),
    });
  }

  // Apply self-learned boosts from ALL @KZG6886 live posts
  for (const c of candidates) {
    const b = Number(boosts[c.detector] || 0);
    c.learnedBoost = b;
    c.priority = c.priority + b;
  }

  return candidates.sort((a, b) => b.priority - a.priority);
}
