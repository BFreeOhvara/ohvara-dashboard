// P1224 — Athena's data and whether her sheet is open. Team Leaders of a team she's switched on for; nobody else gets the
// button (and the server refuses them anyway). api.athena is the sample (athenaSample1224.js) or the server's (lib/team1120.js).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useDataSource } from './data'
import { useTeamTab } from './useTeamPage'
import { SAMPLE_ATHENA } from './athenaSample1224.js'
import { useAthena35 } from './useAthena35'

let ui = { open: false, draft: '' }
const subs = new Set()
const setUi = p => { ui = { ...ui, ...p }; subs.forEach(f => f()) }
export const openAthena = (draft = '') => setUi({ open: true, draft })
export const closeAthena = () => setUi({ open: false, draft: '' })
export const useAthenaUi = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => ui, () => ui)

// One copy of the data for the button, the sheet and the Tracker's "Unconfirmed".
let store = { key: null, data: null, error: null }
const dataSubs = new Set()
const put = s => { store = { ...store, ...s }; dataSubs.forEach(f => f()) }
const useStore = () => useSyncExternalStore(f => { dataSubs.add(f); return () => dataSubs.delete(f) }, () => store, () => store)

export function useAthena() {
  const real = useDataSource() === 'real'
  const tab = useTeamTab()
  const next = useAthena35() // P1235: once the new one is on for this leader, she does the Tracker too and this one steps aside
  const leads = tab.show && !tab.admin && tab.kind === 'house' && next.ready && !next.on // P1285: she's a leader's own assistant
  const api = leads ? (real ? TEAM.athena : SAMPLE_ATHENA) : null
  const s = useStore()
  const key = api ? (real ? 'real' : 'sample') : null
  const load = useCallback(() => (api ? api.home().then(data => put({ key, data, error: null }), e => put({ key, error: e.message })) : Promise.resolve()), [api, key])
  const first = useRef(null)
  useEffect(() => { if (api && first.current !== key) { first.current = key; if (store.key !== key || !store.data) load() } }, [api, key, load])
  useEffect(() => (api?.watch ? api.watch(load) : undefined), [api, load])
  const data = s.key === key ? s.data : null
  const waiting = useMemo(() => (data ? (data.cfg?.tracker_notes ? 0 : Object.values(data.asks || {}).filter(a => a.status === 'open' && !a.unsure).length) + (data.todos || []).filter(t => !t.done && t.who === data.me && t.due && t.due.slice(0, 10) <= data.day).length : 0), [data])
  return { on: !!data?.on, api, data, error: s.key === key ? s.error : null, reload: load, waiting, name: data?.cfg?.name || 'Athena', real }
}
// P1255: is she on for this leader? Reads what her button (on every page) already loaded; asks for nothing itself.
export function useTeamAthenaOn() {
  const real = useDataSource() === 'real', tab = useTeamTab(), next = useAthena35(), s = useStore()
  return tab.show && tab.kind === 'house' && next.ready && !next.on && s.key === (real ? 'real' : 'sample') && !!s.data?.on
}
export function useRun(a, note) {
  const [busy, setBusy] = useState(null)
  const run = useCallback(async (k, fn, done) => {
    setBusy(k)
    try { await fn(); await a.reload(); if (done) note(done); return true } catch (e) { note.bad(e.message || 'That didn’t work. Try again.'); a.reload(); return false } finally { setBusy(null) }
  }, [a, note])
  return [busy, run]
}
