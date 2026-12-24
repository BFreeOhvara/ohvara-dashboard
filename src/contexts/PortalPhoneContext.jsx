import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { useRecoveryConfig } from '../hooks/useRecoveryConfig'
import { useStartCall } from '../hooks/usePolicies'
import { useCarriers } from '../hooks/useCarriers'
import { invokeCallerId } from '../lib/callerId'
import { connectVoice, micState, askForMic } from '../lib/voiceDevice'
import { bookingCarrier } from '../lib/carriers'
import { fullName } from '../lib/policyFormat'
import { everyoneGone } from '../lib/portalPhone'
import { DEFAULT_TIMEZONE } from '../lib/timezones'
import { canStartCall, tooEarlyText, unlockAt } from '../lib/fulfillmentDay'
import { ErrorToast } from '../components/shared/ErrorToast'
import { PortalPhone } from '../components/fulfillment/PortalPhone'
import { PhoneCall } from '../components/fulfillment/phone/PhoneCall'
import { useIsPhone } from '../hooks/usePhoneLayout'
import { PhoneContext } from './portalPhone'
import { isNativeApp } from '../lib/native'

// Prompt 751 — the pop-up phone. One call at a time, owned here (above the
// routes, so it stays up while the rep moves between pages). "Call client"
// opens it: the rep's browser joins the policy's Twilio conference, then the
// client is rung. While recovery_config.voice_live is off it opens as a
// preview and Call client keeps its old path.
//
// mode: preview | mic (asking for the microphone) | connecting | call | result
// Prompt 773 — a rep on a phone (under 768px) gets the phone layout's call
// screen: full screen, minimize to a red bar above the tab bar, the result as
// a bottom sheet. Same calls and same Twilio logic (PortalPhone `phone`).

export function PortalPhoneProvider({ children, voice = connectVoice }) {
  const { profile } = useAuth()
  const can = profile?.role === 'fulfillment' || profile?.role === 'admin'
  const onPhone = useIsPhone() && profile?.role === 'fulfillment'
  const { data: cfg } = useRecoveryConfig({ enabled: can })
  const voiceLive = !!cfg?.voice_live
  const tz = profile?.timezone || DEFAULT_TIMEZONE
  const [note, setNote] = useState(null)    // { id, text } — the toast
  const toast = useCallback(text => setNote({ id: Date.now(), text }), [])
  const { data: carriers } = useCarriers({ enabled: !!profile && profile.role !== 'recruit' })
  const startCall = useStartCall()
  const qc = useQueryClient()

  const [s, setS] = useState(null)          // { p, mode, collapsed, joinedAt, endedAt }
  const [muted, setMuted] = useState(false)
  const [answered, setAnswered] = useState(false)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [devices, setDevices] = useState(null)
  const [ignore, setIgnore] = useState(() => new Set())   // legs from earlier calls on this policy
  const line = useRef(null)
  const ended = useRef(false)

  const p = s?.p || null
  const carrier = bookingCarrier(carriers, p)
  const names = useMemo(() => ({ client: p ? fullName(p) : '', carrier: carrier?.name || p?.current_carrier || p?.carrier_name || 'Carrier' }), [p, carrier])

  const legsQ = useQuery({
    queryKey: ['voice-legs', p?.id],
    enabled: !!p && (s.mode === 'call' || s.mode === 'connecting'),
    refetchInterval: 1500,
    queryFn: async () => {
      const { data, error: e } = await supabase.from('fulfillment_voice_legs')
        .select('call_sid, party, status, on_hold, hold_since, started_at, answered_at, ended_at')
        .eq('policy_id', p.id).order('started_at')
      if (e) throw e
      return data
    },
  })
  const legs = useMemo(() => (legsQ.data || []).filter(l => !ignore.has(l.call_sid)), [legsQ.data, ignore])

  const finish = useCallback(() => {
    if (ended.current) return
    ended.current = true
    line.current?.hangUp()
    line.current?.destroy()
    line.current = null
    setMuted(false)
    setDevices(null)
    setS(x => (x ? { ...x, mode: 'result', collapsed: false, endedAt: Date.now() } : x))
    qc.invalidateQueries({ queryKey: ['policies'] })
  }, [qc])

  const send = useCallback(async (action, extra) => {
    if (!p) return
    setBusy(action)
    setError(null)
    try {
      await invokeCallerId('fulfillment-call', { policy_id: p.id, action, ...extra })
      await legsQ.refetch()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
  }, [p, legsQ])

  const start = useCallback(async pol => {
    ended.current = false
    setS(x => ({ ...x, mode: 'connecting' }))
    try {
      const { data: prior } = await supabase.from('fulfillment_voice_legs').select('call_sid').eq('policy_id', pol.id)
      setIgnore(new Set((prior || []).map(r => r.call_sid)))
      await startCall.mutateAsync(pol.id)        // the call goes live (timeline, counts, "On a call")
      line.current = await voice({
        policyId: pol.id,
        onAccept: () => {
          setS(x => (x ? { ...x, mode: 'call', joinedAt: Date.now() } : x))
          setDevices(line.current?.devices() || null)
          invokeCallerId('fulfillment-call', { policy_id: pol.id, action: 'ring_client' })
            .catch(e => setError(e.message))
            .finally(() => qc.invalidateQueries({ queryKey: ['voice-legs', pol.id] }))
        },
        onEnd: () => finish(),
        onError: e => setError(e?.message || 'The call had a problem.'),
      })
    } catch (e) {
      // P756 — the server said it's too early: no call happened, close the phone.
      if (e.tooEarly) { setS(null); toast(tooEarlyText(e.opensAt, tz)); return }
      setError(e.message || 'Couldn\'t start the call.')
      setS(x => (x ? { ...x, mode: 'result', endedAt: Date.now() } : x))
    }
  }, [startCall, voice, finish, qc, toast, tz])

  // Everyone hung up: end the conference and ask how it went.
  useEffect(() => {
    if (s?.mode === 'call' && everyoneGone(legs)) {
      invokeCallerId('fulfillment-call', { policy_id: s.p.id, action: 'end_all' }).catch(() => {})
      finish()
    }
  }, [s, legs, finish])

  const open = useCallback(async pol => {
    if (!can || !pol) return false
    // A call is already up (this one or another): just bring the phone back.
    if (s && s.mode !== 'preview') { setS(x => ({ ...x, collapsed: false })); return s.p.id === pol.id }
    setError(null)
    setAnswered(false)
    if (!voiceLive) { setS({ p: pol, mode: 'preview', collapsed: false }); return true }
    // P756 — Call client opens 5 minutes before the call.
    if (!canStartCall(pol, Date.now(), tz)) { toast(tooEarlyText(unlockAt(pol), tz)); return false }
    setS({ p: pol, mode: 'connecting', collapsed: false })
    if ((await micState()) !== 'granted') { setS({ p: pol, mode: 'mic', collapsed: false }); return true }
    start(pol)
    return true
  }, [can, s, voiceLive, start, toast, tz])

  const allowMic = useCallback(async () => {
    try { await askForMic(); start(s.p) } catch {
      setError(isNativeApp()
        ? 'Ohvara can’t use the microphone. Turn it on in your phone’s Settings → Ohvara, then try again.'
        : 'Your browser blocked the microphone. Allow it from the address bar, then try again.')
    }
  }, [s, start])

  const press = useCallback(async (act, extra) => {
    if (!act) return
    if (act === 'mute') { const on = !muted; line.current?.mute(on); setMuted(on); return }
    if (act === 'swap' || act === 'merge') setAnswered(true)
    if (act === 'ring_client' && legs.some(l => l.party === 'carrier' && l.status === 'live')) setAnswered(true)
    if (act === 'end_all') { await send('end_all'); finish(); return }
    await send(act, extra)
  }, [muted, legs, send, finish])

  const pickDevice = useCallback(async (kind, id) => {
    try { await (kind === 'input' ? line.current?.setInput(id) : line.current?.setOutput(id)) } catch { setError("Couldn't switch to that device.") }
    setDevices(line.current?.devices() || null)
  }, [])

  const close = useCallback(() => { setS(null); setError(null); setAnswered(false) }, [])
  const collapse = useCallback(on => setS(x => (x ? { ...x, collapsed: on } : x)), [])

  // Prompt 775 — in the phone app the screen stays on during a call, and if
  // the app went to the background (phone locked, another app opened) the rep
  // is told on return: iPhone stops the app's microphone in the background,
  // so the call may have dropped. Native calling (CallKit) is the later fix.
  const inCall = s?.mode === 'call'
  useEffect(() => {
    if (!isNativeApp()) return undefined
    import('@capacitor-community/keep-awake')
      .then(({ KeepAwake }) => (inCall ? KeepAwake.keepAwake() : KeepAwake.allowSleep()))
      .catch(() => {})
    if (!inCall) return undefined
    let off = null
    let gone = false
    let left = false
    import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) { left = true; return }
      if (left) { left = false; toast('Ohvara was in the background. If the call dropped, ring them again.') }
    })).then(h => { if (gone) h.remove(); else off = h }).catch(() => {})
    return () => { gone = true; off?.remove?.() }
  }, [inCall, toast])

  // Leaving the portal (sign out) drops the line.
  useEffect(() => { if (!can && line.current) finish() }, [can, finish])
  useEffect(() => () => { line.current?.destroy() }, [])

  const show = useCallback(() => setS(x => (x ? { ...x, collapsed: false } : x)), [])
  const ctx = useMemo(() => ({ voiceLive, open, activeId: s && s.mode !== 'preview' ? s.p.id : null, toast, tz, show }), [voiceLive, open, s, toast, tz, show])

  return (
    <PhoneContext.Provider value={ctx}>
      {children}
      {note && <ErrorToast key={note.id} message={note.text} onDone={() => setNote(null)} />}
      {can && s && (onPhone ? (
        <PhoneCall
          s={s} names={names} legs={legs} answered={answered} muted={muted} busy={busy} error={error}
          canRingCarrier={!!carrier?.service_phone} recording={!!cfg?.recording_live} smsLive={!!cfg?.sms_live}
          onPress={press} onAllowMic={allowMic} onCollapse={collapse} onClose={close}
        />
      ) : (
        <PortalPhone
          s={s} names={names} legs={legs} answered={answered} muted={muted} busy={busy} error={error}
          canRingCarrier={!!carrier?.service_phone} devices={devices} onDevice={pickDevice}
          recording={!!cfg?.recording_live}
          onPress={press} onAllowMic={allowMic} onCollapse={collapse} onClose={close}
        />
      ))}
    </PhoneContext.Provider>
  )
}
