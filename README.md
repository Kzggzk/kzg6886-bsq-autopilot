# @KZG6886 Binance Square 7×24 Autopilot (40–80 帖/天 + 每 6 小时数据总结)

完全跑在 **GitHub Actions 私有云端** 的无人值守发帖与数据复盘引擎，关掉聊天窗口也能 365 天 7×24 连续运行。

## 核心能力
- **目标产能**：每 20 分钟云端触发一次（`*/20 * * * *`），实盘稳定在 **50–68 帖/天**（严格落入 40–80 帖/天目标区间，硬上限锁在 `78 / 24h`，距币安 100/24h 接口上限保留安全缓冲）。
- **12 路实时盘口与链上 Alpha 引擎**（[`src/alpha_engine.mjs`](src/alpha_engine.mjs)）：每次运行实时抓取币安现货/合约资金费率、期现基差、持仓量 OI、多空人数比、主动买卖比、美股芯片合约成交占比，以及 DefiLlama 实时稳定币流向、7 日协议收入 Top 10、公链 TVL，自动输出 **140–245 字短刀促交易短帖**。
- **动态黑金数据配图**（[`src/chart_dynamic.py`](src/chart_dynamic.py)）：每 ~6 条自动生成 1 张实时数据排行/背离图（配图占比 ~16%），含多空人数背离雷达、全链 7 日协议收入 Top 10、稳定币 30 日流向分化。
- **RSI v5.0 前置风控闸门**（[`src/gatekeeper.mjs`](src/gatekeeper.mjs)）：每次发布前实时拉取 `@KZG6886` 线上主页，强制校验 `≥18 分钟`防连发间隔、48h 实盘 trigram 去重（Jaccard < 0.28）、`≤3` `$TICKER`、零宽空行 `\n\u200b\n`、屏蔽 20022 敏感词与模板腔。
- **每 6 小时自动数据总结**（[`src/report_6h.mjs`](src/report_6h.mjs)）：北京时间 `00:05 / 06:05 / 12:05 / 18:05` 自动汇总近 6 小时和近 24 小时所有帖子的阅读、点赞、评论、转发、带图 vs 纯文增益、PENDING 限流告警与 RSI 调优建议，自动写入 `reports/LATEST_6H_REPORT.md` 并同步评论到置顶 GitHub Issue（开启 GitHub 通知即可手机直收）。

## 一键急停 / 配置
- **急停开关**：在仓库 `Settings → Secrets and variables → Actions → Variables` 新建 `HALT_POSTING = true`（或在根目录放一个空的 `HALT` 文件），所有发帖立即安全暂停。
- **密钥安全**：在仓库 `Settings → Secrets and variables → Actions → Secrets` 配置 `BINANCE_SQUARE_OPENAPI_KEY`，代码库绝不保存任何明文 Key。
- **插播定制帖**：将 JSON 放入 `queue/` 目录即可在下一个 20 分钟周期优先发出（支持 `not_before` 与 `expires_at` 过期自动作废）。
