// P1300 — the way to the first sale: somebody licensed on a team, until they've sold once. Overview reads it; for everyone else the server says
// { on: false } and Overview looks like before (P1301: with fix, when Eterna wants something from somebody who sells already). Reading never writes: their list is made, and "opened" is said, by one save right after.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import { STEP_MOVED } from '../lib/team1120.js'
import { useDataSource } from './data'

const EMPTY = { data: null, busy: false }
let store = EMPTY; let at = 0; let users = 0; let stop = null; let line = Promise.resolve() // one save at a time, in the order they were tapped
const subs = new Set(); const put = p => { store = { ...store, ...p }; subs.forEach(f => f()) }
const sub = f => { subs.add(f); return () => subs.delete(f) }
async function load() {
  at = Date.now()
  try {
    let data = await TEAM.way.home()
    if (data?.make || data?.start) data = await TEAM.way.save({ start: true }).catch(() => (data.make ? { on: false } : data))
    put({ data: data || { on: false } })
  } catch { if (!store.data) put({ data: { on: false } }) } // no answer: Overview as it was before
}
function start() {
  const see = () => { if (document.visibilityState === 'visible' && Date.now() - at > 60000 && (store.data?.on !== false || store.data.fix)) load() }, moved = e => { if (e.detail !== 'way') load() }
  document.addEventListener('visibilitychange', see); window.addEventListener(STEP_MOVED, moved); const t = window.setInterval(see, 180000)
  return () => { document.removeEventListener('visibilitychange', see); window.removeEventListener(STEP_MOVED, moved); window.clearInterval(t) }
}
// → { ready, on, data, busy, run(fn) } · run: one change, and the page as it is after it. It throws what the server said.
export function useWay() {
  const source = useDataSource(), test = useIsTestAccount(), real = source === 'real' || test
  const s = useSyncExternalStore(sub, () => store, () => store), made = useMadeUp(!real)
  useEffect(() => {
    if (!real) return undefined
    if (users++ === 0) { stop = start(); load() }
    return () => { if (--users === 0) { stop?.(); stop = null; store = EMPTY } }
  }, [real])
  const run = useCallback(fn => {
    const p = line.then(async () => {
      put({ busy: true })
      try { const data = await fn(TEAM.way); if (data) put({ data }); window.dispatchEvent(new CustomEvent(STEP_MOVED, { detail: 'way' })) } catch (e) { await load(); throw e } finally { put({ busy: false }) }
    })
    line = p.catch(() => {})
    return p
  }, [])
  return real ? { ready: !!s.data, on: !!s.data?.on, data: s.data, busy: s.busy, run, real } : made
}
// The sample pages: ?way=start, form, agree, fix, sign, leader, train, orient, ready, call or sale. ?way=sells = they sell already, and Eterna wants
// something fixed (P1301). A tap changes it in this window only.
function useMadeUp(on) {
  const [key] = useState(() => on && new URLSearchParams(globalThis.location?.search || '').get('way')), [me, setMe] = useState(null), [sample, setSample] = useState(null), [sold, setSold] = useState(false)
  useEffect(() => { if (key) import('./recruitSample1246.js').then(m => { setSample(() => m.sampleChange); setMe(m.WAY46[key] || m.WAY46.sign) }) }, [key])
  useEffect(() => { const f = e => { if (e.detail === 'deal') setSold(true) }; window.addEventListener(STEP_MOVED, f); return () => window.removeEventListener(STEP_MOVED, f) }, [])
  const run = useCallback(async fn => { await fn({ save: async x => { setMe(p => sample(p, x)); return null }, addFile: async (kind, f) => setMe(p => ({ ...p, files: [{ id: `${kind}${p.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...p.files] })), home: async () => null, openFile: async () => '#', resend: async () => {} }) }, [sample])
  const on_ = !!me && !me.sells && !sold
  return { ready: !key || !!me, on: on_, data: me && (me.sells ? { on: false, fix: { me, rules: {} } } : { on: true, me, rules: {} }), busy: false, run }
}
