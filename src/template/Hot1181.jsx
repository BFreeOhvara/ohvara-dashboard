import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Flame, PhoneIncoming, BadgeCheck, Radio, Clock3, Timer, Power, Phone, MessageSquareText, PhoneOutgoing, CalendarClock, Ban, PhoneOff } from 'lucide-react'
import { Chip, Switch, useNote } from './kit'
import { useLiveSwitch, OFF_CHOICES, backOnWords } from './liveSwitch'
import { useSampleSettings } from './data'
import { OutcomePrompt } from './LeadOutcome'
import { ResultRibbon } from './ResultRibbon'
import { DeedstoneCallButton } from './DeedstoneCall'
import { targetOf } from '../lib/deedstoneCall'
import { leadTypeLabel } from '../lib/reactivation'
import { dayLabel, timeLabel, clockNow } from './leadLifecycle'
import { paths } from './paths'
import { hoursWords, transfersToday, soldThisWeek, hotList, SOURCE, agoText, HOT_RESULTS, hotLead } from './hotList1181'
import './p1181.css'
import { Pair } from './Pair1181'
import { useNoAnswer } from './noAnswer1186'
import { useProducts } from './useProducts'
import { useFreshOpen } from './useFreshOpen'
import { LIVE_SOON, LIVE_SOON_LINE, HOT_EMPTY_LIVE, HOT_EMPTY_OWN } from './liveTransfers1220'

// P1181 (Brayden, Dec 14) — Leads › Hot leads & live transfers as a full page: a stat row (the Leads head's look), Live
// transfers as one wide banner (switch, what it does, your hours, today's transfers), then everyone hot as one list
// (text replies and live transfers together, ringing first, then newest), then the live transfer history. The desktop
// and the phone use the same pieces; the phone stacks them. Pure numbers and words: hotList1181.js.

// An empty tab: one icon, a title, a line and (optionally) the tab's main button, centred in the open space.
export function CenterEmpty({ icon: Icon, title, sub, action = null, phone = false }) {
  return (
    <div className={`h81-empty${phone ? ' is-phone' : ''}`} data-empty>
      <span className="h81-empty-ic" aria-hidden="true"><Icon size={22} /></span>
      <b>{title}</b>
      <span>{sub}</span>
      {action}
    </div>
  )
}

export function HotStats({ waiting, today, sold, live = true, phone = false }) {
  const items = [
    [Flame, waiting, waiting === 1 ? 'hot lead waiting' : 'hot leads waiting', waiting ? ['Call them', 'warn'] : null],
    live && [PhoneIncoming, today.total, today.total === 1 ? 'live transfer today' : 'live transfers today', today.total ? [`${today.answered} answered`, 'blue'] : null],
    [BadgeCheck, sold, 'sold this week', null],
  ].filter(Boolean)
  return (
    <ul className={`fx-kpis h81-kpis${phone ? ' is-phone' : ''}${live ? '' : ' is-two'}`} aria-label="Hot leads at a glance">
      {items.map(([Icon, n, label, chip]) => (
        <li key={label}>
          <span className="fx-kpi-ic"><Icon size={17} aria-hidden="true" /></span>
          <span className="fx-kpi-t"><b className="tp-num">{n}</b><span>{label}{chip && <i className={`fx-delta is-${chip[1]}`}>{chip[0]}</i>}</span></span>
        </li>
      ))}
    </ul>
  )
}

// Live transfers, sideways: what it is and whether it's on, your hours, today's transfers, then the switch and the
// "off for a while" choices.
export function LiveBanner({ today, phone = false }) {
  const sw = useLiveSwitch()
  const note = useNote()
  const { data: settings } = useSampleSettings()
  const tz = settings?.timeZone
  const hours = hoursWords(settings?.week)
  const set = async (on, minutes = null, words) => { const err = await sw.set(on, minutes); if (err) note.bad(err); else note(words) }
  const state = sw.on ? 'On' : sw.offUntil ? `Off · ${backOnWords(sw.offUntil, tz)}` : 'Off'
  return (
    <section className={`fx-tile h81-live${sw.on ? ' is-on' : ''}${phone ? ' is-phone' : ''}`} aria-label="Live transfers" data-live={sw.on ? 'on' : 'off'}>
      <div className="h81-live-what">
        <span className="h81-live-ic" aria-hidden="true"><Radio size={20} /></span>
        <span className="h81-live-t">
          <span className="h81-live-h"><b>Live transfers</b><Chip tone={sw.on ? 'up' : 'mute'}>{state}</Chip></span>
          <small>When a lead says yes, we connect them to you live.{sw.on ? '' : ' While it’s off we book them on your calendar instead.'}</small>
        </span>
        {phone && <Switch on={sw.on} label="Taking live transfers" onChange={v => set(v, null, v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead')} />}
      </div>
      <div className="h81-live-hours">
        <small><Clock3 size={13} aria-hidden="true" />Your transfer hours</small>
        <b>{hours || 'Set your hours in Settings'}</b>
        <Link to={paths.settings()} className="h81-live-link">Change in Settings</Link>
      </div>
      <dl className="h81-live-today" aria-label="Live transfers today">
        <div><dt>Today</dt><dd className="tp-num">{today.total}</dd></div>
        <div className="is-up"><dt>Answered</dt><dd className="tp-num">{today.answered}</dd></div>
        <div className={today.missed ? 'is-warn' : ''}><dt>Missed</dt><dd className="tp-num">{today.missed}</dd></div>
      </dl>
      <div className="h81-live-ctl">
        {!phone && <Switch on={sw.on} label="Taking live transfers" onChange={v => set(v, null, v ? 'Live transfers on. They ring your phone' : 'Live transfers off. We book callers instead')} />}
        {sw.on
          ? <Pair sm block={phone} className="h81-live-off">
            {OFF_CHOICES.filter(c => c.minutes).map(c => (
              <button key={c.key} type="button" className="tp-btn ov-ghost sm" onClick={() => set(false, c.minutes, `${c.label}. We book callers meanwhile`)}><Timer size={14} aria-hidden="true" />{c.label.replace('Off for ', 'Off ')}</button>
            ))}
          </Pair>
          : <button type="button" className="tp-btn ov-ghost sm" onClick={() => set(true, null, 'Live transfers on. They ring your phone')}><Power size={14} aria-hidden="true" />Turn back on</button>}
      </div>
      {sw.error && <p className="h81-live-err" role="status">{sw.error}</p>}
    </section>
  )
}

// P1220: without Fresh leads there are no live transfers. While Fresh leads is closed, one quiet Coming soon line.
export function LiveSoon({ phone = false }) {
  return (
    <section className={`fx-tile h81-soon${phone ? ' is-phone' : ''}`} aria-label="Live transfers" data-live="soon">
      <span className="h81-live-ic" aria-hidden="true"><Radio size={18} /></span>
      <span className="h81-live-t">
        <span className="h81-live-h"><b>Live transfers</b><Chip tone="mute">{LIVE_SOON}</Chip></span>
        <small>{LIVE_SOON_LINE}</small>
      </span>
    </section>
  )
}

const SOURCE_ICON = { text: MessageSquareText, dialer: PhoneOutgoing, form: PhoneIncoming }
const LIVE_RESULTS = [['sold', 'Sold', BadgeCheck], ['follow_up', 'Follow up', CalendarClock], ['not_interested', 'Not interested', Ban]]
const initials = n => String(n || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '·'
function whenOf(r) {
  if (r.ringing) return 'Ringing now'
  if (r.kind === 'reply') return r.at ? agoText(r.at) : ''
  if (!r.at) return 'Live call'
  return `${r.at.slice(0, 10) === clockNow().slice(0, 10) ? 'Today' : dayLabel(r.at)}, ${timeLabel(r.at)}`
}

// Everyone hot, one row each. Text replies: Call, then No answer · Follow up · Not interested · Sold (the one Sold flow,
// which asks the AP). Live transfers: Call, then Sold · Follow up · Not interested.
export function HotList({ rx, rows, na, phone = false }) {
  const [asking, setAsking] = useState({})
  const [prompt, setPrompt] = useState(null) // { r, start }
  // P1186: No answer takes the row off at once, texts them "Is now a bad time?" and offers Undo (noAnswer1186.jsx;
  // the page owns it, so the toast stays when the last row leaves).
  const pick = (r, k) => (k === 'no_answer' ? na.mark(r.key, r.id, r.name) : setPrompt({ r, start: k }))
  return (
    <section className={`h81-list${phone ? ' is-phone' : ''}`} aria-label="Hot leads">
      <header className="h81-list-h"><Flame size={16} aria-hidden="true" /><b>Hot leads</b><Chip tone="rose">{rows.length}</Chip><small>Newest first. Call them while they’re warm.</small></header>
      <ul>
        {rows.map((r, i) => {
          const SrcIcon = SOURCE_ICON[r.source] || Flame
          const ask = r.kind === 'reply' && (!!r.h.called_at || !!asking[r.key])
          const results = r.kind === 'reply' ? HOT_RESULTS : LIVE_RESULTS
          const place = [r.city, r.state].filter(Boolean).join(', ') || r.state
          return (
            <li key={r.key} className={`fx-tile h81-row is-${r.kind}${r.ringing ? ' is-ringing' : ''}`} style={{ '--i': Math.min(i, 8) }} data-hot={r.kind}>
              <div className="h81-who">
                <span className="h81-av" aria-hidden="true">{initials(r.name)}</span>
                <span className="h81-who-t">
                  <span className="h81-name">{r.kind === 'live' ? <Link to={paths.lead(r.id)}><b>{r.name}</b></Link> : <b>{r.name}</b>}<Chip tone={r.ringing ? 'blue' : r.kind === 'live' ? 'warn' : 'rose'}>{r.ringing ? 'Ringing' : r.kind === 'live' ? 'Mark result' : 'Hot'}</Chip></span>
                  <small>{[place, r.leadType && leadTypeLabel(r.leadType, true), r.phone].filter(Boolean).join(' · ')}</small>
                </span>
              </div>
              <div className="h81-src">
                <span className={`h81-src-k is-${r.source}`}><SrcIcon size={13} aria-hidden="true" />{SOURCE[r.source]}</span>
                <small className="tp-num">{r.ringing && <i className="h81-pulse" aria-hidden="true" />}{whenOf(r)}</small>
              </div>
              <p className="h81-line">{r.line ? (r.kind === 'reply' ? <q>{r.line}</q> : <><b>Wants</b> {r.line}</>) : <span className="h81-none">{r.kind === 'reply' ? 'Replied to your text' : 'Talked to our team'}</span>}</p>
              <div className="h81-acts" role="group" aria-label={`How did it go with ${r.name}?`}>
                {r.phone && <DeedstoneCallButton target={{ ...targetOf('lead', { id: r.id, name: r.name, phone: r.phone }), hot: r.kind === 'reply' }} className="tp-primary fx-accent h81-call"
                  lead={r.kind === 'reply' ? hotLead(r.h) : r.l || null} onSaved={res => { if (r.kind === 'reply') rx.resolved?.(r.id, res) }}
                  onCall={() => { if (r.kind !== 'reply') return; setAsking(a => ({ ...a, [r.key]: true })); if (!r.h.called_at) rx.called?.(r.id)?.catch?.(() => {}) }}><Phone size={15} aria-hidden="true" />Call</DeedstoneCallButton>}
                {!r.phone && <span className="h81-nophone"><PhoneOff size={14} aria-hidden="true" />No number</span>}
                {ask && <b className="h81-q">How did it go?</b>}
                <span className="h81-res">
                  <ResultRibbon items={results.map(([k, label]) => [k, label])} value={prompt?.r.key === r.key ? prompt.start : null} label={`Result for ${r.name}`} onPick={k => pick(r, k)} />
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {prompt && (prompt.r.kind === 'reply'
        ? <OutcomePrompt lead={hotLead(prompt.r.h)} start={prompt.start} onClose={() => setPrompt(null)} onSaved={res => rx.resolved?.(prompt.r.id, res)} />
        : <OutcomePrompt lead={prompt.r.l} start={prompt.start} onClose={() => setPrompt(null)} />)}
    </section>
  )
}

// The whole tab. history = the live transfer history the shell draws (desktop cards, phone rows), or null.
export function HotPage({ rx, hotRows, leads, history = null, phone = false }) {
  const na = useNoAnswer(rx)
  const rows = hotList(hotRows, leads).filter(r => !na.gone(r.key))
  const today = transfersToday(leads)
  const live = useProducts().has('leads') // P1220: live transfers only with Fresh leads
  const freshOpen = useFreshOpen()
  return (
    <div className={`h81-page${phone ? ' is-phone' : ''}${rows.length ? '' : ' is-empty'}`} data-hot-page>
      <HotStats waiting={rows.length} today={today} sold={soldThisWeek(leads)} live={live} phone={phone} />
      {live ? <LiveBanner today={today} phone={phone} /> : !freshOpen && <LiveSoon phone={phone} />}
      {rows.length > 0
        ? <HotList rx={rx} rows={rows} na={na} phone={phone} />
        : <CenterEmpty icon={Flame} phone={phone} title="No hot leads right now"
          sub={live ? HOT_EMPTY_LIVE : HOT_EMPTY_OWN} />}
      {live && history}
      {na.toast}
    </div>
  )
}
