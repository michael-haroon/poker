"""Rigorous, assumption-minimal hand ranking.

Definition (no position, no pot odds, no heuristic ranges):
  - Opponents are pure random hands (the only assumption-free baseline).
  - With N random opponents, a "fair share" of the pot is 1/(N+1).
  - edge(hand, N) = equity(hand, N random opponents) - 1/(N+1)
  - breakeven_field(hand) = largest N in [1..8] such that edge(hand, N) > 0
    i.e. the biggest random field this hand can still beat its fair share
    against. Ties are broken by raw equity vs 1 random opponent.
"""
import csv
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
DATA = ROOT / "data"

from engine.ranges import all_169_hands, canonical_combo
from engine.simulate import run_equity

TRIALS = 12000
N_RANGE = range(1, 9)


def main():
    hands = all_169_hands()
    results = {h: {} for h in hands}

    t0 = time.time()
    for i, h in enumerate(hands):
        hero = canonical_combo(h)
        for n in N_RANGE:
            r = run_equity(hero, ["ALL"] * n, TRIALS, rng_seed=hash((h, n, "rand")) & 0xFFFFFFFF)
            results[h][n] = r["equity"]
        if (i + 1) % 30 == 0:
            print(f"  {i+1}/{len(hands)} done ({time.time()-t0:.0f}s)")

    rows = []
    for h in hands:
        edges = {n: results[h][n] - 1.0 / (n + 1) for n in N_RANGE}
        breakeven = max([n for n in N_RANGE if edges[n] > 0], default=0)
        rows.append({
            "hand": h,
            "eq_vs1": results[h][1],
            "edge_vs1": edges[1],
            "breakeven_field": breakeven,
            **{f"eq_vs{n}": results[h][n] for n in N_RANGE},
        })

    rows.sort(key=lambda r: (-r["breakeven_field"], -r["eq_vs1"]))

    out_path = DATA / "rigorous_ranking.csv"
    with open(out_path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        for r in rows:
            w.writerow({k: (f"{v:.4f}" if isinstance(v, float) else v) for k, v in r.items()})

    print(f"\nWrote {out_path}\n")
    print(f"{'hand':5s} {'breakeven_field':>16s} {'eq_vs1':>8s} {'edge_vs1':>9s}")
    for r in rows:
        print(f"{r['hand']:5s} {r['breakeven_field']:16d} {r['eq_vs1']*100:7.1f}% {r['edge_vs1']*100:+8.1f}%")


if __name__ == "__main__":
    main()
