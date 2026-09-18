"""Monte Carlo preflop equity engine (hero vs N opponents, each opponent
drawn from its own range spec: 'ALL' for random cards, or a list of
hand-class strings like ['AKs', 'AA', ...]).
"""
import random
import eval7

from .cards import FULL_DECK
from .ranges import hand_to_combos, canonical_combo_cache


def _combos_for_spec(spec):
    """Cache-expand a hand-class-list range spec into its combo list."""
    key = tuple(spec)
    if key not in canonical_combo_cache:
        seen = set()
        combos = []
        for h in spec:
            for c in hand_to_combos(h):
                if c not in seen:
                    seen.add(c)
                    combos.append(c)
        canonical_combo_cache[key] = combos
    return canonical_combo_cache[key]


def _sample_opponent(spec, blocked):
    if spec == "ALL":
        pool = [c for c in FULL_DECK if c not in blocked]
        return frozenset(random.sample(pool, 2))
    combos = _combos_for_spec(spec)
    valid = [c for c in combos if not (c & blocked)]
    if not valid:  # range fully blocked by cards already dealt; fall back to random
        pool = [c for c in FULL_DECK if c not in blocked]
        return frozenset(random.sample(pool, 2))
    return random.choice(valid)


def run_equity(hero_cards, opponent_specs, trials, rng_seed=None):
    """hero_cards: list of 2 eval7.Card. opponent_specs: list of range specs
    (one per opponent, each 'ALL' or a list of hand-class strings).

    Returns dict with equity (expected pot share), win_rate (outright),
    tie_rate (involved in a chop), trials.
    """
    if rng_seed is not None:
        random.seed(rng_seed)

    hero_set = frozenset(hero_cards)
    equity_sum = 0.0
    win_count = 0
    tie_count = 0

    for _ in range(trials):
        blocked = set(hero_set)
        opp_hands = []
        for spec in opponent_specs:
            combo = _sample_opponent(spec, blocked)
            opp_hands.append(combo)
            blocked |= combo

        remaining = [c for c in FULL_DECK if c not in blocked]
        board = random.sample(remaining, 5)

        hero_score = eval7.evaluate(list(hero_set) + board)
        opp_scores = [eval7.evaluate(list(h) + board) for h in opp_hands]

        best = max([hero_score] + opp_scores)
        winners = 1 + sum(1 for s in opp_scores if s == best)
        if hero_score == best:
            equity_sum += 1.0 / winners
            if winners == 1:
                win_count += 1
            else:
                tie_count += 1

    return {
        "equity": equity_sum / trials,
        "win_rate": win_count / trials,
        "tie_rate": tie_count / trials,
        "trials": trials,
    }
