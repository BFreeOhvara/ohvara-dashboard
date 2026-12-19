// P1011 (Brayden, Dec 15 + Dec 19) — the Dialer's result rules. A result is asked for only after a call that actually
// CONNECTED and then ENDED (never while ringing, never for no-answers: the server logs those as No answer and dials on).
// After every connected call it must be picked and can't be skipped: Sold (with AP), Follow up (with a day) or Not
// interested. Ending a call or Stop never picks one.
export const DIAL_RESULTS = [
  { key: 'sold', label: 'Sold' },
  { key: 'follow_up', label: 'Follow up' },
  { key: 'not_interested', label: 'Not interested' },
]
export const wasConnected = c => !!c && (c.status === 'connected' || !!c.connected_at)
// The answered call that still needs its result: the one that just ended in the session, or the one left when the
// session ended (dialer-call 'pending'). ended = the Dialer is off.
export function owedCall(d, pending = null) {
  const c = d?.call
  if (d?.session && c && c.status === 'completed' && !c.outcome && wasConnected(c)) return { call: c, ended: false }
  if (!d?.session && pending?.call_id && wasConnected(pending)) return { call: pending, ended: true }
  return null
}
export const stopNeedsResult = d => { const c = d?.call; return !!d?.session && !!c && !c.outcome && wasConnected(c) && c.status !== 'dialing' }
export const saveMode = (gate, d) => (gate?.then === 'stop' ? 'stop' : d?.session && d.session.status !== 'ended' && d?.call?.call_id === gate?.call?.call_id ? 'next' : 'save')
// How long they talked: the server's talk_secs once known, else from connected_at to when the call was held.
export function callSecs(c, nowMs = Date.now()) {
  if (Number.isFinite(c?.talk_secs)) return Math.max(0, c.talk_secs)
  const t = Date.parse(c?.connected_at || '')
  return Number.isFinite(t) ? Math.max(0, Math.round((nowMs - t) / 1000)) : null
}
export const lenWords = s => (s == null ? null : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
export const gateSub = (secs, stop = false) => [secs != null ? `Call ${lenWords(secs)}` : 'Call ended', stop ? 'Pick a result, then the Dialer stops' : 'Pick a result to go on'].join(' · ')
