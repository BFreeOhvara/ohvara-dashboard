// P1235 — Athena's data, whether her panel is open, and talking. Only for people she is switched on for; everyone else sees no
// button, and the server refuses them anyway. Pictures and the look check use athenaScenes1235.js (?a1235=<scene>).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ATHENA35, loadVoice } from '../hooks/athenaReal1235'
import { useAdminTeam, useDataSource } from './data'
import { sceneApi, sceneName } from './athenaScenes1235'

const shared = first => { let v = first; const subs = new Set(); return { get: () => v, put: p => { v = { ...v, ...p }; subs.forEach(f => f()) }, sub: f => { subs.add(f); return () => subs.delete(f) } } }
const useShared = s => useSyncExternalStore(s.sub, s.get, s.get)
const ui = shared({ open: false })
const store = shared({ key: null, data: null, ready: false })
export const openAthena35 = () => ui.put({ open: true })
export const closeAthena35 = () => ui.put({ open: false })
export const useAthena35Ui = () => useShared(ui)

export function useAthena35() {
  const real = useDataSource() === 'real'; const scene = real ? null : sceneName()   // scripted chats only ever show on the sample portal
  const admin = useAdminTeam()
  const api = admin ? null : scene ? sceneApi(scene) : real ? ATHENA35 : null
  const key = api ? (scene ? 'scene' : 'real') : null
  const s = useShared(store)
  // Off, not set up yet, or no connection: no button, nothing said.
  const reload = useCallback(() => (api ? api.home().then(data => store.put({ key, data, ready: true }), () => store.put(store.get().key === key && store.get().data ? { ready: true } : { key, data: null, ready: true })) : Promise.resolve()), [api, key])
  useEffect(() => { if (key && store.get().key !== key) { store.put({ key, data: null, ready: false }); reload() } }, [key, reload])
  const data = s.key === key ? s.data : null
  return { on: !!data?.on, ready: !api || (s.key === key && s.ready), api, data, reload, real: key === 'real' }
}

// Talking: tap once, talk back and forth, cut in any time, until they stop. The words shown are what was just said.
const QUIET = { on: false, state: 'off', lines: [] }
export function useTalk35(a, { page, note, onEnd }) {
  const [t, setT] = useState(QUIET)
  const now = useRef(null); const end = useRef(onEnd); useEffect(() => { end.current = onEnd })
  const { api, reload } = a
  const stop = useCallback(() => {
    const c = now.current; if (!c) return
    now.current = null; setT(QUIET)
    try { c.client?.stopCall() } catch { /* already closed */ }
    if (c.id) api.hangUp(c.id).catch(() => {})
    end.current?.()
  }, [api])
  const start = useCallback(async () => {
    if (now.current) return
    const c = {}; now.current = c; const since = new Date().toISOString(); setT({ on: true, state: 'wait', lines: [], since })
    try {
      if (api.scene) { setT({ on: true, state: 'hear', lines: api.scene.lines, since }); return }
      const [r, client] = await Promise.all([api.talk(page), loadVoice()])
      if (now.current !== c) { api.hangUp(r.id).catch(() => {}); return }   // they stopped while it was connecting
      c.id = r.id; c.client = client
      const put = p => { if (now.current === c) setT(v => ({ ...v, ...p })) }
      client.on('call_started', () => put({ state: 'hear' })); client.on('agent_start_talking', () => put({ state: 'say' })); client.on('agent_stop_talking', () => put({ state: 'hear' }))
      client.on('update', u => put({ lines: (u.transcript || []).slice(-2).map(x => ({ you: x.role === 'user', text: x.content })) }))
      client.on('call_ended', () => { if (now.current === c) stop() })
      client.on('error', () => { if (now.current === c) { stop(); note.bad('Talking stopped. Tap the microphone to try again, or type.') } })
      await client.startCall({ accessToken: r.token })
    } catch (e) {
      if (now.current !== c) return
      stop(); note.bad(/permission|denied|NotAllowed|NotFound/i.test(`${e?.name} ${e?.message}`) ? 'I can’t hear you: the microphone is off for this app. Turn it on in your browser or phone settings.' : e.message || 'Talking didn’t start. Try again.')
    }
  }, [api, page, note, stop])
  useEffect(() => { if (!t.on || !a.real) return undefined; const i = setInterval(reload, 2500); return () => clearInterval(i) }, [t.on, a.real, reload])
  useEffect(() => () => stop(), [stop])
  return { ...t, start, stop }
}
