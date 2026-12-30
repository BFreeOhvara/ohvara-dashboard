import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Undo2, BadgeCheck, CalendarX2, CalendarClock, Ban, CalendarCheck, ChevronRight, PhoneMissed } from 'lucide-react'
import { Drawer, Field, useNote } from './kit'
import { Select } from './Select'
import { useSampleActions, useSampleAppointments, useSampleSettings } from './data'
import { paths } from './paths'
import { useProducts } from './useProducts'
import { agentChip, agentStatus, agentStatusOf, followDays, followUpPick, isLiveCall, awaitingResult, lockedWhy, resultsFor, RESULT_LABEL as LABEL0, RESULT_MEANING as MEANING0, AGENT_RESULTS } from './agentView'
import { whenLabel, timeLabel, followReminders, clockNow } from './leadLifecycle'
import { clocksBetween, noHours } from '../lib/callSlots'
import { NoHours } from './NoHours'
import { laneOf } from './stages'
import { leadText } from './leadTexts'
import { SaleFields } from './Sale1169'
import { apWords, blankSale, saleOf } from './saleAp1169.js'
import { useDeals } from './useDeals1282'
import './result898.css'
import './result1215.css'

// The status chip ([tone, words]) for the cards, the drawer, the palette and the Overview: the agent's five statuses
// (agentView.js), never call attempts. With only a stage, the status that stage sits in.
export const stageChip = (stage, lead, opts) => (lead ? agentChip(lead, opts) : [laneOf(stage).tone, laneOf(stage).label])

// P878 (N-C-45): a no-show gets a short Undo before its rebook text sends. Shown on the lead while it counts down.
const UNDO_SECONDS = 10
export function NoShowUndo({ lead }) {
  // A fresh countdown each time a no-show is marked (the key remounts it).
  return lead.undo ? <UndoBar key={`${lead.id}-${lead.events.length}`} lead={lead} /> : null
}
function UndoBar({ lead }) {
  const { undoNoShow, sendNoShowText } = useSampleActions()
  const note = useNote()
  const [left, setLeft] = useState(UNDO_SECONDS)
  useEffect(() => {
    const t = setInterval(() => setLeft(n => n - 1), 1000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => { if (left <= 0) sendNoShowText(lead.id) }, [left, lead.id, sendNoShowText])
  return (
    <div className="lc-undo" role="status">
      <span className="tp-grow"><b>Marked no show</b><small>{lead.first_name}{'’'}s rebook link sends in {Math.max(left, 0)} s</small></span>
      <button type="button" className="tp-btn ov-ghost" onClick={() => { undoNoShow(lead.id); note('Undone. No text went out') }}><Undo2 size={14} aria-hidden="true" />Undo</button>
    </div>
  )
}

const ICON = { sold: BadgeCheck, no_show: CalendarX2, follow_up: CalendarClock, not_interested: Ban, booked: CalendarCheck, no_answer: PhoneMissed }
// P1190: a bridged call that connected can still have been a voicemail: "No answer" saves at once (no step 2) and runs
// the lead's No answer flow, like a call that rang out.
const RESULT_LABEL = { ...LABEL0, no_answer: 'No answer' }
const RESULT_MEANING = { ...MEANING0, no_answer: 'Voicemail, or they didn’t really pick up. We follow up for you.' }
const SAVE = { sold: 'Mark sold', no_show: 'Mark no show', follow_up: 'Save follow-up', not_interested: 'Mark not interested', booked: 'Move to Booked' }
// P1215: optional Not interested reasons (none picked sends the plain one-tap reason, agentRealData NI_ONE_TAP).
const NI_WHY = ['Too expensive', 'Already covered', 'Not the right time', 'Didn’t qualify', 'Other']

// P898 — the status picker: one clean sheet (centred on desktop and tablet, from the bottom on a phone), the lead's
// name on top, only the results its status allows (agentView.js resultsFor) as large choices with a one-line meaning.
// P910: Follow up is the agent's own call on their calendar. A day and time are optional: with none, the system books
// the lead's best window (else afternoon), 30 minutes clear of other calls (agentView.js followUpPick), shown before
// saving. The lead gets the two reminder texts.
const FOLLOW_CLOCKS = clocksBetween(8 * 60, 19 * 60 + 30)
const ALL_CLOCKS = clocksBetween(0, 23 * 60 + 30) // P1274: with no hours saved, 8 AM to 8 PM is on THEIR clock
// P1126 (Brayden, Dec 3): one Sold flow. With Servicing, Sold opens Submit (carrier, policy number, draft day, premium,
// best phone, email); submitting it marks them Sold and starts servicing. Without it, Sold asks the AP (P1169) here.
// onSaved(result) tells the caller what was saved (the Hot leads card drops the lead, the Dialer saves the call).
// P1011 (Dec 19): dialer = { locked, sub } for the Dialer's "How did the call go?" pop-up: the lead's name and call length
// on top; locked: no X, no Cancel, no Escape-to-close (the answered call gets its result first).
// P1215 (Brayden, Dec 19): ONE result pop-up everywhere (appointments, the Dialer, the phone app): step 1 is the big
// result cards (P1214 colours); tapping one slides over to step 2, that result's details, with a back arrow top-left
// (Escape goes back too). The sheet keeps one height across both steps; step 2 scrolls inside. start: open on step 2.
// P1190 (Brayden, Dec 16): call = { short, onNoAnswer, onSubmitSold } after a Call that connected: the live-call results
// (Sold / Follow up / Not interested, whatever the lead's board status) plus No answer, first when the call was short.
export function OutcomePrompt({ lead, start = null, onClose, onSaved, dialer = null, call = null }) {
  const { moveLead: move, markNoShow } = useSampleActions()
  const go = useNavigate()
  const [soldNote, setSoldNote] = useState('')
  // P1169: Sold asks for the annual premium (required) + carrier and product (optional), in this same sheet.
  const [sale, setSale] = useState(() => blankSale())
  const [triedSale, setTriedSale] = useState(false)
  const moveLead = (id, stage, extra = {}) => { move(id, stage, lead?.hot || call ? { ...extra, hot: true } : extra); onSaved?.(stage) }
  const { data: appts } = useSampleAppointments()
  const { data: settings } = useSampleSettings()
  const note = useNote()
  const { serve } = useProducts()
  const allowed = !lead ? [] : call ? (call.short ? ['no_answer', ...AGENT_RESULTS.live] : [...AGENT_RESULTS.live, 'no_answer']) : resultsFor(lead, clockNow())
  const first = allowed.includes(start) ? start : null
  // how: the step-2 result (null = step 1). pane: what step 2 shows, kept while it slides back out.
  const [how, setHow] = useState(first)
  const [pane, setPane] = useState(first)
  const [day, setDay] = useState(null)
  const [time, setTime] = useState('')
  const [followNote, setFollowNote] = useState('')
  const [why, setWhy] = useState('')
  const [noNote, setNoNote] = useState('')
  const backRef = useRef(null)
  const listRef = useRef(null)
  // P929: Not interested from a lead's own button (start) still saves with one tap, no reason asked.
  const oneTapNo = !!lead && start === 'not_interested' && allowed.includes('not_interested')
  const markNo = (extra = {}) => { moveLead(lead.id, 'not_interested', { niAt: clockNow(), ...extra }); note(`${lead.first_name} ${lead.last_name} marked not interested`); onClose() }
  useEffect(() => { if (oneTapNo) markNo() }, [oneTapNo]) // eslint-disable-line react-hooks/exhaustive-deps
  // P1282: where the team has it on, Sold is the Submit a deal form with this lead filled in. It marks them Sold itself. A call
  // that must get its result keeps this sheet open behind it until the deal is in.
  const deals = useDeals()
  const toDeal = () => { const must = !!dialer?.locked; deals.store.open({ lead }, () => { onSaved?.('sold'); if (must) onClose() }); if (!must) onClose() }
  const soldNow = !!lead && deals.on && start === 'sold' && allowed.includes('sold')
  useEffect(() => { if (soldNow) toDeal() }, [soldNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const [sold, setSold] = useState(false)
  // Focus follows the slide: the back arrow on step 2, the picked card on step 1.
  const stepped = useRef(false)
  useEffect(() => {
    if (!stepped.current) { stepped.current = true; return }
    const t = setTimeout(() => (how ? backRef.current?.closest('.tp-sheet')?.querySelector('.tp-back') : listRef.current?.querySelector(`[data-result="${pane}"]`))?.focus(), 30)
    return () => clearTimeout(t)
  }, [how]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!lead || oneTapNo || soldNow) return null
  const name = `${lead.first_name} ${lead.last_name}`
  const live = isLiveCall(lead) || !!lead.hot
  const unset = noHours(settings?.week) // P1274: no hours saved: any time from 8 AM to 8 PM their time
  const days = followDays(undefined, 10, settings?.week)
  const picked = days.find(d => d.at === day)
  const pickDate = picked ? picked.at.slice(0, 10) : null
  const slotOf = t => followUpPick(lead, { appts, settings, date: pickDate, time: t || null })
  const slot = how === 'follow_up' ? slotOf(time) : null
  const times = pickDate ? (unset ? ALL_CLOCKS : FOLLOW_CLOCKS).map(c => { const s = slotOf(c); return { value: c, label: c, disabled: !s?.free, off: s?.off, sub: s?.free ? undefined : unset ? 'Too close to a call' : 'Too close to a call, or outside your hours' } }).filter(o => !unset || !o.off) : []
  const ready = !!how && (how !== 'follow_up' || (!!slot && slot.free !== false))
  const saleOk = !!saleOf(sale)
  const pick = k => {
    if (k === 'no_answer' && call) { call.onNoAnswer?.(); onClose(); return }
    if (k === 'sold' && deals.on) { toDeal(); return }
    setPane(k); setHow(k)
  }
  const back = () => setHow(null)
  const save = () => {
    if (how === 'no_show') { markNoShow(lead.id); onSaved?.('no_show'); onClose(); return }
    if (how === 'booked') { moveLead(lead.id, 'booked'); note(`${name} moved to Booked`); onClose(); return }
    if (how === 'not_interested') { markNo({ ...(why ? { reason: why } : {}), ...(noNote.trim() ? { note: noNote.trim() } : {}) }); return }
    if (how === 'sold' && serve) { call?.onSubmitSold?.(); onClose(); go(paths.submit(lead.id), lead.hot ? { state: { lead } } : undefined); return }
    if (how === 'sold' && !saleOk) { setTriedSale(true); return }
    const memo = how === 'sold' ? soldNote.trim() : followNote.trim()
    moveLead(lead.id, how, how === 'follow_up' ? { follow: whenLabel(slot.at), followAt: slot.at, followAuto: !slot.picked, slotIso: slot.iso, ...(memo ? { note: memo } : {}) } : how === 'sold' ? { sale: saleOf(sale), ...(memo ? { note: memo } : {}) } : {})
    if (how === 'sold') { setSold(true); note(`${name} marked sold · ${apWords(saleOf(sale).ap)} AP`); return }
    note(`Follow up on your calendar: ${whenLabel(slot.at)}. ${lead.first_name} gets a reminder the day before and that morning`)
    onClose()
  }

  if (sold) {
    // P959: without Servicing, no Submit. The lead stays on the Leads board under Sold.
    return (
      <Drawer open center onClose={onClose} title="Marked sold" sub={name}
        footer={<button type="button" className="tp-primary fx-accent" onClick={onClose}>Done</button>}>
        <div className="rs" data-sheet="result">
          <p className="tp-mid">Nice work.</p>
          <p className="tp-sub">{lead.first_name} stays on your Leads board under Sold, with <b className="tp-money">{apWords(saleOf(sale)?.ap)}</b> AP. You can change it from the lead.</p>
        </div>
      </Drawer>
    )
  }

  const now = agentStatus(agentStatusOf(lead))
  const sub = dialer?.sub || (lead.hot ? 'Hot lead · how did it go?' : live ? 'Live call · how did it go?' : awaitingResult(lead) && lead.appt ? `${lead.appt} · how did it go?` : `On ${now.label} now · pick the result`)
  const locked = !!dialer?.locked
  const step = how ? 2 : 1
  const cancel = !locked && <button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button>
  const footer = step === 2
    ? <><button type="button" className="tp-primary fx-accent" disabled={!ready} onClick={save} data-result-save={how}>{how === 'sold' && serve ? 'Next: the policy' : SAVE[how]}</button>{cancel}</>
    : cancel || null
  const PaneIcon = pane ? ICON[pane] : null
  return (
    <Drawer open center locked={locked} onBack={step === 2 ? back : null} onClose={onClose} title={step === 2 ? `${RESULT_LABEL[how]} · ${lead.first_name}` : name} sub={sub} footer={footer}>
      <div className={`rs rs2${dialer ? ' is-dialer' : ''}`} data-sheet="result" data-step={step} data-testid={dialer ? 'dialer-result-gate' : undefined} ref={backRef}>
        <div className="rs-track">
          <div className="rs-pane" inert={step !== 1} aria-hidden={step !== 1 || undefined} ref={listRef}>
            {dialer && allowed.length > 0 && <b className="rs-ask">How did the call go?</b>}
            {allowed.length
              ? <div className="rs-opts" role="radiogroup" aria-label="Result">
                {allowed.map(k => {
                  const Icon = ICON[k]
                  return (
                    <button key={k} type="button" role="radio" aria-checked={how === k} data-result={k} className="rs-opt" onClick={() => pick(k)}>
                      <span className="rs-ic" aria-hidden="true"><Icon size={18} /></span>
                      <span className="rs-t"><b>{RESULT_LABEL[k]}</b><small>{RESULT_MEANING[k]}</small></span>
                      <ChevronRight className="rs-go" size={18} aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
              : <p className="tp-sub">{lockedWhy(lead) || 'Nothing to mark on this lead'}.</p>}
          </div>
          <div className="rs-pane" inert={step !== 2} aria-hidden={step !== 2 || undefined} data-result={pane || undefined}>
            {pane && <div className="rs-pick"><span className="rs-ic" aria-hidden="true"><PaneIcon size={18} /></span><small>{RESULT_MEANING[pane]}</small></div>}
            {pane === 'sold' && serve && <p className="rs-note">Next: the policy details our servicing team needs (carrier, draft day, premium). Submitting them marks {lead.first_name} Sold.</p>}
            {pane === 'sold' && !serve && <div className="rs-more" data-sold-sale>
              <SaleFields sale={sale} onChange={setSale} bad={triedSale && !saleOk} />
              {triedSale && !saleOk && <p className="tp-sub sl-err" role="alert">Add the annual premium in dollars, like 1,800.</p>}
              <Field label="A note, optional"><textarea className="tp-input fx-ta" value={soldNote} onChange={e => setSoldNote(e.target.value)} placeholder="e.g. Term 20, $45 a month" /></Field>
            </div>}
            {pane === 'follow_up' && <div className="rs-more">
              <b className="rs-h">When do you call {lead.first_name} again? Optional</b>
              <div className="rs-days" role="radiogroup" aria-label="Follow up day">
                <button type="button" role="radio" aria-checked={!day} className={`rs-day is-auto${!day ? ' is-on' : ''}`} onClick={() => { setDay(null); setTime('') }}>
                  <small>Best</small><b>time</b>
                </button>
                {days.map(d => (
                  <button key={d.at} type="button" role="radio" aria-checked={day === d.at} className={`rs-day${day === d.at ? ' is-on' : ''}`} onClick={() => { setDay(d.at); setTime('') }}>
                    <small>{d.label.slice(0, 3)}</small><b>{d.label.slice(5)}</b>
                  </button>
                ))}
              </div>
              {day && <Field label="Time, optional" hint="Your time. Leave it and we pick the best open time that day."><Select label="Time" placeholder="Best open time" value={time} onChange={setTime} options={[{ value: '', label: 'Best open time' }, ...times]} /></Field>}
              {how === 'follow_up' && <p className="rs-note" data-follow-slot={slot?.iso || ''}>{slot
                ? slot.picked ? `On your calendar ${whenLabel(slot.at)}.` : `We book it for you: ${whenLabel(slot.at)}, ${slot.inWindow ? `in ${lead.first_name}’s ${slot.window || 'best'} window` : 'the next open time'}, 30 minutes clear of your other calls.`
                : day ? 'No open time in the two weeks from that day. Pick another day, or change your working hours in Settings.' : 'No open time in the next two weeks. Pick a day and time, or change your working hours in Settings.'}</p>}
              {how === 'follow_up' && unset && <NoHours onGo={onClose} />}
              <Field label="A note, optional"><textarea className="tp-input fx-ta" value={followNote} onChange={e => setFollowNote(e.target.value)} placeholder="e.g. Wants to talk it over with his wife" /></Field>
              {how === 'follow_up' && slot && (() => {
                const texts = followReminders(slot.at, clockNow())
                return texts.length > 0
                  ? <div className="tp-chat">{texts.map(r => <div key={r.step} className="tp-bub me">{leadText(r.step, { lead: lead.first_name, appt: timeLabel(slot.at) })}<small>{r.step === 'follow_day_before' ? 'The day before, 6:30 PM' : 'That morning, 8:30 AM'} · sends when your leads go live</small></div>)}</div>
                  : <p className="tp-sub" data-follow-texts="none">It{'’'}s today, so no reminder text goes out.</p>
              })()}
            </div>}
            {pane === 'no_show' && <div className="rs-more">
              <b className="rs-h">What happens next</b>
              <p className="rs-note">{lead.first_name} gets a text right away with a one-tap link to pick a new time, and our team is booked to call and book them again (the next open time in their best window). When they rebook, they go back to Booked on your calendar. You have {UNDO_SECONDS} seconds to undo.</p>
              <div className="tp-chat"><div className="tp-bub me">{leadText('no_show_link', { lead: lead.first_name })}<small>Kinward · sends when your leads go live</small></div></div>
            </div>}
            {pane === 'not_interested' && <div className="rs-more">
              <b className="rs-h">Why? Optional</b>
              <div className="rs-why" role="radiogroup" aria-label="Why not interested">
                {NI_WHY.map(w => <button key={w} type="button" role="radio" aria-checked={why === w} className={`rs-chip${why === w ? ' is-on' : ''}`} onClick={() => setWhy(why === w ? '' : w)}>{w}</button>)}
              </div>
              <Field label="A note, optional"><textarea className="tp-input fx-ta" value={noNote} onChange={e => setNoNote(e.target.value)} placeholder="e.g. Got a policy through work" /></Field>
            </div>}
          </div>
        </div>
      </div>
    </Drawer>
  )
}

// The lead's Sold / Not interested buttons and the stepper open the prompt at that outcome.
export function OutcomeDrawer({ lead, kind, onClose }) {
  if (!lead || !kind) return null
  return <OutcomePrompt lead={lead} start={kind} onClose={onClose} />
}
