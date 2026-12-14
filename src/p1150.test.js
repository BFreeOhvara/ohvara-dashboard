// P1150 — search pop-up plays out; Clients without Servicing is a short card with a link to Leads › Sold.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('Palette closes through an exit (is-leaving), on every way out', () => {
  const s = read('./template/Palette.jsx')
  assert.match(s, /fx-pal-layer\$\{leaving \? ' is-leaving' : ''\}/)
  assert.match(s, /setTimeout\(onDone, 200\)/)
  assert.match(s, /if \(still\(\)\) \{ onDone\(\); return \}/)
  // Esc, the scrim, the esc key and picking a result all go through the same animated close
  assert.match(s, /Escape'\) \{ e\.preventDefault\(\); onClose\(\)/)
  assert.match(s, /className="fx-scrim tp-bare" aria-label="Close search" tabIndex=\{-1\} onClick=\{onClose\}/)
  assert.match(s, /const pick = r => \{ onClose\(\); navigate/)
})

test('the exit animation exists for desktop and narrow screens', () => {
  const c = read('./template/flow.css')
  assert.match(c, /\.fx-pal-layer\.is-leaving \.fx-pal \{ animation: fx-pal-out/)
  assert.match(c, /@keyframes fx-pal-out/)
})

test('Clients without Servicing: the card, Add servicing, and the Leads › Sold link', () => {
  const s = read('./template/Products955.jsx')
  assert.match(s, /title="Clients is for servicing\."/)
  assert.match(s, /We call your clients, handle changes and save cancellations\./)
  assert.match(s, />Add servicing · <span className="tp-money" data-servicing-price>/)
  assert.match(s, /paths\.leads\(\)\}\?tab=all&stage=sold/)
  assert.match(s, /See Leads › Sold/)
  const a = read('./template/AgentShell.jsx')
  assert.match(a, /<ServicingGate page=\{key === 'submit' \? 'submit' : 'clients'\}>/)
})
