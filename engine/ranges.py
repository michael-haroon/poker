"""Starting-hand notation, combo expansion, and the opponent-range tiers.

Tiers model the idea that the fewer opponents are left in a hand, the
tighter each of those opponents' ranges tends to be (only strong hands
keep contesting the pot). As opponent count grows, ranges widen until we
just assume "any two cards" (ALL) for 4+ opponents.
"""
import itertools
import eval7

RANKS_HI = "AKQJT98765432"  # high to low, matches poker hand notation order


def all_169_hands():
    """Return the 169 canonical starting-hand strings, e.g. 'AKs', 'AA', 'A9o'."""
    hands = []
    for i, r1 in enumerate(RANKS_HI):
        for j, r2 in enumerate(RANKS_HI):
            if i == j:
                hands.append(r1 + r2)
            elif i < j:  # r1 higher rank than r2, only emit once per unordered pair
                hands.append(r1 + r2 + "s")
                hands.append(r1 + r2 + "o")
    return hands


def hand_to_combos(hand_str):
    """Expand a hand class ('AKs', 'AKo', 'AA') into all specific 2-card combos."""
    suits = "shdc"
    if len(hand_str) == 2:  # pocket pair
        r = hand_str[0]
        cards = [eval7.Card(r + s) for s in suits]
        return [frozenset(c) for c in itertools.combinations(cards, 2)]

    r1, r2, kind = hand_str[0], hand_str[1], hand_str[2]
    combos = []
    if kind == "s":
        for s in suits:
            combos.append(frozenset({eval7.Card(r1 + s), eval7.Card(r2 + s)}))
    elif kind == "o":
        for s1 in suits:
            for s2 in suits:
                if s1 != s2:
                    combos.append(frozenset({eval7.Card(r1 + s1), eval7.Card(r2 + s2)}))
    else:
        raise ValueError(f"bad hand string: {hand_str}")
    return combos


def expand_hands(hand_list):
    """Union of combos for a list of hand-class strings, deduplicated."""
    seen = set()
    out = []
    for h in hand_list:
        for combo in hand_to_combos(h):
            if combo not in seen:
                seen.add(combo)
                out.append(combo)
    return out


# ---------------------------------------------------------------------------
# Opponent range tiers, keyed by category so we can report per-category
# equity (e.g. "AA vs a suited-high hand") as well as a blended tier equity.
# Each tier's categories are cumulative widenings of the previous tier.
# ---------------------------------------------------------------------------

TIER_1 = {  # used when there is exactly 1 opponent: tight/premium only
    "pocket_pairs": ["TT", "JJ", "QQ", "KK", "AA"],
    "high_suited": ["AKs", "AQs", "AJs", "ATs", "KQs", "KJs", "QJs"],
    "high_unsuited": ["AKo", "AQo", "KQo"],
}

TIER_2 = {  # 2 opponents: widen a little, add more offsuit (e.g. A9o)
    "pocket_pairs": TIER_1["pocket_pairs"] + ["77", "88", "99"],
    "high_suited": TIER_1["high_suited"] + ["A9s", "K9s", "KTs", "QTs", "JTs", "T9s"],
    "high_unsuited": TIER_1["high_unsuited"] + ["AJo", "ATo", "A9o", "KJo", "QJo", "JTo"],
}

TIER_3 = {  # 3 opponents: widen further, add suited connectors down to 32s
    "pocket_pairs": TIER_2["pocket_pairs"] + ["22", "33", "44", "55", "66"],
    "high_suited": TIER_2["high_suited"] + ["A8s", "A7s", "A6s", "A5s", "A4s", "A3s", "A2s", "Q9s", "J9s"],
    "high_unsuited": TIER_2["high_unsuited"] + ["A8o", "A7o", "KTo", "QTo", "98o", "T9o"],
    "suited_connectors": ["T9s", "98s", "87s", "76s", "65s", "54s", "43s", "32s"],
}

TIERS = {1: TIER_1, 2: TIER_2, 3: TIER_3}


def tier_hand_list(tier_num):
    """All hand-class strings in a tier (union across its categories)."""
    tier = TIERS[tier_num]
    hands = []
    for cat_hands in tier.values():
        hands.extend(cat_hands)
    return hands


canonical_combo_cache = {}  # (tuple of hand strings) -> expanded combo list, shared cache


def canonical_combo(hand_str):
    """One representative 2-card combo for a hand class (suit-symmetric, so
    any combo of the class has identical equity given suit-symmetric ranges).
    """
    suits = "shdc"
    if len(hand_str) == 2:
        r = hand_str[0]
        return [eval7.Card(r + suits[0]), eval7.Card(r + suits[1])]
    r1, r2, kind = hand_str[0], hand_str[1], hand_str[2]
    if kind == "s":
        return [eval7.Card(r1 + suits[0]), eval7.Card(r2 + suits[0])]
    return [eval7.Card(r1 + suits[0]), eval7.Card(r2 + suits[1])]


def opponent_range_for_count(num_opponents):
    """Return 'ALL' or a list of hand-class strings for the given opponent count.

    1/2/3 opponents -> tiered/tightened range (see TIER_1..3).
    4+ opponents     -> ALL (uniform random two cards).
    """
    if num_opponents in TIERS:
        return tier_hand_list(num_opponents)
    return "ALL"
