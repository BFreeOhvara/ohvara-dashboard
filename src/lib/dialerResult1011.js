// P1011 (Brayden, Dec 15) — the Dialer never lets a connected call go without a result. Ending a call or pressing Stop
// never marks one by itself: if the call that just ended has none, a pop-up asks for it (Sold with AP, Follow up, Not
// interested, No answer) before the Dialer moves on or stops. End call hangs up the lead and keeps the session going.

// The four results, in the order the pop-up and the in-call row show them. tone = the button's colour (dialer1130.css
// .dl-res.is-<tone>): Sold green, Follow up yellow, No answer gray, Not interested red.
export const DIAL_RESULTS = [
  { key: 'sold', label: 'Sold', tone: 'sold' },
  { key: 'follow_up', label: 'Follow up', tone: 'follow' },
  { key: 'no_answer', label: 'No answer', tone: 'none' },
  { key: 'not_interested', label: 'Not interested', tone: 'no' },
]
// Results that open their own sheet first (Sold asks for the AP, Follow up for the day). No answer saves at once.
export const NEEDS_SHEET = new Set(['sold', 'follow_up', 'not_interested'])

// Someone was on the line (a person picked up), whatever the call's state now.
export const wasConnected = c => !!c && (c.status === 'connected' || c.status === 'completed' || !!c.connected_at)

// The call that still owes a result, or null.
//   d        my_dialer (session + call). While a session is open, a connected call that ended stays as d.call with
//            status 'completed' until it gets a result (the server waits for it before dialing the next person).
//   pending  the agent's last connected call with no result after its session ended (Stop, or they hung up): from
//            the Dialer's 'pending' action, so a reload still asks.
export function owedCall(d, pending = null) {
  const c = d?.call
  if (d?.session && c && c.status === 'completed' && !c.outcome) return { call: c, ended: false }
  if (!d?.session && pending?.call_id) return { call: pending, ended: true }
  return null
}

// What Stop does now: ask for the result first when the call on screen was answered and has none.
export const stopNeedsResult = d => {
  const c = d?.call
  return !!d?.session && !!c && !c.outcome && wasConnected(c) && c.status !== 'dialing'
}

// How a picked result is saved, by where the call stands.
//   'stop'  Stop was pressed with this call on screen: stop the Dialer, then save (nothing new is dialed).
//   'next'  the session is still on: save and dial the next person.
//   'save'  the session already ended: save only.
export const saveMode = (gate, d) => (gate?.then === 'stop' ? 'stop' : d?.session && d.session.status !== 'ended' && d?.call?.call_id === gate?.call?.call_id ? 'next' : 'save')

export const GATE_TITLE = 'How did the call go?'
export const gateLine = (name, ended) => `Pick a result for ${name || 'this call'}${ended ? '' : ' before the Dialer calls the next person'}. Ending a call never marks one for you.`
export const STOP_LINE = 'Pick a result for this call first. Then the Dialer stops.'
