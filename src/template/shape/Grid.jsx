import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, CalendarPlus, Ellipsis, Settings2, UserPlus } from 'lucide-react'
import { blockTime, clockOf, dateOf, zoneAbbr } from '../../lib/callSlots'
import { boxMinutes, calLanes } from '../../lib/calLanes'
import { callLook, gridHours } from '../../lib/recruitCall1211.js'
import { usePhone } from '../m/phone'
import { agentCallLook } from '../cal958'
import { AGENT_TZ, onAgentClock, useSampleAppointments, useSampleBlocks, useSampleLeads, useSampleSettings, useWeek } from '../data'
import { minOf } from '../hoursModel'
import { clockNow } from '../leadLifecycle'
import { RecruitCallDrawer } from '../RecruitCall1211'
import { useIsHouseLeader, useRecruitCalls, useRecruitLayer } from '../recruitCalls1211'
import { BlockDrawer, CallDrawer, HoursDrawer } from '../screens/Calendar'
import { BookCall } from '../TemplateFrame'
import { PillTabs } from '../kit'
import { useOpenDay } from '../useOpenDay'
import { trainingIn } from './agency.js'
import { beside } from './beside'
import { Av } from './bits'
import { Btn, Card, Menu, Page, Tabs } from './ui'
import Month from './Month'
import { TRAINING } from './where'

// P1296 — the week, one box a call: the name first, then when it is for you and for them. The same calls, pop-ups and addresses (?day=, ?recruit=)
// as today's Calendar. Tap a day for only that day; a phone shows a day at a time. P1298: plain boxes, and the line on the left says what it is.
const HOUR = 64, LEAST = 48, MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const plus = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const hour = h => `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`, bare = t => t.replace(/ [AP]M$/, '')
const OVER = { green: ['green', 'sold'], mute: ['gray', 'no show'], teal: ['gray', 'follow up'], warn: ['gray', 'not interested'], rose: ['gray', 'closed'] }
function boxOf(e, leads, rc) {
  if (e.kind === 'training') return { color: 'gray', word: 'training' }
  if (e.kind === 'recruit') { const l = callLook(e.call, rc.data?.me, rc.now), theirs = !!e.call.owner_id && e.call.owner_id !== rc.data?.me; return { color: 'gray', recruit: true, word: 'recruit', faint: l.done || theirs, mark: l.mark } }
  const l = agentCallLook(e, e.kind === 'lead' ? leads.find(x => x.id === e.ref) : null, clockNow())
  if (l.done) { const [color, word] = OVER[l.tone] || OVER.mute; return { color, word, faint: true } }
  return { color: /follow/i.test(e.label || '') ? 'gray' : 'blue', mark: l.mark }
}

export default function Grid({ view, next, side, trainings, onTraining }) {
  const week = useWeek(), phone = usePhone(), [wk, setWk] = useState('this'), [params, setParams] = useSearchParams(), [call, setCall] = useState(null), [panel, setPanel] = useState(null), [at, setAt] = useState(null)
  const { data: raw } = useSampleAppointments(), { data: leads } = useSampleLeads(), { data: settings } = useSampleSettings(), { data: blocked } = useSampleBlocks(), tz = settings.timeZone || AGENT_TZ
  const house = useIsHouseLeader(), [layer, setLayer] = useRecruitLayer(), rc = useRecruitCalls(house), appts = raw.filter(a => a.kind !== 'training')
  const recruits = house && layer ? (rc.data?.calls || []).map(c => ({ id: `rc:${c.id}`, kind: 'recruit', rcId: c.id, iso: c.at, who: c.app?.name || 'Applicant', label: 'Recruiting call', mins: c.minutes || 15, call: c })) : []
  const events = [...raw, ...recruits].map(e => { const o = e.iso ? { ...e, ...onAgentClock(e.iso, tz), on: dateOf(e.iso, tz), when: blockTime(e.iso, tz, e.tz) } : { ...e, on: week.isoOf(e.date), when: e.time }, there = e.iso && e.tz ? clockOf(e.iso, e.tz) : null; return { ...o, there: there && there !== o.time ? `${bare(there)} ${zoneAbbr(e.tz, e.iso)}` : '', box: boxOf(o, leads, rc) } })
  const isos = k => week.days.map(([, n]) => (k === 'next' ? plus(week.isoOf(n), 7) : week.isoOf(n))), here = isos(wk), today = week.isoOf(week.today)
  const { day: num, open: openDay, close } = useOpenDay(here.map(i => Number(i.slice(8))), { esc: !call, isoOf: n => here.find(i => Number(i.slice(8)) === n) })
  const picked = here.find(i => Number(i.slice(8)) === num) || null, shown = phone ? [picked || (here.includes(today) ? today : here[0])] : picked ? [picked] : here
  const of = iso => events.filter(e => e.on === iso).sort((a, b) => minOf(a.time) - minOf(b.time)), count = k => { const l = isos(k); return events.filter(e => l.includes(e.on)).length }
  const name = iso => week.days[here.indexOf(iso)]?.[0], long = iso => `${name(iso)}, ${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}`, days = `${MON[Number(here[0].slice(5, 7)) - 1]} ${Number(here[0].slice(8))} to ${here[0].slice(5, 7) === here.at(-1).slice(5, 7) ? '' : `${MON[Number(here.at(-1).slice(5, 7)) - 1]} `}${Number(here.at(-1).slice(8))}`
  const urlRc = params.get('recruit'), rcId = call?.kind === 'recruit' ? call.rcId : urlRc, shut = () => setPanel(null)
  const pick = e => { const t = e.kind === 'training' && trainingIn(e.who); if (t) onTraining(t); else setCall(e) }
  const go = k => { if (picked) close(); setWk(k) }
  const [h0, h1] = gridHours(events.filter(e => here.includes(e.on)), minOf, [9, 18]), top = t => (minOf(t) - h0 * 60) * HOUR / 60
  const menu = [
    house && { key: 'recruit', icon: UserPlus, label: layer ? 'Hide recruiting calls' : 'Show recruiting calls', sub: 'Everybody’s, with their name', onClick: () => setLayer(!layer) },
    { key: 'hours', icon: Settings2, label: 'Your hours', sub: 'When people can book you', onClick: () => setPanel('hours') },
    { key: 'block', icon: Ban, label: 'Block a day', sub: 'Nobody can book you then', onClick: () => setPanel('block') }].filter(Boolean)
  return (
    <Page title="Calendar" n={view !== 'week' ? null : picked && !phone ? long(picked) : days} className="nw-cal" view={view}
      tools={<>
        {view === 'week' && picked && !phone && <Btn onClick={close} data-whole-week>Whole week</Btn>}
        <Btn className="is-icon" aria-label="Hours and days off" aria-haspopup="menu" aria-expanded={panel === 'more'} onClick={e => { setAt(beside(e, 'below')); setPanel('more') }}><Ellipsis size={18} aria-hidden="true" /></Btn>
      </>}
      main={<Btn blue icon={CalendarPlus} onClick={() => setPanel('book')} data-book>Book a call</Btn>}>
      {next}
      <div className="nw-bar-t">
        <Tabs label="Calendar" value={view} items={[{ key: 'week', label: 'Week', to: '/calendar' }, { key: 'month', label: 'Month', to: '/calendar?view=month' }, { key: 'training', label: 'Trainings', to: TRAINING }]} />
        {view === 'week' && <span className="nw-bar-r"><PillTabs label="Which week" className="nw-tabs nw-weeks" itemClass="nw-tabi" value={wk} onChange={go} items={[{ key: 'this', label: 'This week', count: count('this') }, { key: 'next', label: 'Next week', count: count('next') }]} /></span>}
      </div>
      {view === 'training' ? trainings : view === 'month' ? <Month events={events} today={clockNow().slice(0, 10)} onOpen={pick} /> : <div className="nw-two">
        {phone ? <Day {...{ here, today, on: shown[0], of, name, openDay, pick, blocked, long }} />
          : <Card className="nw-week" aria-label={picked ? long(picked) : wk === 'next' ? 'Next week' : 'This week'} data-week={wk} style={{ '--days': shown.length }}>
            <div className="nw-week-h"><span className="nw-mini">{zoneAbbr(tz, clockIso(today))}</span>{shown.map(iso => <button key={iso} type="button" className={`tp-bare${iso === today ? ' is-today' : ''}`} aria-pressed={iso === picked} aria-label={iso === picked ? 'Back to the whole week' : `Only ${long(iso)}${iso === today ? ', today' : ''}`} onClick={() => openDay(Number(iso.slice(8)))}>{name(iso)} <b>{Number(iso.slice(8))}</b>{blocked.includes(name(iso)) && wk === 'this' && <small>blocked</small>}</button>)}</div>
            <div className="nw-week-b" style={{ height: (h1 - h0) * HOUR }}>
              <div className="nw-week-t" aria-hidden="true">{Array.from({ length: h1 - h0 }, (_, i) => <span key={i} style={{ top: i * HOUR }}>{hour(h0 + i)}</span>)}</div>
              {shown.map(iso => { const list = of(iso), lanes = calLanes(list.map(e => ({ id: e.id, start: minOf(e.time), end: minOf(e.time) + boxMinutes(e.mins || e.duration, LEAST, HOUR / 60) }))); return (
                <div key={iso} className={`nw-week-d${blocked.includes(name(iso)) && wk === 'this' ? ' is-blocked' : ''}`} data-day={iso}>
                  {list.map(e => <Box key={e.id} e={e} lane={lanes[e.id] || [0, 1]} wide={shown.length === 1} top={top(e.time)} height={boxMinutes(e.mins || e.duration, LEAST, HOUR / 60) * HOUR / 60} onPick={pick} />)}
                  {iso === today && <i className="nw-week-now" style={{ top: top(week.time) }} aria-hidden="true" />}
                </div>) })}
            </div>
          </Card>}
        {side}
      </div>}
      <CallDrawer open={call?.kind === 'recruit' ? null : call} onClose={() => setCall(null)} />
      {house && <RecruitCallDrawer id={rcId} rc={rc} tz={tz} onClose={() => { setCall(null); if (urlRc) setParams(p => { const q = new URLSearchParams(p); q.delete('recruit'); return q }, { replace: true }) }} />}
      <Menu open={panel === 'more'} at={at} onClose={shut} label="Hours and days off" rows={menu} />
      <BookCall open={panel === 'book'} onClose={shut} />
      <HoursDrawer key={panel === 'hours' ? 'h1' : 'h0'} open={panel === 'hours'} onClose={shut} settings={settings} appts={appts} />
      <BlockDrawer key={panel === 'block' ? 'b1' : 'b0'} open={panel === 'block'} onClose={shut} appts={appts} blocked={blocked} />
    </Page>
  )
}
const clockIso = iso => `${iso}T17:00:00Z`

// Two calls at once stand side by side, so each says the first name; the whole name is in what it opens and what a screen reader says.
function Box({ e, lane: [k, n], wide, top, height, onPick }) {
  const b = e.box, slim = n > 1 && !wide, two = [bare(e.time), !slim && e.there].filter(Boolean).join(', '), small = b.word ? (slim ? (b.faint && !b.recruit ? b.word : bare(e.time)) : `${two}, ${b.word}`) : wide && e.label ? `${two}, ${e.label.toLowerCase()}` : two
  return <button type="button" className={`nl-${b.color} nw-box${b.faint ? ' is-over' : ''}${slim ? ' is-slim' : ''}`} data-call={e.id} data-kind={e.kind} style={{ top: top + 3, height: height - 6, left: `calc(${(k / n) * 100}% + ${n > 1 ? 2 : 4}px)`, width: `calc(${100 / n}% - ${n > 1 ? 4 : 8}px)` }} aria-label={`${e.time}, ${e.who}, ${e.label}${b.word && b.faint ? `, ${b.word}` : ''}${b.mark ? ', say how it went' : ''}`} onClick={() => onPick(e)}><b>{slim ? e.who.split(' ')[0] : e.who}</b><small>{small}</small>{b.mark && <i aria-hidden="true" />}</button>
}

// The phone's week: five days across, and the day you're on as a list.
function Day({ here, today, on, of, name, openDay, pick, blocked, long }) {
  const list = of(on)
  return <>
    <div className="nw-strip" role="group" aria-label="Pick a day">{here.map(iso => <button key={iso} type="button" className={`tp-bare${iso === today ? ' is-today' : ''}`} aria-pressed={iso === on} aria-label={`${long(iso)}, ${of(iso).length} calls`} onClick={() => iso !== on && openDay(Number(iso.slice(8)))}><small>{name(iso)}</small><b>{Number(iso.slice(8))}</b><span>{[...new Set(of(iso).map(e => e.box.color))].slice(0, 4).map(c => <i key={c} className={`nl-${c}`} />)}</span></button>)}</div>
    <Card title={on === today ? 'Today' : long(on)} aside={<span className="nw-mini">{blocked.includes(name(on)) ? 'blocked' : list.length}</span>} data-day-list={on}>
      {list.length ? <ul className="nw-rows">{list.map(e => <li key={e.id} className={`nw-row${e.box.faint ? ' is-over' : ''}`}><button type="button" className="nw-cover tp-bare" aria-label={`${e.time}, ${e.who}, ${e.label}`} onClick={() => pick(e)} /><Av name={e.who} color={e.box.color} /><span className="nw-row-t"><b>{e.who}</b><small>{[e.label, e.box.faint && e.box.word].filter(Boolean).join(', ')}</small></span><span className="nw-num">{e.time}{e.there && <small>{e.there}</small>}</span></li>)}</ul>
        : <div className="nw-none"><b>A free day</b><p>New calls are only booked inside your hours.</p></div>}
    </Card>
  </>
}
