"""Fast multiway equity sim for the wide-range lines in the 2026-09-14 session review.

Why this exists instead of just calling engine.simulate.run_equity: that function
rebuilds a filtered list of every legal combo in the range on every single
opponent draw, which is O(len(range)) per draw. With ~180 hand classes and 4
opponents that is ~500M frozenset intersections for 60k trials. Here we draw a
combo at random from the range and reject it if it collides with cards already
dealt, which is O(1) per draw and mathematically identical (rejection sampling
from a uniform distribution over unblocked combos).

Cross-checked against engine.simulate.run_equity on the lines that engine could
finish in reasonable time -- see verify() at the bottom.
"""
import os
import random
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import eval7
from engine.ranges import canonical_combo, hand_to_combos

TRIALS = int(os.environ.get("TRIALS", 60_000))
FULL_DECK = [eval7.Card(r + s) for r in "23456789TJQKA" for s in "shdc"]

from session_review_equities import (  # noqa: E402  (range definitions live there)
    LAG_WIDE, STATION_CALL, TP_EARLY, PAIRS,
)


def combo_list(spec):
    """Range spec -> list of (card1, card2) tuples."""
    if spec == "ALL":
        out = []
        for i in range(len(FULL_DECK)):
            for j in range(i + 1, len(FULL_DECK)):
                out.append((FULL_DECK[i], FULL_DECK[j]))
        return out
    seen, out = set(), []
    for h in spec:
        for fs in hand_to_combos(h):
            key = frozenset(fs)
            if key not in seen:
                seen.add(key)
                out.append(tuple(fs))
    return out


def run(hero_cards, specs, trials, seed=0):
    """Expected share of pot for hero vs len(specs) opponents. Ties split."""
    rng = random.Random(seed)
    pools = [combo_list(s) for s in specs]
    hero = tuple(hero_cards)
    total = 0.0
    for _ in range(trials):
        used = set(hero)
        hands = []
        ok = True
        for pool in pools:
            for _attempt in range(400):  # rejection sample
                c = pool[rng.randrange(len(pool))]
                if c[0] not in used and c[1] not in used:
                    used.add(c[0]); used.add(c[1])
                    hands.append(c)
                    break
            else:
                ok = False
                break
        if not ok:
            continue
        board = []
        while len(board) < 5:
            c = FULL_DECK[rng.randrange(52)]
            if c not in used:
                used.add(c)
                board.append(c)
        hero_score = eval7.evaluate(list(hero) + board)
        best = hero_score
        ties = 1
        beaten = True
        for h in hands:
            s = eval7.evaluate(list(h) + board)
            if s > best:
                beaten = False
                break
            elif s == best:
                ties += 1
        if beaten:
            total += 1.0 / ties
    return total / trials


def line(hero, specs, label, note=""):
    e = run(canonical_combo(hero), specs, TRIALS, seed=abs(hash((hero, label))) & 0xFFFFFFFF)
    print(f"{label:62s} {e*100:6.2f}%   {note}")
    return e


def fair(n):
    return f"(fair share = {100.0/(n+1):.1f}%)"


def verify():
    """Sanity-check the fast sampler against known published all-in equities."""
    from engine.simulate import run_equity
    checks = [
        ("AKo", [["77"]], 0.4550, "AKo vs 77 (published ~45.5%)"),
        ("AA", ["ALL"], 0.8530, "AA vs random (published ~85.3%)"),
        ("AQo", [["KK"]], 0.2840, "AQo vs KK (published ~28.4%)"),
        ("87s", [["AA"]], 0.2250, "87s vs AA (published ~22.5%)"),
    ]
    print("\nVERIFY fast sampler vs published all-in equities (20k trials):")
    for hero, specs, expect, desc in checks:
        got = run(canonical_combo(hero), specs, 20_000, seed=7)
        flag = "OK" if abs(got - expect) < 0.01 else "*** MISMATCH ***"
        print(f"  {desc:44s} got {got*100:5.2f}%  expect {expect*100:5.2f}%  {flag}")
    print("\nVERIFY fast sampler vs engine.simulate.run_equity (20k trials each):")
    for hero, specs in [("AKo", [LAG_WIDE]), ("AJo", [STATION_CALL, STATION_CALL])]:
        a = run(canonical_combo(hero), specs, 20_000, seed=11)
        b = run_equity(canonical_combo(hero), specs, 20_000, rng_seed=11)["equity"]
        flag = "OK" if abs(a - b) < 0.012 else "*** MISMATCH ***"
        print(f"  {hero} vs {len(specs)} range(s): fast {a*100:5.2f}%  engine {b*100:5.2f}%  {flag}")


def main():
    t0 = time.time()
    print(f"\nRejection-sampling MC, {TRIALS:,} trials/line (SE <= {0.5/ (TRIALS**0.5)*100:.2f}pp)\n")

    print("=" * 100)
    print("4. THE ISOLATION ARGUMENT: same hand, fewer loose-passive opponents")
    print("=" * 100)
    for h in ["AJo", "A6s", "KQo", "TT", "T6s"]:
        for n in [1, 2, 4, 6]:
            line(h, [STATION_CALL] * n, f"{h} vs {n} station-range opponent(s)", fair(n))
        print()

    print("=" * 100)
    print("5. THE T6s BLEED")
    print("=" * 100)
    line("T6s", ["ALL"], "T6s vs 1 random", fair(1))
    line("T6s", ["ALL"] * 3, "T6s vs 3 random", fair(3))
    line("T6s", [TP_EARLY], "T6s vs tight-passive early-position range", fair(1))
    line("T6s", [TP_EARLY, STATION_CALL, STATION_CALL], "T6s vs TP-early + 2 stations", fair(3))
    line("87s", [TP_EARLY, STATION_CALL, STATION_CALL], "87s vs TP-early + 2 stations", fair(3))
    line("A6s", [TP_EARLY, STATION_CALL, STATION_CALL], "A6s vs TP-early + 2 stations", fair(3))
    line("55", [TP_EARLY, STATION_CALL, STATION_CALL], "55 vs TP-early + 2 stations", fair(3))

    print("\n" + "=" * 100)
    print("6. WHAT A TIGHT-PASSIVE PLAYER'S RAISE MEANS")
    print("=" * 100)
    line("T6s", [["JJ", "QQ", "KK", "AA", "AKs", "AKo", "AQs", "AQo"]],
         "T6s vs the range a tight-passive raises with", fair(1))

    print("\n" + "=" * 100)
    print("7. AKo AGAINST DIFFERENT PLAYER TYPES (the final hand)")
    print("=" * 100)
    line("AKo", [["77"]], "AKo vs 77 exactly", fair(1))
    line("AKo", [PAIRS], "AKo vs any pair 22-AA", fair(1))
    line("AKo", [LAG_WIDE], "AKo vs LAG stack-off range (~40%)", fair(1))
    line("AKo", [STATION_CALL], "AKo vs station range (~55%)", fair(1))
    line("AKo", [["JJ", "QQ", "KK", "AA", "AKs", "AKo", "AQs"]], "AKo vs TIGHT stack-off (JJ+/AQs/AK)", fair(1))
    line("AKo", [LAG_WIDE, LAG_WIDE], "AKo vs 2 LAG stack-off ranges", fair(2))

    verify()
    print(f"\ntotal {time.time()-t0:.0f}s\n")


if __name__ == "__main__":
    main()
