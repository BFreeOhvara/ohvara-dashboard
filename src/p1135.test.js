// P1135 — Fresh leads: the first charge covers 4 days, the ads go live the day after the money lands in Stripe (12:00 AM
// Central, shown to agents as the day only), then 1 day billed each night. The money math is in
// supabase/tests/p1135_four_days_ahead.sql; this file checks the words, the screens' helpers and the Meta engine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { liveDayWord, liveLine, aheadLine, goLiveLine, goLiveOf, centralToday } from './lib/liveDay.js'
import { paidAhead } from './template/spendPlan.js'
import { SETTINGS, BILLING_SETTINGS, firstDays } from './lib/priceBook.js'
import * as R from '../supabase/functions/meta-ads/rules.js'
import * as E from '../supabase/functions/meta-ads/engine.js'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('the agent words: only the day, never a time or "midnight" (Brayden, Dec 8 7:19 PM)', () => {
  assert.equal(liveDayWord('2026-12-11'), 'Fri, Dec 11')
  assert.equal(liveLine('2026-12-11'), 'Your ads go live Fri, Dec 11. You’ll start getting leads that day.')
  assert.equal(aheadLine(4), 'You’re always paid 4 days ahead so your ads never stop.')
  for (const s of [liveLine('2026-12-16'), aheadLine(4)]) assert.doesNotMatch(s, /midnight|\d\s?(AM|PM)|12:00/i)
  assert.equal(liveDayWord('nope'), '')
})

test('the go-live line shows only while the first live day is still to come', () => {
  assert.equal(goLiveLine('2026-12-11', '2026-12-08'), liveLine('2026-12-11'))
  assert.equal(goLiveLine('2026-12-11', '2026-12-10'), liveLine('2026-12-11'))
  assert.equal(goLiveLine('2026-12-11', '2026-12-11'), null, 'gone on the live day')
  assert.equal(goLiveLine(null, '2026-12-08'), null)
  assert.match(centralToday(new Date('2026-12-09T04:30:00Z')), /^2026-12-08$/, 'Central day, not UTC')
  // sample billing (Mon, Nov 2) with ?start=soon, and real billing compared with today in Central
  assert.equal(goLiveOf({ liveOn: '2026-11-06', planMonth: { today: '2026-11-02' } }), liveLine('2026-11-06'))
  assert.equal(goLiveOf({ liveOn: '2000-01-01', real: true }), null)
})

test('4 days ahead everywhere: settings mirror, first days, Paid ahead list', () => {
  assert.equal(BILLING_SETTINGS.days_ahead, 4)
  assert.equal(SETTINGS.daysAhead, 4)
  assert.equal(firstDays(), 'first 4 days')
  const n = { today: 'Mon', tomorrow: 'Tue', forDay: 'Fri', between: ['Tue', 'Wed', 'Thu'],
    nights: [{ day: 'Mon', status: 'paid' }, { day: 'Tue', status: 'paid' }, { day: 'Wed', status: 'paid' }, { day: 'Thu', status: 'paid' }] }
  assert.deepEqual(paidAhead(n).map(d => [d.label, d.day, d.status]), [
    ['Today', 'Mon', 'paid'], ['Tomorrow', 'Tue', 'paid'], ['In 2 days', 'Wed', 'paid'], ['In 3 days', 'Thu', 'paid'], ['In 4 days', 'Fri', 'tonight'],
  ])
  const declined = { ...n, nights: n.nights.map(x => (x.day === 'Thu' ? { ...x, status: 'failed' } : x)) }
  assert.equal(paidAhead(declined).at(-1).status, 'held', 'tonight waits while a declined day is open')
})

test('the screens: go-live line on Overview and Billing; Billing explains 4 days ahead in one line; no "tomorrow and the day after"', () => {
  assert.match(src('./template/screens/Overview.jsx'), /<GoLiveNote i=\{3\} \/>/)
  const bill = src('./template/screens/Billing.jsx')
  assert.match(bill, /<GoLiveNote \/>/)
  assert.match(bill, /aheadLine\(SETTINGS\.daysAhead\)/)
  for (const f of ['./components/agent/SignupCheckout.jsx', './template/productsView.js', './template/helpFaq.js', './template/helpOld1255.js', './template/PlanBuilder.jsx', './template/Products955.jsx', './template/screens/Welcome.jsx']) {
    assert.doesNotMatch(src(f), /tomorrow and the day after|one day ahead|a day ahead\b/, f)
  }
  assert.match(src('./hooks/agentRealData.js'), /out\.liveOn = v\.leads_live_on/)
  assert.match(src('./lib/admReal.js'), /liveOn: f\.liveOn \|\| null/)
  assert.match(src('./adminshell/setup.js'), /ads go live \$\{liveDayWord\(c\.liveOn\)\}/)
})

test('the migration: 4 days, the start from Stripe\'s date, nightly from the live night, the engine prepares early', () => {
  const sql = src('../supabase/migrations/311_p1135_four_days_ahead.sql')
  assert.match(sql, /update public\.billing_settings set days_ahead = 4/)
  assert.match(sql, /check \(days_ahead between 1 and 7\)/)
  assert.match(sql, /fresh_live_on_for\(p_paid date, p_available date default null\)/)
  assert.match(sql, /continue when pl\.fresh_live_on is not null and pl\.fresh_live_on > v_day;/)
  assert.match(sql, /'prepare', not c\.run/)
  assert.match(sql, /grant execute on function public\.lead_spend_funds_landing\(uuid, date\) to service_role;/)
  // what the agent is sent names the day only
  assert.match(sql, /Your ads go live '\s*\|\| to_char\(v_live, 'Dy, Mon FMDD'\) \|\| '\. You''ll start getting leads that day\./)
  assert.doesNotMatch(sql.split('\n').filter(l => /notify\(|You''ll|go live '/.test(l)).join('\n'), /midnight|12:00/i)
})

test('Meta: the ad set starts at 12:00 AM Central on the first live day (DST-safe)', () => {
  assert.equal(R.midnightCentralOn('2026-12-11'), '2026-12-11T06:00:00.000Z') // CST
  assert.equal(R.midnightCentralOn('2026-07-10'), '2026-07-10T05:00:00.000Z') // CDT
  assert.equal(R.midnightCentralOn('2026-03-08'), '2026-03-08T06:00:00.000Z') // the DST night: midnight is still CST
  const now = Date.parse('2026-12-08T21:00:00Z')
  assert.equal(R.adsetStart('2026-12-11', now), '2026-12-11T06:00:00.000Z', 'still to come: that midnight')
  assert.equal(R.adsetStart('2026-12-08', now), null, 'made on the day itself: runs now')
  assert.equal(R.adsetStart(null, now), R.nextMidnightCentral(now), 'no live day known: next midnight (as before)')
  assert.equal(R.nextMidnightCentral(Date.parse('2026-12-03T21:00:00Z')), '2026-12-04T06:00:00.000Z')
})

function fakeEngine() {
  const posts = []; const saved = []; const confirm = []
  let n = 900000
  const graph = {
    async get(path, q) {
      if (path === '333333/adsets') return { data: [{ id: '444444' }] }
      if (path === '444444/ads') return { data: [{ id: '555555', creative: { call_to_action_type: 'GET_QUOTE' }, tracking_specs: [] }] }
      if (path.endsWith('/insights')) return { data: [{ spend: '0' }] }
      if (q?.fields === 'targeting') return { targeting: { geo_locations: { countries: ['US'] } } }
      return {}
    },
    async post(path, b) {
      posts.push([path, b])
      if (path.endsWith('/copies') && path.startsWith('333333')) return { copied_campaign_id: String(++n) }
      if (path.endsWith('/copies')) return { copied_adset_id: String(++n) }
      if (path.endsWith('/adimages')) return { images: { x: { hash: 'H' } } }
      if (path.endsWith('/adcreatives') || path.endsWith('/ads')) return { id: String(++n) }
      return { success: true }
    },
    async all() { return [] },
  }
  const store = {
    regionKeys: async () => ({ TX: '1', OK: '2', AR: '3', LA: '4', NM: '5' }),
    saveCampaign: async (a, p) => { saved.push([a, p]) }, campaignSaved: async () => {}, confirm: async (a, s) => { confirm.push([a, s]) },
    log: async () => {}, alert: async () => {},
    creatives: async () => [{ id: 'C1', name: 'Porch', status: 'testing', image_path: 'c1.jpg', headline: 'H', primary_text: 'T', created_at: '1' }],
    setImageHash: async () => {}, imageBytes: async () => 'AAAA', runs: async () => [], liveBy: async () => [], scores: async () => ({}), startRun: async () => 7,
  }
  const s = { live: true, ad_account_id: 'act_1', page_id: '11', pixel_id: '22', template_campaign_id: '333333' }
  return { d: { store, graph, now: () => Date.parse('2026-12-08T21:00:00Z') }, s, posts, saved, confirm }
}
const CTRL = { agent_id: 'A1', daily_budget_cents: 0, cap_cents: 0, code: 'DS-TESS1', name: 'Tess Tuesday', states: ['TX', 'OK', 'AR', 'LA', 'NM'], camp: null }

test('Meta: before the live day the campaign is made PAUSED, ad set starting that midnight; no budget, no resume', async () => {
  const f = fakeEngine()
  const r = await E.syncAgent(f.d, f.s, { ...CTRL, run: false, prepare: true, live_on: '2026-12-11' })
  assert.deepEqual(r.steps, ['create'])
  assert.equal(r.ok, true)
  assert.deepEqual(f.posts[0][1], { deep_copy: false, status_option: 'PAUSED' })
  const adset = f.posts.find(p => p[1]?.targeting)[1]
  assert.equal(adset.start_time, '2026-12-11T06:00:00.000Z')
  assert.ok(!f.posts.some(p => p[1]?.daily_budget != null || p[1]?.spend_cap != null), 'no budget or cap yet')
  assert.ok(!f.posts.some(p => p[0] === '900001' && p[1]?.status === 'ACTIVE'), 'the campaign stays paused')
  assert.deepEqual(f.confirm, [['A1', 'paused']])
  assert.equal(f.saved.at(-1)[1].status, 'paused')
})

test('Meta: not preparing and not running: nothing is made', async () => {
  const f = fakeEngine()
  const r = await E.syncAgent(f.d, f.s, { ...CTRL, run: false, prepare: false, live_on: null })
  assert.ok(!r.steps.includes('create'))
  assert.equal(f.posts.length, 0)
})

test('Meta: a campaign made on the live day itself has no start time (it runs now)', async () => {
  const f = fakeEngine()
  await E.syncAgent(f.d, f.s, { ...CTRL, run: true, daily_budget_cents: 10000, cap_cents: 40000, live_on: '2026-12-08' })
  const adset = f.posts.find(p => p[1]?.targeting)[1]
  assert.equal('start_time' in adset, false)
})

test('lead-spend: the start payment records when the money lands before it reports paid', () => {
  const core = src('../supabase/functions/lead-spend/core.ts')
  assert.match(core, /needsLanding = \(c: Charge\) => \(c\.kind === 'signup' \|\| c\.kind === 'product_add'\)/)
  assert.ok(core.indexOf("'lead_spend_funds_landing'") < core.indexOf("const r = await store.rpc('lead_spend_charge_result'"))
})

test('phone: Home and Billing show the go-live line; Billing and sign-up say 4 days ahead; admin sample adds up 4 days', () => {
  assert.match(src('./template/m/AHome.jsx'), /<GoLiveNote className="is-phone/)
  assert.match(src('./template/m/ABilling.jsx'), /<GoLiveNote className="is-phone/)
  assert.match(src('./template/m/ABilling.jsx'), /aheadLine\(SETTINGS\.daysAhead\)/)
  assert.match(src('./template/screens/Signup.jsx'), /always \{SETTINGS\.daysAhead\} days ahead/)
  assert.doesNotMatch(src('./adminshell/data.js'), /\(o\.spend \|\| 0\) \* 2 \}/)
})
