// P1233 — the Tracker's questions, for the bell, its badge and the person's page. Team Leaders of a team it's on for; for
// everyone else on = false and nothing is asked or shown (the server refuses them too). One copy of the data for all three.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { TRACKER_MOVED } from '../lib/team1120'
import { asksOf, bellAsks } from '../lib/trackerNotes1233.js'
import { useDataSource } from './data'
import { useTeamTab } from './useTeamPage'
import { SAMPLE_ASKS } from './athenaSample1224.js'

const EVERY = 20000
let store = { key: null, home: null, busy: null, back: {} } // back: { ask id: { text, cards } } — a second answer to settle
const subs = new Set()
const put = p => { store = { ...store, ...p }; subs.forEach(f => f()) }
const sub = f => { subs.add(f); return () => subs.delete(f) }

let api = null; let stop = null; let users = 0; let turn = 0
const load = () => {
  const mine = ++turn; const a = api; const key = store.key
  return a ? a.home().then(home => { if (mine === turn && key === store.key) put({ home }) }, () => {}) : Promise.resolve()
}
// One timer however many places show it; a hidden tab waits and catches up when it is looked at again.
function start() {
  const see = () => { if (document.visibilityState === 'visible') load() }
  const t = api.watch ? null : window.setInterval(see, EVERY)
  const off = api.watch?.(load)
  if (t) { document.addEventListener('visibilitychange', see); window.addEventListener(TRACKER_MOVED, see) }
  return () => { off?.(); if (t) { window.clearInterval(t); document.removeEventListener('visibilitychange', see); window.removeEventListener(TRACKER_MOVED, see) } }
}

export function useTrackerAsks() {
  const real = useDataSource() === 'real'
  const tab = useTeamTab()
  const key = tab.show && tab.kind === 'house' ? (real ? 'real' : 'sample') : null
  const s = useSyncExternalStore(sub, () => store, () => store)
  useEffect(() => {
    if (!key) return undefined
    if (store.key !== key) { stop?.(); stop = null; api = key === 'real' ? TEAM.asks : SAMPLE_ASKS; put({ key, home: null, back: {} }) }
    users++
    if (!stop) { stop = start(); load() }
    return () => { if (--users === 0) { stop?.(); stop = null } }
  }, [key])
  const home = key && s.key === key && s.home?.on ? s.home : null
  const lists = useMemo(() => bellAsks(home, s.back), [home, s.back])
  // Marks on the Tracker's rows: a question waiting for this leader, or one nobody answered in time.
  const marks = useMemo(() => Object.fromEntries((home?.asks || []).filter(a => a.person_id && (a.status === 'unconfirmed' || (a.status === 'open' && !a.unsure))).map(a => [a.person_id, 'Needs an answer'])), [home])
  const of = useCallback(id => asksOf(home, id), [home])
  // Saves, reads again, and says what happened. A second, different answer comes back as a card to settle first.
  const run = useCallback(async (k, fn, note, done) => {
    put({ busy: k })
    try {
      const r = await fn(); const id = k.startsWith('ask:') ? k.slice(4) : null
      if (id) { const back = { ...store.back }; if (r?.cards?.some(c => c.type === 'clash' || c.type === 'draft')) back[id] = r; else delete back[id]; put({ back }) }
      await load()
      const say = r?.cards?.some(c => c.type === 'clash' || c.type === 'draft') ? null : r?.text && !r.cards?.length ? r.text : done
      if (say) note?.(say)
      return true
    } catch (e) { await load(); note?.(e.message || 'That didn’t save. Try again.'); return false } finally { put({ busy: null }) }
  }, [])
  const drop = useCallback(id => { const back = { ...store.back }; delete back[id]; put({ back }) }, [])
  return { on: !!home, real, home, api: key === 'real' ? TEAM.asks : SAMPLE_ASKS, busy: s.busy, back: s.back, needs: lists.needs, done: lists.done, marks, of, run, drop }
}
