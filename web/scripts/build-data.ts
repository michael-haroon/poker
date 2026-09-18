/**
 * Converts data/rigorous_ranking_with_percentiles.csv (produced by the Python
 * research engine) into src/data/hand-ranking.json, indexed by ClassIndex so
 * the web app and the Python work share one source of truth for preflop equity.
 *
 * The CSV's own pct_N columns are rank percentiles over the 169 classes, which
 * is not the combo-weighted "top X% of hands" that poker convention means.
 * We keep the raw equities and compute combo-weighted percentiles in ranking.ts.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { HAND_CLASSES, NUM_CLASSES, classIndexOf } from '../src/engine/hand-classes'

const REPO = resolve(import.meta.dirname, '../..')
const CSV = resolve(REPO, 'data/rigorous_ranking_with_percentiles.csv')
const OUT = resolve(import.meta.dirname, '../src/data/hand-ranking.json')

const text = readFileSync(CSV, 'utf8').trim()
const lines = text.split('\n')
const header = lines[0]!.split(',')
const col = (name: string) => {
  const i = header.indexOf(name)
  if (i < 0) throw new Error(`missing CSV column: ${name}`)
  return i
}

const eqCols = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => col(`eq_vs${n}`))

// eqVs[o - 1][classIndex] = equity vs o random opponents
const eqVs: number[][] = Array.from({ length: 8 }, () => new Array<number>(NUM_CLASSES).fill(NaN))

let rows = 0
for (const line of lines.slice(1)) {
  if (!line.trim()) continue
  const f = line.split(',')
  const ci = classIndexOf(f[0]!.trim())
  for (let o = 0; o < 8; o++) eqVs[o]![ci] = Number(f[eqCols[o]!])
  rows++
}

if (rows !== NUM_CLASSES) throw new Error(`expected 169 rows, got ${rows}`)
for (let o = 0; o < 8; o++) {
  for (let i = 0; i < NUM_CLASSES; i++) {
    if (!Number.isFinite(eqVs[o]![i]!)) throw new Error(`missing eq_vs${o + 1} for ${HAND_CLASSES[i]}`)
  }
}

const out = {
  version: 1,
  source: 'data/rigorous_ranking_with_percentiles.csv (Monte Carlo, 12k trials/hand)',
  note: 'eqVs[o-1][classIndex] = hero equity vs o uniformly random opponents. Order matches HAND_CLASSES.',
  classes: HAND_CLASSES,
  eqVs,
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify(out))
console.log(`wrote ${OUT}`)
console.log(`  ${rows} classes, 8 opponent counts`)
console.log(`  AA vs 1: ${eqVs[0]![classIndexOf('AA')]}, 72o vs 1: ${eqVs[0]![classIndexOf('72o')]}`)
