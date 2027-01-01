// P1245 — an agent's own next step: the card on Overview, the bell and its badge read one copy. Somebody signed in (a test account
// too: the rest of its page is sample info, but this is its own real record on the test team), and only for
// somebody on a team whose agents update themselves; for everyone else the server says { on: false } and nothing shows.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import { cardOf } from '../lib/own1245.js'
import { STEP_MOVED } from '../lib/team1120.js'
import { useDataSource } from './data'

// The sample pages (P1285): ?step=1 shows one made-up question. An answer stays in the page, and nothing is saved.
const MADE_UP = { kind: 'ask', key: 'sample', text: 'Did you sign your carrier contracts?', answers: [{ id: 'yes', label: 'I signed them all', tone: 'good' }, { id: 'not_yet', label: 'Not yet' }, { id: 'stuck', label: 'Something’s in the way', words: 'What’s in the way?', tone: 'wait' }] }
const MADE_UP_API = { answer: async (key, pick) => ({ key, said: pick.text || MADE_UP.answers.find(a => a.id === pick.id).label }), undo: async () => null }
const madeUp = () => new URLSearchParams(globalThis.location?.search || '').get('step') === '1'

let store = { data: null, busy: false, said: null }; let at = 0; let users = 0; let stop = null
const subs = new Set(); const put = p => { store = { ...store, ...p }; subs.forEach(f => f()) }
const sub = f => { subs.add(f); return () => subs.delete(f) }
const load = () => { at = Date.now(); return TEAM.step.home().then(data => put({ data }), () => {}) }
function start() {
  const see = () => { if (document.visibilityState === 'visible' && Date.now() - at > 60000 && store.data?.on !== false) load() }
  const moved = e => { if (e.detail !== 'step') load() } // P1300: answered on the way to the first sale
  document.addEventListener('visibilitychange', see); window.addEventListener(STEP_MOVED, moved); const t = window.setInterval(see, 120000)
  return () => { document.removeEventListener('visibilitychange', see); window.removeEventListener(STEP_MOVED, moved); window.clearInterval(t) }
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
    try { const data = await fn(); put({ data, said: data.said ? { key: data.last?.key, said: data.said } : null }); window.dispatchEvent(new CustomEvent(STEP_MOVED, { detail: 'step' })); return true } catch (e) { await load(); note?.bad ? note.bad(e.message) : note?.(e.message); return false } finally { put({ busy: false }) }
  }, [])
  const [made] = useState(() => !real && madeUp())
  if (made && !real) return { on: true, card: s.said ? null : MADE_UP, said: s.said, busy: false, count: s.said ? 0 : 1, run: async fn => { put({ said: await fn() }); return true }, api: MADE_UP_API, seen: () => {} }
  const card = real ? cardOf(s.data) : null
  return { on: real && !!s.data?.on, card, said: real ? s.said : null, busy: s.busy, count: card?.kind === 'ask' ? 1 : 0, run, api: TEAM.step, seen: () => put({ said: null }) }
}
