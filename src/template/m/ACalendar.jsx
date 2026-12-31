import { useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Clock, Ban, PhoneCall, CalendarClock, Phone, MapPin } from 'lucide-react'
import { useSampleAppointments, useSampleLeads, useSampleClients, useSampleSettings, useSampleBlocks, useWeek, AGENT_TZ, onAgentClock } from '../data'
import { dateOf } from '../../lib/callSlots'
import { clockNow } from '../leadLifecycle'
import { paths } from '../paths'
import { HoursDrawer, BlockDrawer } from '../screens/Calendar'
import { BookCall } from '../TemplateFrame'
import { useStretchPill } from '../../hooks/useStretchPill'
import { BottomSheet, rise } from './AppKit'
import MonthDay from './MonthDay'
import { weekOf } from './p1002'
import './p1002.css'
import { monthGrid, trimGrid, shiftMonth, monthName, minutesOf, dayWords, shortDay, stageOf, TONE } from './appModel'
import { zoneName, theirTime } from './zoneTime'
import { useIsHouseLeader, useRecruitCalls, useRecruitLayer } from '../recruitCalls1211'
import { RecruitCallDrawer } from '../RecruitCall1211'
import { OldCallDrawer } from '../OldHost1281'
import { ownerLine, callLook } from '../../lib/recruitCall1211.js'
import FitTabs from './FitTabs'
import '../recruit1211.css'

// P967 — the Calendar is a real month: arrows, Mon to Sun, a box per day with a coloured bar per call (booked sky,
// follow up butter, client sage, to mark apricot, closed stone), today ringed, past days faded. A day opens as a
// bottom sheet: its calls by time with a red Now line today, past calls faded, a call opens its person. Under the
// month: Coming up, then Your hours / Block time (and Book a call).
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const LEGEND = [['sky', 'Booked'], ['butter', 'Follow up'], ['sage', 'Client'], ['apricot', 'To mark'], ['stone', 'Closed']]
const TAGS = { sky: 'Booked', butter: 'Follow up', sage: 'Client', apricot: 'Mark', stone: 'Closed', violet: 'Recruiting' }

export function useCalendarEvents() {
  const week = useWeek()
  const { data: raw } = useSampleAppointments()
  const { data: leads } = useSampleLeads()
  const { data: clients } = useSampleClients()
  const { data: settings } = useSampleSettings()
  const tz = settings.timeZone || AGENT_TZ
  const now = clockNow()
  return useMemo(() => raw.map(e => {
    const at = e.iso ? { ...e, ...onAgentClock(e.iso, tz), on: dateOf(e.iso, tz) } : { ...e, on: week.isoOf(e.date) }
    const p = e.kind === 'client' ? clients.find(c => c.id === e.ref) : leads.find(l => l.id === e.ref)
    const st = e.kind === 'client' ? null : p ? stageOf(p, now) : null
    const tone = e.kind === 'client' ? 'sage' : TONE[st] || 'sky'
    return { ...at, tone, mins: minutesOf(at.time), person: p }
  }).filter(e => e.on).sort((a, b) => a.on.localeCompare(b.on) || a.mins - b.mins), [raw, leads, clients, tz, week, now])
}

const openOf = e => (e.kind === 'client' ? paths.client(e.ref) : paths.lead(e.ref))

export default function ACalendar() {
  const navigate = useNavigate()
  const week = useWeek()
  const { data: settings } = useSampleSettings()
  const { data: raw } = useSampleAppointments()
  const { data: blocked } = useSampleBlocks()
  const base = useCalendarEvents()
  const now = clockNow()
  // P1211: recruitment calls (saintimperialgroup.com) on every house Team Leader's calendar, on a Recruiting layer
  // they can hide. Tap → the call: Accept / Request to take it / How did it go.
  const houseLeader = useIsHouseLeader()
  const [layer, setLayer] = useRecruitLayer()
  const rc = useRecruitCalls(houseLeader)
  const [params, setParams] = useSearchParams()
  const [rcOpen, setRcOpen] = useState(null)
  const rcId = rcOpen || params.get('recruit')
  // P1255: search's Book a call opens the same window (?book=1).
  const bookLink = !!params.get('book')
  const closeBook = () => { setPanel(null); if (bookLink) setParams(p => { const q = new URLSearchParams(p); q.delete('book'); return q }, { replace: true }) }
  const closeRc = () => { setRcOpen(null); if (params.get('recruit')) setParams(p => { const q = new URLSearchParams(p); q.delete('recruit'); return q }, { replace: true }) }
  const tz0 = settings.timeZone || AGENT_TZ
  const events = useMemo(() => {
    const me = rc.data?.me
    const recruits = houseLeader && layer ? (rc.data?.calls || []).map(c => {
      const at = { ...onAgentClock(c.at, tz0), on: dateOf(c.at, tz0) }
      const look = callLook(c, me, rc.now)
      return { id: `rc:${c.id}`, kind: 'recruit', rcId: c.id, iso: c.at, ...at, mins: minutesOf(at.time), who: c.app?.name || 'Applicant', label: `Recruitment call · ${look.mark ? 'how did it go?' : ownerLine(c, me)}`, tone: 'violet', theirs: !!c.owner_id && c.owner_id !== me }
    }).filter(e => e.on) : []
    return recruits.length ? [...base, ...recruits].sort((a, b) => a.on.localeCompare(b.on) || a.mins - b.mins) : base
  }, [base, rc.data, rc.now, houseLeader, layer, tz0])
  const todayIso = now.slice(0, 10)
  const nowMin = Number(now.slice(11, 13)) * 60 + Number(now.slice(14, 16))
  const [ym, setYm] = useState(() => [Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7))])
  const [day, setDay] = useState(null)
  const [panel, setPanel] = useState(null)
  // P1002: This week · Next week (the desktop's two views, Mon to Fri) beside the phone's own month.
  const [view, setView] = useState('this')
  const [call, setCall] = useState(null)
  const seg = useRef(null)
  useStretchPill(seg, { activeKey: view, selector: 'button.is-on' })
  const cells = trimGrid(monthGrid(ym[0], ym[1]))
  const byDay = useMemo(() => events.reduce((m, e) => { (m[e.on] = m[e.on] || []).push(e); return m }, {}), [events])
  const blockedIso = new Set(week.days.filter(d => blocked.includes(d[0])).map(d => week.isoOf(d[1])))
  const past = e => e.on < todayIso || (e.on === todayIso && e.mins + 30 <= nowMin)
  const coming = events.filter(e => !past(e)).slice(0, 4)
  const go = by => setYm(shiftMonth(ym[0], ym[1], by))
  const goToday = () => {
    if (view !== 'month') { setView('this'); return }
    setYm([Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7))]); setDay(todayIso)
  }
  const list = day ? byDay[day] || [] : []
  // A lead's call opens the lead (it has Can't make it); a client's opens a small sheet: Open client, Ask the team to move it.
  const open = e => { setDay(null); if (e.kind === 'recruit') setRcOpen(e.rcId); else if (e.kind === 'client') setCall(e); else navigate(openOf(e), { state: { tab: 'calendar' } }) }
  const weeks = { this: weekOf(week, 'this'), next: weekOf(week, 'next') }
  const weekDays = view === 'month' ? [] : weeks[view].map(d => ({ ...d, today: view === 'this' && d.iso === todayIso, list: events.filter(e => e.on === d.iso) }))
  const weekCount = k => events.filter(e => weeks[k].some(d => d.iso === e.on)).length
  const rangeOf = k => { const d = weeks[k]; const a = d[0]; const z = d[d.length - 1]; return a.mon === z.mon ? `${a.mon} ${a.date} to ${z.date}` : `${a.mon} ${a.date} to ${z.mon} ${z.date}` }
  const nowAt = day === todayIso ? list.findIndex(e => e.mins > nowMin) : -1
  const weekend = day ? [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) : false

  return (
    <div className="ma-tabpage">
      <div className="ma-top ma-rise">
        <span className="ma-grow"><h1>Calendar</h1><small>{view === 'month' ? `${monthName(ym[1])} ${ym[0]}` : `${view === 'next' ? 'Next week' : 'This week'} · ${rangeOf(view)}`}</small></span>
        <button type="button" className="ma-chip ma-press" onClick={goToday}>Today</button>
      </div>

      <FitTabs className="ma-seg ma-rise" style={rise(0)} label="Calendar view" innerRef={seg} value={view} onChange={setView}
        items={[['this', 'This week', weekCount('this')], ['next', 'Next week', weekCount('next')], ['month', 'Month', null]].map(([key, label, count]) => ({ key, label, count, className: 'is-sky' }))} />

      {houseLeader && <button type="button" className="ma-chip ma-press rc11-layer ma-rise" style={rise(0)} aria-pressed={layer} data-rc-layer onClick={() => setLayer(!layer)}><i aria-hidden="true" />Recruiting calls {layer ? 'shown' : 'hidden'}</button>}

      {view !== 'month' && (
        <div className="ma-weekv ma-rise" style={rise(1)}>
          {weekDays.map(d => (
            <section key={d.iso} className={`ma-wkday${d.today ? ' is-today' : ''}`} aria-label={`${d.day} ${d.mon} ${d.date}`}>
              <header><b>{d.day}</b><small>{d.mon} {d.date}</small>{d.today && <em>Today</em>}<span className="tp-num">{d.list.length ? `${d.list.length} call${d.list.length === 1 ? '' : 's'}` : ''}</span></header>
              {d.list.map(e => (
                <div key={e.id} className={`ma-slot${past(e) ? ' is-past' : ''}`}>
                  <span className="ma-slot-t">{e.time}</span>
                  <button type="button" className={`ma-up is-${e.tone} ma-press${e.theirs ? ' is-theirs' : ''}`} data-kind={e.kind} onClick={() => open(e)}>
                    <span className="ma-grow"><b>{e.who}</b><small>{e.label}{theirTime(e, settings.timeZone) ? ` · ${theirTime(e, settings.timeZone)} theirs` : ''}</small></span>
                    <span className="ma-tag">{TAGS[e.tone]}</span>
                  </button>
                </div>
              ))}
              {!d.list.length && <p className="ma-wk-none">{blockedIso.has(d.iso) ? 'Blocked. Nothing new is booked.' : 'Nothing booked'}</p>}
            </section>
          ))}
          <p className="ma-note">Your time ({zoneName(settings.timeZone)}) · client times beside theirs</p>
        </div>
      )}

      {view === 'month' && <>
      <div className="ma-month ma-rise" style={rise(0)}>
        <div className="ma-month-h">
          <button type="button" className="ma-round is-soft is-sm ma-press" aria-label="Last month" onClick={() => go(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
          <b>{monthName(ym[1])}</b>
          <button type="button" className="ma-round is-soft is-sm ma-press" aria-label="Next month" onClick={() => go(1)}><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
        <div className="ma-dow">{DOW.map(d => <small key={d}>{d}</small>)}</div>
        <div className="ma-days">
          {cells.map(c => {
            const items = c.inMonth ? byDay[c.iso] || [] : []
            const off = blockedIso.has(c.iso)
            return (
              <MonthDay key={c.iso} cell={c} tones={items.map(e => e.tone)} today={c.iso === todayIso} past={c.iso < todayIso} picked={day === c.iso}
                off={off} offMark={<Ban size={11} aria-hidden="true" />} onPick={setDay}
                label={`${dayWords(c.iso, todayIso)}${items.length ? `, ${items.length} call${items.length === 1 ? '' : 's'}` : ''}${off ? ', blocked' : ''}`} />
            )
          })}
        </div>
        <div className="ma-legend">{LEGEND.map(([t, w]) => <span key={t}><i className={`is-${t}`} aria-hidden="true" />{w}</span>)}</div>
      </div>

      <p className="ma-cap is-out ma-rise" style={rise(1)}>Coming up · {zoneName(settings.timeZone)} time</p>
      <div className="ma-coming ma-rise" style={rise(1)}>
        {coming.length
          ? coming.map(e => (
            <button key={e.id} type="button" className={`ma-up is-${e.tone} ma-press${e.theirs ? ' is-theirs' : ''}`} data-kind={e.kind} onClick={() => open(e)}>
              <span className="ma-up-when"><b>{shortDay(e.on, todayIso)}</b><small>{e.time}</small></span>
              <span className="ma-grow"><b>{e.who}</b><small>{e.label}{theirTime(e, settings.timeZone) ? ` · ${theirTime(e, settings.timeZone)} theirs` : ''}</small></span>
            </button>
          ))
          : <p className="ma-empty is-glass">Nothing booked yet. Our team fills open times inside your hours.</p>}
      </div>
      </>}

      <button type="button" className="ma-pillbtn ma-press ma-rise" style={rise(2)} onClick={() => setPanel('book')}><PhoneCall size={17} aria-hidden="true" />Book a call</button>
      <div className="ma-two ma-rise" style={rise(2)}>
        <button type="button" className="ma-pillbtn ma-press" onClick={() => setPanel('hours')}><Clock size={17} aria-hidden="true" />Your hours</button>
        <button type="button" className="ma-pillbtn ma-press" onClick={() => setPanel('block')}><Ban size={17} aria-hidden="true" />Block time</button>
      </div>
      <p className="ma-note">Our team books calls only inside your hours.</p>

      <BottomSheet open={!!day} onClose={() => setDay(null)} label={day ? dayWords(day, todayIso) : 'Day'} tall>
        {day && <>
          <div className="ma-day-h"><b>{dayWords(day, todayIso)}</b><small>{list.length ? `${list.length} call${list.length === 1 ? '' : 's'}` : 'no calls'} · {zoneName(settings.timeZone)} time</small></div>
          <div className="ma-agenda">
            {list.map((e, i) => (
              <div key={e.id}>
                {i === nowAt && <div className="ma-now"><span>Now</span><i aria-hidden="true" /><em aria-hidden="true" /></div>}
                <div className={`ma-slot${past(e) ? ' is-past' : ''}`}>
                  <span className="ma-slot-t">{e.time}</span>
                  <button type="button" className={`ma-up is-${e.tone} ma-press${e.theirs ? ' is-theirs' : ''}`} data-kind={e.kind} onClick={() => open(e)}>
                    <span className="ma-grow"><b>{e.who}</b><small>{e.label}{theirTime(e, settings.timeZone) ? ` · ${theirTime(e, settings.timeZone)} theirs` : ''}</small></span>
                    <span className="ma-tag">{TAGS[e.tone]}</span>
                  </button>
                </div>
              </div>
            ))}
            {day === todayIso && list.length > 0 && nowAt === -1 && <div className="ma-now"><span>Now</span><i aria-hidden="true" /><em aria-hidden="true" /></div>}
            {!list.length && <div className="ma-empty is-box"><b>No calls this day</b><span>{blockedIso.has(day) ? 'This day is blocked. Nothing new is booked.' : weekend ? 'Outside your hours. Enjoy the weekend.' : 'Our team fills open slots as leads come in.'}</span></div>}
          </div>
          <div className="ma-two">
            <button type="button" className="ma-btn is-soft ma-press" onClick={() => { setDay(null); setPanel('block') }}>Block time</button>
            <button type="button" className="ma-btn is-solid ma-press" onClick={() => setDay(null)}>Done</button>
          </div>
        </>}
      </BottomSheet>
      {houseLeader && <RecruitCallDrawer id={rcId} rc={rc} tz={tz0} onClose={closeRc} />}
      {call?.old && <OldCallDrawer id={call.old} onClose={() => setCall(null)} />}
      <ClientCallSheet e={call?.old ? null : call} todayIso={todayIso} tz={settings.timeZone} onClose={() => setCall(null)} />
      <HoursDrawer key={panel === 'hours' ? 'h-open' : 'h'} open={panel === 'hours'} onClose={() => setPanel(null)} settings={settings} appts={raw} />
      <BlockDrawer key={panel === 'block' ? 'b-open' : 'b'} open={panel === 'block'} onClose={() => setPanel(null)} appts={raw} blocked={blocked} />
      <BookCall open={panel === 'book' || bookLink} onClose={closeBook} />
    </div>
  )
}

// P1002: a client's call (the desktop CallDrawer for a client): who, when, their number and city, Open client, and
// "Ask the team to move it" (the team makes the change and tells the client).
function ClientCallSheet({ e, todayIso, tz, onClose }) {
  const navigate = useNavigate()
  const p = e?.person
  const theirs = e ? theirTime(e, tz) : ''
  return (
    <BottomSheet open={!!e} onClose={onClose} label={e ? `${e.who}, ${e.label}` : 'Call'}>
      {e && <>
        <p className="ma-sheet-t">{e.who}</p>
        <p className="ma-sheet-s">{dayWords(e.on, todayIso)}, {e.time} your time{theirs ? ` · ${theirs} for them` : ''}</p>
        <p className="ma-cdet"><CalendarClock size={16} aria-hidden="true" />{e.label}</p>
        {p?.client_phone && <p className="ma-cdet"><Phone size={16} aria-hidden="true" />{p.client_phone}</p>}
        {p?.city && <p className="ma-cdet"><MapPin size={16} aria-hidden="true" />Lives in {p.city}, {p.state}</p>}
        {/* P1107: no "Ask the team to move it" (it sent nothing); a change goes through Messages -> Ohvara support */}
        <button type="button" className="ma-btn is-solid ma-press" onClick={() => { onClose(); navigate(paths.client(e.ref), { state: { tab: 'calendar' } }) }}>Open client</button>
      </>}
    </BottomSheet>
  )
}
