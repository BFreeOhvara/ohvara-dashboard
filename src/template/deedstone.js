// P916 — Kinward calling for the agent portal, the sample side. The real side (hooks/deedstoneReal.js) has the same
// shape; DataProvider hands screens one or the other (data/index.js SAMPLE.deedstone, hooks/agentRealData.js REAL.deedstone):
//   usePhone()      the agent's connected phone { phone, pending, pendingPhone, loading, refresh }
//   sendCode(phone)  P1139: a text with a 6-digit code to that phone (text only)
//   confirm(code)   { ok, reason, tries_left }
//   disconnect()
//   call(target)    rings the agent's phone, then dials the client from Kinward → { call_id }
//   hangup(id)
//   useCall(id)     the call's row as it moves { status, end_reason, connected_at, talk_secs, outcome, outcome_auto, ... }
//   P1190: pending() the last answered call still owing a result; outcome(id, k) the pop-up's result; undo(id) Undo on
//   the automatic No answer.
// Sample: nothing rings; the steps play out on a timer, and the code is always 123456. P1190: ?call=noanswer makes a
// sample call ring out (or localStorage ohvara.sampleCall = 'noanswer'; an automatic No answer, "texted them" for a hot lead); otherwise it connects and ends on hang up.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { e164 } from '../lib/deedstoneCall.js'

// ── sample ───────────────────────────────────────────────────────────────────────────────────────────────────
export const SAMPLE_CODE = '123456'
// P1141: /template/dialer?cell=none starts the sample with no verified cell (the connect card), for screenshots.
// P1176: ?cell=onfile is the same with a sign-up number on file (the "Verify your number" card).
const cellParam = () => { try { return new URLSearchParams(window.location.search).get('cell') } catch { return null } }
const noCell = () => ['none', 'onfile'].includes(cellParam())
// The sample's call ending: ?call=noanswer, or localStorage 'ohvara.sampleCall' (screens that drop the query).
const callParam = () => { try { return new URLSearchParams(window.location.search).get('call') || window.localStorage.getItem('ohvara.sampleCall') } catch { return null } }
export const sampleOnFile = () => (cellParam() === 'onfile' ? '+15125550101' : '')
let sample = { phone: noCell() ? null : '+12145550100', pending: false, pendingPhone: null, calls: {} }
const subs = new Set()
const put = patch => { sample = { ...sample, ...patch }; subs.forEach(f => f()) }
const subscribe = f => { subs.add(f); return () => subs.delete(f) }
const snap = () => sample
// P1139: the sample Dialer reads the same sample cell (remove it in Settings and the Dialer locks).
export const sampleCell = () => sample.phone
export const subscribeSampleCell = subscribe
const wait = ms => new Promise(r => setTimeout(r, ms))
// The steps a sample call plays (ms from the tap).
export const SAMPLE_STEPS = [['calling_agent', 0], ['agent_on', 2500], ['calling_client', 4000], ['live', 7000]]

export const SAMPLE_DEEDSTONE = {
  source: 'sample',
  usePhone() {
    const s = useSyncExternalStore(subscribe, snap)
    return { phone: s.phone, pending: s.pending, pendingPhone: s.pendingPhone, must: false, loading: false, refresh: () => {} }
  },
  async sendCode(phone) {
    const e = e164(phone)
    if (!e) { const err = new Error('Enter a 10-digit US phone number.'); err.code = 'bad_phone'; throw err }
    await wait(400)
    put({ pending: true, pendingPhone: e })
    return { ok: true, calling: e }
  },
  async confirm(code) {
    await wait(300)
    if (!sample.pending) return { ok: false, reason: 'no_code' }
    if (String(code).replace(/\D/g, '') !== SAMPLE_CODE) return { ok: false, reason: 'wrong_code', tries_left: 4 }
    put({ phone: sample.pendingPhone, pending: false, pendingPhone: null })
    return { ok: true, phone: sample.phone }
  },
  async disconnect() { put({ phone: null, pending: false, pendingPhone: null }) },
  async call(target) {
    if (!sample.phone) { const err = new Error('Connect your phone in Settings first.'); err.code = 'no_agent_phone'; throw err }
    const id = `sample-call-${Date.now()}`
    put({ calls: { ...sample.calls, [id]: { at: Date.now(), name: target.name, ended: null, hot: !!target.hot, lead: target.kind === 'lead' ? target.id : null } } })
    return { ok: true, call_id: id, name: target.name }
  },
  async hangup(id) {
    const c = sample.calls[id]
    if (!c) return
    const gone = Date.now() - c.at
    // Hung up while talking: a talked call (its length); before that: ended, nothing marked.
    const live = gone >= SAMPLE_STEPS[3][1]
    put({ calls: { ...sample.calls, [id]: { ...c, ended: live ? 'done' : 'agent_hung_up', secs: live ? Math.round((gone - SAMPLE_STEPS[3][1]) / 1000) : null } } })
  },
  async pending() { return null },
  async outcome(id, k) { if (sample.calls[id]) put({ calls: { ...sample.calls, [id]: { ...sample.calls[id], outcome: k } } }); return { ok: true, outcome: k } },
  async undo(id) { if (sample.calls[id]) put({ calls: { ...sample.calls, [id]: { ...sample.calls[id], outcome: null, undone: true } } }); return { ok: true } },
  useCall(id) {
    const s = useSyncExternalStore(subscribe, snap)
    const [, tick] = useState(0)
    const c = id ? s.calls[id] : null
    useEffect(() => {
      if (!c || c.ended) return undefined
      const t = setInterval(() => tick(n => n + 1), 500)
      return () => clearInterval(t)
    }, [c])
    if (!c) return null
    const gone = Date.now() - c.at
    if (!c.ended && callParam() === 'noanswer' && gone >= SAMPLE_STEPS[3][1]) {
      return { status: 'ended', end_reason: 'client_no_answer', outcome: c.undone ? null : 'no_answer', outcome_auto: !c.undone, outcome_flow: c.hot ? 'hot' : 'logged', texted: c.hot, connected_at: null, talk_secs: 0, lead_id: c.lead }
    }
    if (c.ended) {
      return { status: 'ended', end_reason: c.ended, connected_at: c.ended === 'done' ? new Date(c.at + SAMPLE_STEPS[3][1]).toISOString() : null, talk_secs: c.secs ?? null, outcome: c.outcome ?? null, lead_id: c.lead }
    }
    const step = [...SAMPLE_STEPS].reverse().find(([, ms]) => gone >= ms)
    return { status: step[0], end_reason: null, lead_id: c.lead }
  },
}
