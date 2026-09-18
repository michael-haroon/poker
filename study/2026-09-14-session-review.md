# Session review — 2026-09-14, live $1/$2–$1/$3

Result: down 3.5 buy-ins (3 × $80 + $40 ≈ $280). Recovered to even mid-session, then lost it back, final hand AKo all-in against 77 versus a loose-aggressive player.

Every percentage in this document was computed with your own Monte Carlo engine — `scripts/session_review_equities.py` and `scripts/session_review_fast.py`, 60,000 trials per line, standard error ≤ 0.20pp. The samplers were validated against published all-in equities and against each other. Where I'm giving you a heuristic rather than a computed number, I say so explicitly, because that distinction matters more than the advice itself.

---

## The three-sentence version

Your single biggest leak isn't in your notes at all: you were playing a 40-big-blind stack in a loose live game, which throws away most of the edge you have over recreational players and forces exactly the preflop coinflip that ended your session. Your second leak is a shape, not a hand — you're too loose before the flop (T6s, limping instead of isolating) and too tight on the last street (checking top pair against a caller), which is precisely backwards against loose-passive opponents. And the hand you feel worst about, AKo against a loose-aggressive player, was probably the most defensible decision of the night.

---

## Verdicts

| Decision | Your read | My verdict |
| --- | --- | --- |
| Buying in for $80, then $40 | not mentioned | **Largest EV loss of the session.** Unflagged and fixable today with zero skill |
| Didn't isolate the fish | mistake | **Mistake, confirmed.** Largest per-hand loss among things you did flag |
| A6s: no river value bet | mistake | **Mistake, confirmed** — and your diagnosis of *why* was exactly right |
| $20 bet from LJ, then calling the KK jam | mistake, wrong reason | **Mistake, but not the one you named** |
| T6s bleed against loose players | mistake, position confusion | **Mistake, confirmed** — but it's a preflop error, not a position error |
| AKo vs 77 for the last of it | "bad decision" | **Almost certainly not a bad decision.** Results-oriented mislabel |
| Losing big hands to weak pairs | variance, still +EV | **Correct instinct**, wrong magnitude — see the multiway table |

---

## 1. Buy-in size: the leak you didn't write down

At $1/$2, an $80 buy-in is 40 big blinds. At $1/$3 it's 27. The $40 reload is 20 or 13. Nearly every advantage you have over a loose recreational player is realized in postflop decisions on the turn and river, and those decisions require chips behind. With 40bb, a raise plus a flop bet plus a turn bet puts you all-in — there is no river decision to get right, no implied odds to collect, no way to charge a station across three streets.

Short stacking also *manufactures* the situation you're unhappy about. When your stack is 40bb, hands resolve as preflop or flop all-ins, and preflop all-ins between two reasonable hands are close to coinflips. AKo against a single pocket pair is 42.9%. You cannot skill your way out of a 43/57 shot; you can only avoid needing to take it. At 150bb the same AKo hand is a raise, a continuation bet, and then a *decision* — which is where you win money.

And the hands that most punish bad players — suited connectors, small pairs, suited aces — are implied-odds hands. They need deep stacks to be worth playing at all. At 40bb they mostly aren't, which is part of why T6s felt so bad: it was bad, but it was also being played at a stack depth that removed its only redeeming feature.

The rule: buy in for the table maximum, or 100bb at absolute minimum, and top back up to full any time you drop below about 50bb. If the maximum buy-in is more money than you're comfortable losing in one sitting, that's a signal to play a smaller game — not to short-stack a bigger one. This is the highest-expected-value change available to you and it requires learning nothing.

One more thing hiding in "bought in 3.5 times." Three reloads in a session is itself information. Set a stop-loss of two buy-ins, decided before you sit down, because the third reload almost always happens in the worst mental state of the night, and your own notes identify the final hand as "the final push."

**Rake note, flagged as an estimate:** typical live $1/$2 rake is $4–6 per pot plus a $1–2 promotional drop, though it varies by room and I don't know yours. At roughly 30 hands per hour that's a meaningful headwind, and its practical implication reinforces everything below: marginal hands that are barely profitable before rake are losing after it, so the money comes from a smaller number of larger pots, not from playing more hands.

---

## 2. Isolating the fish: what "didn't isolate" actually cost

Isolation means raising, rather than limping or calling, specifically to get heads-up with the weak player while the other limpers' dead money sits in the pot. The reason it matters is that your edge over a bad player is enormous heads-up and evaporates multiway. Against my model of a loose-passive calling range, here's the same hand as the field grows:

| Hand | vs 1 station | vs 2 | vs 4 | vs 6 |
| --- | --- | --- | --- | --- |
| AJo | 60.9% (+10.9) | 40.7% (+7.4) | 22.8% (+2.8) | 14.7% (+0.4) |
| KQo | 55.5% (+5.5) | 37.8% (+4.4) | 23.9% (+3.9) | 16.6% (+2.3) |
| A6s | 53.8% (+3.8) | 34.8% (+1.5) | 20.0% (+0.0) | 14.5% (+0.2) |
| TT | 69.4% (+19.4) | 50.4% (+17.1) | 31.1% (+11.1) | 21.6% (+7.3) |
| T6s | 42.1% (−7.9) | 28.3% (−5.1) | 17.8% (−2.2) | 13.3% (−1.0) |

Parentheses show the edge over a fair share of the pot, which is 1/(N+1). Read the AJo row: heads-up it's an eleven-point favorite over its fair share; against six callers that edge is essentially zero. Same cards, same player types — the only variable is how many people you let in. That is what failing to isolate costs, and it's why limping behind with a hand strong enough to raise is the most expensive habitual error in live low-stakes poker.

Note also what the TT row says: pocket pairs hold their edge multiway far better than big offsuit cards do. Big cards want a small field; pairs are more tolerant of a crowd.

Sizing, for a live game where nobody folds to a normal raise:

- One limper ahead of you: raise to $12–$15
- Two limpers: $18–$22
- Three or more: $25–$30
- General form: about 5bb, plus 2bb for each limper, rounded up

Deliberately larger than the standard "3x plus one big blind per limper," and the reason is specific to the opponent type: stations don't fold to sizing, so the extra money is not buying fold equity, it's building a pot while you hold the equity advantage. When your opponent's calling threshold barely responds to price, price is free money.

An isolation range from late position against one limping fish is wide — roughly the top 25–30% of hands: any pocket pair, any suited ace, ATo+ and KJo+, KTs+, QTs+, JTs, and suited connectors 76s and up. From the blinds, cut that roughly in half, because you'll be out of position for the whole hand.

**Flagged as my construction:** the "station range" above is a range I defined (roughly 55% of hands, dropping only genuine offsuit trash) — it's in `session_review_equities.py` as `STATION_CALL`. The equities are exact given that range; the range itself is an estimate of your opponents, not a measurement of them.

---

## 3. The A6s river check: you diagnosed it correctly, here's the rule that makes it automatic

Your note: *"Didn't maximize top pair A6s by betting last street but that was bc previous player who was OUT the pot this time kept calling and hit better pair on river. Independent events that I created a dependency for."*

That is the correct diagnosis and it's a good instinct to have caught unprompted. A player who is not in the hand has no range in the hand. Your memory of being stung is not evidence about the person you're actually facing. So let me give you the rule that replaces the feeling, because it turns out to be exactly clean.

Set up the river. Pot is `P`, you consider betting `B`. Your opponent folds a fraction `f` of his range and calls a fraction `c = 1 − f`. Call `w_c` your probability of holding the best hand *given that he calls*, and `w_f` the same given that he folds.

```
EV(check) = P · (f·w_f + c·w_c)
EV(bet)   = f·P + c · [ w_c·(P+B) − (1−w_c)·B ]

EV(bet) − EV(check) = f·P·(1 − w_f)  +  c·B·(2·w_c − 1)
```

Both terms are worth staring at. The first is never negative. The second is positive whenever `w_c > 0.5`. Which gives you this:

> **If you beat more than half of the hands that would call you, betting the river is better than checking. Always. The size of the pot doesn't matter, the size of the bet doesn't matter, and how often he folds doesn't matter.**

And because the gain scales with `B`, the better your hand does against his calling range, the more you should bet.

This is not a close decision you got slightly wrong. Against a player who has been calling you down, checking is strictly dominated, because his calls on earlier streets are direct evidence that he'll call again with hands worse than yours. Run the illustrative numbers: pot $60, bet $30, he calls 70% of the time, you're best 70% of the time when he calls. EV(bet) = $55.80, EV(check) = $47.40. You gave up $8.40 — over four big blinds — in one decision, and that decision recurs several times per session.

The one assumption in the derivation is that he can't raise. Against a loose-passive station that's very nearly true, and it's true for exactly the opponent type where thin river value matters most. Against an aggressive player who check-raises rivers, checking regains some option value and the rule loosens.

On A6s specifically, kicker strength changes the *size*, not the decision. If the ace paired and you hold the weak kicker, bet small — a third of the pot — because your `w_c` against a range containing better aces is thinner. If the six was your top pair, bet slightly larger, since a station's calling range is full of overcards and second pairs you're ahead of. Either way, bet.

---

## 4. The $20 bet and the pot-odds call: two errors, and the one you named is the smaller one

Your note: *"Shoved 20 first to act when kings all-in'ed right after me bc I didn't consider ppl after me still to play... and I called for pot odds. The initial 20 was not the right call."*

You're right that the initial $20 was the error and the call was defensible. But the reason you gave — "I didn't consider players left to act" — is the awareness gloss, not the mechanism. Three things happened here, in increasing order of importance.

The narrowest problem: a $20 bet that represents your entire stack, from the lojack, with five or six players behind, is a shove with no fold equity in a loose game. Against opponents who'll call $20 with any two suited cards, that bet needs to be a hand that genuinely wants to be all-in against multiple wide ranges simultaneously. That set is small — big pairs, AK, AQ, and not much else.

The middle problem is the pot-odds reasoning. Pot odds are necessary but never sufficient. The complete question is: *does my equity against his actual range exceed the price I'm being offered?* Pot odds give you the threshold; only a range read gives you the equity. When someone jams instantly over an all-in in a live $1/$2 game, his range is at the very top of what he plays. Here's the price of being wrong about that:

| Your hand | Equity vs KK | Required price to break even |
| --- | --- | --- |
| A5s | 33.5% | needs ~2:1 |
| AJs | 32.3% | needs ~2.1:1 |
| AQo | 28.1% | needs ~2.6:1 |
| JTs | 19.8% | needs ~4:1 |
| 66 | 19.6% | needs ~4.1:1 |
| 99 | 19.2% | needs ~4.2:1 |
| T6s | 18.2% | needs ~4.5:1 |
| KQs | 14.1% | needs ~6.1:1 |

Two things in that table are worth internalizing. KQs is the *worst* hand on the list — worse than 66 — because your king is blocked by his. Card removal matters and it's counterintuitive. And pairs below the kings are all stuck around 19%, meaning they need better than 4:1 to call, which you will essentially never be getting.

Add the third player and it gets worse: AQo against KK is 28.1% heads-up, but 22.0% against KK plus one loose caller. Extra players improve your pot odds and damage your equity at the same time, and the second effect usually wins.

The biggest problem, though, is upstream of both: **you had a $20 stack.** At 10 big blinds every decision in a loose live game collapses into shove-or-fold, and all the postflop skill you're trying to build has nowhere to express itself. This is section 1 again, and it's why section 1 is section 1.

**The pot odds formula, since you asked to practice it.** Facing a bet of `B` into a pot of `P`, the equity you need is `B / (P + 2B)` — your call has to cover the bet and it also grows the pot by that same bet. Memorize the six numbers:

| Bet size | Equity needed to call |
| --- | --- |
| ¼ pot | 16.7% |
| ⅓ pot | 20.0% |
| ½ pot | 25.0% |
| ⅔ pot | 28.6% |
| ¾ pot | 30.0% |
| pot | 33.3% |
| 1.5 × pot | 37.5% |
| 2 × pot | 40.0% |

Pair that with the rule of two and four for draws: outs × 2 is roughly your chance to improve on the next card, outs × 4 is roughly your chance by the river — the ×4 version is only valid if no more betting will happen, meaning you're all-in. A flush draw is 9 outs (19% / 35%), an open-ender is 8 (17% / 32%), a gutshot is 4 (9% / 17%), two overcards are 6 (13% / 24%).

The practice drill costs you nothing at the table: every single time you fold, before you release the cards, state the price to yourself. *"He bet $15 into $30, I needed 25%."* You'll have thirty reps an hour, and inside two sessions the table above becomes automatic.

---

## 5. T6s, and a version of "position" that you can actually use

Your note on this one is the most tangled, so let me separate the two questions inside it.

**The preflop question, which resolves the hand.** T6s is a fold. It's not a close fold and position doesn't rescue it. Against a loose-passive range it is *below* fair share at every field size — 42.1% heads-up against 50%, 17.8% against four opponents where fair share is 20%. It's a one-gapper with a weak high card, which means it makes second-best hands: weak top pairs, weak flushes, weak draws. And "suited" is worth much less than it feels like; suitedness adds only a few points of equity, not enough to promote a hand into your range. For contrast, in the same spot against a tight-passive early-position opener plus two stations: T6s 20.3%, 87s 22.8%, A6s 22.4%, 55 24.3%, against a 25% fair share. Even the *good* speculative hands are around break-even on raw equity in that configuration — they earn their money from implied odds, which requires deep stacks you didn't have. T6s isn't in that category at all.

So the position confusion never needed resolving. You were trying to solve a postflop problem created by a preflop mistake.

**The postflop question, which has a one-line answer.** A tight-passive player checked, you bet, he raised. You wrote *"He had better hands so I can't tell. It's really hard to infer."* Here's the thing: against a tight-passive player, you don't need to infer.

> Passive players do not bluff-raise. When a passive player raises, believe them. That's the entire read.

Make it concrete with combinatorics, because this is the part your quant background makes easy and it's how you should be thinking about ranges generally. There are 6 combinations of each pocket pair, 4 of each suited hand, and 12 of each offsuit hand, adjusted downward for cards on the board. Say the flop is K-7-2 rainbow and a tight-passive player check-raises. His plausible raising range: sets — KK is 3 combos (one king is on the board), 77 is 3, 22 is 3, so 9 total; two pair — K7 is 3×3 = 9, and he likely doesn't have K2 or 72; overpairs — AA, QQ, JJ at 6 each is 18; strong top pair — AK is 4×3 = 12. That's roughly 48 combinations, and your T6s beats zero of them. Its 29% equity against that range is pure runout, never "currently ahead."

The useful discipline here isn't reading souls, it's noticing that you can enumerate the range and check whether your hand beats any of it. Frequently the answer is no, and that's the fold.

**Position, stated in a way that's actionable.** Position means you act last on every postflop street, and it buys three specific things: you see their decision before making yours, on every street; you control the final size of the pot, whereas out of position they do; and you can take a free card with a draw or bet when they show weakness. That's it — those three, repeated across three streets.

The reason this justifies playing more hands late is that the same cards convert more of their raw equity into actual money when you have those three advantages. **Flagged as a heuristic I did not compute:** the commonly cited figure is that position is worth on the order of several big blinds per hundred hands, and observed win rates by seat consistently show the button well ahead of early position. I'm citing that as conventional wisdom, not as something I verified with your engine, and it's a good candidate for something you could actually measure if you wanted.

Standard live opening ranges, again flagged as conventional recommendations rather than solver output for your specific game:

- **UTG / UTG+1** (~10–12%): 77+, AJs+, KQs, AQo+
- **Lojack / hijack** (~15–18%): 55+, ATs+, KTs+, QJs, JTs, AJo+, KQo
- **Cutoff** (~25%): 22+, A2s+, K9s+, QTs+, JTs, T9s, 98s, ATo+, KJo+
- **Button** (~40%): 22+, any suited ace, K7s+, Q8s+, J8s+, T8s+, 65s+, A8o+, KTo+, QTo+, JTo
- **Small blind** (~20%, and raise — never limp)
- **Big blind**: defend wide against small raises, but only because your money is already in

T6s appears in none of them. Your `data/rigorous_ranking_with_percentiles.csv` already has the percentile ordering you'd need to build these grids yourself, which is a better way to learn them than memorizing someone's list.

And the highest-value positional decision you make isn't during a hand at all: **take the seat immediately to the left of the loosest player at the table.** You'll then act after them for the rest of the session. It's free and it compounds over every hand you play.

---

## 6. AKo versus 77: you mislabeled this, and the mislabel is more expensive than the hand

The numbers, from your engine:

| AKo against | Equity |
| --- | --- |
| 77 exactly | 44.9% |
| any pocket pair 22–AA | 42.9% |
| a tight player's stack-off range (JJ+, AQs, AK) | 43.0% |
| a loose-aggressive stack-off range (~40% of hands) | 63.6% |
| a station's range (~55% of hands) | 63.9% |
| two loose-aggressive ranges at once | 43.6% (fair share 33.3%) |

Everything depends on which of those rows describes the man across the table, and you already told me: you labeled him loose-aggressive. Against a loose-aggressive stack-off range, AKo is a 63.6% favorite. That is not a coinflip and it is not a bad decision. It's a large edge that lost, which is a completely different thing.

Calling it a bad decision is results-oriented, and the cost isn't the $80 — it's that the lesson you'd draw from it is *play tighter against aggressive players*, which is backwards. Aggressive loose players are where the money is precisely because their ranges are wide and yours can be strong. If you flinch there, you've converted a variance event into a permanent leak.

That said, three things in that hand *could* have been genuine mistakes, and only your memory can settle them. Was more than one player in? AKo is a heads-up hand; against three random opponents it's 38.4% and against five it's 27.7%, and against two loose stack-off ranges it drops to 43.6%. Were you the one jamming into a player who only calls with pairs, rather than calling his jam? Those are opposite problems and the second is much worse. And was it the "final push" — the phrase in your own notes? Playing your last chips to get unstuck is a mental-game error even when the hand itself is correct, and the fact that you wrote "push" rather than "spot" is the tell worth paying attention to.

---

## 7. "I keep losing strong hands to weak hands that hit a pair"

Your instinct — expected, still positive EV, expect swings against loose players — is right. The magnitude is bigger than most people believe, and it's driven by field size rather than by luck. From your engine, against random hands:

| Hand | vs 1 | vs 3 | vs 5 | vs 7 |
| --- | --- | --- | --- | --- |
| AA | 85.2% | 64.2% | 49.1% | 38.8% |
| KK | 82.4% | 58.2% | 43.4% | 32.8% |
| TT | 74.9% | 45.0% | 29.9% | 21.5% |
| AKo | 65.6% | 38.4% | 27.7% | 21.5% |
| 77 | 66.3% | 33.9% | 21.9% | 16.6% |
| Fair share | 50.0% | 25.0% | 16.7% | 12.5% |

Aces against seven opponents win 38.8% of the time. So at a full loose table, your aces lose the majority of the pots they enter. That is the game functioning exactly as designed, not a run of bad luck.

But look at it as a ratio to fair share rather than as a win rate. Aces heads-up return 1.70× their fair share; against seven opponents, 3.10×. In pure equity terms aces get *more* profitable as the field grows, even as they win far less often. That's the reframe: multiway pots with a big pair are high-variance and high-EV simultaneously, and the correct emotional response to five callers is enthusiasm.

Two honest caveats on that, because the table is raw all-in equity and you almost never get all-in preflop. Realized equity multiway is worse than the table suggests, for three reasons: more opponents means a higher chance someone connected hard, one-pair hands can't fold easily when you've got an overpair, and you have no bluffing equity against a crowd. Also compare 77 to AA across the row — 77 holds a flat 1.33× fair share at every field size while AA climbs, so the "big hands love a crowd" effect is specific to premium hands and doesn't generalize to middling pairs.

The practical version: raise big preflop with premium pairs to trim the field, and once four or more opponents are in, be genuinely willing to fold an overpair to real resistance on a wet board. Then expect to lose most of the multiway pots you enter with aces, and if that feels wrong, the feeling is the leak rather than the poker.

---

## 8. The player-type playbook

You asked for this repeatedly and it's the right thing to want. Two axes: how many hands they play (loose vs tight) and what they do when they're in (aggressive vs passive).

**Tagging people in the first twenty minutes.** You only need two rough counts per seat. First, how often do they voluntarily put money in a pot — more than about 40% of hands is loose, under about 20% is tight. Second, when they are in a pot, do they bet and raise, or check and call? If you've watched someone for twenty hands and never seen them raise, they're passive and you can stop wondering.

Three shortcuts get you most of the way before you have real counts. Limping is the loudest tell there is — habitual limpers are loose-passive almost without exception. Cold-calling raises without ever three-betting is the same signal. And opening for a raise from early position, consistently, is the mark of someone with a positional framework, which means tight-aggressive until proven otherwise.

### Loose-passive — the station, and your entire income

*Spot them:* limps constantly, calls raises, calls flop and turn, almost never raises, turns up with weak holdings at showdown.

*Play them:* value bet relentlessly — three streets with top pair, and re-read section 3 until betting the river is reflexive. Never bluff; they don't fold, so a bluff is just a donation. Isolate them preflop with a wide range and larger-than-standard sizing. Don't slow-play anything, because there's no need to disguise strength against someone who'll pay you anyway. Take the seat on their immediate left. And when they *do* raise, fold — the rare aggression from a passive player is the most reliable signal at the table.

### Loose-aggressive — split this into two very different players

*Spot them:* raises a lot preflop, bets and raises many flops, large sizings, plays back at you.

Then ask one question: **does he ever fold?** The answer splits this category in half and the two halves want opposite adjustments.

*The maniac (loose-crazy, no structure):* he's an ATM with a high variance dial. Tighten your opening ranges slightly, but widen your *calling and three-betting* ranges against his raises considerably, because his range is trash and yours doesn't have to be. Let him bet into you and call down lighter than feels comfortable. Value bet, don't bluff. Get big pairs and AK in against him happily — that's the AKo hand, and it's a good hand to take. Expect your stack graph to look like a sawtooth; that's what a large edge at high variance looks like, and it is not evidence you're doing anything wrong. Have a full stack in front of you when it happens.

*The competent LAG (aggression with structure — folds to three-bets, sizes purposefully):* the one player type where you genuinely need to fold more. Play him in position, three-bet rather than call, and don't bluff-catch light on rivers. Mostly, though, don't fight him when there's a station at the table.

### Tight-passive — the rock

*Spot them:* plays few hands, checks and calls, folds to aggression, never surprises anyone.

*Play them:* attack their blinds, bet at them frequently, and then fold instantly the moment they show aggression. Your T6s hand is the canonical version of this. They have it. They always have it. The money against a rock comes from the many small pots they surrender, and it's lost by paying off the one big pot where they finally woke up.

### Tight-aggressive — the reg

*Spot them:* few hands, but raises when involved, consistent sizings, folds correctly, doesn't pay off.

*Play them:* avoid. Don't build big pots without a strong hand, don't try to run bluffs in a live $1/$2 game without a specific read, and don't feel any need to prove anything. There's no reason to contest pots with a competent player when a station is sitting three seats over.

### The whole thing in four lines

> Against players who call too much, bet your good hands more often and larger.
> Against players who fold too much, bet more often with anything.
> Against players who raise too much, call more.
> Against players who never raise, believe them the one time they do.

That's most of exploitative poker. Everything else is refinement.

---

## 9. How to practice ranges

You asked this directly and it's the highest-leverage study skill available to you. It's learnable, in a specific order.

**Start with your own ranges, not theirs.** You cannot estimate someone else's range without a baseline to deviate from. Learn the five positional opening ranges from section 5 cold — draw the 13×13 grid by hand until you can reproduce the button and UTG ranges from memory. Build them from your own percentile CSV rather than copying a chart; you'll retain them better and you'll understand why the boundaries fall where they do.

**Then range from actions, not from hands.** The mental move is to stop asking "what does he have" and start asking "what set of hands would he play this way." Practice on hands you're *not* in, which is most of them: state the range as a set at each action point, out loud in your head. *"Tight-passive limped from UTG, so small pairs, suited broadways, suited aces. Flop comes A-7-2 rainbow and he checks — almost nothing, since he'd bet an ace and he doesn't slow-play."* Then watch the showdown. Showdowns are the only labeled training data live poker gives you, so never look away from one, including in hands you folded.

**Drill narrowing at home.** Take ten hands from a session, write the villain's preflop range as an explicit list of hand classes, then delete hands at each action. Two failure modes show up immediately, and you'll recognize yours: never narrowing, so you're still assigning two hundred combinations on the river, or over-narrowing to a single hand — "he has exactly aces." Most people do one or the other consistently.

**Count combinations rather than listing hands.** This is what turns range reading from vibes into arithmetic, and it's the part you'll find easy. Six combos per pocket pair, four per suited hand, twelve per offsuit hand, minus whatever the board blocks. The K-7-2 example in section 5 is the template. What makes it powerful is that combinatorics and player reads *multiply*: a priori, top pair is far more common than a set, but a passive player who raises is far more likely to be at the set end of his range, because passive players don't raise top pair. Neither piece is sufficient alone.

**Tools.** Equilab is free and does range-versus-range equity and combo counting; Flopzilla is the paid version and better at board-texture breakdowns; GTO Wizard and PokerCoaching sell structured drills. Worth knowing, though: your `engine/` directory already does the hard part. What's missing for range study is a range-versus-range mode and a combo counter, which is a day of work on top of what's already there — and building it would teach you more than buying it.

---

## 10. Priorities for the next two weeks

Ordered by expected value, which is not the order they appear in your notes.

1. **Buy in for 100bb or more, every session, and top up below 50bb.** Zero skill required, largest effect.
2. **Set a two-buy-in stop-loss before you sit down.** Also zero skill.
3. **Learn the five positional opening ranges cold.** Two or three hours of work, permanent benefit.
4. **Isolation-raise every limped pot** where a station is in and you hold a top-30% hand in position, using the sizing table in section 2.
5. **Value bet top pair three streets against stations.** Force the river bet. You'll be wrong sometimes and it will still be correct.
6. **Take the seat to the left of the biggest fish.** Decided before any cards are dealt.
7. **Pot-odds reps at the table** — state the price on every fold. Thirty reps an hour, free.
8. **Write out range-narrowing for ten hands per session**, at home, on paper.

Notice that items 1, 2 and 6 involve no poker skill whatsoever and probably account for the majority of the available improvement. That's typical, and it's worth not skipping past them to get to the interesting parts.

---

## 11. What to log each session

If you log consistently, this review gets much sharper next time, and leaks stop getting relitigated from memory. Minimum fields: date, room, stakes, buy-in amount and number of reloads, hours played, net result, a one-line tag per seat (LP / LAG / TP / TAG), the three biggest pots you played with enough detail to reconstruct them, one mistake, one thing you did well, and one open question. The tags and the buy-in numbers are the two fields that would have caught tonight's biggest leak on their own.

---

## Appendix: provenance and assumptions

**Computed, and I stand behind the numbers.** Everything in the equity tables came from `scripts/session_review_equities.py` and `scripts/session_review_fast.py`, 60,000 trials per line via your `engine/simulate.py` logic, standard error ≤ 0.20pp, so each figure is good to roughly ±0.4pp at 95% confidence. Note that `data/rigorous_ranking_with_percentiles.csv` used 12,000 trials (SE ≈ 0.45pp), so small discrepancies between these tables and that file are sampling noise rather than disagreement. Both samplers were validated against published all-in equities (AKo vs 77, AA vs random, AQo vs KK, 87s vs AA — all within 0.3pp) and cross-checked against each other on shared lines. The river betting result in section 3 is exact algebra, not simulation.

**Assumptions, flagged where they matter.** The opponent ranges — `LAG_WIDE` (~40% of hands), `STATION_CALL` (~55%), `TP_EARLY`, and the tight stack-off range — are my constructions, written down in `session_review_equities.py` so you can edit them. The equities are exact given those ranges; the ranges themselves are estimates of your opponents rather than measurements. If your read on the loose-aggressive player's stack-off range is meaningfully tighter than 40%, the section 6 conclusion weakens, so that's the assumption to check first.

**Heuristics, not computed by me.** The positional opening ranges are conventional live-poker recommendations, not solver output for your game. The value of position — several big blinds per hundred hands — is widely cited but I did not verify it, and it's a claim you could actually test with your engine plus a realized-equity model if you cared to. The rake figures are typical for live $1/$2 and vary by room. The section 3 illustrative EV example uses assumed call frequencies rather than observed ones. The isolation sizings are standard exploitative recommendations for loose live games.

**One thing I could not evaluate.** Several hands in your notes lack the details needed for a verdict — the board texture and your exact holding in the A6s hand, your hand and the pot size in the $20 spot, your position and the stack sizes in the AKo hand. Those are precisely the fields in section 11, which is the argument for section 11.
