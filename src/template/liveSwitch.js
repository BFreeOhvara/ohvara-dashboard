// P1126 — "Taking live transfers: On / Off". One switch decides whether live transfers (from our AI caller or a VA's
// Check agent) and hot leads ("they want to talk now") ring the agent. Working hours only decide when appointments can
// be booked. Off can be for 30 minutes, an hour, or until the agent turns it back on (migration 303:
// set_live_transfers / my_live_transfers, agent_duty.off_until). Sample: a small store that resets on reload.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { LIVE_REAL } from '../hooks/liveSwitchReal'
import { useDataSource } from './data'

export const OFF_CHOICES = [
  { key: '30', minutes: 30, label: 'Off for 30 minutes' },
  { key: '60', minutes: 60, label: 'Off for 1 hour' },
  { key: 'off', minutes: null, label: 'Off until I turn it back on' },
]

// "Back on at 3:45 PM" for an "off for a while", in the agent's zone.
export function backOnWords(iso, tz = 'America/Chicago') {
  if (!iso) return ''
  return `Back on at ${new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })}`
}
// The one line under the switch.
export function switchLine(s, tz) {
  if (s.on) return 'Live transfers and hot leads ring your phone. Turn it off when you can’t pick up and we book them instead.'
  if (s.offUntil) return `${backOnWords(s.offUntil, tz)}. Until then we book callers on your calendar.`
  return 'Off. We book callers on your calendar until you turn it back on.'
}

// A tiny shared store per source, so the rail, the phone and Settings all show the same state.
function makeStore(initial) {
  let state = initial
  const subs = new Set()
  return {
    get: () => state,
    set: next => { state = { ...state, ...next }; subs.forEach(f => f()) },
    sub: f => { subs.add(f); return () => subs.delete(f) },
  }
}
const sample = makeStore({ on: true, offUntil: null, loading: false, error: null })
const real = makeStore({ on: true, offUntil: null, loading: true, error: null, loaded: false })
let timer = null

const fromServer = d => ({ on: d?.on !== false, offUntil: d?.off_until || null, loading: false, error: null, loaded: true })
async function loadReal() {
  const { data, error } = await LIVE_REAL.load()
  // Not in the database yet: show On (the old behaviour for agents who take live transfers) and say why it can't change.
  if (error) { real.set({ loading: false, loaded: true, error: 'The switch turns on soon. Nothing changed yet.' }); return }
  real.set(fromServer(data))
}

// An "off for a while" turns itself back on at offUntil: flip the screen too.
function armBackOn(store) {
  clearTimeout(timer)
  const s = store.get()
  if (s.on || !s.offUntil) return
  const ms = new Date(s.offUntil).getTime() - Date.now()
  timer = setTimeout(() => store.set({ on: true, offUntil: null }), Math.max(0, ms) + 500)
}

export function useLiveSwitch() {
  const source = useDataSource()
  const store = source === 'real' ? real : sample
  const s = useSyncExternalStore(store.sub, store.get)
  useEffect(() => { if (source === 'real' && !real.get().loaded) loadReal() }, [source])
  useEffect(() => { armBackOn(store) }, [store, s.on, s.offUntil])
  // on: true | false. minutes: with false, how long (null = until turned back on).
  const set = useCallback(async (on, minutes = null) => {
    if (source !== 'real') {
      sample.set({ on, offUntil: !on && minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null })
      return null
    }
    const before = real.get()
    real.set({ on, offUntil: !on && minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null })
    const { data, error } = await LIVE_REAL.set(on, minutes)
    if (error) { real.set({ on: before.on, offUntil: before.offUntil }); return /function|schema cache/i.test(error.message) ? 'The switch turns on soon. Nothing changed yet.' : `Not saved: ${error.message}` }
    real.set(fromServer(data))
    return null
  }, [source])
  return { ...s, set }
}
