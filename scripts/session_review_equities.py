"""Equity numbers backing the 2026-09-14 live session review.

Every percentage quoted in study/2026-09-14-session-review.md comes from here.
Uses the repo's Monte Carlo engine (engine/simulate.run_equity), which deals
random runouts and splits pots, so "equity" = expected share of the pot.

Default TRIALS=60_000 -> SE = sqrt(p(1-p)/n) <= 0.20pp at p=0.5, so every
number below is good to about +/-0.4pp at 95% confidence. Override with the
TRIALS env var. (For contrast, data/rigorous_ranking.csv used 12k trials ->
SE ~0.45pp, so small gaps between this script and that CSV are noise, not
disagreement.)
"""
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from engine.ranges import canonical_combo
from engine.simulate import run_equity

TRIALS = int(os.environ.get("TRIALS", 60_000))

# ---------------------------------------------------------------------------
# Opponent range definitions used in the review.
# ---------------------------------------------------------------------------

PAIRS = ["22", "33", "44", "55", "66", "77", "88", "99", "TT", "JJ", "QQ", "KK", "AA"]
AX_S = ["A2s", "A3s", "A4s", "A5s", "A6s", "A7s", "A8s", "A9s", "ATs", "AJs", "AQs", "AKs"]
AX_O = ["A2o", "A3o", "A4o", "A5o", "A6o", "A7o", "A8o", "A9o", "ATo", "AJo", "AQo", "AKo"]
KX_S = ["K2s", "K3s", "K4s", "K5s", "K6s", "K7s", "K8s", "K9s", "KTs", "KJs", "KQs"]
KX_O = ["K9o", "KTo", "KJo", "KQo"]
QX_S = ["Q6s", "Q7s", "Q8s", "Q9s", "QTs", "QJs"]
QX_O = ["QTo", "QJo"]
JX_S = ["J7s", "J8s", "J9s", "JTs"]
SC = ["32s", "43s", "54s", "65s", "76s", "87s", "98s", "T9s"]
SG = ["53s", "64s", "75s", "86s", "97s", "T8s", "J9s"]
BROADWAY_O = ["JTo", "QJo", "KJo", "KQo", "ATo", "AJo", "AQo", "AKo", "KTo", "QTo"]

# A loose-aggressive live player's stack-off / big-pot range: roughly the top
# 40% of hands. Wide, but not literally any two cards.
LAG_WIDE = sorted(set(PAIRS + AX_S + AX_O + KX_S + KX_O + QX_S + QX_O + JX_S + SC + SG))

# A loose-passive station's range for calling a raise: even wider, but it does
# drop the true trash offsuit hands.
STATION_CALL = sorted(set(
    LAG_WIDE + ["Q2s", "Q3s", "Q4s", "Q5s", "J2s", "J3s", "J4s", "J5s", "J6s",
                "T2s", "T3s", "T4s", "T5s", "T6s", "T7s", "94s", "95s", "96s",
                "T8o", "J8o", "J9o", "Q8o", "Q9o", "K8o", "98o", "87o", "76o", "65o"]
))

# A tight player's range for putting in a lot of money.
TIGHT_STACKOFF = ["JJ", "QQ", "KK", "AA", "AKs", "AKo", "AQs"]

# A tight-passive player's early-position limp/open range.
TP_EARLY = sorted(set(PAIRS + ["AKs", "AQs", "AJs", "ATs", "KQs", "KJs", "QJs", "JTs",
                               "AKo", "AQo", "AJo", "KQo", "ATo", "KJo", "QJo"]))


def eq(hero, specs, label, note=""):
    t0 = time.time()
    hero_cards = canonical_combo(hero) if isinstance(hero, str) else hero
    r = run_equity(hero_cards, specs, TRIALS, rng_seed=abs(hash((hero, label))) & 0xFFFFFFFF)
    e = r["equity"]
    print(f"{label:58s} {e*100:6.2f}%   {note}")
    return e


def dead_money_note(n):
    return f"(fair share = {100.0/(n+1):.1f}%)"


def main():
    print(f"\nMonte Carlo, {TRIALS:,} trials per line, SE <= {0.5/(TRIALS**0.5)*100:.2f}pp\n")

    print("=" * 100)
    print("1. THE FINAL HAND: AKo all-in preflop")
    print("=" * 100)
    eq("AKo", [["77"]], "AKo vs 77 exactly")
    eq("AKo", [["88"]], "AKo vs 88 exactly")
    eq("AKo", [PAIRS], "AKo vs any pocket pair 22-AA")
    eq("AKo", [LAG_WIDE], f"AKo vs LAG stack-off range ({len(LAG_WIDE)} classes, ~40% of hands)")
    eq("AKo", [STATION_CALL], f"AKo vs station range (~55% of hands)")
    eq("AKo", [TIGHT_STACKOFF], "AKo vs TIGHT stack-off range (JJ+/AQs/AK)")
    eq("AKo", [["77"], ["77"]], "AKo vs 77 + a second 77-ish caller (3-way, illustrative)")

    print("\n" + "=" * 100)
    print("2. THE $20 SHOVE: what common hands are worth against KK")
    print("=" * 100)
    for h in ["AQo", "AJs", "A5s", "KQs", "99", "66", "JTs", "T6s"]:
        eq(h, [["KK"]], f"{h} vs KK exactly")
    eq("AQo", [["KK"], LAG_WIDE], "AQo vs KK + one LAG caller (3-way)")

    print("\n" + "=" * 100)
    print("3. WHY BIG HANDS LOSE MULTIWAY (vs N random opponents)")
    print("=" * 100)
    for h in ["AA", "KK", "AKo", "AQo", "TT", "77"]:
        for n in [1, 3, 5, 7]:
            eq(h, ["ALL"] * n, f"{h} vs {n} random opponent(s)", dead_money_note(n))
        print()

    print("=" * 100)
    print("4. THE ISOLATION ARGUMENT: same hand, fewer opponents")
    print("=" * 100)
    for h in ["AJo", "A6s", "KQo", "TT"]:
        for n in [1, 2, 4]:
            eq(h, [STATION_CALL] * n, f"{h} vs {n} station-range opponent(s)", dead_money_note(n))
        print()

    print("=" * 100)
    print("5. THE T6s BLEED")
    print("=" * 100)
    eq("T6s", ["ALL"], "T6s vs 1 random", dead_money_note(1))
    eq("T6s", ["ALL"] * 3, "T6s vs 3 random", dead_money_note(3))
    eq("T6s", [TP_EARLY], "T6s vs tight-passive early-position range", dead_money_note(1))
    eq("T6s", [TP_EARLY, STATION_CALL, STATION_CALL], "T6s vs TP-early + 2 stations", dead_money_note(3))
    eq("87s", [TP_EARLY, STATION_CALL, STATION_CALL], "87s vs TP-early + 2 stations (for contrast)", dead_money_note(3))
    eq("A6s", [TP_EARLY, STATION_CALL, STATION_CALL], "A6s vs TP-early + 2 stations (for contrast)", dead_money_note(3))

    print("\n" + "=" * 100)
    print("6. WHAT A TIGHT-PASSIVE PLAYER'S CHECK-RAISE MEANS")
    print("=" * 100)
    eq("T6s", [["JJ", "QQ", "KK", "AA", "AKs", "AKo", "AQs", "AQo"]],
       "T6s vs the range a TP player raises with")

    print()


if __name__ == "__main__":
    main()
