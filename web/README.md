# Reads — a player-type and range-reading trainer

A poker trainer with the feel of a solver drill, aimed at the thing solvers do not
teach: working out who you are playing against and what they are holding.

Opponents are bots with hidden player types whose tendencies vary by street and
position and who change gear over a session. You play hands, tag each opponent's
type, assign them a range, and get scored on how much value your decisions gave
up against their *actual* tendencies, how accurate your range reads were, how fast
your type reads settled, and whether you noticed them changing gear.

## Running it

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Other commands:

```bash
pnpm test           # 326 unit tests
pnpm build          # production build
pnpm sim [hands]    # headless bot-vs-bot simulation, asserts archetype behaviour
pnpm bench          # evaluator throughput, asserts 2M+ evals/sec
pnpm build:data     # regenerate src/data/hand-ranking.json from the Python CSV
SLOW=1 pnpm test    # adds the exhaustive 133,784,560-hand evaluator check
```

Everything runs in the browser. There is no server, no account, and no network
call during play. Equity and scoring run in a Web Worker.

## The price drill

`/odds` is a separate drill on pot odds, practised from both sides of the same
number:

- **Betting into a draw.** You hold the made hand and they are drawing. Pick a
  size. Did it make their call a mistake?
- **Calling with a draw.** You hold the draw and face a bet. Is calling making
  money or losing it?
- **Preflop.** Calls against a range, in two kinds. All-in shoves are pure price.
  Raises with stacks behind (defending the big blind, facing a 3-bet, flatting an
  early open) cannot be, so equity is scaled by a rough realisation factor by hand
  shape and position, and anything within 3 points of the price is borderline.
  The factor is calibrated against decisions nobody disputes (the big blind
  defends T8o against a button min-raise and folds 72o; defends 22 and 65s against
  an under-the-gun open and folds K4o), and those are pinned in the tests. The
  "Adjust for position" setting turns it off. Pocket pairs also get a set-mining
  line, which is shown but not counted in the verdict.

Draws covered: flush, open-ended, gutshot, flush plus straight, and full-house
draws (a set, two pair, or a pocket pair once the board pairs) against a made
straight or flush. Spots come on the flop and the turn, including turns where the
draw only just arrived.

Both hands are known, so the drawer's chance is exact enumeration, not the rule
of 2 and 4. The verdict uses direct odds. On the turn there is one card to come.
On the flop with stacks behind, a bet buys one card, because there is another bet
coming. On the flop all in, the caller sees both cards, which is why a shove can
under-charge a draw that a smaller bet would have priced out. Answers within a
point and a half of break-even count as borderline. Implied odds are shown as the
amount a losing call would need to win later, not folded into the verdict.

## The range builder

`/build` makes range reading the whole exercise. You play hands from preflop to the
river against one to five opponents. Every time it is your turn, you put each
opponent who has acted since your last decision on a range, by painting or
dragging on the grid. Once you fold, or are all in, a read opens after every
opponent action instead, all the way to the end of the hand. Their cards stay
hidden until the hand is over. Then everything is revealed and each read is graded
against two things: the range they truly had at that moment, and what assuming
nothing would have given you.

**Opponents are built in three layers**, all of them feeding the one decision
function, which is what keeps the true range exact:

1. **Type.** The five archetypes: loose or tight, passive or aggressive.
2. **Traits** (`src/bots/traits.ts`). Zero to two named tells per player, each a
   pure transform of profile parameters:

   | Trait | Tell |
   | --- | --- |
   | `fitOrFold` | Only bets after the flop when they hit |
   | `raisesNearNuts` | A raise means a big hand |
   | `stabber` | Bets whenever everyone checks to them |
   | `trapper` | Checks big hands to check-raise |
   | `station` | Will not fold a pair |
   | `sizeTell` | Bets bigger with better hands |
   | `givesUpTurn` | Bets the flop, gives up on the turn |
   | `donker` | Leads into the raiser when they hit |

   The stabber needed a public signal the bots did not have before: the
   `checkedAround` node flag, meaning everyone before them on this street checked.
3. **Gear shifts**, as in the trainer.

**Blind or scouted.** Blind tells you nothing; a HUD tallies VPIP, PFR, c-bet, fold
to bet, stab and check-raise over the session, along with the hands each player
turned over. Scouted also shows the type and the tells.

**Assume nothing** (`src/bots/population.ts`) is the exact Bayesian read for a
player you know nothing about. There is one tracker per archetype, mixed by the
pool's proportions times each type's likelihood of the line you saw. Scoring above
it means your read of this particular player was worth making.

`pnpm sim` checks that traited bots' sampled play matches their stated
distributions in the spots each trait changes.

## How it is put together

```
src/engine/    pure TypeScript poker engine: cards, evaluator, ranges, equity,
               hand state machine. No React, no DOM, no Node APIs.
src/bots/      player-type profiles, the five archetypes, gear shifting, the
               decision function, and the range tracker
src/scoring/   action EV, range accuracy, type identification, gear detection
src/game/      session and hand orchestration
src/worker/    equity and scoring off the main thread
src/store/     Zustand stores for settings and runtime state
src/db/        Dexie (IndexedDB) for logged opponents and session results
src/drills/    the price drill: spot generation, exact outs, judging
src/app/       pages: /train, /odds, /stats, /notebook, /settings
```

### The one design decision everything rests on

Bot decisions are **probability distributions over actions**, not actions:

```ts
actionDistribution(combo, node, profile, mode) -> ActionDist
```

It is pure, and depends only on public information plus the bot's own two cards.
Three things fall out of that:

- The controller **samples** from it to play, with a seeded RNG.
- A villain's **true range at any node is exact Bayesian bookkeeping**: start with
  every combo hero cannot see, and at each decision multiply each combo's weight
  by `P(observed action | combo)`. No replay, no "would this hand have played this
  way" guessing.
- **Fold equity** for scoring comes from calling the same function on the node a
  villain would face against hero's bet, combo by combo.

If those three ever disagreed, every number the app shows would be fiction.
Sharing one function is what prevents it.

## What the numbers mean, and what they do not

Action values are **showdown equity plus one street of fold equity**, measured
against the villain's tracked range. They are an exploitative best response to
that specific opponent, not a comparison against equilibrium.

The model does **not** price future streets. It therefore slightly over-values
calling with draws out of position and under-values position. A position
adjustment stands in for this and can be turned off in settings; it is labelled as
a heuristic wherever it is applied. River spots are essentially exact. Multiway
numbers are Monte Carlo estimates that assume everyone who continues reaches
showdown, and say so in the feedback panel.

## Verification

The engine is pinned rather than trusted:

- The evaluator's category histogram is checked against the published
  distribution over **all 133,784,560 seven-card hands** (`SLOW=1 pnpm test`).
- Equity is checked against published all-in numbers (AKo vs 77 = 45.5%, AA vs
  random = 85.3%, AQo vs KK = 28.4%, 87s vs AA = 22.5%) and against exact
  enumeration of 2.1 billion showdowns per hand
  (`scripts/verify-exact-equity.ts`).
- The hand engine is fuzzed over 4,000 randomly played hands asserting exact chip
  conservation, correct side-pot layering, and termination.
- Bot frequencies are measured, not assumed: `pnpm sim` asserts that sampled play
  matches the distribution each bot stated at that node (the invariant the range
  tracker depends on), that under-the-gun rates match the profile's parameters,
  and that the five types separate on the looseness and aggression axes. A unit
  test asserts the realised frequency equals the parameter to within 0.5pp,
  unconditionally over all 1326 combos.
- The river betting rule from the session review is reproduced exactly: pot $60,
  bet $30, called 70% of the time, best hand 70% of the time when called gives
  EV(bet) $55.80 against EV(check) $47.40.

### Where the model is weakest

Opponents respond to the price and to their own hand, but they have no model of
what hero's bet size implies about hero's range. A real player folds almost
everything to a bet twenty times the pot because a bet that size means something;
these bots only see that it is expensive. That is why candidate sizes are capped at
three times the pot: past there the arithmetic is still sound but the opponent
model is out of its depth, and "shove twenty times the pot" is a size no live game
contains. Overbets up to three pots stay on the table.

### The bunching effect

The simulator reproduces something worth knowing about, from first principles
rather than by design. Measuring "how often do they enter an unopened pot" in late
position conditions on everyone before folding, and folds are not independent of
the cards: the players who folded held weak ones, so the strong cards are likelier
to be among the hands still out, including yours.

Mean hand rank at unopened nodes, where 0.500 is an average hand:

| Position | Mean rank | Spots |
| --- | --- | --- |
| Under the gun | 0.4987 | 83,541 |
| Middle | 0.4886 | 19,564 |
| Late | 0.4774 | 6,407 |
| Small blind | 0.4585 | 955 |

So a late-position frequency measured that way legitimately runs above the
unconditional parameter, by more for players whose raising range is wide enough
for the shift to move a lot of hands across the boundary. It is why the parameter
check runs under the gun only. It is also a reason to distrust any positional
statistic quoted without saying what it conditioned on, including ones you
calculate on yourself at the table.

### A bug worth knowing about, found by measuring

Hand buckets used to come from the seven-card category, which is wrong on a paired
board. On A-A-8 every player holds a pair of aces, so nine-deuce was classified as
a made pair; on 7-7-7 every hand was "trips", including nine-deuce. Fold frequency
for a made hand is near zero, so bots became unfoldable on roughly a fifth of
flops, and the scorer noticed that nobody ever folded and started recommending bets
twenty times the pot as the best play. Buckets now describe what the hole cards add
beyond what the board gives everyone.

## Relationship to the Python research in this repo

The archetype ranges are ported from `scripts/session_review_equities.py`, and
`src/data/hand-ranking.json` is generated from
`data/rigorous_ranking_with_percentiles.csv`. The Python engine remains the place
for offline research.

Two corrections found while porting:

- The CSV used 12,000 trials per hand and is off by up to a point. Exact
  enumeration gives 87s vs a random hand = **47.94%** (CSV says 47.0%) and 66 =
  **63.28%** (CSV says 63.9%). Tests are pinned to the exact values.
- Section 5 of `study/2026-09-14-session-review.md` states T6s has 29% equity
  against a tight-passive check-raising range on K-7-2 rainbow. Against that same
  48-combo range the true figure is **2.7%**, which is what the document's own
  sentence "your T6s beats zero of them" implies. The 29% appears to be its
  preflop number.
