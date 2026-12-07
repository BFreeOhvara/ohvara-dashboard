// P1123 — uploaded leads of any type. The SQL side (seven types, a text set per type, only switched-on types texted,
// the admin switch, the lead row's type) is tested in supabase/tests/p1123_upload_lead_types.sql. Here: the portal's
// type list and words, the lead card's product, and that the drawer sends the picked type.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  LEAD_TYPES, LIVE_LEAD_TYPES, leadTypeLabel, mergeLeadTypes, listStatusOf, textsWaitLine, waitCardLine, TEXTS_WAIT,
} from './lib/reactivation.js'
import { toLead } from './lib/agentReal.js'

const sql = readFileSync(new URL('../supabase/migrations/300_p1123_upload_lead_types.sql', import.meta.url), 'utf8')

test('the seven types match the database, mortgage protection the only one live', () => {
  assert.deepEqual(LEAD_TYPES.map(t => t.key), ['mortgage_protection', 'final_expense', 'term_life', 'iul', 'veterans', 'truckers', 'general_life'])
  for (const t of LEAD_TYPES) assert.ok(sql.includes(`('${t.key}',`), `${t.key} is seeded`)
  assert.deepEqual(LIVE_LEAD_TYPES, ['mortgage_protection'])
  assert.match(sql, /\('mortgage_protection', 'Mortgage protection', 1, true\)/)
  assert.equal(leadTypeLabel('general_life'), 'General life insurance / not sure')
  assert.equal(leadTypeLabel('general_life', true), 'General life')
  assert.equal(leadTypeLabel('annuity'), '')
})

test('server switches win over our defaults; no table = mortgage protection only', () => {
  assert.deepEqual(mergeLeadTypes(null).filter(t => t.live).map(t => t.key), ['mortgage_protection'])
  const m = mergeLeadTypes([{ key: 'mortgage_protection', texts_live: true }, { key: 'iul', texts_live: true }])
  assert.deepEqual(m.filter(t => t.live).map(t => t.key), ['mortgage_protection', 'iul'])
})

test('a started list of a waiting type says texts start once approved', () => {
  assert.deepEqual(listStatusOf({ status: 'working' }, false), ['blue', TEXTS_WAIT])
  assert.deepEqual(listStatusOf({ status: 'working' }, true), ['green', 'Texting'])
  assert.deepEqual(listStatusOf({ status: 'draft' }, false), ['mute', 'Not started'])
  assert.match(textsWaitLine('final_expense'), /^Final expense texts start once approved\. .*nobody is texted or charged until then\.$/)
  assert.match(waitCardLine('iul'), /^IUL texts start once approved\./)
})

test('a lead card carries what they looked into', () => {
  const own = toLead({ lead_id: 'l1', lead_type: 'final_expense', coverage_type: 'mortgage_protection', qualifier_answers: { reactivation: true }, created_at: '2026-12-01T15:00:00Z' })
  assert.equal(own.productKey, 'final_expense')
  assert.equal(own.product, 'Final expense')
  const fresh = toLead({ lead_id: 'l2', lead_type: 'mortgage_protection', coverage_type: 'mortgage_protection', qualifier_answers: {}, created_at: '2026-12-01T15:00:00Z' })
  assert.equal(fresh.product, 'Mortgage protection')
  const general = toLead({ lead_id: 'l3', lead_type: 'general_life', qualifier_answers: { reactivation: 'true' }, created_at: '2026-12-01T15:00:00Z' })
  assert.equal(general.product, 'General life')
})

test('the drawer asks the type and sends it; nothing says every list is mortgage protection', () => {
  const drawer = readFileSync(new URL('./template/Reactivate.jsx', import.meta.url), 'utf8')
  const real = readFileSync(new URL('./hooks/reactivationReal.js', import.meta.url), 'utf8')
  assert.match(drawer, /label="Lead type"/)
  assert.match(drawer, /rx\.create\(.*, ltype(, into \|\| null)?\)/) // P1130: + the running campaign it joins
  assert.match(drawer, /!!picked/, 'Start needs a picked type')
  assert.match(real, /p_lead_type: leadType/)
  assert.doesNotMatch(drawer, /Every list is mortgage protection/)
})

test('the texts: Kinward named, no agent names, no promises, accurate per product', () => {
  const rows = [...sql.matchAll(/\('(\w+)', '(d\d+|checkin)',\s+'((?:[^']|'')+)'\)/g)].map(m => ({ type: m[1], step: m[2], body: m[3].replace(/''/g, "'") }))
  assert.equal(rows.length, 1 + 6 * 7, 'six types x 7 steps + the mortgage protection check-in')
  for (const r of rows) {
    assert.match(r.body, /Kinward Protection/, `${r.type} ${r.step}`)
    assert.doesNotMatch(r.body, /\{agent\}|\$|approv|guarantee|free/i, `${r.type} ${r.step}`)
    if (r.type !== 'mortgage_protection') assert.doesNotMatch(r.body, /mortgage/i, `${r.type} ${r.step}`)
    if (r.step === 'd0') assert.match(r.body, /Reply STOP to opt out\.$/)
  }
  const d0 = Object.fromEntries(rows.filter(r => r.step === 'd0').map(r => [r.type, r.body]))
  assert.match(d0.final_expense, /funeral and burial/)
  assert.match(d0.iul, /cash value/)
  assert.match(d0.general_life, /life insurance coverage/)
})
