// P952 — Reactivate old leads, the sample side. The real side (hooks/reactivationReal.js) has the same shape;
// DataProvider hands screens one or the other (data/index.js SAMPLE.reactivation, hooks/agentRealData.js REAL.reactivation):
//   useTerms()            { delivered_cents, transfer_min_secs, max_attempts, live, scrub_connected, licensed, limits, card,
//                           owed, loading, unavailable }   (P957: no per-lead price, no minimum)
//   useLists()            { lists: [{ id, name, status, pause_kind, uploaded, removed, callable, delivered, charged_cents,
//                           owed, progress }], refresh }
//   create(name, rows, attest, existing, leadType, into)  cleans again on our side (free) → { list_id, uploaded, callable,
//                         removed, dupes, duplicates, added, limits }   P1130: into = a running campaign of the same type
//   merge(into, from[])   P1130: campaigns of one type become one → { list_id, moved, duplicates }
//   setMode(listId, mode) P1130: 'texts' | 'dialer' | 'both' (Dialer and Both need the Dialer add-on)
//   start(listId)         the card check, then the list starts → { status: 'working', card } or throws { code }
//   discard(listId)       throws away a list that hasn't started
//   useHotLeads()         P1100 { leads: [{ lead_id, name, phone, state, hot_at, called_at, link_sent_at, retext_at,
//                           status, appt_at, reply }], refresh }   (only paid ones: before that the agent can't see who)
//   called(leadId)        P1126: they tapped Call (no booking link goes out; the card asks how it went)
//   noAnswer(leadId)      P1126 No answer: off Hot leads, back to the follow-up texts (a reply makes them hot again)
//                         P1186: also texts them "Is now a bad time?" → { next, texted, text_at, first }
//   undoNoAnswer(leadId)  P1186: back in Hot leads, the text cancelled if it hasn't gone → { text_went }
//   resolved(leadId, r)   P1126 Follow up / Not interested / Sold saved: off Hot leads
//   unreached(leadId)     (old, unused since P1126) one free re-text with their booking link
// Sample: nothing is charged and nobody is texted. ?card=prepaid|declined|shared previews a refused card.
import { useSyncExternalStore } from 'react'
import { normalizePhone, REMOVED_ORDER, mergeLeadTypes } from '../lib/reactivation.js'

export const SAMPLE_LICENSED = ['AZ', 'FL', 'GA', 'TX']
// Numbers our side knows not to call (the sample's do-not-call list): shows the "on our do-not-call list" line.
// (Not 555-01xx: those are fictional numbers and come off as bad numbers first.)
export const SAMPLE_DNC = ['+14805552144', '+16025552177']
const prog = (o = {}) => ({ total: 0, worked: 0, texted: 0, reached: 0, replied: 0, hot: 0, booked: 0, transferred: 0, stop: 0, not_interested: 0, wrong: 0, remaining: 0, removed: 0, ...o })
const SEED = [
  { id: 'rl-1', name: '2024 mortgage leads', lead_type: 'mortgage_protection', status: 'working', mode: 'both', dialer: { dialed: 58, connected: 11 }, created_at: '2026-10-28T15:00:00Z', uploaded: 512, callable: 480,
    removed: { bad_number: 9, duplicate: 11, existing: 4, unlicensed: 6, dnc: 2 }, amount_cents: 0, delivered: 20, charged_cents: 40000, owed: 0,
    progress: prog({ total: 480, worked: 312, texted: 312, reached: 96, replied: 96, hot: 9, booked: 14, stop: 3, not_interested: 21, wrong: 7, remaining: 168 }) },
  { id: 'rl-4', name: 'November vendor bundle', lead_type: 'mortgage_protection', status: 'working', mode: 'texts', created_at: '2026-11-20T15:00:00Z', uploaded: 160, callable: 151,
    removed: { bad_number: 3, duplicate: 4, existing: 0, unlicensed: 2, dnc: 0 }, amount_cents: 0, delivered: 2, charged_cents: 3000, owed: 0,
    progress: prog({ total: 151, worked: 88, texted: 88, reached: 19, replied: 19, hot: 1, booked: 2, stop: 1, not_interested: 4, wrong: 1, remaining: 63 }) },
  { id: 'rl-3', name: 'Final expense pack', lead_type: 'final_expense', status: 'working', mode: 'texts', created_at: '2026-12-02T15:00:00Z', uploaded: 220, callable: 204,
    removed: { bad_number: 6, duplicate: 4, existing: 1, unlicensed: 5, dnc: 0 }, amount_cents: 0, delivered: 0, charged_cents: 0, owed: 0,
    progress: prog({ total: 204, remaining: 204 }) },
  { id: 'rl-2', name: 'Spring aged leads', lead_type: 'mortgage_protection', status: 'done', mode: 'texts', created_at: '2026-09-14T15:00:00Z', uploaded: 140, callable: 126,
    removed: { bad_number: 4, duplicate: 3, existing: 2, unlicensed: 5, dnc: 0 }, amount_cents: 0, delivered: 7, charged_cents: 14000, owed: 0,
    progress: prog({ total: 124, worked: 124, texted: 124, reached: 41, replied: 41, hot: 2, booked: 5, stop: 1, not_interested: 9, wrong: 4, remaining: 0 }) },
]
// P1114b: ?products=none previews a brand-new agent: no lists or hot leads yet.
const NONE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('products') === 'none'
let lists = NONE ? [] : SEED
// Phones already in the sample campaigns (P1130 dedupe across campaigns): the sample DNC numbers' neighbours.
const samplePhones = new Set(['+14805552101', '+15125552102', '+16025552103'])
// P1130: the Dialer sample (template/dialerSample.js) reads the campaigns' modes; ?dialer=none = no add-on.
const sampleHasDialer = () => { try { return new URLSearchParams(window.location.search).get('dialer') !== 'none' } catch { return true } }
export const sampleListModes = () => lists.filter(l => ['working', 'draft'].includes(l.status)).map(l => ({ id: l.id, name: l.name, mode: l.mode || 'texts', lead_type: l.lead_type }))
const subs = new Set()
const put = next => { lists = next; subs.forEach(f => f()) }
const subscribe = f => { subs.add(f); return () => subs.delete(f) }
const snap = () => lists
const wait = ms => new Promise(r => setTimeout(r, ms))
const TERMS = { model: 'per_delivered', channel: 'text', text_days: [0, 1, 3, 7, 14, 21], hot_wait_mins: 15, delivered_cents: 1500, transfer_min_secs: 30, max_attempts: 5, cadence_days: [0, 1, 3, 6, 13], live: false,
  scrub_connected: false, licensed: SAMPLE_LICENSED, owed: 0, card: { status: 'ok', brand: 'visa', last4: '4242' },
  limits: { is_new: false, paid: 27, until_paid: 3, active: 168, max_callable: 5000, room: 4832, daily_calls: 1000, calls_today: 0 },
  loading: false, unavailable: false }
// ?card=prepaid|declined|shared previews the card check refusing (sample only).
const cardPreview = () => { try { return new URLSearchParams(window.location.search).get('card') } catch { return null } }
const CARD_FAIL = {
  prepaid: ['Prepaid and gift cards can’t be used for importing leads. Add a credit or debit card. (Visa ending 4242)', 'prepaid'],
  declined: ['Your card was declined. Try another card.', 'declined'],
  shared: ['This card is already on another Ohvara account. Use a different card, or contact us.', 'shared_card'],
}
const fail = (msg, code) => { const e = new Error(msg); e.code = code; throw e }

// The same cleaning the server does (migration 267 reactivation_create), on the mapped rows.
// P1130: inCampaigns = phones already in one of the agent's campaigns (any list): duplicates, skipped.
export function sampleClean(rows, { licensed = SAMPLE_LICENSED, existing = [], dnc = SAMPLE_DNC, inCampaigns = [] } = {}) {
  const removed = Object.fromEntries(REMOVED_ORDER.map(k => [k, 0]))
  const seen = new Set(inCampaigns), ex = new Set(existing), no = new Set(dnc), lic = new Set(licensed)
  let callable = 0
  for (const r of rows) {
    const ph = normalizePhone(r.phone)
    const st = String(r.state || '').trim().toUpperCase()
    const why = !ph ? 'bad_number' : seen.has(ph) ? 'duplicate' : ex.has(ph) ? 'existing' : !lic.has(st) ? 'unlicensed' : no.has(ph) ? 'dnc' : null
    if (ph) seen.add(ph)
    if (why) removed[why]++; else callable++
  }
  return { removed, callable }
}

// P1123: sample types, mortgage protection's texts on (as live).
const SAMPLE_TYPES = mergeLeadTypes(null)

export const SAMPLE_REACTIVATION = {
  source: 'sample',
  useTerms: () => TERMS,
  useLists() { return { lists: useSyncExternalStore(subscribe, snap), refresh: () => {}, loading: false } },
  useLeadTypes: () => SAMPLE_TYPES,
  async create(name, rows, attest, existing = [], leadType = 'mortgage_protection', into = null) {
    if (!attest) fail('Tick the line about the list first', 'attest')
    if (!rows?.length) fail('The list is empty', 'empty')
    if (rows.length > 5000) fail('Up to 5,000 people per list', 'too_many')
    await wait(350)
    const target = into ? lists.find(l => l.id === into) : null
    if (into && (!target || !['working', 'draft'].includes(target.status))) fail('That campaign isn’t running. Start a new one instead.', 'not_running')
    if (target && target.lead_type !== leadType) fail('That campaign is for another lead type.', 'lead_type')
    const { removed, callable } = sampleClean(rows, { existing, inCampaigns: [...samplePhones] })
    if (!callable) fail('After cleaning, nobody is left to text.', 'empty')
    const fits = Math.min(callable, TERMS.limits.room)
    removed.over_limit = callable - fits
    rows.forEach(r => { const ph = normalizePhone(r.phone); if (ph) samplePhones.add(ph) })
    if (target) {
      const add = (a, b) => Object.fromEntries([...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].map(k => [k, (a?.[k] || 0) + (b?.[k] || 0)]))
      put(lists.map(l => (l.id === into ? { ...l, uploaded: l.uploaded + rows.length, callable: l.callable + fits, removed: add(l.removed, removed),
        progress: { ...l.progress, total: (l.progress?.total || 0) + fits, remaining: (l.progress?.remaining || 0) + fits } } : l)))
      return { list_id: into, added: true, status: target.status, uploaded: rows.length, callable: fits, removed, dupes: 0, duplicates: removed.duplicate || 0,
        delivered_cents: TERMS.delivered_cents, amount_cents: 0, limits: TERMS.limits, lead_type: leadType, texts_live: !!SAMPLE_TYPES.find(t => t.key === leadType)?.live }
    }
    const id = `rl-${Date.now()}`
    put([{ id, name: name || 'Old leads', status: 'draft', mode: 'texts', lead_type: leadType, created_at: new Date().toISOString(), uploaded: rows.length, callable: fits, removed,
      amount_cents: 0, delivered: 0, charged_cents: 0, owed: 0, progress: prog({ total: fits, remaining: fits }) }, ...lists])
    return { list_id: id, added: false, uploaded: rows.length, callable: fits, removed, dupes: 0, duplicates: removed.duplicate || 0, delivered_cents: TERMS.delivered_cents, amount_cents: 0, limits: TERMS.limits,
      lead_type: leadType, texts_live: !!SAMPLE_TYPES.find(t => t.key === leadType)?.live }
  },
  async start(id) {
    await wait(500)
    const f = CARD_FAIL[cardPreview()]
    if (f) fail(f[0], f[1])
    put(lists.map(l => (l.id === id ? { ...l, status: 'working', started_at: new Date().toISOString() } : l)))
    return { ok: true, status: 'working', card: 'Visa ending 4242', sample: true }
  },
  async discard(id) { put(lists.filter(l => l.id !== id)) },
  // P1130: merge campaigns of one type. Sample: the numbers add up and a few shared phones come off as duplicates.
  async merge(into, from) {
    await wait(300)
    const all = [into, ...from].map(id => lists.find(l => l.id === id))
    if (all.some(l => !l || !['working', 'draft'].includes(l.status))) fail('Only running campaigns can be merged', 'not_running')
    if (new Set(all.map(l => l.lead_type)).size > 1) fail('Only campaigns of the same lead type can be merged', 'lead_type')
    const dups = from.length * 3
    const sum = k => all.reduce((n, l) => n + (l.progress?.[k] || 0), 0)
    const keep = lists.find(l => l.id === into)
    const running = all.some(l => l.status === 'working')
    put(lists.filter(l => !from.includes(l.id)).map(l => (l.id === into ? { ...keep, status: running ? 'working' : keep.status,
      uploaded: all.reduce((n, x) => n + x.uploaded, 0), callable: all.reduce((n, x) => n + x.callable, 0) - dups,
      delivered: all.reduce((n, x) => n + (x.delivered || 0), 0), charged_cents: all.reduce((n, x) => n + (x.charged_cents || 0), 0),
      merged_count: (keep.merged_count || 0) + from.length,
      progress: prog(Object.fromEntries(['total', 'worked', 'texted', 'reached', 'replied', 'hot', 'booked', 'stop', 'not_interested', 'wrong'].map(k => [k, sum(k)])
        .concat([['remaining', Math.max(0, sum('remaining') - dups)]]))) } : l)))
    return { list_id: into, moved: all.reduce((n, x) => n + x.callable, 0) - keep.callable - dups, duplicates: dups, merged: from.length }
  },
  async setMode(id, mode) {
    if (mode !== 'texts' && !sampleHasDialer()) fail('Add the Dialer first', 'no_dialer')
    put(lists.map(l => (l.id === id ? { ...l, mode } : l)))
    return { list_id: id, mode }
  },
  useHotLeads() { return { leads: useSyncExternalStore(hotSub, hotSnap), refresh: () => {}, loading: false } },
  async called(leadId) { hotPut(hot.map(h => (h.lead_id === leadId ? { ...h, called_at: new Date().toISOString() } : h))) },
  // P1186: the sample "texts" them now (nothing really goes out) and can be undone.
  async noAnswer(leadId) {
    const h = hot.find(x => x.lead_id === leadId)
    hotPut(hot.map(x => (x.lead_id === leadId ? { ...x, status: 'texting', called_at: null, was: x } : x)))
    return { ok: true, next: 'texts', texted: true, text_at: new Date().toISOString(), first: String(h?.name || '').trim().split(/\s+/)[0] || null }
  },
  async undoNoAnswer(leadId) {
    hotPut(hot.map(x => (x.lead_id === leadId && x.was ? x.was : x)))
    return { ok: true, text_went: false }
  },
  async resolved(leadId, result) { hotPut(hot.map(h => (h.lead_id === leadId ? { ...h, outcome: result } : h))) },
  async unreached(leadId) {
    const h = hot.find(x => x.lead_id === leadId)
    if (h?.retext_at) fail('We already sent them one free re-text.', 'retext_used')
    hotPut(hot.map(x => (x.lead_id === leadId ? { ...x, retext_at: new Date().toISOString(), called_at: x.called_at || new Date().toISOString() } : x)))
  },
}

// P1100 sample hot leads: people who replied to the text campaign and were charged as delivered.
const ago = m => new Date(Date.now() - m * 60_000).toISOString()
const HOT_SEED = [
  { lead_id: 'hot-1', name: 'Denise Carter', phone: '(512) 555-0148', state: 'TX', hot_at: ago(4), called_at: null,
    link_sent_at: null, retext_at: null, status: 'hot', appt_at: null, reply: 'Yes please call me, how much would it be?' },
  { lead_id: 'hot-2', name: 'Ray Holloway', phone: '(480) 555-0193', state: 'AZ', hot_at: ago(95), called_at: ago(80),
    link_sent_at: null, retext_at: null, status: 'hot', appt_at: null, reply: 'Is this the one through my bank?' },
]
let hot = NONE ? [] : HOT_SEED
const hotSubs = new Set()
const hotPut = next => { hot = next; hotSubs.forEach(f => f()) }
const hotSub = f => { hotSubs.add(f); return () => hotSubs.delete(f) }
const hotSnap = () => hot
export const resetSampleReactivation = () => { put(SEED); hotPut(HOT_SEED) }
