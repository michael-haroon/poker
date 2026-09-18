"""Detailed premium-hand breakdown: for each flagship hero hand, show equity
against specific opponent categories (pocket pairs / high suited / high
unsuited / suited connectors) at 1, 2 and 3 opponents, then equity vs an
all-random field at 4..8 opponents.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine.ranges import TIERS, canonical_combo
from engine.simulate import run_equity

TRIALS_CATEGORY = 30000   # heads-up category matchups: cheap, so go precise
TRIALS_MULTIWAY = 15000   # blended multiway (2-3 opponents) and 4-8 random
HERO_HANDS = ["AA", "KK", "AKs"]


def category_breakdown(hero_str):
    hero = canonical_combo(hero_str)
    print(f"\n===== {hero_str} =====")

    for n in (1, 2, 3):
        tier = TIERS[n]
        print(f"\n-- vs {n} opponent(s) --")
        for cat, hand_list in tier.items():
            r = run_equity(hero, [hand_list], TRIALS_CATEGORY, rng_seed=hash((hero_str, n, cat)) & 0xFFFFFFFF)
            print(f"  1-on-1 vs [{cat:18s}] range: {r['equity']*100:5.1f}%  "
                  f"(win {r['win_rate']*100:5.1f}% / tie {r['tie_rate']*100:4.1f}%)")

        blended = [h for hlist in tier.values() for h in hlist]
        specs = [blended] * n
        r = run_equity(hero, specs, TRIALS_MULTIWAY, rng_seed=hash((hero_str, n, "blend")) & 0xFFFFFFFF)
        print(f"  Overall vs {n} opponents drawn from this tier's blended range: "
              f"{r['equity']*100:5.1f}%")

    print(f"\n-- vs 4-8 opponents, all-random range --")
    for n in range(4, 9):
        r = run_equity(hero, ["ALL"] * n, TRIALS_MULTIWAY, rng_seed=hash((hero_str, n, "all")) & 0xFFFFFFFF)
        print(f"  vs {n} random opponents: {r['equity']*100:5.1f}%")


def main():
    t0 = time.time()
    for h in HERO_HANDS:
        category_breakdown(h)
    print(f"\nDone in {time.time()-t0:.0f}s")


if __name__ == "__main__":
    main()
