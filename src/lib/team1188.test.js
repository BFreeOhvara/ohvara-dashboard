// P1188: where a team win came from (the Team page's wins lines).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { winFrom, winWhat } from './team1183.js'

test('winFrom: only says something when WhatsApp is involved', () => {
  assert.equal(winFrom({ sources: ['portal'] }), null)
  assert.equal(winFrom({}), null)
  assert.equal(winFrom({ sources: ['whatsapp'] }), 'WhatsApp')
  assert.equal(winFrom({ sources: ['portal', 'whatsapp'] }), 'Ohvara + WhatsApp')
  assert.equal(winWhat({ carrier: 'Aetna', product: null }), 'Aetna')
})
