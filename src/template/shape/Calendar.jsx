import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Video } from 'lucide-react'
import { useSampleAppointments, useWeek } from '../data'
import { timeLabel } from '../leadLifecycle'
import { useIsHouseLeader, useRecruitCalls } from '../recruitCalls1211'
import { Drawer, useNote } from '../kit'
import { TRAININGS } from './agency.js'
import { day } from './book.js'
import { callOf } from './callOf'
import { CallBtn, Row } from './people'
import { useBook } from './useBook'
import { useToday } from './useToday'
import Grid from './Grid'
import { Btn, Card } from './ui'

// P1299 — Calendar: who's next is the blue strip on top, then Week, Month or Trainings. The week (Grid.jsx) has who's left today and what this week
// holds beside it. Their agency's trainings sit on it like a call does, and Trainings is the same ones as a list.
export default function Calendar() {
  const q = new URLSearchParams(useLocation().search), view = q.get('show') === 'training' ? 'training' : q.get('view') === 'month' ? 'month' : 'week', { data: all } = useSampleAppointments(), [training, setTraining] = useState(null)
  return <><Grid view={view} next={<Next />} side={<Beside all={all} />} trainings={<Trainings />} onTraining={setTraining} /><Training t={training} onClose={() => setTraining(null)} /></>
}
const nextOf = today => { const due = today.call.find(r => r.kind === 'due'); return { due, next: due || today.later.find(r => r.lead) } }
function Next() {
  const today = useToday(), { due, next } = nextOf(today)
  return next ? <section className="nw-card fx-tile nw-one nw-callup" aria-label="Next" data-next-up><div className="nw-callup-t"><h2>{due ? 'Now' : 'Next'}, {timeLabel(next.at)}: {next.name}</h2><p>{[next.line, next.place].filter(Boolean).join(', ')}</p></div><CallBtn name={next.name} label={`Call ${next.name.split(' ')[0]}`} {...callOf(next, today.rx)} /></section> : null
}
function Training({ t, onClose }) {
  const note = useNote(), [kept, setKept] = useState(t), x = t || kept
  if (t && t !== kept) setKept(t)
  if (!x) return null
  const at = new Date(x.iso), time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: x.tz })
  return (
    <Drawer open={!!t} onClose={onClose} title={x.who} sub={`Training · ${day(at.toLocaleDateString('en-CA', { timeZone: x.tz }))}, ${time} · ${x.mins} minutes`}
      footer={<Btn blue icon={Video} onClick={() => { onClose(); note('It opens the training in a new tab. Sample only') }} data-join>Join</Btn>}>
      <p className="nw-news" data-training>{x.about}</p><p className="nw-quiet">With {x.by}</p>
    </Drawer>
  )
}

// Who's left today, and how much of each this week.
function Beside({ all }) {
  const today = useToday(), book = useBook(), week = useWeek(), rc = useRecruitCalls(useIsHouseLeader()).data?.calls || [], { next } = nextOf(today), left = today.later.filter(r => r !== next)
  const days = week.days.map(([, n]) => week.isoOf(n)), inWeek = iso => iso >= days[0] && iso <= days.at(-1), here = all.filter(a => inWeek(a.iso ? a.iso.slice(0, 10) : week.isoOf(a.date))), n = f => here.filter(f).length, follow = a => /follow/i.test(a.label || '')
  const rows = [['blue', 'Appointments', n(a => a.kind !== 'training' && !follow(a) && !a.old)], ['yellow', 'Follow-ups', n(follow)], ['purple', 'Recruiting', rc.filter(c => inWeek(c.at.slice(0, 10))).length], ['orange', 'Old policies to cancel', book.rows.filter(r => ['now', 'tried'].includes(r.old.state) && !r.ended).length], ['green', 'Trainings', n(a => a.kind === 'training')]].filter(r => r[2] > 0)
  return (
    <aside className="nw-side is-flat" aria-label="Today and this week">
      <Card title="Left today" aside={<span className="nw-mini">{left.length}</span>}>
        {left.length ? <ul className="nw-rows">{left.map(r => <Row key={r.key} to={r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={/follow/i.test(r.line) ? 'gray' : 'blue'} line={r.line} when={timeLabel(r.at)} />)}</ul> : <p className="nw-quiet">Nothing else on your calendar today.</p>}
      </Card>
      {rows.length > 0 && <Card title="This week"><ul className="nw-week-l">{rows.map(([c, w, k]) => <li key={w}><i className={`nw-d nk-${c}`} aria-hidden="true" />{w}<span className="nw-mini">{k}</span></li>)}</ul></Card>}
    </aside>
  )
}

// The trainings on their calendar, as a list. The way in is on each line.
function Trainings() {
  const note = useNote(), { today } = useBook(), on = t => new Date(t.iso).toLocaleDateString('en-CA', { timeZone: t.tz }), list = TRAININGS.filter(t => on(t) >= today)
  return (
    <Card aria-label="Trainings coming up" className="nw-train">
        {list.length ? <ul className="nw-rows">{list.map(t => { const d = on(t), time = new Date(t.iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: t.tz }); return (
          <li key={t.id} className="nw-row" data-training-row={t.id}>
            <span className="nw-date" aria-hidden="true">{Number(d.slice(8))}<small>{day(d).slice(0, 3)}</small></span>
            <span className="nw-row-t"><b>{t.who}</b><small>{day(d)}, {time} · {t.mins} minutes · with {t.by}</small><p>{t.about}</p></span>
            <span className="nw-row-e"><Btn icon={Video} onClick={() => note('It opens the training in a new tab. Sample only')} aria-label={`Join ${t.who}`}>Join</Btn></span>
          </li>) })}</ul> : <div className="nw-none"><b>No trainings coming up</b><p>When one is planned, it shows here and on your calendar.</p></div>}
    </Card>
  )
}
