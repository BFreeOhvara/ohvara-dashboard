// meta-ads rules — P1119. Pure functions, no Deno or Supabase imports: the edge function, src/lib/metaAds.js (the
// admin pages) and node --test all use this file. Every rule here is from the approved plan
// (brain/ohvara/Meta Ads Plan.md, Dec 3): one campaign per agent, ONE live creative at a time, different agents on
// different creatives, a creative judged by spend (never days), scores adjusted for the agent's states.

export const SITE = 'https://kinwardprotection.com/'
// Meta fills the {{…}} parts, so every lead comes back tagged with its exact campaign and ad (= creative).
export const URL_TAGS = 'utm_source=fb&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.id}}'
export const LEAD_ACTIONS = ['lead', 'offsite_conversion.fb_pixel_lead', 'onsite_web_lead']
export const DAY_MS = 86400e3

export const DEFAULTS = {
  target_cpl_cents: 2500, judge_mult: 3, loser_index: 0.67, loser_zero_mult: 2, winner_index: 1.25, winner_min_agents: 2,
  winner_min_leads: 8, tired_ratio: 0.7, tired_freq: 3.5, swap_mode: 'approve', swap_min_days: 7, baseline_days: 60,
  new_agent_min_cents: 30000, purchase_value_cents: 100000,
}
export const settingsOf = s => ({ ...DEFAULTS, ...Object.fromEntries(Object.entries(s || {}).filter(([, v]) => v != null)) })
export const judgeCents = s => Math.round(Number(s.judge_mult) * Number(s.target_cpl_cents))

// ── Names and links ───────────────────────────────────────────────────────────────────────────────────────────────
// Brayden (Dec 3): the campaign is named for the agent, "Jane Smith - Kinward" (the code is already in the ad link).
export function campaignName({ code, name }) {
  const who = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80) || code || 'Agent'
  return `${who} - Kinward`
}

// Brayden (Dec 3): a new campaign goes live at the next midnight Central after the agent pays, so leads start the
// next day. Returned as a UTC ISO time for the ad set's start_time (DST-safe: tries both Central offsets).
const chicago = (t, opts) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', ...opts })
  .formatToParts(new Date(t)).map(p => [p.type, p.value]))
export function nextMidnightCentral(now = Date.now()) {
  const p = chicago(now, { year: 'numeric', month: '2-digit', day: '2-digit' })
  return midnightCentralOn(`${p.year}-${p.month}-${p.day}`, 1)
}
// 12:00 AM Central at the start of a 'YYYY-MM-DD' day (plus `add` days), as a UTC ISO time.
export function midnightCentralOn(ymd, add = 0) {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number)
  for (const off of [5, 6]) {
    const t = Date.UTC(y, m - 1, d + add, off)
    const h = chicago(t, { hour: '2-digit', minute: '2-digit' })
    if (Number(h.hour) === 0 && Number(h.minute) === 0) return new Date(t).toISOString()
  }
  throw new Error('could not work out midnight Central')
}
// P1135 (Brayden, Dec 8): the ads go live at 12:00 AM Central on the agent's first live day (the day after their first
// payment lands in Stripe; agent_billing_plans.fresh_live_on). Still to come: the ad set starts then. Already here (the
// campaign is made on the day itself): no start time, it runs now. No live day known (older agents): next midnight.
export function adsetStart(liveOn, now = Date.now()) {
  if (!liveOn) return nextMidnightCentral(now)
  const t = midnightCentralOn(liveOn)
  return Date.parse(t) > now ? t : null
}

export const STATE_NAMES = Object.fromEntries([
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'],
  ['DE', 'Delaware'], ['DC', 'Washington D. C.'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'],
  ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'],
  ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'],
  ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'],
  ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
].flatMap(([code, name]) => [[name.toLowerCase(), code], ...(code === 'DC' ? [['district of columbia', 'DC'], ['washington, d.c.', 'DC']] : [])]))

// Settings that must match the template (Compare to template on Admin › Ads). The agent-specific parts (name,
// budget, spend cap, states, start time, status) are left out on purpose.
const DRIFT_KEYS = {
  campaign: ['objective', 'special_ad_categories', 'buying_type', 'bid_strategy'],
  adset: ['optimization_goal', 'billing_event', 'promoted_object', 'attribution_spec', 'destination_type', 'bid_strategy',
    'targeting.publisher_platforms', 'targeting.facebook_positions', 'targeting.age_min', 'targeting.age_max',
    'targeting.targeting_automation'],
}
const at = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o)
const norm = v => JSON.stringify(Array.isArray(v) ? [...v].map(x => (typeof x === 'object' ? JSON.stringify(x) : x)).sort() : v ?? null)
export function templateDrift(tpl, got) {
  const out = []
  for (const [level, keys] of Object.entries(DRIFT_KEYS)) {
    for (const k of keys) {
      const a = at(tpl[level], k)
      const b = at(got[level], k)
      if (norm(a) !== norm(b)) out.push({ level, setting: k, template: a ?? null, campaign: b ?? null })
    }
  }
  return out
}
export const adLink = code => `${SITE}?a=${encodeURIComponent(code)}`
export const adName = (code, creativeName) => `${code} · ${String(creativeName).slice(0, 60)}`

// ── What the control row asks of Meta ─────────────────────────────────────────────────────────────────────────────
// control: { run, daily_budget_cents, cap_cents }; camp: meta_campaigns row or null. Returns the steps, in order.
// Budget and cap changes are applied as asked (the agent paid for it); a big jump can restart learning, which the
// agent's card explains. Nothing happens while an errored campaign waits for its retry time.
export function syncPlan(control, camp, now = Date.now()) {
  if (camp?.status === 'error' && camp.next_try_at && Date.parse(camp.next_try_at) > now) return []
  const steps = []
  const hasCampaign = !!camp?.campaign_id
  if (control.run) {
    if (!hasCampaign) return ['create']
    if (camp.budget_cents !== control.daily_budget_cents) steps.push('budget')
    steps.push('cap') // the cap moves with lifetime spend, so it is re-set on every change
    if (camp.status !== 'active') steps.push('resume')
  } else if (hasCampaign && camp.status !== 'paused') {
    steps.push('pause')
  }
  return steps
}

// Meta's campaign spend limit is lifetime: what it has spent so far + what the agent has paid for and not used.
// It can never be below what is already spent (Meta refuses), and Meta's floor is $100.
export const spendCap = (lifetimeSpentCents, fundedCents) => Math.max(10000, Math.round(lifetimeSpentCents) + Math.max(0, Math.round(fundedCents)))

// Retry backoff after an error: 5 min, 15, 45, then every 3 hours. Admins are alerted on the first failure.
export const retryAfterMs = attempts => Math.min(3 * 3600e3, 5 * 60e3 * 3 ** Math.max(0, attempts - 1))

// ── Insights ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function leadsOf(actions) {
  if (!Array.isArray(actions)) return 0
  // Meta can report the same lead under several names; take the biggest, never the sum.
  return actions.filter(a => LEAD_ACTIONS.includes(a.action_type)).reduce((m, a) => Math.max(m, Math.round(Number(a.value) || 0)), 0)
}
export function insightRow(r) {
  return {
    ad_id: String(r.ad_id), day: r.date_start, campaign_id: r.campaign_id ? String(r.campaign_id) : null,
    spend_cents: Math.round(Number(r.spend || 0) * 100), impressions: Math.round(Number(r.impressions) || 0),
    clicks: Math.round(Number(r.clicks) || 0), reach: Math.round(Number(r.reach) || 0), leads: leadsOf(r.actions),
  }
}

// ── Scoring: the state-adjusted lead index ────────────────────────────────────────────────────────────────────────
// rows: ad_insights_daily rows with agent_id + creative_id. agents: { [id]: { states: [] } }. booked: { [agent|creative]: n }.
// Each agent's baseline cost per lead = their own average over all creatives (last baseline_days); an agent with
// under new_agent_min_cents spent borrows the average of agents sharing a state with them, then the book's, then the
// target. Expected leads = spend ÷ baseline. Index = actual ÷ expected. Across agents: sum actual, sum expected,
// then divide, so big spenders count more and an expensive state never punishes a creative by itself.
export function baselines(rows, agents, s) {
  const by = {}
  for (const r of rows) {
    const a = (by[r.agent_id] ||= { spend: 0, leads: 0, booked: 0 })
    a.spend += r.spend_cents; a.leads += r.leads
  }
  const pool = ids => ids.reduce((t, id) => ({ spend: t.spend + (by[id]?.spend || 0), leads: t.leads + (by[id]?.leads || 0) }), { spend: 0, leads: 0 })
  const all = pool(Object.keys(by))
  const fallback = all.leads > 0 && all.spend >= s.new_agent_min_cents ? all.spend / all.leads : s.target_cpl_cents
  const out = {}
  for (const id of new Set([...Object.keys(by), ...Object.keys(agents)])) {
    const own = by[id] || { spend: 0, leads: 0 }
    if (own.spend >= s.new_agent_min_cents && own.leads > 0) { out[id] = { cpl: own.spend / own.leads, from: 'own' }; continue }
    const st = new Set(agents[id]?.states || [])
    const peers = Object.keys(by).filter(o => o !== id && (by[o].spend >= s.new_agent_min_cents) && (agents[o]?.states || []).some(x => st.has(x)))
    const p = pool(peers)
    out[id] = p.leads > 0 ? { cpl: p.spend / p.leads, from: 'states' } : { cpl: fallback, from: all.leads > 0 ? 'book' : 'target' }
  }
  return out
}

const sum = (xs, f) => xs.reduce((t, x) => t + f(x), 0)
const ratio = (a, b) => (b > 0 ? a / b : null)

// One agent × creative run's numbers. rows = that run's daily rows. base = baselines()[agent].
export function runStats(rows, base, bookedN = 0, bookedBase = null) {
  const spend = sum(rows, r => r.spend_cents)
  const leads = sum(rows, r => r.leads)
  const expected = base?.cpl > 0 ? spend / base.cpl : 0
  const expectedBooked = bookedBase > 0 ? spend / bookedBase : 0
  return {
    spend_cents: spend, leads, booked: bookedN, impressions: sum(rows, r => r.impressions), clicks: sum(rows, r => r.clicks),
    expected_leads: expected, lead_index: ratio(leads, expected), expected_booked: expectedBooked, booked_index: ratio(bookedN, expectedBooked),
  }
}

// Best and last 7-day lead index for a run (for "tired"): rolling windows over its days, only windows that spent the
// judge amount count, so a quiet start can't set a fake "best".
export function sevenDay(rows, base, s, today) {
  if (!base?.cpl) return { last: null, best: null }
  const days = [...rows].sort((a, b) => (a.day < b.day ? -1 : 1))
  const judge = judgeCents(s)
  const idx = win => {
    const sp = sum(win, r => r.spend_cents)
    return sp >= judge ? sum(win, r => r.leads) / (sp / base.cpl) : null
  }
  const t = Date.parse(today)
  const last = idx(days.filter(r => t - Date.parse(r.day) < 7 * DAY_MS && Date.parse(r.day) <= t))
  let best = null
  for (const d of days) {
    const end = Date.parse(d.day)
    const v = idx(days.filter(r => Date.parse(r.day) <= end && end - Date.parse(r.day) < 7 * DAY_MS))
    if (v != null && (best == null || v > best)) best = v
  }
  return { last, best }
}

// The verdict on one agent's live run: testing (under the judge amount), loser, tired, or ok.
export function runVerdict(st, seven, freq7, s) {
  const judge = judgeCents(s)
  if (st.spend_cents < judge) return 'testing'
  if (st.leads === 0 && st.spend_cents >= s.loser_zero_mult * judge) return 'loser'
  if (st.lead_index != null && st.lead_index <= s.loser_index) return 'loser'
  if (freq7 != null && freq7 >= s.tired_freq) return 'tired'
  if (seven.last != null && seven.best != null && seven.best > 0 && seven.last <= s.tired_ratio * seven.best) return 'tired'
  return 'ok'
}

// All creatives across all agents. runs: creative_runs rows; rows: insight rows (agent_id, creative_id, ad_id …);
// booked: { [ad_id]: n }; agents: { [id]: { states } }. Returns { creatives: { [id]: score }, runs: { [runId]: stats } }.
export function scoreAll({ runs, rows, booked = {}, agents = {}, s }) {
  const base = baselines(rows, agents, s)
  // Booked baseline: the book's cost per booked lead (too few booked per agent to do it per agent honestly).
  const allSpend = sum(rows, r => r.spend_cents)
  const allBooked = Object.values(booked).reduce((t, n) => t + n, 0)
  const bookedBase = allBooked > 0 ? allSpend / allBooked : null
  const judge = judgeCents(s)
  const byAd = {}
  for (const r of rows) (byAd[r.ad_id] ||= []).push(r)
  const runOut = {}
  const cr = {}
  for (const run of runs) {
    const rs = run.ad_id ? byAd[run.ad_id] || [] : []
    const st = runStats(rs, base[run.agent_id], booked[run.ad_id] || 0, bookedBase)
    runOut[run.id] = st
    const c = (cr[run.creative_id] ||= { spend_cents: 0, leads: 0, booked: 0, expected_leads: 0, expected_booked: 0, impressions: 0, clicks: 0, judged: new Set(), now: new Set() })
    c.spend_cents += st.spend_cents; c.leads += st.leads; c.booked += st.booked; c.expected_leads += st.expected_leads
    c.expected_booked += st.expected_booked; c.impressions += st.impressions; c.clicks += st.clicks
    if (st.spend_cents >= judge) c.judged.add(run.agent_id)
    if (!run.stopped_at) c.now.add(run.agent_id)
  }
  const creatives = {}
  for (const [id, c] of Object.entries(cr)) {
    const lead_index = ratio(c.leads, c.expected_leads)
    const sc = {
      spend_cents: c.spend_cents, leads: c.leads, booked: c.booked, expected_leads: round2(c.expected_leads), expected_booked: round2(c.expected_booked),
      lead_index: lead_index == null ? null : round2(lead_index), booked_index: c.expected_booked > 0 ? round2(c.booked / c.expected_booked) : null,
      cpl_cents: c.leads > 0 ? Math.round(c.spend_cents / c.leads) : null, ctr: c.impressions > 0 ? round4(c.clicks / c.impressions) : null,
      agents_judged: c.judged.size, agents_now: c.now.size,
    }
    sc.verdict = creativeVerdict(sc, s)
    creatives[id] = sc
  }
  return { creatives, runs: runOut, baselines: base }
}
const round2 = v => Math.round(v * 100) / 100
const round4 = v => Math.round(v * 10000) / 10000

export function creativeVerdict(sc, s) {
  if (sc.agents_judged === 0) return 'testing'
  if (sc.lead_index != null && sc.lead_index >= s.winner_index && sc.agents_judged >= s.winner_min_agents && sc.leads >= s.winner_min_leads) return 'winner'
  // A creative is a book-wide loser only once judged in 2+ agents; one bad state can't kill it for good.
  if (sc.agents_judged >= 2 && sc.lead_index != null && sc.lead_index <= s.loser_index) return 'loser'
  return 'testing'
}

// ── Who gets what (the escalator) ─────────────────────────────────────────────────────────────────────────────────
// agent: { id, states }; why: 'new' | 'loser' | 'tired' | 'retired'. creatives: [{ id, status }]; runs: all runs;
// scores: { [creativeId]: score }; liveBy: [{ agent_id, creative_id, states }] (what every agent runs now).
// new: the testing creative with the least spend so far that nobody in their states runs now, else the best winner.
// loser: the best winner they haven't had, else a fresh testing one. tired / retired: a fresh testing one they
// haven't had, else the best winner they haven't had. Never one they run now, never retired or book-wide tired.
export function pickCreative(agent, why, { creatives, runs, scores = {}, liveBy = [] }) {
  const had = new Set(runs.filter(r => r.agent_id === agent.id).map(r => r.creative_id))
  const usable = creatives.filter(c => c.status !== 'retired' && c.status !== 'tired')
  const spend = id => scores[id]?.spend_cents || 0
  const idx = id => scores[id]?.lead_index ?? 0
  const st = new Set(agent.states || [])
  const busyNear = new Set(liveBy.filter(l => l.agent_id !== agent.id && (l.states || []).some(x => st.has(x))).map(l => l.creative_id))
  const current = new Set(liveBy.filter(l => l.agent_id === agent.id).map(l => l.creative_id))
  const winners = usable.filter(c => c.status === 'winner' && !current.has(c.id)).sort((a, b) => idx(b.id) - idx(a.id))
  const testing = usable.filter(c => c.status === 'testing' && !current.has(c.id)).sort((a, b) => spend(a.id) - spend(b.id) || (a.created_at < b.created_at ? -1 : 1))
  const fresh = list => list.filter(c => !had.has(c.id))
  const order = why === 'new'
    ? [fresh(testing).filter(c => !busyNear.has(c.id)), fresh(testing), fresh(winners), winners, testing]
    : why === 'loser'
      ? [fresh(winners), fresh(testing).filter(c => !busyNear.has(c.id)), fresh(testing)]
      : [fresh(testing).filter(c => !busyNear.has(c.id)), fresh(testing), fresh(winners)]
  for (const list of order) if (list.length) return list[0]
  return null
}

// ── Swaps ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// live: [{ agent_id, states, run (open run row), stats, seven, freq7, lastSwapAt, creativeStatus }]. Returns the
// swaps to propose: at most one per agent, never within swap_min_days of their last swap or the run's start.
export function proposeSwaps(live, ctx, s, now = Date.now()) {
  const out = []
  const minGap = s.swap_min_days * DAY_MS
  const liveBy = live.map(l => ({ agent_id: l.agent_id, creative_id: l.run.creative_id, states: l.states }))
  for (const l of live) {
    if (l.openSwap) continue
    const since = Math.max(Date.parse(l.run.started_at), l.lastSwapAt ? Date.parse(l.lastSwapAt) : 0)
    let reason = l.creativeStatus === 'retired' ? 'retired' : runVerdict(l.stats, l.seven, l.freq7, s)
    if (reason !== 'retired' && now - since < minGap) continue
    if (!['loser', 'tired', 'retired'].includes(reason)) continue
    const to = pickCreative({ id: l.agent_id, states: l.states }, reason, { ...ctx, liveBy })
    if (!to) continue
    out.push({ agent_id: l.agent_id, from_creative: l.run.creative_id, to_creative: to.id, reason, why: swapWhy(reason, l, s) })
    // The next agent sees this one as taken.
    liveBy.push({ agent_id: `${l.agent_id}:next`, creative_id: to.id, states: l.states })
  }
  return out
}
const money = c => `$${(c / 100).toFixed(0)}`
export function swapWhy(reason, l, s) {
  if (reason === 'retired') return 'Its creative was retired.'
  const st = l.stats
  const idx = st.lead_index == null ? 'no leads' : `lead index ${st.lead_index.toFixed(2)}`
  if (reason === 'loser') return st.leads === 0 ? `0 leads after ${money(st.spend_cents)}.` : `${idx} after ${money(st.spend_cents)} (loser at ${s.loser_index}).`
  if (l.freq7 != null && l.freq7 >= s.tired_freq) return `Frequency ${l.freq7.toFixed(1)} over 7 days (tired at ${s.tired_freq}).`
  return `Last 7 days ${l.seven.last?.toFixed(2)} vs its best ${l.seven.best?.toFixed(2)} (tired at ${Math.round(s.tired_ratio * 100)}%).`
}

// ── Conversions API ───────────────────────────────────────────────────────────────────────────────────────────────
export const EVENT_NAME = { lead: 'Lead', schedule: 'Schedule', purchase: 'Purchase', not_a_fit: 'kw_not_a_fit' }
// Meta's normalising rules before hashing: email trimmed + lower case; phone digits only with the country code.
export const normEmail = e => String(e || '').trim().toLowerCase()
export const normPhone = p => {
  const d = String(p || '').replace(/\D/g, '')
  return d.length === 10 ? `1${d}` : d
}
export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
// row: meta_capi_events; lead: { email, phone }; m: meta_lead_match. Only hashed contact + click IDs + the page:
// no state, age, mortgage, health or policy detail ever goes to Meta. The Lead keeps the browser's event ID (dedupe);
// stage events are sent as system_generated (the CRM), with a fixed Purchase value from settings (never the premium).
export async function capiEvent(row, lead, m, s) {
  const user_data = {}
  if (lead?.email) user_data.em = [await sha256(normEmail(lead.email))]
  if (lead?.phone) user_data.ph = [await sha256(normPhone(lead.phone))]
  if (m?.fbc) user_data.fbc = m.fbc
  if (m?.fbp) user_data.fbp = m.fbp
  const web = row.stage === 'lead'
  if (web) {
    if (m?.ip) user_data.client_ip_address = m.ip
    if (m?.user_agent) user_data.client_user_agent = m.user_agent
  }
  const ev = {
    event_name: EVENT_NAME[row.stage], event_time: Math.floor(Date.parse(row.event_time) / 1000), event_id: row.event_id,
    action_source: web ? 'website' : 'system_generated', user_data,
  }
  if (web && m?.page_url) ev.event_source_url = m.page_url
  if (row.stage === 'purchase') ev.custom_data = { currency: 'USD', value: Math.round(s.purchase_value_cents) / 100 }
  return ev
}
// Meta drops events older than 7 days; a row that waited too long is skipped, not sent.
export const tooOld = (row, now = Date.now()) => now - Date.parse(row.event_time) > 6.5 * DAY_MS

// ── Next batch helper (Admin › Creatives) ─────────────────────────────────────────────────────────────────────────
// 10 ChatGPT image prompts built on what's winning. Kinward look, premium, no people, mortgage protection only, no
// prices or approval promises, nothing that says we know the viewer's age, money or health (Meta's rule).
export const PROMPT_RULES =
  'Square 1080x1080 Facebook feed ad image for Kinward Protection (mortgage protection insurance). Premium, calm, editorial ' +
  'look; warm natural light; deep navy and soft cream palette with one warm accent. NO people, faces or hands. Show the home ' +
  'and the feeling of a protected family home through objects and places. Leave clean space for a short headline. No prices, ' +
  'no "approved", no "guaranteed", no medical words, nothing that says the viewer is in debt, older or unwell. No logos except ' +
  '"Kinward Protection" in small clean type at the bottom.'
const SCENES = [
  'a lit front porch at dusk with a wreath on the door', 'a kitchen table with keys and a folded house deed in morning light',
  'a quiet street of family homes after rain', 'a mailbox with a family name plate and fresh paint', 'a reading nook with a blanket and a window to the garden',
  'a front door with a brass house number, slightly open to warm light inside', 'a backyard swing under an oak tree', 'house keys on a hook beside a framed blueprint',
  'a cozy living room with a fireplace and stockings, no people', 'a garden path leading to a front step with potted plants',
]
export function batchPrompts(winners = [], n = 10) {
  const angles = winners.length ? winners.map(w => ({ angle: w.angle, headline: w.headline })) : [{ angle: 'family home', headline: 'Keep the home in the family' }]
  return Array.from({ length: n }, (_, i) => {
    const w = angles[i % angles.length]
    return `${PROMPT_RULES} Angle: "${w.angle}" (winning headline for reference: "${w.headline}"). Scene: ${SCENES[i % SCENES.length]}. ` +
      `Suggest a headline under 40 characters and 125 characters of primary text that explain mortgage protection plainly.`
  })
}
