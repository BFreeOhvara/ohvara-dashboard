// P1130 — the Dialer, the real side (same shape as template/dialerSample.js SAMPLE_DIALER). my_dialer (migration 307) for
// the page; dialer-call for the buttons that touch the phone line; dialer_subscribe / dialer_cancel for the add-on.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { payIfAsked, weeklyThen } from '../lib/payHere'
import { makeTaken } from '../lib/dialerTaken'
import { onAccountReset, scopeUser } from '../lib/accountScope.js'

const subs = new Set()
const bump = () => subs.forEach(f => f())
let sessionId = null
let taken = makeTaken() // P1172: lib/dialerTaken.js
// P1173: the last my_dialer answer, this user's only, so a page coming back (Leads → Overview) draws the right card at
// once instead of the "nothing on yet" Get started card while it asks again. Cleared when the account changes.
let last = { uid: null, data: null }
const lastFor = () => (last.uid && last.uid === scopeUser() ? last.data : null)
onAccountReset(() => { sessionId = null; taken = makeTaken(); last = { uid: null, data: null } })
const endReason = async id => {
  const { data, error } = await supabase.rpc('my_dialer_end_reason', { p_session: id })
  return error ? null : data
}

async function call(body) {
  const { data, error } = await supabase.functions.invoke('dialer-call', { body })
  if (error) {
    let detail = null
    try { detail = await error.context?.json?.() } catch { /* no body */ }
    const x = new Error(detail?.error || 'Couldn’t reach the Dialer. Try again.')
    x.code = detail?.code
    throw x
  }
  bump()
  return data
}
const rpc = async (fn, fallback) => {
  const { data, error } = await supabase.rpc(fn)
  if (error) { const x = new Error(error.message || fallback); x.code = error.hint || error.code; throw x }
  bump()
  return data
}

export const REAL_DIALER = {
  source: 'real',
  // fast = the Dialer page itself (every 2 s while a session is open); everywhere else once a minute (the banner).
  useDialer({ fast = false } = {}) {
    const [s, setS] = useState(() => { const d = lastFor(); return { data: d, loading: !d } })
    const refresh = useCallback(async () => {
      const uid = scopeUser()
      const { data, error } = await supabase.rpc('my_dialer')
      if (uid !== scopeUser()) return // the account changed while it asked: not this user's answer
      // Not applied yet (migration 307) reads as "opens soon", never an error on the page.
      if (error) { setS({ data: { live: false, unavailable: true }, loading: false }); return }
      const v = await taken.view(data, sessionId, endReason)
      if (uid !== scopeUser()) return
      sessionId = v.id
      last = { uid, data: v.data }
      setS({ data: v.data, loading: false })
    }, [])
    useEffect(() => {
      refresh()
      subs.add(refresh)
      const t = setInterval(refresh, fast ? 2000 : 60_000)
      return () => { clearInterval(t); subs.delete(refresh) }
    }, [refresh, fast])
    return { ...s, refresh }
  },
  // P1136: calling rules + when the next waiting person can be called (migration 312). null until it's applied.
  hours: async () => { const { data, error } = await supabase.rpc('my_dialer_hours'); return error ? null : data },
  // P1157: the cost before they confirm ("Today: $149. Then $149 every Tuesday.").
  quote: () => rpc('dialer_quote', 'Couldn’t load the price.'),
  // P1160: no saved card → { status: 'pay' }: the first week is paid right here in the payment window (the plan starts
  // once Stripe says it's paid); closing it throws { code: 'closed' } and nothing is on.
  subscribe: async () => {
    const r = await rpc('dialer_subscribe', 'Couldn’t start the Dialer + Text campaign.')
    const done = await payIfAsked(r, { title: 'Dialer + Text campaign', then: r?.price_cents ? weeklyThen(r.price_cents, r.period_end) : null, line: 'Cancel any time.' })
    if (done !== r) bump()
    return done
  },
  cancel: () => rpc('dialer_cancel', 'Couldn’t cancel the Dialer.'),
  // via: 'app' (the phone app dials in) or 'desktop' (we ring their verified cell; they press 1). (P1143: the only two.)
  async start(via) {
    const r = await call({ action: 'start', via: via === 'app' ? 'app' : 'desktop' })
    taken.started(r?.session_id)
    sessionId = r?.session_id || sessionId
    return r
  },
  pause: () => call({ action: 'pause', session_id: sessionId }),
  resume: () => call({ action: 'resume', session_id: sessionId }),
  stop: () => call({ action: 'stop', session_id: sessionId }),
  next: (callId, outcome) => call({ action: 'next', session_id: sessionId, ...(callId ? { call_id: callId, outcome } : {}) }),
  // P1011: End call (hangs up the person, keeps the session; no result saved), the answered call still owing a result
  // after its session ended (null when none), and saving that result (its own session id; nothing new is dialed).
  hangup: callId => call({ action: 'hangup', session_id: sessionId, call_id: callId }),
  async pending() {
    const { data, error } = await supabase.functions.invoke('dialer-call', { body: { action: 'pending' } })
    return error ? null : data?.call || null
  },
  result: (c, outcome) => call({ action: 'next', session_id: c.session_id || sessionId, call_id: c.call_id, outcome }),
  // P1011 (Dec 19): with nobody ready, who is next and when ({ name, state, at, called_today } or null).
  async nextUp() {
    const { data, error } = await supabase.functions.invoke('dialer-call', { body: { action: 'next_up' } })
    return error ? null : data?.next || null
  },
}
