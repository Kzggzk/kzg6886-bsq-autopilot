# 🧠 @KZG6886 Human-First Anti-AI Newsroom (v6.0) × 7×24 Cloud Autopilot

## 核心原则（基于 364 条 @KZG6886 历史真帖实证校准）

- **真实基线**：中位字数 **176 字**（p25=143, p75=227），**93% 不塞 `$TICKER`**，**92% 不写“开关”**，底色是 **「左达右饼」AI/半导体/美港股 + 全球普适热点 + 行业人物文化**，绝非 24 小时合约做单机器人。
- **永久枪毙 JS 模板兜底**（`config.json`: `"allow_template_fallback": false`）：永不再发 0-token 的快照/费率/OI/英文 RSS 拼接模板帖。
- **实证反 AI 味查杀器**（`src/gatekeeper.mjs` -> `computeAiSmellScore()`）：
  - 回测 359 条历史真帖通过率 **97.8%**（均分 `3.6/100`）；
  - 回测 12/01–12/02 机器人模板帖查杀率 **100%**（阈值 `max_ai_smell: 26`，编辑部内部要求 `<= 10`）。

## 三层架构

```
Tier 1 · Antigravity 4-Agent 反 AI 真人编辑部（kzg6886-antigravity-newsroom）
  ├─ Desk 1：“左达” AI / 算力 / 半导体 / 美港股大厂（0 做单信号）
  ├─ Desk 2：全球普适大热点 / 政经 / 宏观 / 商业社会（跳出币圈自嗨）
  ├─ Desk 3：币圈人物与行业文化 / 真人闲聊“右饼”（仅极少量自然盘面观感）
  └─ Desk 4：反 AI 毒舌行刑官（aiSmell <= 10、跨组去重、字数节奏打散）
        │
        ▼  node src/ingest_editorial_batch.mjs --append --hours 42 ...
           git push origin main
Tier 2 · GitHub Public Cloud 5.2h 自我接力巡航（40–60 帖/天安全档，0 秒断档）
  ├─ 优先发 queue/*.json（毫秒级水合 {{PRICE:BTC}} 等实时占位符）
  ├─ 若 queue/ 发空且配了 GEMINI / ANTHROPIC / OPENROUTER / OPENAI Key：
  │   自动切换 src/llm_newsroom.mjs（3-Pass 真人样板 + 反 AI 味重写）
  └─ 若 queue/ 发空且未配 Key：严格停发模板（allow_template_fallback: false）并在 Issue #2 发低水位补弹预警
```
