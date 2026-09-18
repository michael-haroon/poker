"""One full-size PNG per opponent count (N=1..8): empirical edge distribution
with clearly labeled, empirically-derived tiers (percentile cuts, not z-score
bands) plus named example hands anchored at the tier boundaries so a reader
can place any hand by comparison rather than by raw number.
"""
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
SEQ_BLUE = "#2a78d6"
BAND_TINT = "#eaf1fb"   # very light blue, band separators only

plt.rcParams["font.family"] = "sans-serif"
plt.rcParams["font.sans-serif"] = ["Helvetica", "Arial", "DejaVu Sans"]

rows = list(csv.DictReader(open(DATA / "rigorous_ranking.csv")))
for r in rows:
    for k in r:
        if k != "hand":
            r[k] = float(r[k])

TIER_CUTS = [15, 50, 85, 95]  # percentile boundaries -> 5 bands
TIER_NAMES = ["WEAK", "BELOW AVERAGE", "ABOVE AVERAGE", "STRONG", "ELITE"]
TIER_RANGE_LABEL = ["bottom 15%", "15th-50th pct", "50th-85th pct", "85th-95th pct", "top 5%"]

for n in range(1, 9):
    fair = 1.0 / (n + 1)
    edge = np.array([r[f"eq_vs{n}"] - fair for r in rows]) * 100
    hands = [r["hand"] for r in rows]

    # edge-value boundaries corresponding to the percentile cuts, for THIS N
    # np.percentile(edge, 15) = the edge value below which 15% of hands fall,
    # i.e. exactly the WEAK/BELOW-AVERAGE cutoff. No inversion needed here.
    boundary_vals = sorted(np.percentile(edge, c) for c in TIER_CUTS)

    fig, ax = plt.subplots(figsize=(11, 6.8), dpi=150)
    fig.patch.set_facecolor(SURFACE)
    ax.set_facecolor(SURFACE)

    xmin, xmax = edge.min() - 2, edge.max() + 2
    bins = np.linspace(xmin, xmax, 28)
    counts, bin_edges, _ = ax.hist(edge, bins=bins, color=SEQ_BLUE, edgecolor=SURFACE,
                                    linewidth=0.6, zorder=3)
    ymax = counts.max() * 1.42
    ax.set_ylim(0, ymax)
    ax.set_xlim(xmin, xmax)

    # tier separators + labels, sized/rotated to fit each band's actual width
    total_width = xmax - xmin
    edges_for_bands = [xmin] + boundary_vals + [xmax]
    for i in range(5):
        lo, hi = edges_for_bands[i], edges_for_bands[i + 1]
        mid = (lo + hi) / 2
        frac = (hi - lo) / total_width
        if frac > 0.16:
            ax.text(mid, ymax * 0.97, TIER_NAMES[i], color=INK_PRIMARY, fontsize=11,
                    ha="center", va="top", fontweight="bold")
            ax.text(mid, ymax * 0.895, TIER_RANGE_LABEL[i], color=INK_MUTED, fontsize=8.5,
                    ha="center", va="top")
        elif frac > 0.06:
            ax.text(mid, ymax * 0.97, TIER_NAMES[i], color=INK_PRIMARY, fontsize=8.5,
                    ha="center", va="top", fontweight="bold", rotation=0)
            ax.text(mid, ymax * 0.90, TIER_RANGE_LABEL[i], color=INK_MUTED, fontsize=7,
                    ha="center", va="top")
        else:
            ax.text(mid, ymax * 0.97, TIER_NAMES[i], color=INK_PRIMARY, fontsize=8,
                    ha="center", va="top", fontweight="bold", rotation=90)
    for b in boundary_vals:
        ax.axvline(b, color=BASELINE, linestyle="--", linewidth=1.1, zorder=4)

    # anchor hands: best, worst, and the hand nearest each percentile boundary
    anchor_specs = [("best", edge.max())]
    for cut, bv in zip(TIER_CUTS, boundary_vals):
        anchor_specs.append((f"pct{cut}", bv))
    anchor_specs.append(("worst", edge.min()))

    used_hands = set()
    end_labels = []
    for _, target in anchor_specs:
        idx = int(np.argmin(np.abs(edge - target)))
        h = hands[idx]
        if h in used_hands:
            continue
        used_hands.add(h)
        end_labels.append([h, edge[idx]])

    end_labels.sort(key=lambda t: t[1])
    min_gap_x = (xmax - xmin) * 0.045
    placed_x = []
    for entry in end_labels:
        x = entry[1]
        if placed_x and (x - placed_x[-1]) < min_gap_x:
            x = placed_x[-1] + min_gap_x
        placed_x.append(x)
        entry.append(x)

    label_y = ymax * 0.58
    for hand, true_x, label_x in end_labels:
        ax.annotate(hand, xy=(true_x, 0), xytext=(label_x, label_y),
                    ha="center", fontsize=9.5, color=INK_PRIMARY, fontweight="bold",
                    arrowprops=dict(arrowstyle="-", color=INK_MUTED, linewidth=0.8),
                    zorder=6)

    ax.set_xlabel(f"edge vs. {n} random opponent{'s' if n > 1 else ''}  (equity − {fair*100:.1f}% fair share)",
                  color=INK_MUTED, fontsize=10.5)
    ax.set_ylabel("number of hand classes", color=INK_MUTED, fontsize=10.5)
    ax.tick_params(colors=INK_MUTED, labelsize=9.5)
    ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda x, pos: f"{x:.0f}%"))
    for spine in ["top", "right"]:
        ax.spines[spine].set_visible(False)
    for spine in ["left", "bottom"]:
        ax.spines[spine].set_color(BASELINE)
    ax.grid(axis="y", color=GRID, linewidth=0.8, zorder=0)
    ax.set_axisbelow(True)

    fig.text(0.01, 0.975, f"Where hands fall vs. {n} random opponent{'s' if n > 1 else ''}  "
                           f"(tiers are empirical percentile cuts, not z-scores)",
              color=INK_PRIMARY, fontsize=13.5, ha="left", va="top")
    fig.text(0.01, 0.935, "169 canonical starting-hand classes · dashed lines = tier boundaries · "
                          "labeled hands sit at those boundaries, so compare your hand against them",
              color=INK_SECONDARY, fontsize=9.5, ha="left", va="top")

    plt.tight_layout(rect=[0, 0, 1, 0.9])
    out = FIGURES / f"tiered_distribution_vs_{n}_opponents.png"
    plt.savefig(out, facecolor=SURFACE, dpi=150)
    plt.close(fig)
    print(f"Saved {out}")
