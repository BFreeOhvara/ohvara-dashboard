import { useEffect, useRef, useState } from 'react'
import { PhoneCall, Pause, Play, Square, PhoneOff, CalendarClock, Ban, BadgeCheck, Gauge, TriangleAlert, ExternalLink, Smartphone, Clock3, CircleAlert } from 'lucide-react'
import { Chip, useNote, Seg } from './kit'
import { useDialerSide, useDataSource, useSampleSettings, useDeedstone } from './data'
import { CellVerify } from './DeedstonePhone'
import { shown } from '../lib/deedstoneCall'
import { ZonePanel } from './DialerZones'
import { useZones } from './useZones'
import { DEFAULT_TIMEZONE } from '../lib/timezones.js'
import { OutcomePrompt } from './LeadOutcome'
import { paths } from './paths'
import { isNativeApp, openExternal, webUrl } from '../lib/native'
import { NATIVE_BILLING_TEXT } from '../components/native/NativeBillingNote'
import { leadTypeLabel } from '../lib/reactivation.js'
import { MODES, MODE_HINT, priceLine, usageOf, usageBanner, sessionWords, startBlock, talkTime, usd, hours, shortDay, NO_CELL, NO_PRESS, DESKTOP_HINT } from '../lib/dialer.js'
import './dialer1130.css'

// P1130 (Brayden, Dec 6) — the Dialer. "An agent who just turns the leads on, and we call them... once we get a pickup,
// they just connect through... they don't have to manually type any numbers in." P1137: two lines at once (admin setting; agents never see it), the
// first person to pick up is connected and the other line is cancelled. Start dialing:
// in the phone app their phone dials in (call-through, like team calls); on a computer (P1139) we ring their verified
// cell once (P1143: a recorded "Press 1 to start dialing", and nothing is dialed until they press 1, so a voicemail
// never gets a lead; the headset mode is gone). P1139: no verified cell = a red "Connect your phone number" with the connect box, and no dialing. Machines and no-answers are skipped; a person who picks up is connected at once with their card on
// screen. After each call: No answer / Follow up / Not interested / Sold (the P1126 words and Sold flow), then the next
// call starts. Pause and Stop always show. The add-on: $99/mo ($79 team), 25 hours of open sessions a month, extra
// time $5 an hour billed at month end, no setup fee, cancel any time. Usage warnings at 80% and 100% (banner here and
// on every page, plus push and email; never a text).

const OUT = [['no_answer', 'No answer', PhoneOff], ['follow_up', 'Follow up', CalendarClock], ['not_interested', 'Not interested', Ban], ['sold', 'Sold', BadgeCheck]]
const fmtPhone = p => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p || '' }
const money0 = c => `$${Math.round((c || 0) / 100).toLocaleString('en-US')}`
const asLead = c => {
  const [first, ...rest] = String(c.name || 'Your lead').trim().split(/\s+/)
  return { id: c.lead_id, first_name: first, last_name: rest.join(' '), phone: c.phone, state: c.state, city: '', hot: true, stage: 'hot', product: c.lead_type }
}

// The 80% / 100% banner (DialerPage shows it at the top; the frames show it on every page through DialerUsageBanner).
export function DialerUsageBanner({ phone = false, data: given }) {
  const side = useDialerSide()
  const own = side.useDialer()
  const d = given || own.data
  const b = d ? usageBanner(d.usage, d.subscription) : null
  if (!b) return null
  return (
    <section className={`dl-usage is-${b.level}${phone ? ' is-phone' : ''}`} role="status" data-testid="dialer-usage">
      <Gauge size={18} aria-hidden="true" />
      <span className="dl-usage-t"><b>{b.title}</b><small>{b.line}</small></span>
    </section>
  )
}

function Meter({ d }) {
  const u = usageOf(d.usage)
  return (
    <div className={`dl-meter is-${u.level}`} aria-label={`Dialer time: ${u.line}`}>
      <span className="dl-meter-l"><Clock3 size={15} aria-hidden="true" /><b className="tp-num">{u.line}</b></span>
      <span className="dl-meter-bar" role="progressbar" aria-valuenow={Math.min(100, u.pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.min(100, u.pct)}%` }} /></span>
      {u.extraMin > 0 && <small>{hours(u.extraMin)} extra hours so far, billed at month end</small>}
    </div>
  )
}

function Stats({ d }) {
  const row = (label, s = {}) => (
    <div className="dl-stats-row">
      <span>{label}</span>
      <dl>
        {[['Dials', s.dials], ['Connects', s.connects], ['Talk time', talkTime(s.talk_secs)], ['Sold', s.sold]].map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd className="tp-num">{typeof v === 'number' ? v.toLocaleString('en-US') : v || '0'}</dd></div>
        ))}
      </dl>
    </div>
  )
  return <section className="fx-tile dl-stats" aria-label="Dialer numbers">{row('Today', d.today)}{row('Last 30 days', d.month)}</section>
}

function Offer({ d, rx }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    try { await rx.subscribe(); note(rx.source === 'sample' ? 'Dialer added. Sample only, nothing was charged' : 'Dialer added') }
    catch (e) { note(e.message) } finally { setBusy(false) }
  }
  const p = d.price || {}
  return (
    <section className="fx-tile dl-offer" aria-label="Add the Dialer">
      <header><PhoneCall size={18} aria-hidden="true" /><b>Add the Dialer</b>{p.team && <Chip tone="sage">Team price</Chip>}</header>
      <p className="dl-big"><span className="tp-money">{money0(p.cents ?? 9900)}</span><small>/mo</small></p>
      <p>Turn your leads on and we call them for you, two at a time. Machines and no-answers are skipped. The first person who picks up is on the line with you, their details on your screen. No typing numbers.</p>
      <ul className="dl-list">
        <li>{hours(p.included_minutes ?? 1500)} hours of dialing a month (the time your Dialer is on)</li>
        <li>Extra time <span className="tp-money">{usd(p.overage_cents_per_hour ?? 500)}</span> an hour, billed at month end</li>
        <li>No setup fee. Cancel any time</li>
        <li>People you reach on the Dialer are never charged the per-appointment price</li>
      </ul>
      {isNativeApp()
        ? <><small className="dl-fine">{NATIVE_BILLING_TEXT}</small><button type="button" className="tp-primary fx-accent" onClick={() => openExternal(webUrl(paths.dialer()))}><ExternalLink size={15} />Add it on the website</button></>
        : <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={add}>{busy ? 'Adding…' : `Add the Dialer, ${money0(p.cents ?? 9900)}/mo`}</button>}
      <small className="dl-fine">{priceLine(p)}. Charged to your card on file today, then monthly.</small>
    </section>
  )
}

// P1139 (Brayden, Dec 9): no verified cell, no dialing. Red, with the connect box right here (same box as Settings).
function ConnectCell({ onDone }) {
  const me = useDeedstone().usePhone()
  return (
    <section className="ds-need" role="alert" aria-label="Connect your phone number" data-testid="dialer-no-cell">
      <p className="ds-need-h"><CircleAlert size={18} aria-hidden="true" />{NO_CELL}</p>
      <p className="ds-hint">On a computer we ring this phone once: answer and press 1. In the phone app it dials in for you. We’ll text you a 6-digit code.</p>
      <CellVerify me={me} onDone={onDone} />
    </section>
  )
}

function LeadCard({ c }) {
  const facts = [
    c.state, c.age ? `Age ${c.age}` : null, c.mortgage_cents ? `Mortgage ${money0(c.mortgage_cents)}` : null,
    c.lead_date ? `Lead from ${c.lead_date}` : null, c.source || null,
  ].filter(Boolean)
  return (
    <article className="dl-lead" aria-label={`On the line: ${c.name || 'your lead'}`}>
      <header>
        <b>{c.name || (c.status === 'dialing' && c.ringing > 1 ? `${c.ringing} leads` : 'Your lead')}</b>
        {c.status === 'connected' ? <Chip tone="green">On the line</Chip> : c.status === 'dialing' ? <Chip tone="blue">Ringing</Chip> : <Chip tone="apricot">Call ended</Chip>}
      </header>
      <small className="dl-lead-type">{[leadTypeLabel(c.lead_type), c.campaign].filter(Boolean).join(' · ')}</small>
      {c.phone && <a className="dl-lead-ph tp-num" href={`tel:${c.phone}`}>{fmtPhone(c.phone)}</a>}
      {facts.length > 0 && <ul className="dl-facts">{facts.map(f => <li key={f}>{f}</li>)}</ul>}
      {c.status !== 'dialing' && (
        <section className="dl-texts" aria-label="Past texts">
          <b>Past texts</b>
          {(c.texts || []).length === 0 ? <small>No texts with them yet.</small> : (
            <ul>{c.texts.map((t, i) => <li key={i} className={t.from === 'them' ? 'is-them' : 'is-us'}><small>{t.from === 'them' ? 'They said' : 'We texted'}</small>{t.body}</li>)}</ul>
          )}
        </section>
      )}
    </article>
  )
}

export default function DialerPage({ phone = false }) {
  const rx = useDialerSide()
  const source = useDataSource()
  const { data: d, loading, refresh } = rx.useDialer({ fast: true })
  const { data: settings } = useSampleSettings()
  const tz = settings?.timeZone || DEFAULT_TIMEZONE
  const z = useZones(rx, tz, d?.ready)
  const note = useNote()
  const [busy, setBusy] = useState(null)
  const [prompt, setPrompt] = useState(null) // { c, start }
  // P1143: we rang their cell and the session ended before they pressed 1 (no answer, or a voicemail): say so.
  const [missed, setMissed] = useState(false)
  const ringing = useRef(null), stopping = useRef(false)
  const sid = d?.session?.id || null, sst = d?.session?.status || null, svia = d?.session?.via || null
  useEffect(() => {
    if (sid && sst === 'ringing_agent' && svia === 'desktop') { ringing.current = sid; return }
    if (!sid && ringing.current && !stopping.current) setMissed(true)
    ringing.current = null
    if (!sid) stopping.current = false
  }, [sid, sst, svia])
  if (loading || !d) return <section className="dl-page" aria-busy="true"><p className="dl-fine">Loading your Dialer…</p></section>
  if (d.unavailable) return <section className="dl-page"><p className="rx-note">The Dialer opens soon.</p></section>

  const run = async (k, f, done) => {
    setBusy(k)
    try { const r = await f(); if (done) note(typeof done === 'function' ? done(r) : done); return r } catch (e) { note(e.message) } finally { setBusy(null) }
  }
  const sub = d.subscription
  const has = sub && sub.status !== 'ended'
  const s = d.session
  const c = d.call
  const words = sessionWords(d, z.nextOpen)
  const block = startBlock(d, { source })
  // The phone app keeps dialing in; on a computer we ring the agent's verified cell (P1143: the only way).
  const app = isNativeApp() || phone
  const via = app ? 'app' : 'desktop'
  const start = () => run('start', async () => {
    setMissed(false); stopping.current = false
    const r = await rx.start(via)
    if (via === 'app' && r?.dial && source === 'real') window.location.href = `tel:${r.dial}`
    return r
  }, via === 'app' ? 'Your phone is dialing in' : 'Calling your cell. Answer and press 1')
  const tap = k => {
    if (!c) return
    if (k === 'no_answer') return run('next', () => rx.next(c.call_id, 'no_answer'), 'Next call starting')
    setPrompt({ c, start: k })
  }

  return (
    <section className={`dl-page${phone ? ' is-phone' : ''}`} aria-label="Dialer">
      <DialerUsageBanner data={d} phone={false} />
      {!d.cell && <ConnectCell onDone={refresh} />}
      {!has ? <Offer d={d} rx={rx} /> : <>
        <header className="dl-top">
          <div className="dl-top-l">
            <Meter d={d} />
            <span className="dl-lines"><small>Up to {d.settings?.max_tries ?? 3} tries per lead, on different days</small></span>
          </div>
          <ZonePanel z={z} tz={tz} compact={phone} />
        </header>

        <section className={`fx-tile dl-live${s ? ' is-on' : ''}`} aria-live="polite">
          {!s ? (
            <div className="dl-start">
              <p className="dl-ready"><b className="tp-num">{(d.ready || 0).toLocaleString('en-US')}</b> {d.ready === 1 ? 'person' : 'people'} ready to call now</p>
              {missed && !app && <p className="bi-err" role="alert" data-testid="dialer-no-press"><TriangleAlert size={15} aria-hidden="true" />{NO_PRESS}</p>}
              <p className="dl-fine">{via === 'app' ? 'Your phone dials in and we connect you. You don’t answer anything.' : DESKTOP_HINT(d.cell ? shown(d.cell) : '')}</p>
              {!block && d.ready === 0 && <p className="dl-nobody" role="status">No one on your list can be called right now.{z.nextOpen ? ` ${z.nextOpen}.` : ''}</p>}
              {block && block !== NO_CELL && <p className="bi-err" role="status"><TriangleAlert size={15} aria-hidden="true" />{block}</p>}
              <button type="button" className="tp-primary fx-accent dl-go" disabled={!!block || busy === 'start'} onClick={start}>
                {via === 'app' ? <Smartphone size={18} aria-hidden="true" /> : <PhoneCall size={18} aria-hidden="true" />}{busy === 'start' ? 'Starting…' : 'Start dialing'}
              </button>
            </div>
          ) : <>
            <div className="dl-state">
              <Chip tone={words?.tone || 'blue'}>{s.status === 'paused' ? 'Paused' : s.status === 'live' ? 'Dialing' : 'Connecting'}</Chip>
              <span><b>{words?.title}</b><small>{words?.line}</small></span>
            </div>
            {s.status === 'dial_wait' && s.dial && <a className="tp-btn ov-ghost dl-dialin" href={`tel:${s.dial}`}><Smartphone size={15} aria-hidden="true" />Dial in again</a>}
            {c && <LeadCard c={c} />}
            {c && c.status !== 'dialing' && (
              <div className="dl-out" role="group" aria-label="How did it go?">
                {OUT.map(([k, label, Icon]) => (
                  <button key={k} type="button" className="tp-btn ov-ghost" data-result={k} disabled={!!busy} onClick={() => tap(k)}><Icon size={15} aria-hidden="true" />{label}</button>
                ))}
              </div>
            )}
            {/* Pause and Stop always show while the Dialer is on. */}
            <div className="dl-ctl">
              {s.status === 'paused'
                ? <button type="button" className="tp-btn ov-ghost" disabled={!!busy} onClick={() => run('resume', rx.resume, 'Dialing again')}><Play size={15} aria-hidden="true" />Resume</button>
                : <button type="button" className="tp-btn ov-ghost" disabled={!!busy || s.status !== 'live'} onClick={() => run('pause', rx.pause, 'Paused. Nobody new is dialed')}><Pause size={15} aria-hidden="true" />Pause</button>}
              <button type="button" className="tp-btn ov-ghost dl-stop" disabled={busy === 'stop'} onClick={() => { stopping.current = true; run('stop', rx.stop, 'Dialer stopped') }}><Square size={15} aria-hidden="true" />Stop</button>
            </div>
          </>}
        </section>

        <section className="fx-tile dl-camps" aria-label="Campaigns the Dialer calls">
          <b>Campaigns</b>
          <small>Switch a campaign to Dialer or Both on your Leads page to have us call it.</small>
          <ul>{(d.campaigns || []).map(x => <li key={x.id}><span>{x.name}</span><Chip tone={x.mode === 'texts' ? 'stone' : 'blue'}>{MODES.find(([k]) => k === x.mode)?.[1] || 'Texts'}</Chip></li>)}</ul>
        </section>

        <Stats d={d} />
        <ManageDialer d={d} rx={rx} />
      </>}
      {prompt && (
        <OutcomePrompt lead={asLead(prompt.c)} start={prompt.start} onClose={() => setPrompt(null)}
          onSaved={() => { const cc = prompt.c, k = prompt.start; setPrompt(null); run('next', () => rx.next(cc.call_id, k), 'Saved. Next call starting') }} />
      )}
    </section>
  )
}

function ManageDialer({ d, rx }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const sub = d.subscription
  const go = async f => { setBusy(true); try { await f() } catch (e) { note(e.message) } finally { setBusy(false) } }
  return (
    <section className="dl-manage" aria-label="Your Dialer plan">
      <small>Dialer · <span className="tp-money">{money0(sub.price_cents)}</span>/mo · renews {shortDay(sub.period_end)}</small>
      {sub.status === 'canceling'
        ? <><small>Ends {shortDay(sub.cancel_at)}. Dialer campaigns go back to texts then.</small><button type="button" className="tp-btn ov-ghost sm" disabled={busy} onClick={() => go(async () => { await rx.subscribe(); note('Your Dialer stays on') })}>Keep the Dialer</button></>
        : sub.status === 'past_due' ? <small className="bi-err">Payment didn’t go through. Update your card in Billing.</small>
        : !isNativeApp() && <button type="button" className="tp-btn ov-ghost sm" disabled={busy} onClick={() => go(async () => { await rx.cancel(); note(`Cancelled. It stays on until ${shortDay(sub.period_end)}`) })}>Cancel the Dialer</button>}
    </section>
  )
}

// The Texts / Dialer / Both switch on each campaign card (Reactivate.jsx ListCard).
export function ModeSwitch({ list, rx }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const pick = async mode => {
    if (mode === (list.mode || 'texts')) return
    setBusy(true)
    try { await rx.setMode(list.id, mode); note(mode === 'texts' ? 'Texts only now' : mode === 'dialer' ? 'Dialer on. Open the Dialer to start calling' : 'Texts and Dialer on') }
    catch (e) { note(e.code === 'no_dialer' ? 'Add the Dialer first. Open the Dialer to add it' : e.message) } finally { setBusy(false) }
  }
  if (!rx.setMode) return null
  return (
    <div className="dl-mode" title={MODE_HINT[list.mode || 'texts']}>
      <Seg role="radiogroup" options={MODES.map(([key, label]) => ({ key, label, title: MODE_HINT[key] }))} value={list.mode || 'texts'} onChange={busy ? () => {} : pick} label={`How we reach ${list.name}`} />
    </div>
  )
}
