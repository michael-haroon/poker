"""Small-multiples: empirical edge distribution vs. N random opponents,
N = 1..8 (edge_N = equity(hand, N random opponents) - 1/(N+1)).
Shared x-axis across panels so shape/spread changes are visually comparable.
"""
import csv
from pathlib import Path

import numpy as np
import matplotlib.pyplot as plt
from scipy import stats

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
FIGURES = ROOT / "figures"

SURFACE = "#fcfcfb"
INK_PRIMARY = "#0b0b0b"
INK_SECONDARY = "#52514e"
INK_MUTED = "#898781"
GRID = "#e1e0d9"
BASELINE = "#c3c2b7"
SEQ_BLUE = "#2a78d6"

plt.rcParams["font.family"] = "sans-serif"
plt.rcParams["font.sans-serif"] = ["Helvetica", "Arial", "DejaVu Sans"]

rows = list(csv.DictReader(open(DATA / "rigorous_ranking.csv")))
for r in rows:
    for k in r:
        if k != "hand":
            r[k] = float(r[k])

N_RANGE = range(1, 9)
edges_by_n = {}
for n in N_RANGE:
    fair = 1.0 / (n + 1)
    edges_by_n[n] = np.array([r[f"eq_vs{n}"] - fair for r in rows])

all_vals = np.concatenate(list(edges_by_n.values()))
xmin, xmax = all_vals.min() * 100, all_vals.max() * 100
bins = np.linspace(xmin, xmax, 26)

fig, axes = plt.subplots(2, 4, figsize=(16, 8.5), dpi=150, sharex=True, sharey=False)
fig.patch.set_facecolor(SURFACE)

for n, ax in zip(N_RANGE, axes.flat):
    e = edges_by_n[n] * 100
    ax.set_facecolor(SURFACE)
    counts_n, _, _ = ax.hist(e, bins=bins, color=SEQ_BLUE, edgecolor=SURFACE, linewidth=0.5, zorder=3)
    ax.set_ylim(0, counts_n.max() * 1.28)
    skew = stats.skew(edges_by_n[n])
    sh_p = stats.shapiro(edges_by_n[n]).pvalue
    ax.axvline(np.median(e), color=INK_SECONDARY, linestyle="--", linewidth=1.0, zorder=4)
    ax.set_title(f"vs {n} opponent{'s' if n > 1 else ''}   (fair share {100/(n+1):.1f}%)",
                 color=INK_PRIMARY, fontsize=10.5, loc="left")
    ax.text(0.03, 0.92, f"skew {skew:+.2f}\nShapiro p={sh_p:.1e}",
            transform=ax.transAxes, ha="left", va="top", fontsize=7.8, color=INK_MUTED)
    ax.tick_params(colors=INK_MUTED, labelsize=8)
    for spine in ["top", "right"]:
        ax.spines[spine].set_visible(False)
    for spine in ["left", "bottom"]:
        ax.spines[spine].set_color(BASELINE)
    ax.grid(axis="y", color=GRID, linewidth=0.7, zorder=0)
    ax.set_axisbelow(True)
    ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda x, pos: f"{x:.0f}%"))

fig.text(0.01, 0.985, "Empirical edge distribution vs. N random opponents, N = 1..8",
         color=INK_PRIMARY, fontsize=14, ha="left", va="top")
fig.text(0.01, 0.955, "(edge = equity vs. N random opponents − fair share 1/(N+1); shared x-axis; no distribution assumed)",
         color=INK_PRIMARY, fontsize=11, ha="left", va="top")
fig.text(0.01, 0.93, "169 canonical starting-hand classes, one panel per opponent count",
         color=INK_SECONDARY, fontsize=9.5, ha="left", va="top")

plt.tight_layout(rect=[0, 0, 1, 0.89])
plt.savefig(FIGURES / "empirical_edge_distribution_by_n.png", facecolor=SURFACE, dpi=150)
print("Saved empirical_edge_distribution_by_n.png")

print(f"\n{'N':>2} {'fair_share':>10} {'mean':>8} {'median':>8} {'std':>8} {'skew':>7} {'shapiro_p':>10}")
for n in N_RANGE:
    e = edges_by_n[n]
    fair = 1.0/(n+1)
    print(f"{n:>2} {fair*100:9.2f}% {e.mean()*100:7.2f}% {np.median(e)*100:7.2f}% {e.std()*100:7.2f}% "
          f"{stats.skew(e):+6.2f} {stats.shapiro(e).pvalue:10.2e}")
