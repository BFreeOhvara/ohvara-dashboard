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

test('withSellers: WhatsApp sellers join the board rows by their wa: id', async () => {
  const { withSellers } = await import('./team1183.js')
  const rows = withSellers([{ agent_id: 'a1', name: 'Ben A.' }], [{ id: 'wa:x', name: 'Rosalind S.', week: { ap: 900, sales: 1 } }])
  assert.equal(rows.length, 2)
  assert.deepEqual([rows[1].agent_id, rows[1].whatsapp, rows[1].week.ap], ['wa:x', true, 900])
  assert.equal(withSellers(null, undefined).length, 0)
})
