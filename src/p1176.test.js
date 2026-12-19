// P1176 — Dialer: a number already on file is verified in one tap ("Verify your number"), no red alert.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { VERIFY_TITLE, NO_CELL, startBlock } from './lib/dialer.js'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('the card: calm, the sign-up number filled in, one tap, a way to use another', () => {
  assert.equal(VERIFY_TITLE, 'Verify your number')
  const d = src('./template/Dialer.jsx')
  assert.match(d, /useOptionalAuth\(\)\?\.profile/)
  assert.match(d, /onFile \? VERIFY_TITLE : NO_CELL/)
  assert.match(d, /Verify your number first/)
  assert.doesNotMatch(d, /className="ds-need" role="alert"/)
  const p = src('./template/DeedstonePhone.jsx')
  assert.match(p, /value=\{shown\(onFile\)\} readOnly/)
  assert.match(p, /Use a different number/)
  assert.doesNotMatch(src('./template/deedstone916.css').match(/\.fx-tile\.ds-need[^\n]*\n(?:\.ds-need[^\n]*\n)*/)[0], /--danger/)
})

test('still no dialing without a verified cell, and no card once there is one', () => {
  const ok = { live: true, subscription: { status: 'active' }, campaigns: [{ mode: 'dialer' }] }
  assert.equal(startBlock({ ...ok, cell: null }), NO_CELL)
  assert.equal(startBlock({ ...ok, cell: '+15125550101' }), null)
  assert.match(src('./template/Dialer.jsx'), /\{!d\.cell && <ConnectCell/)
})
