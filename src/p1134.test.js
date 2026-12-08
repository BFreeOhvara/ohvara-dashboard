// P1134 — Admin › Ads connection card back, toasts centred at the bottom (all roles), Kinward on the client
// reschedule page. Run: node --test src/p1134.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { missingIds, missingLine, liveRefusal, checkSummary } from './lib/metaAds.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const SAVED = { ad_account_id: 'act_636953995451282', page_id: '1450381744825867', pixel_id: '1740488150936481', template_campaign_id: null }

test('the bar names only what is missing', () => {
  assert.deepEqual(missingIds(SAVED), ['template_campaign_id'])
  assert.equal(missingLine(SAVED), 'Add the template campaign ID')
  assert.equal(missingLine({}), 'Add the ad account ID, Page ID, Pixel ID and template campaign ID')
  assert.equal(missingLine({ ...SAVED, template_campaign_id: '123456' }), '')
  assert.equal(liveRefusal('Add the ad account, Page, Pixel and template IDs first', SAVED), 'Add the template campaign ID first.')
  assert.equal(liveRefusal('Run Check connection first', SAVED), 'Run Check connection first')
})

test('Check connection result in plain words', () => {
  const r = checkSummary({ token: true, account: { name: "Ohvara's Ad Account" }, page: 'Kinward Protection', pixel: 'Kinward Pixel', missing: ['template_campaign_id'], errors: [] })
  assert.equal(r.line, "Connected: Ohvara's Ad Account · Kinward Protection page · Kinward Pixel")
  assert.deepEqual(r.notes, ['Add the template campaign ID.'])
  assert.equal(r.ok, true)
  const bad = checkSummary({ token: false, error: 'Token: expired' })
  assert.equal(bad.ok, false)
  assert.match(bad.line, /Not connected\. Token: expired/)
})

test('the Ads page has the Connection card: 4 IDs, Save, Check connection; never the token', () => {
  const s = read('./adminshell/screens/Ads1119.jsx')
  for (const w of ['CONNECTION_FIELDS.map', 'api.saveSettings(patch)', 'api.check()', 'Check connection', 'missingLine(s)', 'liveRefusal(e.message, s)']) assert.ok(s.includes(w), w)
  assert.ok(!/access_token|META_TOKEN|s\.token\b/.test(s))
})

test('toasts sit centred at the bottom in every shell', () => {
  const t = read('./template/template.css')
  const rule = t.match(/^\.tp-note-toast \{[^}]*\}/m)[0]
  assert.match(rule, /left: 16px; right: 16px; width: fit-content; margin: 0 auto;/)
  assert.ok(!/left: 50%|translateX/.test(rule), 'the animation wipes translateX centring')
  assert.match(read('./index.css'), /\.aph-toast \{[^}]*width: fit-content;[^}]*margin: 0 auto;/)
  const e = read('./components/shared/ErrorToast.jsx')
  assert.ok(!/top: 16, right: 16/.test(e))
  assert.match(e, /left: 16, right: 16, bottom: 'var\(--toast-bottom, 28px\)', display: 'flex', justifyContent: 'center'/)
})

test('the client reschedule page says Kinward, never Ohvara', () => {
  const r = read('./pages/RescheduleLink.jsx').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')
  assert.ok(!/ohvara/i.test(r))
  assert.ok(r.includes('<KinwardBrand />'))
  for (const p of ['./pages/BookLink.jsx', './pages/SignLink.jsx', './pages/public/ProtectLanding.jsx']) {
    assert.ok(!/ohvara-logo|alt="Ohvara"/.test(read(p)), p)
  }
})
