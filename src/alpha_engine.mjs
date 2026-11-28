#!/usr/bin/env node
/**
 * 12-Detector Real-Time Short-Knife Prompt-to-Trade Alpha Engine for @KZG6886
 * Generates fresh, data-verified, non-repetitive 140-250 char trading posts
 * with dynamic Bloomberg-grade dark charts (~15-18% cadence).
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

function fmtVolB(volM) {
  if (volM >= 1000) return `${(volM / 1000).toFixed(2)} 亿美元`.replace(" 亿美元", " 亿").replace(/^(\d+\.\d+) 亿$/, (_, x) => `${(Number(x) * 10).toFixed(1)} 亿`);
  return `${Math.round(volM)}00 万`;
}

function fmtUsdM(volM) {
  if (volM >= 100) return `${(volM / 100).toFixed(2)} 亿美元`;
  return `${Math.round(volM)}00 万美元`;
}

function bjDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function bjHM() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 16);
}

function pick(arr, seed) {
  return arr[Math.abs(seed) % arr.length];
}

function safeCategory(cat) {
  return String(cat || "链上协议").replace(/gambl|bet|casino|prediction/gi, "预测市场").slice(0, 14);
}

/**
 * Generate ranked candidate posts from live market data snapshot.
 * Each candidate: { detector, archetype, category, primaryTicker, text, chartSpec? }
 */
export function generateCandidates(data, state = {}) {
  const candidates = [];
  const seed = Number(state.variant_cursor || 0) + new Date().getUTCHours();
  const { perps, enrichedMap, stables, protocols, chains } = data;
  const wantChart = Number(state.posts_since_last_chart || 0) >= 3;

  const btc = enrichedMap.get("BTCUSDT");
  const eth = enrichedMap.get("ETHUSDT");
  const sol = enrichedMap.get("SOLUSDT");
  const bnb = enrichedMap.get("BNBUSDT");
  const xrp = enrichedMap.get("XRPUSDT");
  const hype = enrichedMap.get("HYPEUSDT");
  const paxg = enrichedMap.get("PAXGUSDT");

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
      `币安合约刚刷出极端负费率信号，${a.ticker} 资金费率跌穿 ${a.fundPct.toFixed(3)}%（现价 ${fmtPrice(a.mark)}，24h ${a.chgPct >= 0 ? "+" : ""}${a.chgPct.toFixed(1)}%）${basisNote}`,
    ];
    candidates.push({
      detector: "neg_funding_basis",
      archetype: "trade_tape",
      category: "极端负费率·防逼空插针",
      primaryTicker: a.ticker,
      priority: Math.abs(a.fundPct) >= 0.25 ? 95 : 82,
      text: P(
        pick(openers, seed),
        `排在第二的 ${b.ticker} 同样给出 ${b.fundPct.toFixed(3)}% 负费率（24h ${b.chgPct >= 0 ? "+" : ""}${b.chgPct.toFixed(1)}%，成交 ${fmtUsdM(b.volM)}），空头正贴着高额费率排队下注`,
        `这种深负费率盘口在结算窗口前极易拉出暴力逼空针，想做空别硬扛费率，等费率收敛或放量破日内低点 ${fmtPrice(a.low)} 再动手更稳`
      ),
    });
  }

  // 2. Retail vs Whale Long/Short Crowding Divergence (Chart-eligible!)
  const enrichedList = [...enrichedMap.values()].filter((x) => x.longPct !== null && x.oiUsdM !== null);
  const mostLong = [...enrichedList].sort((a, b) => b.longPct - a.longPct)[0];
  const mostShort = [...enrichedList].sort((a, b) => a.longPct - b.longPct)[0];
  if (mostLong && mostShort && mostLong.longPct >= 68 && mostShort.longPct <= 46) {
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
        note: `${x.chgPct >= 0 ? "+" : ""}${x.chgPct.toFixed(1)}% · ${x.longPct >= 72 ? "散户多头偏挤" : x.longPct <= 46 ? "空头扎堆防逼空" : "多空相对均衡"}`,
      }));
    const chartSpec = wantChart ? {
      type: "ls_radar",
      title: `币安合约多空人数 vs 资金费率背离雷达`,
      subtitle: `以 50% 为中轴（左偏空 / 右偏多）· 对照实时 OI 与资金费率 · ${bjDate()} ${bjHM()} BJ`,
      kpis: [
        { label: "最拥挤散户多头", value: `${mostLong.base} ${mostLong.longPct.toFixed(1)}% 多`, sub: `资金费率 ${mostLong.fundPct >= 0 ? "+" : ""}${mostLong.fundPct.toFixed(4)}% · OI $${Math.round(mostLong.oiUsdM)}M`, accent: "gold" },
        { label: "最拥挤空头账户", value: `${mostShort.base} ${(100 - mostShort.longPct).toFixed(1)}% 空`, sub: `24h ${mostShort.chgPct >= 0 ? "+" : ""}${mostShort.chgPct.toFixed(1)}% · 防逼空加速`, accent: "green" },
        { label: "大饼多空结构锚", value: btc ? `BTC ${btc.longPct.toFixed(1)}% 多` : "实时监控", sub: btc ? `OI $${(btc.oiUsdM / 1000).toFixed(2)}B · 费率 ${btc.fundPct >= 0 ? "+" : ""}${btc.fundPct.toFixed(4)}%` : "实时盘口", accent: "red" },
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
        `最挤的多头在 ${mostLong.ticker} ：高达 ${mostLong.longPct.toFixed(1)}% 账户站在多头侧（OI ${fmtUsdM(mostLong.oiUsdM)}），资金费率却只有 ${mostLong.fundPct >= 0 ? "+" : ""}${mostLong.fundPct.toFixed(4)}%，车重难拉的特征非常明显`,
        `另一头 ${mostShort.ticker} 仍有 ${(100 - mostShort.longPct).toFixed(1)}% 账户押空（24h ${mostShort.chgPct >= 0 ? "+" : ""}${mostShort.chgPct.toFixed(1)}%），短线盯紧 ${mostShort.ticker} ${mostShort.chgPct >= 0 ? "逼空延续" : "空头拥挤后的超跌反抽"} 与 ${mostLong.ticker} ${fmtPrice(mostLong.low)} 下方回踩承接`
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
      priority: 86,
      text: P(
        `同样放量异动，翻一眼资金费率就能分清谁是真买盘、谁在塞杠杆`,
        `${cleanGainer.ticker} 24h 涨 ${cleanGainer.chgPct.toFixed(1)}% 至 ${fmtPrice(cleanGainer.mark)}（合约成交 ${fmtUsdM(cleanGainer.volM)}），资金费率却压在 ${cleanGainer.fundPct >= 0 ? "+" : ""}${cleanGainer.fundPct.toFixed(4)}%，追高情绪克制`,
        `反观 ${c.ticker} 资金费率飙到 +${c.fundPct.toFixed(4)}%（24h ${c.chgPct >= 0 ? "+" : ""}${c.chgPct.toFixed(1)}%，成交 ${fmtUsdM(c.volM)}），高正费率下杠杆多头过于拥挤，短线宁可盯 ${cleanGainer.ticker} 回踩强弱也别硬追高费率`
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
      priority: 85,
      text: P(
        `刚拉了一遍币安合约 24h 成交前十，美股和大宗商品标的竟然抢走了 ${tradPerps.length} 个席位，合计干出 ${fmtUsdM(tradSumM)} 换手`,
        `排头兵 ${t1.base} 成交 ${fmtUsdM(t1.volM)}（24h ${t1.chgPct >= 0 ? "+" : ""}${t1.chgPct.toFixed(1)}%）、${t2.base} 成交 ${fmtUsdM(t2.volM)}（${t2.chgPct >= 0 ? "+" : ""}${t2.chgPct.toFixed(1)}%），直接把大部分山寨流动性吸干`,
        `同期 $BTC 报 ${fmtPrice(btc.mark)}（${btc.chgPct >= 0 ? "+" : ""}${btc.chgPct.toFixed(1)}%）、$SOL 报 ${fmtPrice(sol.mark)}，跨市场资金分流期做币圈波段，务必同步盯紧美股风向与 ${t1.ticker} 情绪拐点`
      ),
    });
  }

  // 5. Silent Whale Altcoin Volume Anomaly (Non-BTC/ETH/SOL/bStocks)
  const altVol = [...perps]
    .filter((x) => !["BTC", "ETH", "SOL", "BNB"].includes(x.base) && !BSTOCK_BASES.has(x.base) && x.volM >= 150)
    .sort((a, b) => b.volM - a.volM);
  if (altVol.length >= 2) {
    const pickAlt = altVol[seed % Math.min(3, altVol.length)];
    const en = enrichedMap.get(pickAlt.symbol);
    const oiTxt = en?.oiUsdM ? `，实时 OI 高达 ${fmtUsdM(en.oiUsdM)}` : "";
    const lsTxt = en?.longPct ? `，多头账户占 ${en.longPct.toFixed(1)}%` : "";
    candidates.push({
      detector: "whale_quiet_volume",
      archetype: "trade_tape",
      category: "巨鲸换手·高成交山寨异动",
      primaryTicker: pickAlt.ticker,
      priority: 84,
      text: P(
        `全网盯着大饼时，币安山寨合约里换手最猛的暗流在 ${pickAlt.ticker} ：24h 成交冲到 ${fmtUsdM(pickAlt.volM)}${oiTxt}`,
        `现价卡在 ${fmtPrice(pickAlt.mark)}（24h ${pickAlt.chgPct >= 0 ? "+" : ""}${pickAlt.chgPct.toFixed(1)}%），日内高低区间 ${fmtPrice(pickAlt.low)}–${fmtPrice(pickAlt.high)}${lsTxt}，资金费率 ${pickAlt.fundPct >= 0 ? "+" : ""}${pickAlt.fundPct.toFixed(4)}%`,
        `亿级换手区从来不是散户撑起来的，短线放进自选盯紧 ${fmtPrice(pickAlt.high)} 放量突破或 ${fmtPrice(pickAlt.low)} 失守后的趋势加速`
      ),
    });
  }

  // 6. BTC vs ETH Real-Time Leverage Density & Key Pivots
  if (btc && eth && btc.oiUsdM && eth.oiUsdM) {
    const ratio = (eth.oiUsdM / btc.oiUsdM * 100).toFixed(0);
    candidates.push({
      detector: "eth_btc_leverage_density",
      archetype: "trade_tape",
      category: "主流杠杆差·BTC与ETH关键位",
      primaryTicker: "$ETH",
      priority: 83,
      text: P(
        `拉一眼币安实时持仓结构，$BTC 合约 OI ${fmtUsdM(btc.oiUsdM)}，$ETH 合约 OI 高达 ${fmtUsdM(eth.oiUsdM)}，接近大饼体量的 ${ratio}%`,
        `单位市值杠杆明显更重导致以太波动率持续放大：当前 $ETH 报 ${fmtPrice(eth.mark)}（日内 ${fmtPrice(eth.low)}–${fmtPrice(eth.high)}），多头账户 ${eth.longPct?.toFixed(1) ?? "--"}%、费率 ${eth.fundPct >= 0 ? "+" : ""}${eth.fundPct.toFixed(4)}%`,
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
        priority: 81,
        text: P(
          `刚拉了一遍币安主流 1 小时合约主动买卖比（Taker Buy/Sell），市价资金正在明显挑边站`,
          `主动吃单买盘最强的是 ${strongestBuy.ticker} ，买卖比达到 ${strongestBuy.takerRatio.toFixed(2)}（现价 ${fmtPrice(strongestBuy.mark)}，24h ${strongestBuy.chgPct >= 0 ? "+" : ""}${strongestBuy.chgPct.toFixed(1)}%）`,
          `主动砸盘最重的是 ${strongestSell.ticker} ，买卖比压到 ${strongestSell.takerRatio.toFixed(2)}（现价 ${fmtPrice(strongestSell.mark)}），短线强弱配对紧盯这两个标的的延续度，别逆着主动流向硬扛`
        ),
      });
    }
  }

  // 8. Oversold / Capitulation Watch (High-vol Losers)
  const losers = [...perps].filter((x) => x.volM >= 25 && x.chgPct <= -4 && !BSTOCK_BASES.has(x.base)).sort((a, b) => a.chgPct - b.chgPct);
  if (losers.length >= 1) {
    const l = losers[0];
    const fundDiag = l.fundPct < -0.01
      ? `好消息是资金费率已经打成 ${l.fundPct.toFixed(4)}%，恐慌空头开始拥挤，存在超跌逼空反抽条件`
      : `但风险点在于资金费率仍维持在 ${l.fundPct >= 0 ? "+" : ""}${l.fundPct.toFixed(4)}%，说明左侧抄底盘还没洗透`;
    candidates.push({
      detector: "oversold_capitulation_watch",
      archetype: "trade_tape",
      category: "跌幅榜体检·超跌还是接飞刀",
      primaryTicker: l.ticker,
      priority: 79,
      text: P(
        `今天币安高成交跌幅榜头名是 ${l.ticker} ：24h 重挫 ${l.chgPct.toFixed(1)}% 报 ${fmtPrice(l.mark)}，合约放量 ${fmtUsdM(l.volM)}`,
        fundDiag,
        `日内低点卡在 ${fmtPrice(l.low)}，高波动回撤票最忌半山腰盲目补仓，等 15 分钟级别放量收针且费率拐头再看博弈盈亏比`
      ),
    });
  }

  // 9. DefiLlama 7d Protocol Revenue Top 10 (Chart-eligible!)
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
      title: "全链协议 7 日真实收入 Top 10：谁在熊市真正印钞",
      subtitle: `口径：DefiLlama 7 日协议净收入 (USD) · 数据实时抓取 ${bjDate()} ${bjHM()} BJ`,
      kpis: [
        { label: `#1 ${t1.name}`, value: `$${t1.rev7dM.toFixed(1)}M`, sub: "7 日净收入稳居全链第一", accent: "gold" },
        { label: `#2 ${t2.name}`, value: `$${t2.rev7dM.toFixed(1)}M`, sub: `前二合计吃掉 Top10 ${top2Share}% 份额`, accent: "blue" },
        { label: `#3 应用层龙头 · ${app1.name}`, value: `$${app1.rev7dM.toFixed(2)}M`, sub: `是 #4 ${app2.name} 的 ${(app1.rev7dM / Math.max(app2.rev7dM, 0.1)).toFixed(1)} 倍`, accent: "green" },
      ],
      rows: protocols.slice(2, 10).map((p, i) => ({
        label: `#${i + 3}  ${p.name.slice(0, 18)}`,
        rev7dM: p.rev7dM,
        chgStr: p.chg7dPct !== null ? `${p.chg7dPct >= 0 ? "+" : ""}${p.chg7dPct.toFixed(1)}%` : "稳健",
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

  // 10. DefiLlama Stablecoin 30d/7d Net Flow Divergence (Chart-eligible!)
  if (stables.length >= 8) {
    const totalB = stables.reduce((s, x) => s + x.mcapB, 0);
    const net30B = stables.reduce((s, x) => s + x.chg30dB, 0);
    const topGain = [...stables].sort((a, b) => b.chg30dPct - a.chg30dPct)[0];
    const topDrop = [...stables].sort((a, b) => a.chg30dPct - b.chg30dPct)[0];
    const usdt = stables.find((x) => x.symbol === "USDT");
    const usdc = stables.find((x) => x.symbol === "USDC");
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
      priority: wantChart ? 94 : 78,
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
        priority: 75,
        text: P(
          `扫一眼 DefiLlama 全链实时 TVL 座次，除以太坊外真正锁住大钱的公链梯队非常清晰`,
          `前排分别是 ${topNonEth[0].name}（$${topNonEth[0].tvlB.toFixed(2)}B）、${topNonEth[1].name}（$${topNonEth[1].tvlB.toFixed(2)}B）和 ${topNonEth[2].name}（$${topNonEth[2].tvlB.toFixed(2)}B），资金正高度向头部高流动生态集中`,
          `存量博弈阶段别碰没 TVL 支撑的空气公链，中线波段只盯 $SOL 、$BNB 和 $ETH 这类真实沉淀资金最多的主战场`
        ),
      });
    }
  }

  // 12. Cross-Asset Macro Tape: Gold (PAXG) vs BTC vs Tech/Semi Perp
  const nvda = perps.find((x) => x.symbol === "NVDAUSDT");
  if (btc && paxg && nvda) {
    candidates.push({
      detector: "cross_asset_macro_tape",
      archetype: "macro",
      category: "跨资产风向·黄金vs芯片vs大饼",
      primaryTicker: "$PAXG",
      priority: 82,
      text: P(
        `同一时刻拉平三条全球资金温度计，跨市场轮动逻辑一目了然`,
        `风险端 $NVDA 报 ${fmtPrice(nvda.mark)}（24h ${nvda.chgPct >= 0 ? "+" : ""}${nvda.chgPct.toFixed(1)}%，币安合约成交 ${fmtUsdM(nvda.volM)}），避险端黄金 $PAXG 稳在 ${fmtPrice(paxg.mark)}（${paxg.chgPct >= 0 ? "+" : ""}${paxg.chgPct.toFixed(2)}%）`,
        `夹在中间的 $BTC 现报 ${fmtPrice(btc.mark)}（${btc.chgPct >= 0 ? "+" : ""}${btc.chgPct.toFixed(1)}%），当芯片和黄金同时走强而大饼滞涨时，盯紧大饼补涨突破 ${fmtPrice(btc.high)} 或失守 ${fmtPrice(btc.low)} 的方向确认`
      ),
    });
  }

  return candidates.sort((a, b) => b.priority - a.priority);
}
