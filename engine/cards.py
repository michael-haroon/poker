"""Card/deck helpers built on top of eval7."""
import eval7

RANKS = "23456789TJQKA"
SUITS = "shdc"

FULL_DECK = [eval7.Card(r + s) for r in RANKS for s in SUITS]
