// P1215 (Brayden, Dec 19): one "How did it go?" result pop-up everywhere (appointments, the Dialer, the phone app):
// step 1 the big result cards, a tap slides over to that result's details with a back arrow; one fixed height.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('one shared pop-up: cards on step 1, details slide in on step 2, back arrow and Escape go back', () => {
  const o = read('./template/LeadOutcome.jsx')
  assert.doesNotMatch(o, /ResultRibbon/, 'the Dialer uses the same cards, no ribbon')
  assert.match(o, /onBack=\{step === 2 \? back : null\}/)
  assert.match(o, /title=\{step === 2 \? `\$\{RESULT_LABEL\[how\]\} · \$\{lead\.first_name\}` : name\}/)
  assert.match(o, /<div className="rs-pane" inert=\{step !== 1\}/)
  assert.match(o, /<div className="rs-pane" inert=\{step !== 2\}/)
  for (const s of ['Mark sold', 'Save follow-up', 'Mark no show', 'Mark not interested']) assert.ok(o.includes(`'${s}'`), s)
  assert.match(o, /reason: why/, 'Not interested sends the picked reason')
  assert.match(o, /markNoShow\(lead\.id\); onSaved\?\.\('no_show'\)/, 'the phone frame hears the no-show for its Undo')
  const kit = read('./template/kit.jsx')
  assert.match(kit, /if \(onBack\) onBack\(\); else shut\(\)/)
  assert.match(kit, /className="fx-x tp-back" aria-label="Back"/)
})

test('one height across both steps, transform-only slide, reduced motion, full-height phone sheet', () => {
  const css = read('./template/result1215.css')
  assert.match(css, /\.tp-layer \.tp-sheet\.is-center:has\(\.rs2\) \{ height: min\(620px, calc\(100vh - 48px\)\); max-height: none;/)
  assert.match(css, /\.rs-track \{[^}]*transition: transform \.25s/)
  assert.match(css, /\.rs2\[data-step="2"\] \.rs-track \{ transform: translateX\(-50%\); \}/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.rs-track, \.rs2 \.rs-go \{ transition: none; \}/)
  assert.match(css, /height: calc\(100dvh - 12px/)
  assert.match(css, /--r-b: var\(--rb-sold-b\)/, 'P1214 colours')
})

test('the phone app opens the same pop-up (result sheet and Sold)', () => {
  const kit = read('./template/m/AppKit.jsx')
  assert.match(kit, /return <OutcomePrompt key=/)
  assert.doesNotMatch(kit, /export function SoldSheet/)
  assert.match(read('./template/m/MobileFrame.jsx'), /<ResultSheet lead=\{sold\} start="sold"/)
})
