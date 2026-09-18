"""Plot the empirical distribution of edge_vs1 (no normality assumed) and
redo hand-quality tiers using empirical percentile rank instead of z-scores.
"""
import csv
from pathlib import Path

import numpy as np
import matplotlib.pyplot as plt
import matplotlib.font_manager as fm

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
FIGURES = ROOT / "figures"

# --- dataviz palette (light mode, sequential blue) ---
SURFACE = "#fcfcfb"
INK_PRIMARY = "#0b0b0b"
INK_SECONDARY = "#52514e"
INK_MUTED = "#898781"
GRID = "#e1e0d9"
BASELINE = "#c3c2b7"
SEQ_BLUE = "#2a78d6"
SEQ_BLUE_LIGHT = "#9ec5f4"

plt.rcParams["font.family"] = "sans-serif"
plt.rcParams["font.sans-serif"] = ["Helvetica", "Arial", "DejaVu Sans"]

rows = list(csv.DictReader(open(DATA / "rigorous_ranking.csv")))
for r in rows:
    for k in r:
        if k != "hand":
            r[k] = float(r[k])

edge = np.array([r["edge_vs1"] for r in rows])
hands = [r["hand"] for r in rows]

def combo_count(h):
    return 6 if len(h) == 2 else (4 if h[2] == "s" else 12)

weights = np.array([combo_count(h) for h in hands])

# ---------- empirical percentile ranks (no distribution assumed) ----------
order = np.argsort(-edge)  # descending
n = len(edge)
unweighted_pct = np.empty(n)
unweighted_pct[order] = 100 * (1 - np.arange(n) / (n - 1))

# weighted percentile: fraction of total combo-weight strictly better than this hand
sort_idx = np.argsort(-edge)
cum_weight_better = np.zeros(n)
running = 0
for idx in sort_idx:
    cum_weight_better[idx] = running
    running += weights[idx]
weighted_pct = 100 * (1 - cum_weight_better / weights.sum())

# ---------- plot ----------
fig, ax = plt.subplots(figsize=(10, 6), dpi=150)
fig.patch.set_facecolor(SURFACE)
ax.set_facecolor(SURFACE)

bins = np.linspace(edge.min(), edge.max(), 24)
counts, bin_edges, patches = ax.hist(
    edge * 100, bins=bins * 100, color=SEQ_BLUE, edgecolor=SURFACE, linewidth=0.6, zorder=3
)

median = np.median(edge) * 100
mean = edge.mean() * 100
ax.set_ylim(0, counts.max() * 1.18)
ax.axvline(median, color=INK_SECONDARY, linestyle="--", linewidth=1.2, zorder=4)
ax.axvline(mean, color=SEQ_BLUE_LIGHT, linestyle="--", linewidth=1.2, zorder=4)
ax.text(0.015, 0.94,
        f"median {median:.1f}%   ·   mean {mean:.1f}%   (mean > median: right-skewed)",
        transform=ax.transAxes, color=INK_SECONDARY, fontsize=9, ha="left", va="top")

# direct-label the tail hands instead of a legend (single series)
label_hands = ["AA", "KK", "QQ", "JJ", "TT", "99", "88", "AKs", "72o", "32o"]
hand_to_edge = {r["hand"]: r["edge_vs1"] * 100 for r in rows}
label_y_start = counts.max() * 0.55
for i, h in enumerate(label_hands):
    x = hand_to_edge[h]
    y = label_y_start - (i % 5) * (counts.max() * 0.09)
    ax.annotate(h, xy=(x, 0), xytext=(x, y),
                textcoords="data",
                ha="center", fontsize=8.5, color=INK_PRIMARY,
                arrowprops=dict(arrowstyle="-", color=INK_MUTED, linewidth=0.7))

ax.set_title("Empirical distribution of preflop equity edge vs. a random opponent\n(no distribution assumed — plotted as observed, not fit to a normal curve)",
             color=INK_PRIMARY, fontsize=12, loc="left", pad=14)
ax.text(0, 1.0, "169 canonical starting-hand classes · edge = equity(hand, 1 random opponent) − 50% fair share",
        transform=ax.transAxes, color=INK_SECONDARY, fontsize=9.5, ha="left", va="bottom")

ax.set_xlabel("edge_vs1  (equity vs. 1 random opponent − 50%)", color=INK_MUTED, fontsize=10)
ax.set_ylabel("number of hand classes", color=INK_MUTED, fontsize=10)
ax.tick_params(colors=INK_MUTED, labelsize=9)
for spine in ["top", "right"]:
    ax.spines[spine].set_visible(False)
for spine in ["left", "bottom"]:
    ax.spines[spine].set_color(BASELINE)
ax.grid(axis="y", color=GRID, linewidth=0.8, zorder=0)
ax.set_axisbelow(True)

fmt_pct = lambda x, pos: f"{x:.0f}%"
ax.xaxis.set_major_formatter(plt.FuncFormatter(fmt_pct))

plt.tight_layout()
plt.savefig(FIGURES / "empirical_edge_distribution.png", facecolor=SURFACE, dpi=150)
print("Saved empirical_edge_distribution.png")

# ---------- redo tiers on empirical percentile, both weightings ----------
print("\n=== Empirical percentile tiers (unweighted, 169 classes) ===")
def tier_from_pct(p):
    if p >= 95: return "TOP 5%"
    if p >= 85: return "85-95%"
    if p >= 50: return "50-85% (above median)"
    if p >= 15: return "15-50% (below median)"
    return "BOTTOM 15%"

from collections import defaultdict
buckets = defaultdict(list)
for r, p in zip(rows, unweighted_pct):
    buckets[tier_from_pct(p)].append((r["hand"], p))

for tname in ["TOP 5%", "85-95%", "50-85% (above median)", "15-50% (below median)", "BOTTOM 15%"]:
    members = sorted(buckets[tname], key=lambda t: -t[1])
    print(f"\n{tname}  ({len(members)} hands):")
    print("  " + ", ".join(h for h, _ in members))

print("\n=== Same hands, weighted percentile (by true combo frequency, 1326 combos) ===")
print("Comparing rank position: does weighting change who's in the top 5%?")
top5_unweighted = {h for h, p in buckets["TOP 5%"]}
weighted_top5 = {r["hand"] for r, wp in zip(rows, weighted_pct) if wp >= 95}
print("Unweighted top 5%:", sorted(top5_unweighted))
print("Weighted   top 5%:", sorted(weighted_top5))
print("Difference:", top5_unweighted.symmetric_difference(weighted_top5) or "(none — identical)")
