// P1119 — the fresh leads engine on Meta: rules (rules.js), the engine against a fake Meta + fake database
// (engine.js), the Graph client (graph.js). Nothing here reaches Meta or the database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as R from '../supabase/functions/meta-ads/rules.js'
import * as E from '../supabase/functions/meta-ads/engine.js'
import { graphClient } from '../supabase/functions/meta-ads/graph.js'

const S = R.settingsOf({})

test('campaign name is the agent\'s name (Brayden, Dec 3) and the link carries the code', () => {
  assert.equal(R.campaignName({ code: 'DS-JANE1', name: 'Jane  Smith' }), 'Jane Smith - Kinward')
  assert.equal(R.campaignName({ code: 'DS-X', name: '' }), 'DS-X - Kinward')
  assert.equal(R.adLink('DS-JANE1'), 'https://kinwardprotection.com/?a=DS-JANE1')
  assert.match(R.URL_TAGS, /utm_campaign=\{\{campaign\.id\}\}/)
  assert.match(R.URL_TAGS, /utm_content=\{\{ad\.id\}\}/)
})

test('new campaigns start at the next midnight Central, summer and winter', () => {
  // Dec 3 2026 3:00 PM Central (CST, UTC-6) → Dec 4 00:00 CST = 06:00Z
  assert.equal(R.nextMidnightCentral(Date.parse('2026-12-03T21:00:00Z')), '2026-12-04T06:00:00.000Z')
  // Jul 10 2026 11:30 PM Central (CDT, UTC-5) → Jul 11 00:00 CDT = 05:00Z
  assert.equal(R.nextMidnightCentral(Date.parse('2026-07-11T04:30:00Z')), '2026-07-11T05:00:00.000Z')
  // Just after midnight → the NEXT midnight, not this one
  assert.equal(R.nextMidnightCentral(Date.parse('2026-12-04T06:01:00Z')), '2026-12-05T06:00:00.000Z')
})

test('syncPlan: create, budget/cap/resume, pause, and an errored campaign waits for its retry', () => {
  const now = Date.parse('2026-12-03T12:00:00Z')
  assert.deepEqual(R.syncPlan({ run: true, daily_budget_cents: 10000 }, null, now), ['create'])
  assert.deepEqual(R.syncPlan({ run: true, daily_budget_cents: 15000 }, { campaign_id: '1', status: 'active', budget_cents: 10000 }, now), ['budget', 'cap'])
  assert.deepEqual(R.syncPlan({ run: true, daily_budget_cents: 10000 }, { campaign_id: '1', status: 'paused', budget_cents: 10000 }, now), ['cap', 'resume'])
  assert.deepEqual(R.syncPlan({ run: false }, { campaign_id: '1', status: 'active' }, now), ['pause'])
  assert.deepEqual(R.syncPlan({ run: false }, { campaign_id: '1', status: 'paused' }, now), [])
  assert.deepEqual(R.syncPlan({ run: true }, { campaign_id: '1', status: 'error', next_try_at: '2026-12-03T12:10:00Z' }, now), [])
})

test('spend cap = lifetime spend + funded money, never under Meta\'s $100 floor; backoff grows then caps', () => {
  assert.equal(R.spendCap(52000, 20000), 72000)
  assert.equal(R.spendCap(0, 5000), 10000)
  assert.equal(R.spendCap(30000, -5), 30000)
  assert.deepEqual([1, 2, 3, 9].map(R.retryAfterMs), [300e3, 900e3, 2700e3, 3 * 3600e3])
})

test('leads from insights: the biggest lead action, never the sum', () => {
  assert.equal(R.leadsOf([{ action_type: 'lead', value: '4' }, { action_type: 'offsite_conversion.fb_pixel_lead', value: '4' }, { action_type: 'link_click', value: '40' }]), 4)
  const row = R.insightRow({ ad_id: 9, date_start: '2026-12-02', spend: '12.345', impressions: '1000', clicks: '20', reach: '800', actions: [{ action_type: 'lead', value: '1' }] })
  assert.deepEqual(row, { ad_id: '9', day: '2026-12-02', campaign_id: null, spend_cents: 1235, impressions: 1000, clicks: 20, reach: 800, leads: 1 })
})

// Two agents: TX is cheap ($20/lead), NY is expensive ($50/lead). Creative A ran in both at "normal" cost for each;
// creative B ran only in NY at $50/lead. Raw CPL would call B worse than A; the index says both are normal (1.0).
const day = (ad, agent, creative, d, spend, leads) => ({ ad_id: ad, agent_id: agent, creative_id: creative, day: d, spend_cents: spend, leads, impressions: spend, clicks: spend / 100 })
const ROWS = [
  day('a1', 'TX1', 'A', '2026-11-20', 40000, 20), // $400, 20 leads ($20)
  day('a2', 'NY1', 'A', '2026-11-20', 50000, 10), // $500, 10 leads ($50)
  day('b2', 'NY1', 'B', '2026-11-27', 50000, 10),
]
const AGENTS = { TX1: { states: ['TX', 'OK', 'AR', 'LA', 'NM'] }, NY1: { states: ['NY', 'NJ', 'CT', 'PA', 'MA'] }, NEW: { states: ['NY', 'VT', 'NH', 'ME', 'RI'] } }
const RUNS = [
  { id: 1, agent_id: 'TX1', creative_id: 'A', ad_id: 'a1', started_at: '2026-11-01T00:00:00Z', stopped_at: null },
  { id: 2, agent_id: 'NY1', creative_id: 'A', ad_id: 'a2', started_at: '2026-11-01T00:00:00Z', stopped_at: '2026-11-25T00:00:00Z' },
  { id: 3, agent_id: 'NY1', creative_id: 'B', ad_id: 'b2', started_at: '2026-11-25T00:00:00Z', stopped_at: null },
]

test('baselines: own average, else agents sharing a state, else the book, else the target', () => {
  const b = R.baselines(ROWS, AGENTS, S)
  assert.equal(b.TX1.cpl, 2000)
  assert.equal(b.NY1.cpl, 5000)
  assert.equal(b.NEW.from, 'states') // shares NY with NY1
  assert.equal(b.NEW.cpl, 5000)
  const none = R.baselines([], { X: { states: ['TX'] } }, S)
  assert.deepEqual(none.X, { cpl: 2500, from: 'target' })
})

test('the lead index accounts for states: an expensive-state creative is not punished for its state', () => {
  const sc = R.scoreAll({ runs: RUNS, rows: ROWS, agents: AGENTS, s: S })
  assert.equal(sc.creatives.A.lead_index, 1)
  assert.equal(sc.creatives.B.lead_index, 1)
  assert.equal(sc.creatives.A.agents_judged, 2)
  assert.equal(sc.creatives.A.agents_now, 1)
  assert.equal(sc.creatives.B.cpl_cents, 5000)
})

test('verdicts: judged by spend not days; loser, tired, winner need enough spend, agents and leads', () => {
  const judge = R.judgeCents(S) // 3 × $25 = $75
  assert.equal(judge, 7500)
  const seven = { last: null, best: null }
  assert.equal(R.runVerdict({ spend_cents: 7000, leads: 0, lead_index: 0 }, seven, null, S), 'testing')
  assert.equal(R.runVerdict({ spend_cents: 15000, leads: 0, lead_index: 0 }, seven, null, S), 'loser')
  assert.equal(R.runVerdict({ spend_cents: 9000, leads: 2, lead_index: 0.6 }, seven, null, S), 'loser')
  assert.equal(R.runVerdict({ spend_cents: 9000, leads: 4, lead_index: 1.1 }, seven, 3.6, S), 'tired')
  assert.equal(R.runVerdict({ spend_cents: 9000, leads: 4, lead_index: 1.1 }, { last: 0.6, best: 1.4 }, 2, S), 'tired')
  assert.equal(R.runVerdict({ spend_cents: 9000, leads: 4, lead_index: 1.1 }, { last: 1.2, best: 1.4 }, 2, S), 'ok')
  assert.equal(R.creativeVerdict({ agents_judged: 2, lead_index: 1.3, leads: 8 }, S), 'winner')
  assert.equal(R.creativeVerdict({ agents_judged: 1, lead_index: 2, leads: 20 }, S), 'testing') // one agent can't crown it
  assert.equal(R.creativeVerdict({ agents_judged: 2, lead_index: 1.3, leads: 7 }, S), 'testing')
})

test('sevenDay: best and last windows only count once they spent the judge amount', () => {
  const rows = []
  for (let i = 0; i < 14; i++) rows.push({ day: `2026-11-${String(10 + i).padStart(2, '0')}`, spend_cents: 2000, leads: i < 7 ? 2 : 1 })
  const sd = R.sevenDay(rows, { cpl: 2000 }, S, '2026-11-23')
  assert.equal(sd.best, 2)
  assert.equal(sd.last, 1)
})

test('the escalator: new agents get the least-tested creative nobody near them runs; losers get the best winner', () => {
  const creatives = [
    { id: 'W1', status: 'winner', created_at: '1' }, { id: 'W2', status: 'winner', created_at: '2' },
    { id: 'T1', status: 'testing', created_at: '3' }, { id: 'T2', status: 'testing', created_at: '4' },
    { id: 'R', status: 'retired', created_at: '5' }, { id: 'X', status: 'tired', created_at: '6' },
  ]
  const scores = { W1: { lead_index: 1.4 }, W2: { lead_index: 1.6 }, T1: { spend_cents: 9000 }, T2: { spend_cents: 1000 } }
  const liveBy = [{ agent_id: 'NY1', creative_id: 'T2', states: ['NY'] }]
  // NEW shares NY with NY1, which runs T2 → T1 even though T2 has less spend
  assert.equal(R.pickCreative({ id: 'NEW', states: ['NY'] }, 'new', { creatives, runs: [], scores, liveBy }).id, 'T1')
  assert.equal(R.pickCreative({ id: 'FL', states: ['FL'] }, 'new', { creatives, runs: [], scores, liveBy }).id, 'T2')
  assert.equal(R.pickCreative({ id: 'A', states: ['FL'] }, 'loser', { creatives, runs: [{ agent_id: 'A', creative_id: 'W2' }], scores, liveBy }).id, 'W1')
  assert.equal(R.pickCreative({ id: 'A', states: ['FL'] }, 'tired', { creatives, runs: [{ agent_id: 'A', creative_id: 'T2' }], scores, liveBy }).id, 'T1')
  const none = R.pickCreative({ id: 'A', states: [] }, 'new', { creatives: [{ id: 'R', status: 'retired' }], runs: [], scores: {}, liveBy: [] })
  assert.equal(none, null)
})

test('swaps: one per agent, never within 7 days of the last, retired creatives swap at once', () => {
  const now = Date.parse('2026-12-03T07:00:00Z')
  const creatives = [{ id: 'W', status: 'winner' }, { id: 'T', status: 'testing' }, { id: 'L', status: 'testing' }]
  const base = { states: ['TX'], stats: { spend_cents: 20000, leads: 0, lead_index: 0 }, seven: { last: null, best: null }, freq7: 1 }
  const live = [
    { ...base, agent_id: 'A', run: { creative_id: 'L', started_at: '2026-11-01T00:00:00Z' } },
    { ...base, agent_id: 'B', run: { creative_id: 'L', started_at: '2026-11-30T00:00:00Z' } }, // too soon
    { ...base, agent_id: 'C', run: { creative_id: 'L', started_at: '2026-12-01T00:00:00Z' }, creativeStatus: 'retired' },
    { ...base, agent_id: 'D', run: { creative_id: 'L', started_at: '2026-11-01T00:00:00Z' }, openSwap: true },
  ]
  const p = R.proposeSwaps(live, { creatives, runs: [], scores: {} }, S, now)
  assert.deepEqual(p.map(x => [x.agent_id, x.reason, x.to_creative]), [['A', 'loser', 'W'], ['C', 'retired', 'T']])
  assert.match(p[0].why, /0 leads after \$200/)
})

test('CAPI: hashed contact only, browser event ID kept for Lead, fixed Purchase value, nothing about the policy', async () => {
  const m = { fbc: 'fb.1.1733250000000.AbCdEfGhIjKl', fbp: 'fb.1.1733250000000.1234567890', ip: '1.2.3.4', user_agent: 'UA', page_url: 'https://kinwardprotection.com/' }
  const lead = { email: ' Jane@Example.com ', phone: '(512) 555-0100' }
  const ev = await R.capiEvent({ stage: 'lead', event_id: 'kw.abc12345', event_time: '2026-12-03T12:00:00Z' }, lead, m, S)
  assert.equal(ev.event_name, 'Lead')
  assert.equal(ev.event_id, 'kw.abc12345')
  assert.equal(ev.action_source, 'website')
  assert.equal(ev.user_data.em[0], await R.sha256('jane@example.com'))
  assert.equal(ev.user_data.ph[0], await R.sha256('15125550100'))
  assert.equal(ev.user_data.client_ip_address, '1.2.3.4')
  const buy = await R.capiEvent({ stage: 'purchase', event_id: 'kw_purchase_L', event_time: '2026-12-03T12:00:00Z' }, lead, m, S)
  assert.equal(buy.action_source, 'system_generated')
  assert.deepEqual(buy.custom_data, { currency: 'USD', value: 1000 })
  assert.equal(buy.user_data.client_ip_address, undefined)
  const nf = await R.capiEvent({ stage: 'not_a_fit', event_id: 'kw_not_a_fit_L', event_time: '2026-12-03T12:00:00Z' }, lead, m, S)
  assert.equal(nf.event_name, 'kw_not_a_fit')
  assert.equal(JSON.stringify([ev, buy, nf]).match(/jane|5125550100|mortgage|"state"|age_band|premium|carrier/i), null)
  assert.equal(R.tooOld({ event_time: '2026-11-20T00:00:00Z' }, Date.parse('2026-12-03T00:00:00Z')), true)
})

test('template drift lists only the settings that must match', () => {
  const tpl = { campaign: { objective: 'OUTCOME_LEADS', special_ad_categories: ['FINANCIAL_PRODUCTS_SERVICES'], name: 'KINWARD TEMPLATE' }, adset: { optimization_goal: 'OFFSITE_CONVERSIONS', targeting: { publisher_platforms: ['facebook'], facebook_positions: ['feed'], geo_locations: { countries: ['US'] } } } }
  const same = { campaign: { ...tpl.campaign, name: 'Jane Smith - Kinward' }, adset: { ...tpl.adset, targeting: { ...tpl.adset.targeting, geo_locations: { regions: [{ key: '1' }] } } } }
  assert.deepEqual(R.templateDrift(tpl, same), [])
  const off = { ...same, adset: { ...same.adset, targeting: { ...same.adset.targeting, publisher_platforms: ['facebook', 'instagram'] } } }
  assert.deepEqual(R.templateDrift(tpl, off).map(x => x.setting), ['targeting.publisher_platforms'])
})

test('next-batch prompts: 10, built on winning angles, with the no-people / no-promise rules', () => {
  const p = R.batchPrompts([{ angle: 'payoff', headline: 'Pay off the house, not the bank' }])
  assert.equal(p.length, 10)
  for (const x of p) { assert.match(x, /NO people/); assert.match(x, /No prices/); assert.match(x, /payoff/) }
})

test('graph client: errors carry Meta\'s words, never the token; GET puts params in the query', async () => {
  const calls = []
  const fetchFn = async (url, init) => { calls.push([url, init]); return { ok: false, status: 400, json: async () => ({ error: { message: 'Invalid token SECRET123', code: 190 } }) } }
  const g = graphClient({ version: 'v25.0', token: 'SECRET123', fetchFn })
  await assert.rejects(() => g.get('me', { fields: 'id' }), e => !e.message.includes('SECRET123') && e.code === 190)
  assert.match(calls[0][0], /^https:\/\/graph\.facebook\.com\/v25\.0\/me\?fields=id&access_token=/)
  assert.throws(() => graphClient({ version: 'v25.0', token: '' }), /META_SYSTEM_TOKEN/)
})

// ── the engine against fakes ──────────────────────────────────────────────────────────────────────────────────────
function fakes(over = {}) {
  const log = { posts: [], saved: [], confirm: [], alerts: [], runs: [], swaps: [], capi: [], delivered: [] }
  const settings = { live: true, ad_account_id: 'act_123456', page_id: '111111', pixel_id: '222222', template_campaign_id: '333333', ...over.settings }
  let n = 900000
  const graph = {
    async get(path, q) {
      if (path === '333333/adsets') return { data: [{ id: '444444' }] }
      if (path === '444444/ads') return { data: [{ id: '555555', creative: { call_to_action_type: 'GET_QUOTE' }, tracking_specs: [{ 'action.type': ['offsite_conversion'] }] }] }
      if (path.endsWith('/insights') && q.date_preset === 'maximum') return { data: [{ spend: '120.00' }] }
      if (path.endsWith('/insights') && q.date_preset === 'last_3d') return { data: [{ impressions: over.imps ?? '0' }] }
      if (q?.fields === 'targeting') return { targeting: { geo_locations: { countries: ['US'], location_types: ['home'] }, age_min: 18 } }
      if (q?.fields === 'effective_status') return { effective_status: over.adStatus || 'ACTIVE' }
      return {}
    },
    async post(path, b) {
      log.posts.push([path, b])
      if (path.endsWith('/copies') && path.startsWith('333333')) return { copied_campaign_id: String(++n) }
      if (path.endsWith('/copies')) return { copied_adset_id: String(++n) }
      if (path.endsWith('/adimages')) return { images: { x: { hash: 'HASH1' } } }
      if (path.endsWith('/adcreatives') || path.endsWith('/ads')) return { id: String(++n) }
      if (path.endsWith('/events')) return { events_received: b.data.length }
      return { success: true }
    },
    async all() { return [] },
  }
  const store = {
    settings: async () => settings,
    saveSettings: async () => {},
    pendingControls: async () => over.controls || [],
    regionKeys: async () => ({ TX: '3886', OK: '3871', AR: '3846', LA: '3857', NM: '3868' }),
    saveCampaign: async (a, p) => { log.saved.push([a, p]) },
    campaignSaved: async (...x) => { log.saved.push(['campaignSaved', ...x]) },
    confirm: async (a, s) => { log.confirm.push([a, s]) },
    log: async () => {},
    alert: async (...x) => { log.alerts.push(x) },
    creatives: async () => [{ id: 'C1', name: 'Porch', status: 'testing', image_path: 'c1.jpg', headline: 'Protect the home', primary_text: 'Plain words.', created_at: '1' }],
    setImageHash: async () => {},
    imageBytes: async () => 'AAAA',
    runs: async () => [],
    liveBy: async () => [],
    scores: async () => ({}),
    startRun: async (...x) => { log.runs.push(x); return 7 },
    swapsToMake: async () => over.swaps || [],
    updateSwap: async (id, p) => { log.swaps.push([id, p]) },
    swapDone: async (w, old) => { log.swaps.push([w.id, 'done', old]) },
    swapFailedRun: async () => {},
    capiPending: async () => over.capi || [],
    capiDone: async (...x) => { log.capi.push(x) },
    ...over.store,
  }
  return { d: { store, graph, now: () => Date.parse('2026-12-03T21:00:00Z') }, log }
}
const CONTROL = { agent_id: 'A1', run: true, daily_budget_cents: 10000, cap_cents: 20000, code: 'DS-JANE1', name: 'Jane Smith', states: ['TX', 'OK', 'AR', 'LA', 'NM'], camp: null }

test('engine off: tick does nothing at all', async () => {
  const { d, log } = fakes({ settings: { live: false }, controls: [CONTROL] })
  assert.deepEqual(await E.tick(d), { skipped: 'off' })
  assert.equal(log.posts.length, 0)
})

test('engine: a paid agent gets a campaign copied from the template, named for them, starting at midnight Central', async () => {
  const { d, log } = fakes({ controls: [CONTROL] })
  const r = await E.tick(d)
  assert.equal(r.synced[0].ok, true)
  const paths = log.posts.map(p => p[0])
  assert.equal(paths[0], '333333/copies')
  assert.deepEqual(log.posts[0][1], { deep_copy: false, status_option: 'PAUSED' })
  assert.deepEqual(log.posts[1][1], { name: 'Jane Smith - Kinward' })
  assert.equal(paths[2], '444444/copies')
  const adset = log.posts[3][1]
  assert.equal(adset.start_time, '2026-12-04T06:00:00.000Z')
  assert.deepEqual(adset.targeting.geo_locations, { regions: [{ key: '3886' }, { key: '3871' }, { key: '3846' }, { key: '3857' }, { key: '3868' }], location_types: ['home'] })
  assert.equal(adset.targeting.age_min, 18) // the rest of the template's targeting is kept
  const cr = log.posts.find(p => p[0] === 'act_123456/adcreatives')[1]
  assert.equal(cr.object_story_spec.link_data.link, 'https://kinwardprotection.com/?a=DS-JANE1')
  assert.equal(cr.object_story_spec.link_data.call_to_action.type, 'GET_QUOTE')
  assert.equal(cr.url_tags, R.URL_TAGS)
  const ad = log.posts.find(p => p[0] === 'act_123456/ads')[1]
  assert.equal(ad.status, 'ACTIVE')
  assert.ok(ad.tracking_specs)
  // then budget, cap (lifetime $120 + funded $200), campaign on
  const camp = log.posts.filter(p => p[0] === '900001').map(p => p[1])
  assert.deepEqual(camp.slice(1), [{ daily_budget: 10000 }, { spend_cap: 32000 }, { status: 'ACTIVE' }])
  assert.deepEqual(log.confirm, [['A1', 'live']])
  assert.equal(log.runs.length, 1)
})

test('engine: an unpaid agent is paused; an error is saved with a retry time and admins are alerted once', async () => {
  const camp = { campaign_id: '9', adset_id: '8', live_ad_id: '7', status: 'active', budget_cents: 10000, states: CONTROL.states }
  const { d, log } = fakes({ controls: [{ ...CONTROL, run: false, camp }] })
  await E.tick(d)
  assert.deepEqual(log.posts[0], ['9', { status: 'PAUSED' }])
  assert.deepEqual(log.confirm, [['A1', 'paused']])
  const bad = fakes({ controls: [{ ...CONTROL, states: ['TX', 'ZZ'] }] })
  const r = await E.tick(bad.d)
  assert.equal(r.synced[0].ok, false)
  assert.match(r.synced[0].error, /No Meta region key for ZZ/)
  assert.equal(bad.log.alerts.length, 1)
  const saved = bad.log.saved.at(-1)[1]
  assert.equal(saved.status, 'error')
  assert.equal(saved.next_try_at, '2026-12-03T21:05:00.000Z')
  assert.equal(bad.log.confirm.length, 0) // stays pending
})

test('engine: a swap makes the new ad first, then pauses the old one only once the new one delivers', async () => {
  const camp = { adset_id: '8', live_ad_id: 'OLD', status: 'active' }
  const sw = { id: 5, agent_id: 'A1', code: 'DS-JANE1', to_creative: 'C1', status: 'approved', camp, proposed_at: '2026-12-03T07:00:00Z' }
  const a = fakes({ swaps: [sw] })
  await E.tick(a.d)
  assert.ok(a.log.posts.some(p => p[0] === 'act_123456/ads'))
  assert.ok(!a.log.posts.some(p => p[0] === 'OLD'))
  assert.equal(a.log.swaps.at(-1)[1].status, 'waiting')
  const b = fakes({ swaps: [{ ...sw, status: 'waiting', new_ad_id: 'NEW' }], imps: '0' })
  await E.tick(b.d)
  assert.ok(!b.log.posts.some(p => p[0] === 'OLD'))
  const c = fakes({ swaps: [{ ...sw, status: 'waiting', new_ad_id: 'NEW' }], imps: '35' })
  await E.tick(c.d)
  assert.deepEqual(c.log.posts.find(p => p[0] === 'OLD'), ['OLD', { status: 'PAUSED' }])
  assert.deepEqual(c.log.swaps.at(-1), [5, 'done', 'OLD'])
  const dis = fakes({ swaps: [{ ...sw, status: 'waiting', new_ad_id: 'NEW' }], adStatus: 'DISAPPROVED' })
  await E.tick(dis.d)
  assert.equal(dis.log.swaps.at(-1)[1].status, 'failed')
  assert.ok(!dis.log.posts.some(p => p[0] === 'OLD')) // the old ad keeps running
})

test('engine: CAPI sends pending events in one batch and skips ones too old for Meta', async () => {
  const row = (id, t) => ({ id, stage: 'schedule', event_id: `kw_schedule_${id}`, event_time: t, attempts: 0, lead: { email: 'a@b.co', phone: '+15125550100' }, match: {} })
  const { d, log } = fakes({ capi: [row(1, '2026-12-03T20:00:00Z'), row(2, '2026-11-20T00:00:00Z')] })
  const r = await E.capi(d)
  assert.equal(r.sent, 1)
  assert.deepEqual(log.capi.map(x => [x[0], x[1]]), [[2, 'skipped'], [1, 'sent']])
  assert.equal(log.posts[0][0], '222222/events')
})
