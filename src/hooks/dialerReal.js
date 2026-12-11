// P1130 — the Dialer, the real side (same shape as template/dialerSample.js SAMPLE_DIALER). my_dialer (migration 307) for
// the page; dialer-call for the buttons that touch the phone line; dialer_subscribe / dialer_cancel for the add-on.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const subs = new Set()
const bump = () => subs.forEach(f => f())
let sessionId = null

async function call(body) {
  const { data, error } = await supabase.functions.invoke('dialer-call', { body })
  if (error) {
    let detail = null
    try { detail = await error.context?.json?.() } catch { /* no body */ }
    const x = new Error(detail?.error || 'Couldn’t reach the Dialer. Try again.')
    x.code = detail?.code
    throw x
  }
  bump()
  return data
}
const rpc = async (fn, fallback) => {
  const { data, error } = await supabase.rpc(fn)
  if (error) { const x = new Error(error.message || fallback); x.code = error.hint || error.code; throw x }
  bump()
  return data
}

// P1139: desktop "Use this computer (headset)". dialer-call opens a 'browser' session (nothing rings); this browser then
// joins it through Twilio Voice (fulfillment-voice dialer_session). The line dropping ends the session, like hanging up.
let headset = null
async function joinHeadset(id) {
  const { connectVoice } = await import('../lib/voiceDevice')
  const done = () => {
    const h = headset
    headset = null
    h?.destroy()
    if (h && sessionId === id) call({ action: 'stop', session_id: id }).catch(() => null)
  }
  // P1143: say why the headset line ended, so a drop on an agent's computer can be traced (browser console).
  const why = kind => e => { console.warn(`[Dialer headset] ${kind}`, e?.code ?? '', e?.message ?? ''); done() }
  headset = await connectVoice({ dialerSession: id, onEnd: why('ended'), onError: why('error') })
}
async function micOk() {
  try {
    const { askForMic } = await import('../lib/voiceDevice')
    await askForMic()
  } catch {
    const x = new Error('Allow the microphone to use your headset, then try again.')
    x.code = 'mic'
    throw x
  }
}
function dropHeadset() {
  const h = headset
  headset = null
  if (h) { h.hangUp(); h.destroy() }
}

export const REAL_DIALER = {
  source: 'real',
  // fast = the Dialer page itself (every 2 s while a session is open); everywhere else once a minute (the banner).
  useDialer({ fast = false } = {}) {
    const [s, setS] = useState({ data: null, loading: true })
    const refresh = useCallback(async () => {
      const { data, error } = await supabase.rpc('my_dialer')
      // Not applied yet (migration 307) reads as "opens soon", never an error on the page.
      if (error) { setS({ data: { live: false, unavailable: true }, loading: false }); return }
      sessionId = data?.session?.id || null
      setS({ data, loading: false })
    }, [])
    useEffect(() => {
      refresh()
      subs.add(refresh)
      const t = setInterval(refresh, fast ? 2000 : 60_000)
      return () => { clearInterval(t); subs.delete(refresh) }
    }, [refresh, fast])
    return { ...s, refresh }
  },
  // P1136: calling rules + when the next waiting person can be called (migration 312). null until it's applied.
  hours: async () => { const { data, error } = await supabase.rpc('my_dialer_hours'); return error ? null : data },
  subscribe: () => rpc('dialer_subscribe', 'Couldn’t add the Dialer.'),
  cancel: () => rpc('dialer_cancel', 'Couldn’t cancel the Dialer.'),
  // via: 'app' (the phone app dials in), 'desktop' (we ring their verified cell) or 'browser' (P1139 headset).
  async start(via) {
    if (via === 'browser') await micOk()
    const r = await call({ action: 'start', via })
    sessionId = r?.session_id || sessionId
    if (via === 'browser' && r?.session_id) {
      try { await joinHeadset(r.session_id) } catch {
        dropHeadset()
        await call({ action: 'stop', session_id: r.session_id }).catch(() => null)
        throw new Error('Couldn’t connect your headset. Try again, or pick Call my phone.')
      }
    }
    return r
  },
  pause: () => call({ action: 'pause', session_id: sessionId }),
  resume: () => call({ action: 'resume', session_id: sessionId }),
  stop: () => { dropHeadset(); return call({ action: 'stop', session_id: sessionId }) },
  next: (callId, outcome) => call({ action: 'next', session_id: sessionId, ...(callId ? { call_id: callId, outcome } : {}) }),
}
