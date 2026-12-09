// P1138 — agency Servicing $429 + $249 per extra 100 (was $449 + $299). Public and our team unchanged.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AGENCY_PRICES, PUBLIC_PRICES, HOUSE_PRICES, priceColumns, servicingDropNote, SERVICING_DROP } from './lib/agency1131.js'

test('agency servicing prices', () => {
  assert.equal(AGENCY_PRICES.servicing_cents, 42900)
  assert.equal(AGENCY_PRICES.servicing_step_cents, 24900)
  assert.equal(PUBLIC_PRICES.servicing_cents, 49900)
  assert.equal(PUBLIC_PRICES.servicing_step_cents, 29900)
  assert.equal(HOUSE_PRICES.servicing_cents, 39900)
  const serv = priceColumns().find(r => r.key === 'serv')
  assert.deepEqual([serv.pub, serv.agency, serv.house], ['$499 (+$299/100)', '$429 (+$249/100)', '$399 flat'])
})

test('the Billing note for agency agents', () => {
  const agency = { ...AGENCY_PRICES, agency: true }
  assert.equal(servicingDropNote(agency, '2026-12-09'), 'Your servicing price dropped to $429.')
  assert.equal(servicingDropNote(agency, '2027-01-09'), 'Your servicing price dropped to $429.')
  assert.equal(servicingDropNote(agency, SERVICING_DROP.until), null, 'gone after about one bill')
  assert.equal(servicingDropNote(agency, '2026-12-08'), null, 'not before the change')
  assert.equal(servicingDropNote({ ...agency, servicing_cents: 44900 }, '2026-12-10'), null, 'only while the price really is $429')
  assert.equal(servicingDropNote({ servicing_cents: 39900 }, '2026-12-10'), null, 'our team never sees it')
  assert.equal(servicingDropNote({ ...agency, agency: false }, '2026-12-10'), null)
  assert.equal(servicingDropNote(null, '2026-12-10'), null)
})
