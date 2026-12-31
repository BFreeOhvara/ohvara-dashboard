// P1281 (Nate) — "Do they have an old policy to cancel?" at the sale, and the call that books itself. This file is the question (on
// Submit a deal, a sold call sheet and Athena's link), the time with Change, the call on P1250's card, and the host that opens that
// card from Calendar and Overview (?oldcall=<row>) or asks the question (?oldask=<lead>). The rules are the server's (418).
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, CloudOff, Copy, MessageSquare, Phone } from 'lucide-react'
import { clocksBetween, dateOf, zoneOf } from '../lib/callSlots.js'
import { AFTER, BEST, PICK_WHY, TEXT_LABEL, textDue, textOf, whenOf, workDays } from '../lib/oldCall1281.js'
import { Seg, useAccount, useNote } from './kit'
import { CarrierSelect } from './CarrierSelect'
import { SlotPick } from './SlotPick'
import { agentDays } from './bookReal1274.js'
import { useSampleAppointments, useSampleBlocks, useSampleSettings } from './data'
import { formatPhone, telOf } from './phoneMask'
import { usePhone } from './m/phone'
import { useOldPolicies } from './useOldPolicy1250'
import './oldPolicy1250.css'

const CLOCKS = clocksBetween(8 * 60, 19 * 60 + 30)
const online = () => globalThis.navigator?.onLine !== false
const myZone = s => s?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone

// The agent's own calendar, from a day on: the next 7 days with room. A time is picked on the client's clock.
export function OldTimePick({ from = null, tz, old = null, value = null, onPick, children = null }) {
  const { data: settings } = useSampleSettings(), { data: events } = useSampleAppointments(), { dates: off } = useSampleBlocks()
  const mine = myZone(settings), zone = tz || mine, [now] = useState(() => Date.now()), [day, setDay] = useState(null), [time, setTime] = useState('')
  const own = useMemo(() => {
    const start = from ? Math.max(now, Date.parse(`${from}T06:00:00Z`)) : now
    return agentDays({ nowMs: start, clocks: CLOCKS, tz: zone, agentTz: mine, week: settings?.week || null, blocked: off || [], appts: (events || []).filter(e => !old || e.old !== old) })
  }, [from, now, zone, mine, settings, off, events, old])
  const at = own.days.some(d => d[1] === day) ? day : own.first, slots = own.slotsOf(at), hit = value && slots.find(s => s.iso && Date.parse(s.iso) === Date.parse(value))
  return (
    <div className="o81-pick" data-old-pick>
      <SlotPick days={own.days} day={at} onDay={setDay} slots={slots} value={time || hit?.clock || ''} own={!tz} viewerTz={mine} zone={{ auto: true, tz: zone }}
        onPick={t => { setTime(t); onPick(slots.find(s => s.clock === t && s.open)?.iso || null) }} none={own.days.length ? 'No open times that day' : 'No open times in the next four weeks'} hint="Greyed-out times are within 30 minutes of another call." />
      {children}
    </div>
  )
}

function When({ at, tz, mine, lead = '' }) {
  const w = whenOf(at, tz, mine)
  return <span>{lead}<b data-old-when>{w.main}</b>{w.sub && <small>{w.sub}</small>}</span>
}

// What the server would book, asked as they fill the form in. null = not known (yet).
function usePreview(p, on) {
  const { api } = useOldPolicies(false), { data: settings } = useSampleSettings(), { data: events } = useSampleAppointments()
  const [got, setGot] = useState({ key: '', data: null, off: false }), key = JSON.stringify(p), ctx = useRef(null)
  useEffect(() => { ctx.current = { settings, events } })
  useEffect(() => {
    if (!on) return undefined
    let live = true
    const t = setTimeout(async () => {
      try { const data = await api.preview(JSON.parse(key), ctx.current); if (live) setGot({ key, data, off: false }) } catch { if (live) setGot({ key, data: null, off: true }) }
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [key, on, api])
  return on ? { ...got, wait: got.key !== key } : { data: null, off: false, wait: false }
}

// The question. old = { yes, carrier, best, at }; who = the lead or client it's about; asked = what a call sheet already knows, not asked again.
export function OldAsk({ old, set, who = {}, draft = '', approved = true, bad = null, asked = {}, name = '' }) {
  const [change, setChange] = useState(false)
  const tz = zoneOf(who.state, who.city), yes = old.yes === true, err = k => bad?.[0] === k || undefined
  const p = { lead_id: who.lead_id || null, policy_id: who.policy_id || null, carrier: old.carrier || null, best: old.best, tz, state: who.state || null, draft: approved ? draft || null : null }
  const { data: d, off, wait } = usePreview(p, yes)
  const from = draft ? workDays(draft, AFTER) : null, mine = d?.mine, at = old.at || d?.at
  const line = () => {
    if (off || !online()) return <p className="sd-line is-off" data-old-line="offline"><CloudOff size={16} aria-hidden="true" /><span>No internet, so we pick the time when this sends.</span></p>
    if (!d) return <p className="sd-note" data-old-line="wait">One moment…</p>
    if (d.ours) return <p className="sd-line" data-old-line="ours"><Phone size={16} aria-hidden="true" /><span>Our team makes this call for you once the new policy is paid.</span></p>
    if (!approved) return <p className="sd-line" data-old-line="waiting"><CalendarClock size={16} aria-hidden="true" /><span>The call books itself once the new policy is approved and has a first draft date.</span></p>
    if (!draft) return <p className="sd-note" data-old-line="nodraft">Add the first draft date and the call’s time shows here.</p>
    if (d.already) return <p className="sd-line" data-old-line="already"><CalendarClock size={16} aria-hidden="true" /><When at={d.at} tz={d.tz} mine={mine} lead="You already call them " /></p>
    const pick = change || (d.full && !old.at)
    return <>
      {at && <p className="sd-line" data-old-line="booked" aria-live="polite"><CalendarClock size={16} aria-hidden="true" /><When at={at} tz={d.tz} mine={mine} lead={`You call ${name || 'them'} `} />
        <button type="button" className="fx-pillbtn" aria-expanded={change} onClick={() => setChange(c => !c)} data-old-change>Change</button></p>}
      {d.full && !old.at && <p className="sd-line is-off" data-old-line="full"><CalendarClock size={16} aria-hidden="true" /><span>{PICK_WHY.full}</span></p>}
      {pick && <OldTimePick from={from} tz={d.tz} value={at} onPick={iso => set({ at: iso })} />}
      {!pick && <p className="sd-note">It goes on your calendar, three working days after the first payment. Until then they keep the old one.</p>}
    </>
  }
  return (
    <div className="o81" data-old-ask={old.yes == null ? '' : yes ? 'yes' : 'no'}>
      {!asked.yes && <div className={`tp-field${err('old') ? ' is-bad' : ''}`}><span>Do they have an old policy to cancel?</span>
        <Seg label="Do they have an old policy to cancel?" role="radiogroup" className="sd-seg" options={[{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }]} value={old.yes == null ? null : yes ? 'yes' : 'no'} onChange={v => set({ yes: v === 'yes' })} /></div>}
      {yes && <>
        {!asked.carrier && <div className={`tp-field${err('old_carrier') ? ' is-bad' : ''}`}><span>Who is the old policy with?</span><CarrierSelect label="Old carrier" value={old.carrier} onChange={v => set({ carrier: v, at: null })} by="agent" placeholder="Pick or type" /></div>}
        <div className={`tp-field${err('old_best') ? ' is-bad' : ''}`}><span>Best time to call them</span>
          <Seg label="Best time to call them" role="radiogroup" className="sd-seg" options={BEST} value={old.best} onChange={v => set({ best: v, at: null })} /></div>
        <div className={wait && d ? 'o81-time is-wait' : 'o81-time'}>{line()}</div>
      </>}
    </div>
  )
}

// ── the text they send from their own phone ──
export function TellThem({ x, busy, act, now = null }) {
  const phone = usePhone(), note = useNote(), agent = useAccount()?.name, kind = textDue(x)
  if (!kind) return null
  const words = textOf(kind, { name: x.first, agent, car: x.old_car, at: x.call.at, tz: x.tz, mine: x.mine, ...(now ? { now } : {}) }), tel = String(x.tel || '').replace(/[^\d+]/g, ''), who = x.first || 'them'
  const told = () => act(x, 'told', { kind })
  const copy = async () => { try { await navigator.clipboard.writeText(words); note('Copied. Paste it in your messages'); told() } catch { note.bad('Copy didn’t work. Select the words instead') } }
  return (
    <div className="o81-tell" data-old-tell={kind}>
      <blockquote>{words}</blockquote>
      {phone && tel
        ? <a className="tp-btn ov-ghost" href={`sms:${tel}?&body=${encodeURIComponent(words)}`} onClick={told} data-old-text><MessageSquare size={16} aria-hidden="true" />Text {who} {TEXT_LABEL[kind]}</a>
        : <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={copy} data-old-copy><Copy size={16} aria-hidden="true" />Copy the text for {who}</button>}
    </div>
  )
}

// ── the call on the card: when, move it, take it off, and the text ──
export function CallOn({ x, step, busy, act, plain = false }) {
  const [pick, setPick] = useState(false), [at, setAt] = useState(null), open = pick || step === 'pick'
  const { data: settings } = useSampleSettings(), mine = x.mine || myZone(settings)
  if (x.with_ && x.call) return <p className="o50-quiet" data-old-with>Same call as their other old policy: {whenOf(x.call.at, x.tz, mine).main}.</p>
  if (step === 'later') return <p className="o50-quiet" data-old-later>The call to cancel it books itself once the new one is approved and has a first draft date.</p>
  if (!x.call && step !== 'pick' && !plain) return null
  const today = dateOf(new Date().toISOString(), mine), from = x.state === 'ok' ? null : x.pay_on && workDays(x.pay_on, AFTER) > today ? workDays(x.pay_on, AFTER) : null
  const save = async () => { if (at && await act(x, 'pick', { at }, 'It’s on your calendar')) { setPick(false); setAt(null) } }
  return <>
    {x.call && <p className="o81-when" data-old-booked><CalendarClock size={16} aria-hidden="true" /><When at={x.call.at} tz={x.tz} mine={mine} lead={`You call ${x.first || 'them'} `} />
      <button type="button" className="fx-pillbtn" disabled={busy} aria-expanded={pick} onClick={() => { setPick(v => !v); setAt(null) }} data-old-move>Change</button></p>}
    {x.call && x.tel && <p className="o50-quiet">{x.first || 'Client'}: <a href={telOf(x.tel)} data-old-tel>{formatPhone(x.tel)}</a></p>}
    {step === 'pick' && <p className="o50-next" data-old-why={x.pick}>{PICK_WHY[x.pick]}</p>}
    {(open || plain) && <OldTimePick from={from} tz={x.tz} old={x.id} value={at} onPick={setAt}>
      <div className="o50-acts"><button type="button" className="tp-btn ov-ghost" disabled={busy || !at} onClick={save} data-old-pick-save>{x.call ? 'Move the call' : 'Book the call'}</button></div>
    </OldTimePick>}
    {!open && !plain && <TellThem key={`${x.call?.at}${textDue(x)}`} x={x} busy={busy} act={act} />}
  </>
}
