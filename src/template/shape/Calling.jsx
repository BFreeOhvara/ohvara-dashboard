import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, TriangleAlert } from 'lucide-react'
import { useDialerSide, useDataSource, useSampleSettings } from '../data'
import { useNote } from '../kit'
import { DialerBody, TAKEN_OVER } from '../Dialer'
import { ZonePanel } from '../DialerZones'
import { useZones } from '../useZones'
import { useProducts } from '../useProducts'
import { hoursWords } from '../hotList1181'
import { isNativeApp } from '../../lib/native'
import { shown } from '../../lib/deedstoneCall'
import { DESKTOP_HINT, NO_PRESS, hours, startBlock, talkTime, usageOf } from '../../lib/dialer.js'
import { todayRow } from '../outreachLogic1212'
import { DEFAULT_TIMEZONE } from '../../lib/timezones.js'
import { callTaken, useCallAsked } from './callNow'

// P1296 — calling, in the one place it lives. The button is on the bar on top (on a phone, in the middle of the bar at the bottom); it asks here
// (callNow.js) and this card starts, or says why it can't. The Dialer itself is today's (Dialer.jsx): ringing their cell, dialing, the person on
// the line, pause, stop and the result after a call. Before it starts: who's ready, the hours left, and one tap down the calling hours and the
// day's numbers. Live transfers have their own card (Live.jsx).
export default function Calling({ phone, focus }) {
  const rx = useDialerSide(), dial = rx.useDialer(), { data: d } = dial, source = useDataSource(), { data: settings } = useSampleSettings(), tz = settings?.timeZone || DEFAULT_TIMEZONE, z = useZones(rx, tz, d?.ready)
  const { has } = useProducts(), note = useNote(), asked = useCallAsked(), [missed, setMissed] = useState(false), [more, setMore] = useState(false), box = useRef(null), rang = useRef(null), stopped = useRef(false)
  const s = d?.session || null, plan = !!d?.subscription && d.subscription.status !== 'ended', idle = !!d && !d.unavailable && plan && !!d.cell && !s
  // Their phone rang and nobody pressed 1 (stopping it themself doesn't count).
  useEffect(() => {
    if (s?.id && s.status === 'ringing_agent' && s.via === 'desktop') { rang.current = s.id; return }
    if (!s?.id && rang.current && !stopped.current) setMissed(true)
    rang.current = null; if (!s?.id) stopped.current = false
  }, [s?.id, s?.status, s?.via])
  const via = isNativeApp() || phone ? 'app' : 'desktop', block = d ? startBlock(d, { source }) : null, ready = d?.ready || 0
  const start = async () => {
    setMissed(false); stopped.current = false
    try { const r = await rx.start(via); if (via === 'app' && r?.dial && source === 'real') window.location.href = `tel:${r.dial}`; note(via === 'app' ? 'Your phone is dialing in' : 'Calling your cell. Answer and press 1') } catch (e) { note.bad(e.message) }
  }
  useEffect(() => { if (focus && d) box.current?.scrollIntoView({ block: 'nearest' }) }, [focus, !!d]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!asked || !d) return; callTaken(); if (idle && !block && ready) setTimeout(start, 0) }, [asked, !!d]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null
  const u = usageOf(d.usage), left = Math.max(0, (d.usage?.included || 0) - (d.usage?.minutes || 0))
  const hint = !ready ? null : via === 'app' ? 'Your phone dials in and we connect you.' : DESKTOP_HINT(shown(d.cell)).replace(/^\w/, c => c.toUpperCase()), next = z.nextPerson, bad = [missed && via === 'desktop' && NO_PRESS, d.taken_over && TAKEN_OVER, block].filter(Boolean)
  const meter = <div className={`nw-meter is-${u.level}`} title={u.line}><span><b className="tp-num">{hours(left)}</b> of {hours(d.usage?.included || 0)} hours left this week</span><i aria-hidden="true"><em style={{ width: `${Math.min(100, u.pct)}%` }} /></i></div>
  return (
    <section className={`fx-tile nw-card nw-calling${s ? ' is-on' : ''}`} aria-label="Calling" ref={box} data-calling={s ? 'on' : idle ? 'idle' : 'setup'} onClickCapture={e => { if (e.target.closest('[data-ctl="stop"]')) stopped.current = true }}>
      {idle && (
        <div className="nw-go" data-phase="ready">
          <h2 className="nw-ready"><b className="nw-fig">{ready.toLocaleString('en-US')}</b><span>{ready === 1 ? 'person' : 'people'} ready to call</span></h2>
          {bad.map(t => <p key={t} className="bi-err" role="alert"><TriangleAlert size={15} aria-hidden="true" />{t}</p>)}
          {hint && !phone && <p className="nw-hint">{hint}</p>}
          {!ready && !block && <p className="nw-hint" role="status">{next ? <><b>{next.when}.</b> {next.why}</> : 'Nobody on your lists can be called right now.'}{!next && z.nextOpen ? ` ${z.nextOpen}.` : ''}</p>}
          {!phone && meter}
        </div>
      )}
      <div className="nw-dialer"><DialerBody phone={phone} dial={dial} embedded /></div>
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
