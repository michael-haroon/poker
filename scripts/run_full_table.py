"""Equity of all 169 starting hands vs N opponents, N = 1..8.

Opponent ranges narrow for low N (few opponents left => each is more likely
holding a strong hand) per ranges.opponent_range_for_count, and widen to
"ALL" (any two cards) for 4+ opponents.
"""
import csv
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
DATA = ROOT / "data"

from engine.ranges import all_169_hands, canonical_combo, opponent_range_for_count
from engine.simulate import run_equity

TRIALS = 8000
N_RANGE = range(1, 9)


def main():
    hands = all_169_hands()
    results = {h: {} for h in hands}

    t0 = time.time()
    for i, h in enumerate(hands):
        hero = canonical_combo(h)
        for n in N_RANGE:
            rng = opponent_range_for_count(n)
            specs = [rng] * n
            r = run_equity(hero, specs, TRIALS, rng_seed=hash((h, n)) & 0xFFFFFFFF)
            results[h][n] = r["equity"]
        if (i + 1) % 20 == 0:
            elapsed = time.time() - t0
            print(f"  {i+1}/{len(hands)} hands done ({elapsed:.0f}s elapsed)")

    out_path = DATA / "full_table_equity.csv"
    with open(out_path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hand"] + [f"vs_{n}_opp" for n in N_RANGE])
        for h in hands:
            w.writerow([h] + [f"{results[h][n]:.4f}" for n in N_RANGE])

    print(f"\nWrote {out_path}")

    for n in N_RANGE:
        ranked = sorted(hands, key=lambda h: -results[h][n])
        print(f"\nTop 10 hands vs {n} opponent(s):")
        for h in ranked[:10]:
            print(f"  {h:5s} {results[h][n]*100:5.1f}%")

    print("\nAA equity by opponent count:")
    for n in N_RANGE:
        print(f"  vs {n}: {results['AA'][n]*100:5.1f}%")


if __name__ == "__main__":
    main()
