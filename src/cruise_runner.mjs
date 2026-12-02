#!/usr/bin/env node
/**
 * 5.2-Hour Continuous Cloud Relay Cruise Runner for @KZG6886 (v4.0)
 * Guarantees 60-90 ultra-high-quality posts/day even if GitHub Actions on:schedule
 * only fires once every 4-6 hours. Each shift runs continuously for CRUISE_MINUTES (default 310m),
 * publishing 1 fresh heat-adaptive post every 14-21 minutes, immediately committing state/sent/ledger,
 * immediately posting every live post (text + link + chart) to Issue #2, and auto-updating Issue #1
 * whenever a 6h Beijing window crosses — then handing off seamlessly to the queued next shift!
 */
import fs from "fs";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TMP_DIR = path.join(ROOT, "tmp");
fs.mkdirSync(TMP_DIR, { recursive: true });

const CRUISE_MINUTES = Math.max(1, Number(process.env.CRUISE_MINUTES || 310));
const MAX_POSTS = Math.max(1, Number(process.env.MAX_POSTS_THIS_CRUISE || 26));
const DRY_RUN = process.env.DRY_RUN === "true" || process.argv.includes("--dry-run");
const FORCE_CHART_FIRST = process.env.FORCE_CHART === "true" || process.argv.includes("--force-chart");
const START_MS = Date.now();
const DEADLINE_MS = START_MS + CRUISE_MINUTES * 60000;

function bjNow() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " BJ";
}

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function runShell(cmd, args, { allowFail = true } = {}) {
  const res = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", env: process.env });
  if (res.stdout?.trim()) console.log(res.stdout.trim());
  if (res.stderr?.trim()) console.error(res.stderr.trim());
  if (!allowFail && res.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} exited ${res.status}`);
  }
  return res;
}

function syncGitPull() {
  runShell("git", ["pull", "--rebase", "origin", "main"], { allowFail: true });
}

function commitAndPush(msg) {
  if (DRY_RUN) return;
  runShell("git", ["config", "user.name", "bsq-autopilot[bot]"]);
  runShell("git", ["config", "user.email", "bsq-autopilot@users.noreply.github.com"]);
  runShell("git", ["add", "state/", "sent/", "queue/", "logs/", "reports/"]);
  const diff = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: ROOT });
  if (diff.status !== 0) {
    runShell("git", ["commit", "-m", msg]);
    for (let attempt = 0; attempt < 3; attempt++) {
      runShell("git", ["pull", "--rebase", "origin", "main"]);
      const push = runShell("git", ["push", "origin", "main"]);
      if (push.status === 0) break;
      spawnSync("sleep", ["3"]);
    }
  }
}

function postIssueComment(title, bodyFile) {
  if (DRY_RUN || !process.env.GH_TOKEN || !fs.existsSync(bodyFile)) return;
  try {
    const out = execFileSync(
      "gh",
      ["issue", "list", "--state", "open", "--search", `${title} in:title`, "--json", "number", "--jq", ".[0].number // empty"],
      { cwd: ROOT, encoding: "utf8", env: process.env }
    ).trim();
    if (!out) {
      runShell("gh", ["issue", "create", "--title", title, "--body-file", bodyFile]);
    } else {
      runShell("gh", ["issue", "comment", out, "--body-file", bodyFile]);
    }
  } catch (err) {
    console.error(`[ISSUE_WARN] ${title}: ${err.message}`);
  }
}

function parseLastJsonEvent(stdout) {
  const lines = String(stdout || "").trim().split("\n").reverse();
  for (const line of lines) {
    if (line.startsWith("{") && line.endsWith("}")) {
      try {
        return JSON.parse(line);
      } catch {}
    }
  }
  return null;
}

console.log(`[CRUISE_START] ${bjNow()} | duration=${CRUISE_MINUTES}m | maxPosts=${MAX_POSTS} | dryRun=${DRY_RUN}`);

let publishedCount = 0;
let iteration = 0;

while (Date.now() < DEADLINE_MS - 90 * 1000 && publishedCount < MAX_POSTS) {
  iteration++;
  syncGitPull();

  if (process.env.HALT_POSTING === "true" || fs.existsSync(path.join(ROOT, "HALT"))) {
    console.log(`[CRUISE_HALT] ${bjNow()} | HALT_POSTING=true or HALT file detected, exiting cleanly.`);
    break;
  }

  // Clear per-iteration issue markers
  const postCommentFile = path.join(TMP_DIR, "LATEST_PUBLISHED_COMMENT.md");
  const reportDueFile = path.join(TMP_DIR, "REPORT_6H_DUE");
  const lowWaterFile = path.join(TMP_DIR, "LOW_WATER_ALERT.md");
  if (fs.existsSync(postCommentFile)) fs.unlinkSync(postCommentFile);
  if (fs.existsSync(reportDueFile)) fs.unlinkSync(reportDueFile);
  if (fs.existsSync(lowWaterFile)) fs.unlinkSync(lowWaterFile);

  const cycleArgs = [path.join(__dirname, "auto_publish_cycle.mjs")];
  if (DRY_RUN) cycleArgs.push("--dry-run");
  if (FORCE_CHART_FIRST && iteration === 1) cycleArgs.push("--force-chart");

  console.log(`\n[CRUISE_ITER ${iteration}] ${bjNow()} | published_so_far=${publishedCount}`);
  const res = spawnSync(process.execPath, cycleArgs, { cwd: ROOT, encoding: "utf8", env: process.env });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);

  const evt = parseLastJsonEvent(res.stdout);
  if (evt?.event === "published_ok") {
    publishedCount++;
    commitAndPush(`chore(cruise): publish ${evt.source} (#${evt.id ?? "ok"})`);
    postIssueComment("📰 @KZG6886 实时发帖全文与链接流水", postCommentFile);
  } else {
    commitAndPush("chore(cruise): update snapshot/report state");
  }

  if (fs.existsSync(lowWaterFile)) {
    postIssueComment("📰 @KZG6886 实时发帖全文与链接流水", lowWaterFile);
  }

  if (fs.existsSync(reportDueFile)) {
    postIssueComment("📊 @KZG6886 每6小时发帖数据总结", path.join(ROOT, "reports", "ISSUE_BODY.md"));
  }

  if (DRY_RUN || publishedCount >= MAX_POSTS) break;

  // Compute smart sleep until next cycle
  let sleepMin = 15.2;
  if (evt?.event === "published_ok") {
    const gap = Number(evt.pacing?.minGapMin || 15);
    const jitter = (Math.random() * 1.1) + 0.4; // +0.4m to +1.5m natural variance
    sleepMin = gap + jitter;
  } else if (evt?.event === "skipped_spacing") {
    const gap = Number(evt.minGap || 15);
    const elapsed = Number(evt.minsSinceLast || 0);
    sleepMin = Math.max(1.5, gap - elapsed + 0.7);
  } else if (evt?.event === "skipped_24h_cap") {
    sleepMin = 18;
  } else if (evt?.event === "skipped_anti_ai_no_template_fallback" || evt?.event === "skipped_strict_llm_only") {
    sleepMin = 5;
  } else if (evt?.event === "no_candidate_passed") {
    sleepMin = 10;
  } else if (res.status !== 0) {
    sleepMin = 6;
  }

  const remainMin = (DEADLINE_MS - Date.now()) / 60000;
  if (remainMin < sleepMin + 1.2) {
    console.log(`[CRUISE_HANDOFF] ${bjNow()} | remaining=${remainMin.toFixed(1)}m < nextSleep=${sleepMin.toFixed(1)}m -> ending shift cleanly for relay.`);
    break;
  }

  console.log(`[CRUISE_SLEEP] ${bjNow()} | event=${evt?.event ?? "err"} | sleeping ${sleepMin.toFixed(1)}m (remaining shift ${remainMin.toFixed(1)}m)`);
  await sleepMs(Math.round(sleepMin * 60000));
}

function ensureNextShiftQueued() {
  if (DRY_RUN || !process.env.GH_TOKEN || !process.env.GITHUB_ACTIONS) return;
  if (process.env.HALT_POSTING === "true" || fs.existsSync(path.join(ROOT, "HALT"))) return;
  try {
    const queued = execFileSync(
      "gh",
      ["run", "list", "--workflow", "autopublish.yml", "--status", "queued", "--limit", "5", "--json", "databaseId", "--jq", "length"],
      { cwd: ROOT, encoding: "utf8", env: process.env }
    ).trim();
    if (Number(queued || 0) > 0) {
      console.log(`[CRUISE_RELAY] ${bjNow()} | Next shift already queued (${queued}) -> clean handoff.`);
      return;
    }
    const res = runShell("gh", ["workflow", "run", "autopublish.yml", "-f", `cruise_minutes=${CRUISE_MINUTES}`]);
    if (res.status === 0) {
      console.log(`[CRUISE_RELAY] ${bjNow()} | Self-dispatched next ${CRUISE_MINUTES}m shift cleanly.`);
    } else {
      console.log(`[CRUISE_RELAY] ${bjNow()} | Self-dispatch skipped/blocked (cron relay remains active).`);
    }
  } catch (err) {
    console.log(`[CRUISE_RELAY] ${bjNow()} | Self-dispatch check skipped (${err.message}); cron relay remains active.`);
  }
}

console.log(`[CRUISE_DONE] ${bjNow()} | iterations=${iteration} | published=${publishedCount} | elapsed=${((Date.now() - START_MS) / 60000).toFixed(1)}m`);
ensureNextShiftQueued();
