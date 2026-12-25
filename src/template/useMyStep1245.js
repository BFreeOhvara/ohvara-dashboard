// P1245 — an agent's own next step: the card on Overview, the bell and its badge read one copy. Somebody signed in (a test account
// too: the rest of its page is sample info, but this is its own real record on the test team), and only for
// somebody on a team whose agents update themselves; for everyone else the server says { on: false } and nothing shows.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import { cardOf } from '../lib/own1245.js'
import { useDataSource } from './data'

let store = { data: null, busy: false, said: null }; let at = 0; let users = 0; let stop = null
const subs = new Set(); const put = p => { store = { ...store, ...p }; subs.forEach(f => f()) }
const sub = f => { subs.add(f); return () => subs.delete(f) }
const load = () => { at = Date.now(); return TEAM.step.home().then(data => put({ data }), () => {}) }
function start() {
  const see = () => { if (document.visibilityState === 'visible' && Date.now() - at > 60000 && store.data?.on !== false) load() }
  document.addEventListener('visibilitychange', see); const t = window.setInterval(see, 120000)
  return () => { document.removeEventListener('visibilitychange', see); window.clearInterval(t) }
}
export function useMyStep() {
  const source = useDataSource(), test = useIsTestAccount(), real = source === 'real' || test
  const s = useSyncExternalStore(sub, () => store, () => store)
  useEffect(() => {
    if (!real) return undefined
    if (users++ === 0) { stop = start(); load() }
    return () => { if (--users === 0) { stop?.(); stop = null; store = { data: null, busy: false, said: null } } }
  }, [real])
  // → true when it saved. said = what to show with Undo.
  const run = useCallback(async (fn, note) => {
    put({ busy: true })
    try { const data = await fn(); put({ data, said: data.said ? { key: data.last?.key, said: data.said } : null }); return true } catch (e) { await load(); note?.bad ? note.bad(e.message) : note?.(e.message); return false } finally { put({ busy: false }) }
  }, [])
  const card = real ? cardOf(s.data) : null
  return { on: real && !!s.data?.on, card, said: real ? s.said : null, busy: s.busy, count: card?.kind === 'ask' ? 1 : 0, run, api: TEAM.step, seen: () => put({ said: null }) }
}
