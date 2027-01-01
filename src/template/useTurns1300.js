// P1300 — what waits for a leader, for the bell, its badge, the Agents page and a person's page. One copy of it for all of them, like
// useTrackerAsks1233.js. Team Leaders of a team whose new people have their own page; for everyone else on = false.
import { useEffect, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { TEAM } from '../hooks/teamReal'
import { TRACKER_MOVED } from '../lib/team1120'
import { turnLines } from '../lib/turns1300.js'
import { useDataSource } from './data'
import { paths } from './paths'
import { useTeamTab } from './useTeamPage'
import { SAMPLE_TURNS } from './turnsSample1300.js'

const EVERY = 60000
const NONE = { on: false, lines: [], mine: [] }
let store = { key: null, home: NONE, busy: false }; let api = null, stop = null, users = 0, turn = 0
const subs = new Set(); const put = p => { store = { ...store, ...p }; subs.forEach(f => f()) }
const sub = f => { subs.add(f); return () => subs.delete(f) }
const keep = h => { const lines = h?.on ? turnLines(h.rows, { eterna: h.eterna }) : []; put({ home: { on: !!h?.on, lines, mine: lines.filter(l => l.mine) } }) }
const load = () => { const mine = ++turn, key = store.key; return api ? api.home().then(home => { if (mine === turn && key === store.key) keep(home) }, () => {}) : Promise.resolve() }
function start() {
  const see = () => { if (document.visibilityState === 'visible') load() }, t = window.setInterval(see, EVERY)
  document.addEventListener('visibilitychange', see); window.addEventListener(TRACKER_MOVED, see)
  return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', see); window.removeEventListener(TRACKER_MOVED, see) }
}
async function run(fn, note, done) {
  put({ busy: true })
  try { const home = await fn(api); if (home?.rows) keep(home); else await load(); if (done) note?.(done); return true } catch (e) { await load(); note?.bad(e.message); return false } finally { put({ busy: false }) }
}
// → { on, lines (everyone who waits), mine (the ones who wait for this leader: the bell), busy, of(person), run(fn, note, done), reload() }
export function useTurns() {
  const real = useDataSource() === 'real', tab = useTeamTab(), key = tab.show && tab.kind === 'house' ? (real ? 'real' : 'sample') : null
  const s = useSyncExternalStore(sub, () => store, () => store)
  useEffect(() => {
    if (!key) return undefined
    if (store.key !== key) { stop?.(); stop = null; api = key === 'real' ? TEAM.turns : SAMPLE_TURNS; put({ key, home: NONE }) }
    users++
    if (!stop) { stop = start(); load() }
    return () => { if (--users === 0) { stop?.(); stop = null } }
  }, [key])
  const home = key && s.key === key ? s.home : NONE
  return { ...home, real, busy: s.busy, of: id => home.lines.find(l => l.person_id === id) || null, run, reload: load }
}
// Where one leads: the person's page, or the box in "What new people need".
export function useTurnPlaces(close) {
  const nav = useNavigate(), at = q => { close?.(); nav(`${paths.team()}?tab=agents&${q}`) }
  return { person: id => at(`person=${id}`), need: key => at(`need=${key}`) }
}
