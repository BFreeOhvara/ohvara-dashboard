import { useEffect, useRef, useState } from 'react'
import { PhoneCall, PhoneOutgoing, Phone, Pause, Play, Square, PhoneOff, BadgeCheck, MessageSquare, ChevronDown, Gauge, TriangleAlert, ExternalLink, Smartphone, Clock3, Timer, MapPin, Check, Ear } from 'lucide-react'
import { LogoWait } from '../components/shared/Loader'
import { Chip, useNote, Seg } from './kit'
import { SheetButton } from './CallSheet1241'
import { sheetResult, useCallSheets } from './useCallSheet1241'
import { useDialerSide, useDataSource, useSampleSettings, useDeedstone, useSampleBilling } from './data'
import { CellVerify } from './DeedstonePhone'
import { sampleOnFile } from './deedstone.js'
import { phoneDigits } from './phoneMask'
import { useOptionalAuth } from '../hooks/useAuth'
import { shown } from '../lib/deedstoneCall'
import { ZonePanel } from './DialerZones'
import { useZones } from './useZones'
import { DEFAULT_TIMEZONE, inferTimezoneFromState, timezoneAbbr } from '../lib/timezones.js'
import { OutcomePrompt } from './LeadOutcome'
import { owedCall, stopNeedsResult, saveMode, callSecs, gateSub } from '../lib/dialerResult1011.js'
import { paths } from './paths'
import { isNativeApp, openExternal, webUrl } from '../lib/native'
import { NATIVE_BILLING_TEXT } from '../components/native/NativeBillingNote'
import { leadTypeLabel } from '../lib/reactivation.js'
import { TEAM } from '../hooks/teamReal'
import { listeningWords } from '../lib/team1120'
import { MODE_HINT, PLAN_NAME, TEXTS_SOON, weekCents, includesLine, extraLine, weekQuoteWords, textsOf, textsBanner, usageOf, usageBanner, sessionWords, lineWords, lineName, maskedPhone, tryWords, startBlock, talkTime, hours, shortDay, NO_CELL, VERIFY_TITLE, NO_PRESS, DESKTOP_HINT } from '../lib/dialer.js'
import { SWITCH, switchLabel } from './outreachLogic1212.js'
import './dialer1130.css'
import './p1181.css'

// P1130 (Brayden, Dec 6) — the Dialer. "An agent who just turns the leads on, and we call them... once we get a pickup,
// they just connect through... they don't have to manually type any numbers in." P1137: two lines at once (admin setting; agents never see it), the
// first person to pick up is connected and the other line is cancelled. Start dialing:
// in the phone app their phone dials in (call-through, like team calls); on a computer (P1139) we ring their verified
// cell once (P1143: a recorded "Press 1 to start dialing", and nothing is dialed until they press 1, so a voicemail
// never gets a lead; the headset mode is gone). P1139: no verified cell = no dialing; P1176: a calm "Verify your number" (or connect) card holds the box. Machines and no-answers are skipped; a person who picks up is connected at once with their card on
// screen. After each answered call: Sold / Follow up / Not interested (P1011: one locked pop-up; no-answers are logged
// on their own and never asked about), then the next call starts. Pause and Stop always show. P1157: the weekly Dialer + Text campaign plan ($149 / $129 agency / $109 our
// team), 25 dialer hours + 2,000 texts a week, extra time and texts added to the next weekly charge, no setup fee, cancel any time. Usage warnings at 80% and 100% (banner here and
// on every page, plus push and email; never a text).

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
  const b = d ? (usageBanner(d.usage, d.subscription) || (d.texting_live ? textsBanner(d.texts, d.subscription) : null)) : null
  if (!b) return null
  return (
    <section className={`dl-usage is-${b.level}${phone ? ' is-phone' : ''}`} role="status" data-testid="dialer-usage">
      <Gauge size={18} aria-hidden="true" />
      <span className="dl-usage-t"><b>{b.title}</b><small>{b.line}</small></span>
    </section>
  )
}

// P1149 (Brayden, Dec 11: "looks really bland compared to all the rest of the portal") — the hours used as a ring.
function Meter({ d, tries }) {
  const u = usageOf(d.usage)
  const pct = Math.min(100, u.pct)
  return (
    <div className={`dl-meter is-${u.level}`} aria-label={`Dialer time: ${u.line}`}>
      <span className="dl-ring" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ '--p': pct }}>
        <svg viewBox="0 0 44 44" aria-hidden="true"><circle className="dl-ring-bg" cx="22" cy="22" r="18" /><circle className="dl-ring-fg" cx="22" cy="22" r="18" pathLength="100" /></svg>
        <b className="tp-num">{pct}%</b>
      </span>
      <span className="dl-meter-t">
        <span className="dl-meter-l"><Clock3 size={14} aria-hidden="true" /><b className="tp-num">{u.line}</b></span>
        {u.extraMin > 0 && <small>{hours(u.extraMin)} extra hours so far, added to your next weekly charge</small>}
        <small className="dl-lines">{d.texting_live ? textsOf(d.texts).line : TEXTS_SOON}</small>
        <small className="dl-lines">Up to {tries} tries per lead, on different days</small>
      </span>
    </div>
  )
}

// Two bars: today against an average day of the last 30.
function MiniBars({ today, avg }) {
  const max = Math.max(today, avg, 1)
  const h = v => Math.max(3, Math.round((v / max) * 40))
  return (
    <svg className="dl-chart" viewBox="0 0 64 52" aria-hidden="true">
      <rect className="dl-bar is-avg" x="8" y={46 - h(avg)} width="18" height={h(avg)} rx="5" style={{ '--i': 0 }} />
      <rect className="dl-bar is-now" x="38" y={46 - h(today)} width="18" height={h(today)} rx="5" style={{ '--i': 1 }} />
      <line className="dl-base" x1="2" x2="62" y1="47.5" y2="47.5" />
    </svg>
  )
}
// A rate ring: connects per dial, sales per connect (last 30 days).
function MiniRing({ pct }) {
  return (
    <svg className="dl-chart is-ring" viewBox="0 0 52 52" aria-hidden="true" style={{ '--p': Math.min(100, pct) }}>
      <circle className="dl-ring-bg" cx="26" cy="26" r="20" /><circle className="dl-ring-fg" cx="26" cy="26" r="20" pathLength="100" />
      <text x="26" y="30" textAnchor="middle" className="tp-num">{pct}%</text>
    </svg>
  )
}

function Stats({ d }) {
  const t = d.today || {}, m = d.month || {}
  const avg = v => (v || 0) / 30
  const rate = (a, b) => (b > 0 ? Math.round(((a || 0) / b) * 100) : 0)
  const n = v => (v || 0).toLocaleString('en-US')
  const tiles = [
    { k: 'Dials', Icon: PhoneOutgoing, tone: 'blue', v: n(t.dials), chart: <MiniBars today={t.dials || 0} avg={avg(m.dials)} />, foot: <><b className="tp-num">{n(m.dials)}</b> in the last 30 days</>, key: 'Today vs. an average day' },
    { k: 'Connects', Icon: PhoneCall, tone: 'teal', v: n(t.connects), chart: <MiniRing pct={rate(m.connects, m.dials)} />, foot: <><b className="tp-num">{n(m.connects)}</b> in the last 30 days</>, key: 'Pick up, last 30 days' },
    { k: 'Talk time', Icon: Timer, tone: 'violet', v: talkTime(t.talk_secs), chart: <MiniBars today={t.talk_secs || 0} avg={avg(m.talk_secs)} />, foot: <><b className="tp-num">{talkTime(m.talk_secs)}</b> in the last 30 days</>, key: 'Today vs. an average day' },
    { k: 'Sold', Icon: BadgeCheck, tone: 'green', v: n(t.sold), chart: <MiniRing pct={rate(m.sold, m.connects)} />, foot: <><b className="tp-num">{n(m.sold)}</b> in the last 30 days</>, key: 'Of the people you talked to' },
  ]
  return (
    <section className="dl-stats" aria-label="Dialer numbers">
      <header className="dl-sec-h"><b>Today</b><small>Charts compare with the last 30 days</small></header>
      <div className="dl-stat-grid">
        {tiles.map((x, i) => (
          <article key={x.k} className={`fx-tile dl-stat is-${x.tone}`} style={{ '--i': i }}>
            <header><span className="dl-stat-ic"><x.Icon size={15} aria-hidden="true" /></span><span>{x.k}</span></header>
            <div className="dl-stat-b">
              <b className="dl-stat-v tp-num">{x.v}</b>
              <figure title={x.key} aria-label={x.key}>{x.chart}</figure>
            </div>
            <small className="dl-stat-f">{x.foot}</small>
          </article>
        ))}
      </div>
    </section>
  )
}

// P1011 (Brayden, Dec 19): a new agent's tap on Start did nothing (no price, no window, no error). Then: no confirm
// step. With no saved card the tap opens the payment window straight away (it shows "$149 today, then $149 every
// Saturday", so it is the confirm step). A saved card is charged by the server on the spot, with no window, so that
// agent still gets the one-line confirm. Any refusal shows right here in the card. An unverified cell never blocks
// paying: they verify it after, before their first call.
export function Offer({ d, rx }) {
  const note = useNote()
  const { data: bill } = useSampleBilling()
  const direct = !!bill?.card && !bill.card.onFile
  const [step, setStep] = useState(null) // null | 'confirm' | 'paying'
  const [quote, setQuote] = useState(null)
  const [err, setErr] = useState('')
  const p = d.price || {}
  const add = async () => {
    setStep('paying'); setErr('')
    try {
      await rx.subscribe()
      note(rx.source === 'sample' ? `${PLAN_NAME} added. Sample only, nothing was charged` : `${PLAN_NAME} added`)
      setStep(null)
    } catch (e) {
      setStep(direct ? null : 'confirm')
      if (e?.code === 'closed') note('Nothing was charged')
      else setErr(e?.message || `Couldn’t start the ${PLAN_NAME}. Try again.`)
    }
  }
  const open = () => {
    if (direct) { add(); return }
    setErr(''); setQuote(p); setStep('confirm')
    if (rx.quote) Promise.resolve().then(() => rx.quote()).then(q => { if (q) setQuote(q) }).catch(() => { /* keep the page's price */ })
  }
  const paying = step === 'paying'
  return (
    <section className="fx-tile dl-offer" aria-label={`Start ${PLAN_NAME}`}>
      <header><PhoneCall size={18} aria-hidden="true" /><b>{PLAN_NAME}</b>{(p.team || p.agency) && <Chip tone="sage">Team price</Chip>}</header>
      <p className="dl-big"><span className="tp-money">{money0(weekCents(p))}</span><small>/week</small></p>
      <p>Turn your leads on and we call them for you, two at a time. Machines and no-answers are skipped. The first person who picks up is on the line with you, their details on your screen. No typing numbers.</p>
      {/* P1011 (Brayden, Dec 19): Start sits above the line under the list, on the right of the list; the two small
          lines sit under that line on the right (the phone stacks: list, Start full width, then the lines). */}
      <div className="dl-mid">
        <ul className="dl-list">
          <li>{includesLine(p)}. Resets every week, unused time doesn’t roll over</li>
          <li>{extraLine(p)}, added to that week’s charge</li>
          <li>Uploading your own leads is included</li>
          {!d.texting_live && <li>{TEXTS_SOON}. Until then only the Dialer works</li>}
          <li>No setup fee. Cancel any time</li>
        </ul>
      {isNativeApp()
        ? <button type="button" className="tp-primary fx-accent" onClick={() => openExternal(webUrl(paths.dialer()))}><ExternalLink size={15} />Start it on the website</button>
        : step && !direct
          ? <div className="dl-confirm" data-testid="dialer-quote">
              <p className="tp-money">{weekQuoteWords(quote || p)}</p>
              <span className="dl-confirm-b">
                <button type="button" className="tp-primary fx-accent" disabled={paying} onClick={add}>{paying ? 'Opening the payment window…' : 'Confirm'}</button>
                <button type="button" className="tp-btn ov-ghost sm" disabled={paying} onClick={() => { setStep(null); setErr('') }}>Not now</button>
              </span>
            </div>
          : <button type="button" className="tp-primary fx-accent" disabled={paying} onClick={open} data-testid="dialer-start">{paying ? 'Opening the payment window…' : `Start ${PLAN_NAME}, ${money0(weekCents(p))}/week`}</button>}
      </div>
      <span className="dl-go-l">
          {isNativeApp() && <small className="dl-fine">{NATIVE_BILLING_TEXT}</small>}
          {!isNativeApp() && !d.cell && <small className="dl-fine" data-testid="dialer-cell-later">Your cell doesn’t need to be verified to pay. Verify it after, before your first call.</small>}
          {!isNativeApp() && <small className="dl-fine">You pay right here today, then every week on the same day. Your card is saved for the weekly renewal.</small>}
      </span>
      {err && <p className="ds-err" role="alert" data-testid="dialer-offer-err">{err}</p>}
    </section>
  )
}

// P1176: the number saved at sign-up (profiles.phone), as 10 digits; '' = none on file.
function useNumberOnFile() {
  const profile = useOptionalAuth()?.profile
  const sample = useDataSource() === 'sample'
  const d = phoneDigits(sample ? sampleOnFile() : profile?.phone)
  return d.length === 10 ? d : ''
}

// P1139 (Brayden, Dec 9): no verified cell, no dialing; the box is right here (same box as Settings). P1176 (Brayden,
// Dec 14): a calm card, not red. Number on file = "Verify your number", filled in, one tap.
function ConnectCell({ onFile, onDone }) {
  const me = useDeedstone().usePhone()
  return (
    <section className="fx-tile ds-need" aria-label={onFile ? VERIFY_TITLE : 'Connect your phone number'} data-testid="dialer-no-cell">
      <p className="ds-need-h"><Smartphone size={18} aria-hidden="true" />{onFile ? VERIFY_TITLE : NO_CELL}</p>
      <p className="ds-hint">On a computer we ring this phone once: answer and press 1. In the phone app it dials in for you. We’ll text you a 6-digit code.</p>
      {!me.loading && <CellVerify me={me} onFile={onFile} onDone={onDone} />}
    </section>
  )
}

const initials = n => String(n || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '·'
const mmss = s => { const x = Math.max(0, Math.floor(s)); const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), r = x % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(r).padStart(2, '0')}` }
// Ticks once a second while `on` (the call timer and the lead's local time).
function useTick(on) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [on])
  return now
}

// P1165: who is listening in on this call (their Team Leader, muted). Real: dialer_listening every 3 s while connected.
// Sample: /template/dialer?listen=1 shows it.
function useListening(on) {
  const source = useDataSource()
  const [names, setNames] = useState([])
  const real = source === 'real'
  useEffect(() => {
    if (!on || !real) return undefined
    let alive = true
    const read = () => TEAM.listening().then(n => { if (alive) setNames(Array.isArray(n) ? n : []) }, () => {})
    read()
    const t = setInterval(read, 3000)
    return () => { alive = false; clearInterval(t); setNames([]) }
  }, [on, real])
  if (!on) return []
  if (!real) return new URLSearchParams(window.location.search).has('listen') ? ['Nate'] : []
  return names
}

// P1241: the call sheet already says how it went (Sold, a follow-up, not interested): saved here too, never asked twice.
// The next call waits until they close the sheet.
function UnlessSheet({ call, save, children }) {
  const { sheets, open } = useCallSheets()
  const how = sheetResult(sheets, call)
  const typing = !!how && !!open && sheets[open]?.lead_id === call.lead_id
  const saved = useRef(false); const run = useRef(save); useEffect(() => { run.current = save })
  useEffect(() => { if (how && !typing && !saved.current) { saved.current = true; run.current(how, call) } }, [how, typing, call])
  return how ? null : children
}

function LeadCard({ c, max }) {
  const talking = c.status === 'connected'
  const listening = useListening(talking)
  const now = useTick(!!c.state || talking)
  const theirTz = c.state ? inferTimezoneFromState(c.state) : null
  const local = theirTz ? `${new Date(now).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: theirTz })} ${timezoneAbbr(theirTz)}` : null
  const secs = talking && c.connected_at ? (now - Date.parse(c.connected_at)) / 1000 : null
  const facts = [
    c.age ? `Age ${c.age}` : null, c.mortgage_cents ? `Mortgage ${money0(c.mortgage_cents)}` : null,
    c.lead_date ? `Lead from ${c.lead_date}` : null, c.source || null, tryWords(c.tries, max),
  ].filter(Boolean)
  return (
    <article className={`dl-lead${talking ? ' is-talk' : ''}`} aria-label={`On the line: ${c.name || 'your lead'}`}>
      <header>
        <span className="dl-av" aria-hidden="true">{initials(c.name)}</span>
        <span className="dl-lead-who">
          <b>{c.name || 'Your lead'}</b>
          <small className="dl-lead-type">{[leadTypeLabel(c.lead_type), c.campaign].filter(Boolean).join(' · ')}</small>
        </span>
        {talking ? <Chip tone="green">On the line</Chip> : <Chip tone="apricot">Call ended</Chip>}
      </header>
      {(talking || c.connected_at) && <SheetButton lead={asLead(c)} came="dialer" onCall className="tp-btn ov-ghost dl-sheet" />}
      {talking && listening.length > 0 && (
        <p className="dl-listen" role="status" data-testid="dialer-listening"><Ear size={14} aria-hidden="true" />{listeningWords(listening)}</p>
      )}
      <dl className="dl-lead-info">
        {c.state && <div><dt><MapPin size={13} aria-hidden="true" />State</dt><dd>{c.state}</dd></div>}
        {local && <div><dt><Clock3 size={13} aria-hidden="true" />Their time</dt><dd className="tp-num">{local}</dd></div>}
        {secs != null && <div className="is-timer"><dt><Timer size={13} aria-hidden="true" />On the call</dt><dd className="tp-num" data-testid="dialer-timer">{mmss(secs)}</dd></div>}
        {c.phone && <div><dt><Phone size={13} aria-hidden="true" />Phone</dt><dd><a className="dl-lead-ph tp-num" href={`tel:${c.phone}`}>{fmtPhone(c.phone)}</a></dd></div>}
      </dl>
      {facts.length > 0 && <ul className="dl-facts">{facts.map(f => <li key={f}>{f}</li>)}</ul>}
      {/* P1011 (Dec 19): the texts with this lead start closed ("Texts with Denise (1)"); a tap opens the whole history.
          No texts: nothing shown (most Dialer leads have none). */}
      {(c.texts || []).length > 0 && (
        <details className="dl-texts" data-testid="dialer-texts">
          <summary><MessageSquare size={14} aria-hidden="true" />Texts with {String(c.name || 'them').split(/\s+/)[0]} <span className="tp-num">({c.texts.length})</span><ChevronDown size={15} className="dl-texts-chev" aria-hidden="true" /></summary>
          <ul>{c.texts.map((t, i) => <li key={i} className={t.from === 'them' ? 'is-them' : 'is-us'}><small>{t.from === 'them' ? 'They said' : 'We texted'}</small>{t.body}</li>)}</ul>
        </details>
      )}
    </article>
  )
}

// The four moments of a session, in order: we ring your phone (or your phone dials in), we dial, you're connected.
const phaseOf = (s, c) => {
  if (!s) return 'idle'
  if (s.status === 'ringing_agent' || s.status === 'dial_wait') return 'ring'
  if (c?.status === 'connected' || c?.status === 'completed') return 'talk'
  if (s.status === 'paused') return 'paused'
  return 'dial'
}
function Steps({ phase, app, phone }) {
  const at = { ring: 0, dial: 1, paused: 1, talk: 2 }[phase] ?? 0
  const list = [phone ? 'Your phone' : app ? 'Your phone dials in' : 'Ringing your phone', 'Dialing', 'Connected']
  return (
    <ol className="dl-steps" aria-label="Where the Dialer is">
      {list.map((w, i) => (
        <li key={w} className={i < at ? 'is-done' : i === at ? 'is-on' : ''} aria-current={i === at ? 'step' : undefined}>
          <i aria-hidden="true">{i < at ? <Check size={12} strokeWidth={3} /> : i + 1}</i><span>{w}</span>
        </li>
      ))}
    </ol>
  )
}
// P1182: who each line is calling right now, live (the page polls every 2 s while a session is open). The number shows
// only its last four; the full number appears on the card once someone answers.
function Lines({ list }) {
  if (!list?.length) return null
  return (
    <ul className="dl-lines-now" aria-label="Who we are calling" data-testid="dialer-lines">
      {list.map(l => {
        const [word, tone] = lineWords(l.status)
        return (
          <li key={l.call_id} className={`is-${l.status}`} data-status={l.status}>
            <span className="dl-av" aria-hidden="true">{l.name ? initials(l.name) : '?'}</span>
            <span className="dl-line-who">
              <b className={l.name ? '' : 'is-unknown'}>{lineName(l)}</b>
              <small>{l.state}{l.state && l.last4 ? ' · ' : ''}{l.last4 && <span className="tp-num">{maskedPhone(l.last4)}</span>}</small>
            </span>
            <Chip tone={tone}>{word}</Chip>
          </li>
        )
      })}
    </ul>
  )
}
// The pulsing circle while we ring the agent or the leads.
function Pulse({ Icon, count }) {
  return (
    <span className="dl-pulse" aria-hidden="true">
      <i /><i /><i />
      <span className="dl-pulse-c"><Icon size={26} />{count > 1 && <b className="tp-num">{count}</b>}</span>
    </span>
  )
}

export const TAKEN_OVER = 'Your Dialer stopped here because it was started on another device. Start it here to take it back.'

// P1212: Leads › Outreach holds one fast Dialer read for all three filters and hands it in (DialerBody dial=…), so the
// Calls view never polls twice. embedded = inside Outreach: its usage banner and campaign list are Outreach's own.
export default function DialerPage({ phone = false }) {
  const dial = useDialerSide().useDialer({ fast: true })
  return <DialerBody phone={phone} dial={dial} />
}

export function DialerBody({ phone = false, dial, embedded = false }) {
  const rx = useDialerSide()
  const source = useDataSource()
  const { data: d, loading, refresh } = dial
  const { data: settings } = useSampleSettings()
  const tz = settings?.timeZone || DEFAULT_TIMEZONE
  const z = useZones(rx, tz, d?.ready)
  const note = useNote()
  const [busy, setBusy] = useState(null)
  // P1011: gate = Stop was pressed with an answered call that has no result ({ call, then: 'stop' }); pending = the
  // answered call still owing a result after its session ended (asked for again after a reload too).
  const [gate, setGate] = useState(null)
  const [owedRow, setPending] = useState(null)
  // Calls whose result was just picked here: never asked again, even if a check raced the save.
  const [savedIds, setSavedIds] = useState([])
  // P1011 (Dec 19): the answered call owing a result, held here once seen, so the pop-up shows once and stays while
  // the session ends (End call, or a phone hung up) and the call moves from my_dialer to 'pending': no flicker.
  const [held, setHeld] = useState(null)
  // P1143: we rang their cell and the session ended before they pressed 1 (no answer, or a voicemail): say so.
  const [missed, setMissed] = useState(false)
  const onFile = useNumberOnFile()
  const ringing = useRef(null), stopping = useRef(false)
  const sid = d?.session?.id || null, sst = d?.session?.status || null, svia = d?.session?.via || null
  useEffect(() => {
    if (sid || !rx.pending) return undefined
    let on = true
    rx.pending().then(p => { if (on) setPending(p || null) }).catch(() => {})
    return () => { on = false }
  }, [sid, rx])
  useEffect(() => {
    if (sid && sst === 'ringing_agent' && svia === 'desktop') { ringing.current = sid; return }
    if (!sid && ringing.current && !stopping.current) setMissed(true)
    ringing.current = null
    if (!sid) stopping.current = false
  }, [sid, sst, svia])
  if (loading || !d) return <section className="dl-page"><LogoWait size={embedded ? 'part' : 'page'} h={260} onRetry={refresh} /></section>
  if (d.unavailable) return <section className="dl-page"><p className="rx-note">The Dialer opens soon.</p></section>

  const run = async (k, f, done) => {
    setBusy(k)
    try { const r = await f(); if (done) note(typeof done === 'function' ? done(r) : done); return r } catch (e) { note.bad(e.message) } finally { setBusy(null) }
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
  const phase = phaseOf(s, c)
  const ready = d.ready || 0
  const start = () => run('start', async () => {
    setMissed(false); stopping.current = false
    const r = await rx.start(via)
    if (via === 'app' && r?.dial && source === 'real') window.location.href = `tel:${r.dial}`
    return r
  }, via === 'app' ? 'Your phone is dialing in' : 'Calling your cell. Answer and press 1')
  // P1011: a result is picked (the in-call row or the pop-up). No answer saves at once; the others open their sheet
  // (Sold asks for the AP), which saves the lead and then calls save. Ending a call or Stop never picks one.
  const withSid = x => (x && !x.session_id && s?.id ? { ...x, session_id: s.id } : x)
  const save = (k, call) => {
    const mode = saveMode(gate && gate.call?.call_id === call.call_id ? gate : { call }, d)
    setGate(null)
    setSavedIds(ids => [...ids, call.call_id])
    // A save that fails (run shows why and returns nothing) asks again.
    const back = r => { if (r === undefined) setSavedIds(ids => ids.filter(x => x !== call.call_id)); return r }
    if (mode === 'stop') { stopping.current = true; return run('stop', async () => { await rx.stop(); return rx.result(call, k) }, 'Saved. Dialer stopped').then(back) }
    if (mode === 'next') return run('next', () => rx.next(call.call_id, k), 'Saved. Next call starting').then(back)
    return run('result', () => rx.result(call, k), 'Saved').then(back)
  }
  // P1011 (Dec 19): End call hangs up both sides (the lead and your phone) and ends the session; the pop-up asks once.
  const endCall = () => { if (!c) return; stopping.current = true; setHeld({ ...withSid(c), status: 'completed', secs: callSecs(c) }); run('end', () => rx.hangup(c.call_id), null).then(r => { if (r === undefined) setHeld(null) }) }
  const askStop = () => {
    if (stopNeedsResult(d)) { setGate({ call: withSid(c), then: 'stop' }); return }
    stopping.current = true; run('stop', rx.stop, 'Dialer stopped')
  }
  const pending = sid || !owedRow || savedIds.includes(owedRow.call_id) ? null : owedRow   // a new session draws its own call card
  const owed = owedCall(d, pending)
  const fresh = owed && !savedIds.includes(owed.call.call_id) ? owed.call : null
  if (fresh && fresh.call_id !== held?.call_id) setHeld({ ...withSid(fresh), secs: callSecs(fresh) })   // adjust-state-in-render
  const gateCall = gate?.call || (held && !savedIds.includes(held.call_id) ? held : null)

  return (
    <section className={`dl-page${phone ? ' is-phone' : ''}`} aria-label="Dialer">
      {!embedded && <DialerUsageBanner data={d} phone={false} />}
      {!d.cell && !has && <ConnectCell onFile={onFile} onDone={refresh} />}
      {!has ? <Offer d={d} rx={rx} /> : <>
        {/* P1181: the connect / verify card sits in the top row beside the hero and the calling hours (above them on
            narrower screens and the phone). */}
        <div className={`dl-top${d.cell ? '' : ' has-cell-card'}`}>
          {!d.cell && <ConnectCell onFile={onFile} onDone={refresh} />}
          <section className={`fx-tile dl-hero is-${phase}`} aria-live="polite" data-phase={phase}>
            {!s ? (
              <div className="dl-start dl-swap" key="idle">
                <span className="dl-eyebrow"><i aria-hidden="true" className={ready > 0 && !block ? 'is-live' : ''} />Ready to call now</span>
                <p className="dl-ready"><b className="tp-num">{ready.toLocaleString('en-US')}</b><span>{ready === 1 ? 'person' : 'people'} ready to call now</span></p>
                {missed && !app && <p className="bi-err" role="alert" data-testid="dialer-no-press"><TriangleAlert size={15} aria-hidden="true" />{NO_PRESS}</p>}
                {/* P1172: one Dialer per account: starting it on another device stopped this one */}
                {d.taken_over && <p className="bi-err" role="alert" data-testid="dialer-taken"><TriangleAlert size={15} aria-hidden="true" />{TAKEN_OVER}</p>}
                {/* P1011 (Dec 19): nobody callable: Start stays off and this names who's next, when, and why (their
                    state's hours that day), so it never reads against the Calling hours panel. */}
                {!block && d.ready === 0 && (z.nextPerson ? (
                  <div className="dl-nobody" role="status" data-testid="dialer-next-up">
                    <p className="dl-nobody-when">{z.nextPerson.when}.</p>
                    {z.nextPerson.why && <p className="dl-nobody-why">{z.nextPerson.why}</p>}
                  </div>
                ) : <p className="dl-nobody" role="status">No one on your list can be called right now.{z.nextOpen ? ` ${z.nextOpen}.` : ''}</p>)}
                {block && block !== NO_CELL && <p className="bi-err" role="status"><TriangleAlert size={15} aria-hidden="true" />{block}</p>}
                <div className="dl-go-row">
                  <button type="button" className="tp-primary fx-accent dl-go" disabled={!!block || ready === 0 || busy === 'start'} onClick={start}>
                    {via === 'app' ? <Smartphone size={18} aria-hidden="true" /> : <PhoneCall size={18} aria-hidden="true" />}{busy === 'start' ? 'Starting…' : 'Start dialing'}
                  </button>
                  <p className="dl-fine">{block === NO_CELL ? (onFile ? 'Verify your number first' : 'Connect your number first')
                    : ready === 0 ? 'Start dialing turns on when someone can be called. We won’t ring your phone before then.'
                    : via === 'app' ? 'Your phone dials in and we connect you. You don’t answer anything.' : DESKTOP_HINT(d.cell ? shown(d.cell) : '')}</p>
                </div>
              </div>
            ) : <>
              <Steps phase={phase} app={app} phone={phone} />
              <div className="dl-swap" key={phase === 'talk' ? `talk-${c?.call_id}` : phase}>
                {phase === 'talk' ? <LeadCard c={c} max={d.settings?.max_tries} /> : (
                  <div className="dl-state">
                    {phase === 'paused' ? <span className="dl-still" aria-hidden="true"><Pause size={26} /></span>
                      : <Pulse Icon={phase === 'ring' ? Smartphone : PhoneOutgoing} count={phase === 'dial' ? c?.ringing || 0 : 0} />}
                    <span className="dl-state-t">
                      <Chip tone={words?.tone || 'blue'}>{s.status === 'paused' ? 'Paused' : s.status === 'live' ? 'Dialing' : 'Connecting'}</Chip>
                      <b>{words?.title}</b><small>{words?.line}</small>
                      {phase === 'dial' && <small className="dl-left tp-num">{ready.toLocaleString('en-US')} more ready after this</small>}
                    </span>
                  </div>
                )}
                {phase === 'dial' && <Lines list={d.lines} />}
              </div>
              {s.status === 'dial_wait' && s.dial && <a className="tp-btn ov-ghost dl-dialin" href={`tel:${s.dial}`}><Smartphone size={15} aria-hidden="true" />Dial in again</a>}
              {/* P1011 (Brayden, Dec 19): no results on the live call: every call is marked in one place, the pop-up after
                  an answered call ends. Here only the call controls: End call, Pause, Stop dialing. */}
              <div className="dl-ctl" role="group" aria-label="Call controls">
                {c && c.status === 'connected' && <button type="button" className="dl-ctl-btn is-end" disabled={!!busy} onClick={endCall} data-ctl="end"><PhoneOff size={15} aria-hidden="true" />{busy === 'end' ? 'Ending…' : 'End call'}</button>}
                {s.status === 'paused'
                  ? <button type="button" className="dl-ctl-btn" disabled={!!busy} onClick={() => run('resume', rx.resume, 'Dialing again')}><Play size={15} aria-hidden="true" />Resume</button>
                  : <button type="button" className="dl-ctl-btn" disabled={!!busy || s.status !== 'live'} onClick={() => run('pause', rx.pause, 'Paused. Nobody new is dialed')}><Pause size={15} aria-hidden="true" />Pause</button>}
                <button type="button" className="dl-ctl-btn is-stop dl-stop" disabled={busy === 'stop'} onClick={askStop} data-ctl="stop"><Square size={15} aria-hidden="true" />Stop dialing</button>
              </div>
            </>}
            <Meter d={d} tries={d.settings?.max_tries ?? 3} />
          </section>
          <ZonePanel z={z} tz={tz} compact={phone} />
        </div>

        <Stats d={d} />

        {!embedded && <section className="fx-tile dl-camps" aria-label="Campaigns the Dialer calls" style={{ '--i': 4 }}>
          <header className="dl-sec-h"><b>Campaigns</b><small>Switch a campaign to Calls or Both in Leads › Outreach to have us call it.</small></header>
          <ul>{(d.campaigns || []).map(x => <li key={x.id} className={x.mode === 'texts' ? '' : 'is-on'}><i aria-hidden="true" /><span>{x.name}</span><Chip tone={x.mode === 'texts' ? 'stone' : 'blue'}>{switchLabel(x.mode)}</Chip></li>)}</ul>
        </section>}

        <ManageDialer d={d} rx={rx} />
      </>}
      {/* P1011 (Dec 19): the result pop-up, after an answered call ends. One locked sheet: the ribbon (Sold, Follow up,
          Not interested), the lead's name and call length on top, Sold's AP and Follow up's day right in it. */}
      {gateCall && (
        <UnlessSheet key={`sheet-${gateCall.call_id}`} call={gateCall} save={save}>
        <OutcomePrompt key={gateCall.call_id} lead={asLead(gateCall)} dialer={{ locked: true, sub: gateSub(gateCall.secs ?? callSecs(gateCall), gate?.then === 'stop') }}
          onClose={() => {}} onSaved={k => save(k, gateCall)} />
        </UnlessSheet>
      )}
    </section>
  )
}

function ManageDialer({ d, rx }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const sub = d.subscription
  const go = async f => { setBusy(true); try { await f() } catch (e) { note.bad(e.message) } finally { setBusy(false) } }
  return (
    <section className="dl-manage" aria-label="Your Dialer">
      <small>{PLAN_NAME} · <span className="tp-money">{money0(sub.price_cents)}</span>/week · renews {sub.weekday || ''} {shortDay(sub.period_end)}</small>
      {sub.status === 'canceling'
        ? <><small>Ends {shortDay(sub.cancel_at)}. Dialer campaigns go back to texts then.</small><button type="button" className="tp-btn ov-ghost sm" disabled={busy} onClick={() => go(async () => { await rx.subscribe(); note('Your Dialer stays on') })}>Keep the Dialer</button></>
        : sub.status === 'past_due' ? <small className="bi-err">Payment didn’t go through. Update your card in Billing.</small>
        : !isNativeApp() && <button type="button" className="tp-btn ov-ghost sm" disabled={busy} onClick={() => go(async () => { await rx.cancel(); note(`Cancelled. It stays on until ${shortDay(sub.period_end)}`) })}>Cancel the Dialer</button>}
    </section>
  )
}

// The Calls / Texts / Both switch on each campaign card (Reactivate.jsx ListCard). P1212: the labels read Calls / Texts /
// Both to match Outreach's filter; the stored modes stay dialer / texts / both.
export function ModeSwitch({ list, rx }) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const pick = async mode => {
    if (mode === (list.mode || 'texts')) return
    setBusy(true)
    try { await rx.setMode(list.id, mode); note(mode === 'texts' ? 'Texts only now' : mode === 'dialer' ? 'Calls on. Start dialing in Outreach › Calls' : 'Calls and texts on') }
    catch (e) { note.bad(e.code === 'no_dialer' ? `Add the ${PLAN_NAME} first, in Outreach › Calls` : e.message) } finally { setBusy(false) }
  }
  if (!rx.setMode) return null
  return (
    <div className="dl-mode" title={MODE_HINT[list.mode || 'texts']}>
      <Seg role="radiogroup" options={SWITCH.map(([key, label]) => ({ key, label, title: MODE_HINT[key] }))} value={list.mode || 'texts'} onChange={busy ? () => {} : pick} label={`How we reach ${list.name}`} />
    </div>
  )
}
