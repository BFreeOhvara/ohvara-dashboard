import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, PhoneCall, Smartphone, TriangleAlert } from 'lucide-react'
import { useDialerSide, useDataSource, useSampleSettings } from '../data'
import { Switch, useNote } from '../kit'
import { DialerBody, TAKEN_OVER } from '../Dialer'
import { ZonePanel } from '../DialerZones'
import { useZones } from '../useZones'
import { useLiveSwitch, backOnWords } from '../liveSwitch'
import { LiveSwitchMenu } from '../LiveToggle'
import { useProducts } from '../useProducts'
import { hoursWords, transfersToday } from '../hotList1181'
import { isNativeApp } from '../../lib/native'
import { shown } from '../../lib/deedstoneCall'
import { DESKTOP_HINT, NO_PRESS, hours, startBlock, talkTime, usageOf } from '../../lib/dialer.js'
import { todayRow } from '../outreachLogic1212'
import { DEFAULT_TIMEZONE } from '../../lib/timezones.js'
import { beside } from './beside'

// P1293 — calling, in the one place it lives: beside the leads on a computer, on top of them on a phone. "Start calling" is the page's blue
// button. The Dialer itself is today's (Dialer.jsx): ringing their cell, dialing, the person on the line, pause, stop and the result after a
// call are all its own. Only what shows before it starts is new: who's ready, the button, the hours left. Calling hours and the numbers are
// one tap down. Live transfers ring the same phone, so their switch is here too.
export default function Calling({ phone, focus, leads }) {
  const rx = useDialerSide(), dial = rx.useDialer(), { data: d } = dial, source = useDataSource(), { data: settings } = useSampleSettings(), tz = settings?.timeZone || DEFAULT_TIMEZONE, z = useZones(rx, tz, d?.ready)
  const { has } = useProducts(), note = useNote(), [busy, setBusy] = useState(false), [missed, setMissed] = useState(false), [more, setMore] = useState(false), go = useRef(null), box = useRef(null), rang = useRef(null), stopped = useRef(false)
  const s = d?.session || null, plan = !!d?.subscription && d.subscription.status !== 'ended', idle = !!d && !d.unavailable && plan && !!d.cell && !s
  // Their phone rang and nobody pressed 1 (stopping it themself doesn't count).
  useEffect(() => {
    if (s?.id && s.status === 'ringing_agent' && s.via === 'desktop') { rang.current = s.id; return }
    if (!s?.id && rang.current && !stopped.current) setMissed(true)
    rang.current = null; if (!s?.id) stopped.current = false
  }, [s?.id, s?.status, s?.via])
  useEffect(() => { if (focus) { go.current?.focus({ preventScroll: true }); if (phone) box.current?.scrollIntoView({ block: 'nearest' }) } }, [focus, phone, idle])
  if (!d) return null
  const via = isNativeApp() || phone ? 'app' : 'desktop', block = startBlock(d, { source }), ready = d.ready || 0, u = usageOf(d.usage), left = Math.max(0, (d.usage?.included || 0) - (d.usage?.minutes || 0))
  const start = async () => {
    setBusy(true); setMissed(false); stopped.current = false
    try { const r = await rx.start(via); if (via === 'app' && r?.dial && source === 'real') window.location.href = `tel:${r.dial}`; note(via === 'app' ? 'Your phone is dialing in' : 'Calling your cell. Answer and press 1') } catch (e) { note.bad(e.message) } finally { setBusy(false) }
  }
  const hint = !ready ? null : via === 'app' ? 'Your phone dials in and we connect you.' : DESKTOP_HINT(shown(d.cell)), next = z.nextPerson, bad = [missed && via === 'desktop' && NO_PRESS, d.taken_over && TAKEN_OVER, block].filter(Boolean)
  const meter = <div className={`nw-meter is-${u.level}`} title={u.line}><span><b className="tp-num">{hours(left)}</b> hours of calling left this week</span><i aria-hidden="true"><em style={{ width: `${Math.min(100, u.pct)}%` }} /></i></div>
  return (
    <section className={`fx-tile nw-card nw-calling${s ? ' is-on' : ''}`} aria-label="Calling" ref={box} data-calling={s ? 'on' : idle ? 'idle' : 'setup'} onClickCapture={e => { if (e.target.closest('[data-ctl="stop"]')) stopped.current = true }}>
      {idle && (
        <div className="nw-go" data-phase="ready">
          <p className="nw-ready"><b className="tp-num">{ready.toLocaleString('en-US')}</b><span>{!phone && (ready === 1 ? 'person ' : 'people ')}ready to call</span></p>
          {bad.map(t => <p key={t} className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />{t}</p>)}
          <button type="button" ref={go} className="tp-primary fx-accent nw-b is-lg is-wide" disabled={!!block || !ready || busy} onClick={start} data-start-calling>{via === 'app' ? <Smartphone size={18} aria-hidden="true" /> : <PhoneCall size={18} aria-hidden="true" />}{busy ? 'Starting…' : 'Start calling'}</button>
          {hint && !phone && <p className="nw-hint">{hint}</p>}
          {!ready && !block && <p className="nw-hint" role="status">{next ? <><b>{next.when}.</b> {next.why}</> : 'Nobody on your lists can be called right now.'}{!next && z.nextOpen ? ` ${z.nextOpen}.` : ''}</p>}
          {!phone && meter}
        </div>
      )}
      <div className="nw-dialer"><DialerBody phone={phone} dial={dial} embedded /></div>
      {has('leads') && !s && <Live leads={leads} />}
      {idle && <>
        <button type="button" className="nw-fold" aria-expanded={more} onClick={() => setMore(v => !v)} data-calling-more><span className="tp-grow">Calling hours and today’s numbers</span><ChevronDown size={16} aria-hidden="true" /></button>
        {more && <div className="nw-calling-more">
          {phone && <>{hint && <p className="nw-hint">{hint}</p>}{meter}</>}
          <dl className="nw-nums">{todayRow(d).map(x => <div key={x.k}><dt>{x.label}</dt><dd className="tp-num">{x.v}</dd></div>)}</dl>
          <p className="nw-hint">Last 30 days: {(d.month?.dials || 0).toLocaleString('en-US')} calls, {d.month?.connects || 0} answered, {talkTime(d.month?.talk_secs)} of talking, {d.month?.sold || 0} sold.</p>
          <ZonePanel z={z} tz={tz} compact />
          {has('leads') && <p className="nw-hint">Live transfers ring you {hoursWords(settings?.week) || 'in the hours you pick'}. <Link to="/settings">Change your hours</Link></p>}
        </div>}
      </>}
    </section>
  )
}

// Live transfers: on or off, and what today brought. Tapping the words has the choices ("Off for 1 hour").
function Live({ leads = [] }) {
  const sw = useLiveSwitch(), note = useNote(), { data: settings } = useSampleSettings(), [at, setAt] = useState(null), [open, setOpen] = useState(false), today = transfersToday(leads)
  const set = async v => { const err = await sw.set(v, null); if (err) note.bad(err); else note(v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead') }
  const line = sw.on ? (today.total > 0 ? `${today.answered} of ${today.total} answered today` : 'They ring your phone') : sw.offUntil ? backOnWords(sw.offUntil, settings?.timeZone) : 'We book callers on your calendar instead'
  return (
    <div className="nw-live" data-live={sw.on ? 'on' : 'off'}>
      <button type="button" className="nw-live-t" aria-haspopup="dialog" onClick={e => { setAt(beside(e, 'under')); setOpen(true) }}><b>Live transfers {sw.on ? 'on' : 'off'}</b><small>{line}</small></button>
      <Switch on={sw.on} label="Taking live transfers" onChange={set} />
      {createPortal(<LiveSwitchMenu open={open} onClose={() => setOpen(false)} at={at} />, document.body)}
    </div>
  )
}
