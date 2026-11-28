#!/usr/bin/python3
"""
Dynamic Dark-Theme Financial Chart Generator for @KZG6886 GitHub Actions Autopilot (v3.0).
Usage: python3 src/chart_dynamic.py <spec.json> <output.png>
Supported chart types: ls_radar | protocol_rev | stablecoin_flow | macro_delta
"""
import json
import os
import subprocess
import sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches
from matplotlib import font_manager


def find_font(candidates):
    for p in candidates:
        if os.path.exists(p):
            return p
    try:
        out = subprocess.check_output(["fc-match", ":lang=zh", "-f", "%{file}"], text=True).strip()
        if out and os.path.exists(out):
            return out
    except Exception:
        pass
    return font_manager.findfont("DejaVu Sans")


FONT_BOLD = find_font([
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
])
FONT_REG = find_font([
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    FONT_BOLD,
])

FP_TITLE = font_manager.FontProperties(fname=FONT_BOLD, size=26)
FP_SUB = font_manager.FontProperties(fname=FONT_REG, size=14)
FP_SEC = font_manager.FontProperties(fname=FONT_BOLD, size=13.5)
FP_LABEL = font_manager.FontProperties(fname=FONT_BOLD, size=14)
FP_VAL = font_manager.FontProperties(fname=FONT_BOLD, size=13)
FP_META = font_manager.FontProperties(fname=FONT_REG, size=12)
FP_KPI_LBL = font_manager.FontProperties(fname=FONT_REG, size=11.5)
FP_KPI_VAL = font_manager.FontProperties(fname=FONT_BOLD, size=19.5)
FP_KPI_SUB = font_manager.FontProperties(fname=FONT_REG, size=11)
FP_FOOT = font_manager.FontProperties(fname=FONT_REG, size=11)
FP_WM = font_manager.FontProperties(fname=FONT_BOLD, size=13)

BG = "#0B0E11"
CARD = "#14181F"
BORDER = "#242B35"
GRID = "#1E242D"
TEXT = "#EAECEF"
MUTED = "#8A94A6"
GOLD = "#F0B90B"
GREEN = "#2EBD85"
RED = "#F6465D"
BLUE = "#3B82F6"
CYAN = "#22D3EE"
COLOR_MAP = {"gold": GOLD, "green": GREEN, "red": RED, "blue": BLUE, "cyan": CYAN, "muted": "#64748B", "text": TEXT}


def draw_kpi(ax, x, y, w, h, label, value, sub, accent=GOLD):
    rect = patches.FancyBboxPatch(
        (x, y), w, h,
        boxstyle="round,pad=0.008,rounding_size=0.015",
        facecolor=CARD, edgecolor=BORDER, linewidth=1.2,
        transform=ax.transAxes, clip_on=False
    )
    ax.add_patch(rect)
    ax.add_patch(patches.Rectangle(
        (x, y + 0.012), 0.0045, h - 0.024,
        facecolor=accent, edgecolor="none",
        transform=ax.transAxes, clip_on=False
    ))
    ax.text(x + 0.015, y + h - 0.022, label, fontproperties=FP_KPI_LBL, color=MUTED, va="top", ha="left", transform=ax.transAxes)
    ax.text(x + 0.015, y + h * 0.45, value, fontproperties=FP_KPI_VAL, color=accent, va="center", ha="left", transform=ax.transAxes)
    ax.text(x + 0.015, y + 0.015, sub, fontproperties=FP_KPI_SUB, color=TEXT, va="bottom", ha="left", transform=ax.transAxes)


def render_ls_radar(spec, out_path):
    rows = list(reversed(spec["rows"][:10]))
    fig = plt.figure(figsize=(16, 10.6), dpi=120, facecolor=BG)
    bg = fig.add_axes([0, 0, 1, 1], facecolor=BG)
    bg.axis("off")

    bg.add_patch(patches.Rectangle((0.038, 0.940), 0.006, 0.038, facecolor=GOLD, transform=bg.transAxes))
    bg.text(0.052, 0.973, spec["title"], fontproperties=FP_TITLE, color=TEXT, va="top", ha="left", transform=bg.transAxes)
    bg.text(0.052, 0.928, spec["subtitle"], fontproperties=FP_SUB, color=MUTED, va="top", ha="left", transform=bg.transAxes)

    xs = [0.038, 0.352, 0.666]
    for i, k in enumerate(spec["kpis"][:3]):
        draw_kpi(bg, xs[i], 0.784, 0.296, 0.100, k["label"], k["value"], k["sub"], COLOR_MAP.get(k.get("accent", "gold"), GOLD))

    bg.text(0.042, 0.744, "币安永续标的", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.text(0.350, 0.744, "多头账户占比偏离 (相对 50% 中轴)", fontproperties=FP_SEC, color=MUTED, ha="center", va="center", transform=bg.transAxes)
    bg.text(0.625, 0.744, "合约 OI", fontproperties=FP_SEC, color=MUTED, ha="right", va="center", transform=bg.transAxes)
    bg.text(0.722, 0.744, "资金费率", fontproperties=FP_SEC, color=MUTED, ha="right", va="center", transform=bg.transAxes)
    bg.text(0.744, 0.744, "24h 涨跌 / 信号", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.plot([0.038, 0.962], [0.725, 0.725], color=BORDER, linewidth=1.2, transform=bg.transAxes)

    ax = fig.add_axes([0.155, 0.088, 0.385, 0.622], facecolor="none")
    ax.set_xlim(-38, 42)
    ax.set_ylim(-0.6, len(rows) - 0.4)
    ax.axvline(0, color="#6B7280", linewidth=1.4, zorder=2)
    for gx in [-25, -15, 15, 25]:
        ax.axvline(gx, color=GRID, linewidth=0.9, linestyle="--", zorder=1)

    for idx, r in enumerate(rows):
        long_pct = float(r["longPct"])
        delta = long_pct - 50.0
        y_fig = ax.transData.transform((0, idx))[1] / (fig.get_figheight() * fig.dpi)
        if idx % 2 == 1:
            bg.add_patch(patches.Rectangle((0.038, y_fig - 0.028), 0.924, 0.056, facecolor="#121720", edgecolor="none", transform=bg.transAxes, zorder=0))
        bar_col = GOLD if long_pct >= 74 else (GREEN if delta >= 0 else RED)
        ax.barh(idx, delta, height=0.54, color=bar_col, edgecolor="none", zorder=3, alpha=0.93)
        if delta >= 0:
            ax.text(delta + 1.2, idx, f"{long_pct:.1f}%多", fontproperties=FP_VAL, color=bar_col, va="center", ha="left", zorder=4)
        else:
            ax.text(delta - 1.2, idx, f"{100.0 - long_pct:.1f}%空", fontproperties=FP_VAL, color=RED, va="center", ha="right", zorder=4)
        bg.text(0.042, y_fig, r["ticker"], fontproperties=FP_LABEL, color=bar_col if abs(delta) >= 15 else TEXT, va="center", ha="left", transform=bg.transAxes)
        bg.text(0.625, y_fig, r["oi"], fontproperties=FP_META, color=TEXT, va="center", ha="right", transform=bg.transAxes)
        f_val = float(r["fundPct"])
        f_col = RED if f_val <= -0.05 else (CYAN if f_val < 0 else (GOLD if f_val >= 0.02 else MUTED))
        bg.text(0.722, y_fig, r["fundStr"], fontproperties=FP_VAL, color=f_col, va="center", ha="right", transform=bg.transAxes)
        bg.text(0.744, y_fig, r["note"], fontproperties=FP_META, color=MUTED, va="center", ha="left", transform=bg.transAxes)

    ax.set_yticks([])
    ax.set_xticks([-25, -15, 0, 15, 25])
    ax.set_xticklabels(["75%空", "65%空", "50%均衡", "65%多", "75%多"], fontproperties=FP_META, color=MUTED)
    for sp in ["top", "right", "left"]:
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color(BORDER)
    ax.tick_params(axis="x", colors=MUTED, length=4)

    bg.plot([0.038, 0.962], [0.052, 0.052], color=BORDER, linewidth=1.0, transform=bg.transAxes)
    bg.text(0.038, 0.026, spec["footer"], fontproperties=FP_FOOT, color=MUTED, va="center", ha="left", transform=bg.transAxes)
    bg.text(0.962, 0.026, "@KZG6886 · 口罩哥", fontproperties=FP_WM, color=GOLD, va="center", ha="right", transform=bg.transAxes)
    fig.savefig(out_path, dpi=120, facecolor=BG)
    plt.close(fig)


def render_protocol_rev(spec, out_path):
    apps = list(reversed(spec["rows"][:8]))
    fig = plt.figure(figsize=(16, 10.4), dpi=120, facecolor=BG)
    bg = fig.add_axes([0, 0, 1, 1], facecolor=BG)
    bg.axis("off")

    bg.add_patch(patches.Rectangle((0.038, 0.938), 0.006, 0.040, facecolor=GOLD, transform=bg.transAxes))
    bg.text(0.052, 0.972, spec["title"], fontproperties=FP_TITLE, color=TEXT, va="top", ha="left", transform=bg.transAxes)
    bg.text(0.052, 0.925, spec["subtitle"], fontproperties=FP_SUB, color=MUTED, va="top", ha="left", transform=bg.transAxes)

    xs = [0.038, 0.352, 0.666]
    for i, k in enumerate(spec["kpis"][:3]):
        draw_kpi(bg, xs[i], 0.774, 0.296, 0.106, k["label"], k["value"], k["sub"], COLOR_MAP.get(k.get("accent", "gold"), GOLD))

    bg.text(0.042, 0.730, "#3 – #10  非稳定币链上协议 7 日真实收入排行（百万美元）", fontproperties=FP_SEC, color=GOLD, ha="left", va="center", transform=bg.transAxes)
    bg.text(0.730, 0.730, "7日环比", fontproperties=FP_SEC, color=MUTED, ha="right", va="center", transform=bg.transAxes)
    bg.text(0.758, 0.730, "分类", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.plot([0.038, 0.962], [0.710, 0.710], color=BORDER, linewidth=1.2, transform=bg.transAxes)

    max_v = max([float(a["rev7dM"]) for a in apps] + [5.0]) * 1.25
    ax = fig.add_axes([0.245, 0.092, 0.415, 0.598], facecolor="none")
    ax.set_xlim(0, max_v)
    ax.set_ylim(-0.6, len(apps) - 0.4)

    for idx, a in enumerate(apps):
        val = float(a["rev7dM"])
        y_fig = ax.transData.transform((0, idx))[1] / (fig.get_figheight() * fig.dpi)
        if idx % 2 == 1:
            bg.add_patch(patches.Rectangle((0.038, y_fig - 0.033), 0.924, 0.066, facecolor="#121720", edgecolor="none", transform=bg.transAxes, zorder=0))
        col = COLOR_MAP.get(a.get("color", "blue"), BLUE)
        ax.barh(idx, val, height=0.54, color=col, edgecolor="none", zorder=3, alpha=0.94)
        ax.text(val + max_v * 0.02, idx, f"${val:.2f}M", fontproperties=FP_VAL, color=col if col in (GOLD, GREEN) else TEXT, va="center", ha="left", zorder=4)
        bg.text(0.042, y_fig, a["label"], fontproperties=FP_LABEL, color=col if col in (GOLD, GREEN) else TEXT, va="center", ha="left", transform=bg.transAxes)
        chg_s = a["chgStr"]
        chg_c = GREEN if chg_s.startswith("+") else (RED if chg_s.startswith("-") else MUTED)
        bg.text(0.730, y_fig, chg_s, fontproperties=FP_VAL, color=chg_c, va="center", ha="right", transform=bg.transAxes)
        bg.text(0.758, y_fig, a["note"], fontproperties=FP_META, color=MUTED, va="center", ha="left", transform=bg.transAxes)

    ax.set_yticks([])
    for sp in ["top", "right", "left"]:
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color(BORDER)
    ax.tick_params(axis="x", colors=MUTED, length=4)

    bg.plot([0.038, 0.962], [0.055, 0.055], color=BORDER, linewidth=1.0, transform=bg.transAxes)
    bg.text(0.038, 0.028, spec["footer"], fontproperties=FP_FOOT, color=MUTED, va="center", ha="left", transform=bg.transAxes)
    bg.text(0.962, 0.028, "@KZG6886 · 口罩哥", fontproperties=FP_WM, color=GOLD, va="center", ha="right", transform=bg.transAxes)
    fig.savefig(out_path, dpi=120, facecolor=BG)
    plt.close(fig)


def render_stablecoin_flow(spec, out_path):
    rows = list(reversed(spec["rows"][:10]))
    fig = plt.figure(figsize=(16, 10.4), dpi=120, facecolor=BG)
    bg = fig.add_axes([0, 0, 1, 1], facecolor=BG)
    bg.axis("off")

    bg.add_patch(patches.Rectangle((0.038, 0.938), 0.006, 0.040, facecolor=GOLD, transform=bg.transAxes))
    bg.text(0.052, 0.972, spec["title"], fontproperties=FP_TITLE, color=TEXT, va="top", ha="left", transform=bg.transAxes)
    bg.text(0.052, 0.925, spec["subtitle"], fontproperties=FP_SUB, color=MUTED, va="top", ha="left", transform=bg.transAxes)

    xs = [0.038, 0.352, 0.666]
    for i, k in enumerate(spec["kpis"][:3]):
        draw_kpi(bg, xs[i], 0.778, 0.296, 0.102, k["label"], k["value"], k["sub"], COLOR_MAP.get(k.get("accent", "gold"), GOLD))

    bg.text(0.042, 0.736, "稳定币项目", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.text(0.395, 0.736, "30 日市值涨跌幅 (%)", fontproperties=FP_SEC, color=MUTED, ha="center", va="center", transform=bg.transAxes)
    bg.text(0.675, 0.736, "30日净变化", fontproperties=FP_SEC, color=MUTED, ha="right", va="center", transform=bg.transAxes)
    bg.text(0.775, 0.736, "当前市值", fontproperties=FP_SEC, color=MUTED, ha="right", va="center", transform=bg.transAxes)
    bg.text(0.800, 0.736, "近7日流向", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.plot([0.038, 0.962], [0.716, 0.716], color=BORDER, linewidth=1.2, transform=bg.transAxes)

    pcts = [float(r["pct"]) for r in rows]
    lo = min(min(pcts) * 1.32, -18)
    hi = max(max(pcts) * 1.45, 18)
    ax = fig.add_axes([0.195, 0.088, 0.385, 0.615], facecolor="none")
    ax.set_xlim(lo, hi)
    ax.set_ylim(-0.6, len(rows) - 0.4)
    ax.axvline(0, color="#6B7280", linewidth=1.3, zorder=2)

    for idx, r in enumerate(rows):
        pct = float(r["pct"])
        y_fig = ax.transData.transform((0, idx))[1] / (fig.get_figheight() * fig.dpi)
        if idx % 2 == 1:
            bg.add_patch(patches.Rectangle((0.038, y_fig - 0.028), 0.924, 0.056, facecolor="#121720", edgecolor="none", transform=bg.transAxes, zorder=0))
        bar_col = GREEN if pct >= 0 else (GOLD if r["symbol"] in ("USDT", "USDC") else RED)
        ax.barh(idx, pct, height=0.54, color=bar_col, edgecolor="none", zorder=3, alpha=0.94)
        span = hi - lo
        if pct >= 0:
            ax.text(pct + span * 0.018, idx, f"+{pct:.1f}%", fontproperties=FP_VAL, color=GREEN, va="center", ha="left", zorder=4)
        else:
            ax.text(pct - span * 0.018, idx, f"{pct:.1f}%", fontproperties=FP_VAL, color=bar_col, va="center", ha="right", zorder=4)
        bg.text(0.042, y_fig, r["label"], fontproperties=FP_LABEL, color=GREEN if pct > 3 else (RED if pct < -25 else TEXT), va="center", ha="left", transform=bg.transAxes)
        bg.text(0.675, y_fig, r["net30"], fontproperties=FP_VAL, color=GREEN if r["net30"].startswith("+") else RED, va="center", ha="right", transform=bg.transAxes)
        bg.text(0.775, y_fig, r["mcap"], fontproperties=FP_META, color=TEXT, va="center", ha="right", transform=bg.transAxes)
        bg.text(0.800, y_fig, r["net7"], fontproperties=FP_META, color=GREEN if r["net7"].startswith("+") else MUTED, va="center", ha="left", transform=bg.transAxes)

    ax.set_yticks([])
    for sp in ["top", "right", "left"]:
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color(BORDER)
    ax.tick_params(axis="x", colors=MUTED, length=4)

    bg.plot([0.038, 0.962], [0.052, 0.052], color=BORDER, linewidth=1.0, transform=bg.transAxes)
    bg.text(0.038, 0.026, spec["footer"], fontproperties=FP_FOOT, color=MUTED, va="center", ha="left", transform=bg.transAxes)
    bg.text(0.962, 0.026, "@KZG6886 · 口罩哥", fontproperties=FP_WM, color=GOLD, va="center", ha="right", transform=bg.transAxes)
    fig.savefig(out_path, dpi=120, facecolor=BG)
    plt.close(fig)


def render_macro_delta(spec, out_path):
    rows = list(reversed(spec["rows"][:10]))
    fig = plt.figure(figsize=(16, 10.6), dpi=120, facecolor=BG)
    bg = fig.add_axes([0, 0, 1, 1], facecolor=BG)
    bg.axis("off")

    bg.add_patch(patches.Rectangle((0.038, 0.940), 0.006, 0.038, facecolor=GOLD, transform=bg.transAxes))
    bg.text(0.052, 0.973, spec["title"], fontproperties=FP_TITLE, color=TEXT, va="top", ha="left", transform=bg.transAxes)
    bg.text(0.052, 0.928, spec["subtitle"], fontproperties=FP_SUB, color=MUTED, va="top", ha="left", transform=bg.transAxes)

    xs = [0.038, 0.352, 0.666]
    for i, k in enumerate(spec["kpis"][:3]):
        draw_kpi(bg, xs[i], 0.784, 0.296, 0.100, k["label"], k["value"], k["sub"], COLOR_MAP.get(k.get("accent", "gold"), GOLD))

    bg.text(0.042, 0.744, "跨市场资产", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.text(0.390, 0.744, "24h / 日内涨跌幅对比 (%)", fontproperties=FP_SEC, color=MUTED, ha="center", va="center", transform=bg.transAxes)
    bg.text(0.680, 0.744, "最新报价", fontproperties=FP_SEC, color=MUTED, ha="right", va="center", transform=bg.transAxes)
    bg.text(0.715, 0.744, "盘口结构 / Delta 信号", fontproperties=FP_SEC, color=MUTED, ha="left", va="center", transform=bg.transAxes)
    bg.plot([0.038, 0.962], [0.725, 0.725], color=BORDER, linewidth=1.2, transform=bg.transAxes)

    pcts = [float(r["pct"]) for r in rows]
    max_abs = max([abs(p) for p in pcts] + [2.5]) * 1.45
    ax = fig.add_axes([0.195, 0.088, 0.385, 0.622], facecolor="none")
    ax.set_xlim(-max_abs, max_abs)
    ax.set_ylim(-0.6, len(rows) - 0.4)
    ax.axvline(0, color="#6B7280", linewidth=1.4, zorder=2)

    for idx, r in enumerate(rows):
        pct = float(r["pct"])
        y_fig = ax.transData.transform((0, idx))[1] / (fig.get_figheight() * fig.dpi)
        if idx % 2 == 1:
            bg.add_patch(patches.Rectangle((0.038, y_fig - 0.028), 0.924, 0.056, facecolor="#121720", edgecolor="none", transform=bg.transAxes, zorder=0))
        is_crypto = r.get("group") == "crypto"
        bar_col = (GOLD if is_crypto else GREEN) if pct >= 0 else RED
        ax.barh(idx, pct, height=0.54, color=bar_col, edgecolor="none", zorder=3, alpha=0.93)
        pad = max_abs * 0.04
        if pct >= 0:
            ax.text(pct + pad, idx, f"+{pct:.2f}%", fontproperties=FP_VAL, color=bar_col, va="center", ha="left", zorder=4)
        else:
            ax.text(pct - pad, idx, f"{pct:.2f}%", fontproperties=FP_VAL, color=RED, va="center", ha="right", zorder=4)
        bg.text(0.042, y_fig, r["label"], fontproperties=FP_LABEL, color=GOLD if is_crypto else TEXT, va="center", ha="left", transform=bg.transAxes)
        bg.text(0.680, y_fig, r["price"], fontproperties=FP_VAL, color=TEXT, va="center", ha="right", transform=bg.transAxes)
        bg.text(0.715, y_fig, r["note"], fontproperties=FP_META, color=MUTED, va="center", ha="left", transform=bg.transAxes)

    ax.set_yticks([])
    for sp in ["top", "right", "left"]:
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color(BORDER)
    ax.tick_params(axis="x", colors=MUTED, length=4)

    bg.plot([0.038, 0.962], [0.052, 0.052], color=BORDER, linewidth=1.0, transform=bg.transAxes)
    bg.text(0.038, 0.026, spec["footer"], fontproperties=FP_FOOT, color=MUTED, va="center", ha="left", transform=bg.transAxes)
    bg.text(0.962, 0.026, "@KZG6886 · 口罩哥", fontproperties=FP_WM, color=GOLD, va="center", ha="right", transform=bg.transAxes)
    fig.savefig(out_path, dpi=120, facecolor=BG)
    plt.close(fig)


if __name__ == "__main__":
    spec_path, out_path = sys.argv[1], sys.argv[2]
    with open(spec_path, "r", encoding="utf-8") as f:
        spec = json.load(f)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    kind = spec.get("type")
    if kind == "ls_radar":
        render_ls_radar(spec, out_path)
    elif kind == "protocol_rev":
        render_protocol_rev(spec, out_path)
    elif kind == "stablecoin_flow":
        render_stablecoin_flow(spec, out_path)
    elif kind == "macro_delta":
        render_macro_delta(spec, out_path)
    else:
        raise ValueError(f"Unknown chart type: {kind}")
    print(f"CHART_OK: {out_path}")
