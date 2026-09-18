"""Single clear chart: percentile rank vs. opponent count, one hand highlighted.
Answers "where does hand X land" directly, with values labeled at every point.
"""
import sys
import csv
from pathlib import Path

import numpy as np
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
FIGURES = ROOT / "figures"

SURFACE = "#fcfcfb"
INK_PRIMARY = "#0b0b0b"
INK_SECONDARY = "#52514e"
INK_MUTED = "#898781"
GRID = "#e1e0d9"
BASELINE = "#c3c2b7"
CONTEXT_GRAY = "#c3c2b7"
# categorical palette, fixed order (never cycled) - slot1, slot2, ...
CATEGORICAL = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100"]

plt.rcParams["font.family"] = "sans-serif"
plt.rcParams["font.sans-serif"] = ["Helvetica", "Arial", "DejaVu Sans"]

HIGHLIGHT_HANDS = sys.argv[1:] if len(sys.argv) > 1 else ["KTo"]
CONTEXT_HANDS = ["AA", "KK", "72o"]  # anchors: elite x2, trash, for scale

rows = list(csv.DictReader(open(DATA / "rigorous_ranking_with_percentiles.csv")))
data = {}
for r in rows:
    data[r["hand"]] = {n: float(r[f"pct_{n}"]) for n in range(1, 9)}

fig, ax = plt.subplots(figsize=(11, 6.5), dpi=150)
fig.patch.set_facecolor(SURFACE)
ax.set_facecolor(SURFACE)

xs = list(range(1, 9))

# median reference line
ax.axhline(50, color=GRID, linewidth=1.4, zorder=1, linestyle="-")
ax.text(8.15, 50, "median\n(50th pct)", color=INK_MUTED, fontsize=8.5, va="center", ha="left")

end_labels = []  # (hand, true_y, color, fontsize, weight) for decluttering pass
for h in CONTEXT_HANDS:
    ys = [data[h][n] for n in xs]
    ax.plot(xs, ys, color=CONTEXT_GRAY, linewidth=1.6, zorder=2, marker="o", markersize=3.5)
    end_labels.append([h, ys[-1], INK_SECONDARY, 9.5, "bold"])

for hi, HIGHLIGHT_HAND in enumerate(HIGHLIGHT_HANDS):
    color = CATEGORICAL[hi % len(CATEGORICAL)]
    ys_h = [data[HIGHLIGHT_HAND][n] for n in xs]
    ax.plot(xs, ys_h, color=color, linewidth=3, zorder=5, marker="o", markersize=6,
            markerfacecolor=color, markeredgecolor=SURFACE, markeredgewidth=1.2)
    label_offset = 4.2 if hi % 2 == 0 else -6.5
    va = "bottom" if hi % 2 == 0 else "top"
    for x, y in zip(xs, ys_h):
        ax.annotate(f"{y:.0f}", xy=(x, y), xytext=(x, y + label_offset),
                    color=color, fontsize=9, ha="center", fontweight="bold", zorder=6, va=va)
    end_labels.append([HIGHLIGHT_HAND, ys_h[-1], color, 11.5, "bold"])

# declutter end-of-line labels: sort by true y descending, enforce a minimum gap
end_labels.sort(key=lambda t: -t[1])
min_gap = 5.5
placed_y = []
for entry in end_labels:
    y = entry[1]
    if placed_y and (placed_y[-1] - y) < min_gap:
        y = placed_y[-1] - min_gap
    placed_y.append(y)
    entry.append(y)

for hand, true_y, color, fontsize, weight, label_y in end_labels:
    ax.annotate(hand, xy=(8, true_y), xytext=(8.15, label_y),
                color=color, fontsize=fontsize, va="center", ha="left", fontweight=weight)

ax.set_ylim(-2, 106)
ax.set_xlim(0.7, 9.6)
ax.set_xticks(xs)
ax.set_xticklabels([f"{n}" for n in xs])
ax.set_xlabel("number of opponents", color=INK_MUTED, fontsize=10.5)
ax.set_ylabel("percentile rank among all 169 starting hands\n(100 = best hand at that opponent count)",
              color=INK_MUTED, fontsize=10)
ax.tick_params(colors=INK_MUTED, labelsize=9.5)
for spine in ["top", "right"]:
    ax.spines[spine].set_visible(False)
for spine in ["left", "bottom"]:
    ax.spines[spine].set_color(BASELINE)
ax.grid(axis="y", color=GRID, linewidth=0.8, zorder=0)
ax.set_axisbelow(True)

fig.text(0.01, 0.98, f"Where does {HIGHLIGHT_HAND} rank against a random opponent, as the field grows from 1 to 8?",
         color=INK_PRIMARY, fontsize=14, ha="left", va="top")
fig.text(0.01, 0.945, "y-axis = percentile rank (higher is better) · gray lines are reference hands for scale · numbers are exact percentile at each point",
         color=INK_SECONDARY, fontsize=9.8, ha="left", va="top")

plt.tight_layout(rect=[0, 0, 1, 0.9])
out = FIGURES / f"hand_lookup_{HIGHLIGHT_HAND}.png"
plt.savefig(out, facecolor=SURFACE, dpi=150)
print(f"Saved {out}")

print(f"\n{HIGHLIGHT_HAND} — percentile rank and raw equity by opponent count:")
for n in xs:
    r = next(r for r in rows if r["hand"] == HIGHLIGHT_HAND)
    print(f"  vs {n}: percentile {float(r[f'pct_{n}']):5.1f}   equity {float(r[f'eq_vs{n}'])*100:5.1f}%")
