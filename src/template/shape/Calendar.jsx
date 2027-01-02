import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CalendarDays, Clock, Phone, Video } from 'lucide-react'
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
import { Btn, Card, Stat } from './ui'

// P1299 — Calendar. P1302: three numbers on top (who's next, who's left today, what this week holds), then Week, Month or Trainings (Grid.jsx). Their agency's trainings sit on it like a call does, and Trainings is the same ones as a list.
export default function Calendar() {
  const q = new URLSearchParams(useLocation().search), view = q.get('show') === 'training' ? 'training' : q.get('view') === 'month' ? 'month' : 'week', { data: all } = useSampleAppointments(), [training, setTraining] = useState(null)
  return <><Grid view={view} top={<Numbers all={all} />} trainings={<Trainings />} onTraining={setTraining} /><Training t={training} onClose={() => setTraining(null)} /></>
}
const nextOf = today => { const due = today.call.find(r => r.kind === 'due'); return { due, next: due || today.later.find(r => r.lead) } }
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

// Who's next, who's left today (one tap), and how much of each this week.
function Numbers({ all }) {
  const today = useToday(), book = useBook(), week = useWeek(), rc = useRecruitCalls(useIsHouseLeader()).data?.calls || [], { due, next } = nextOf(today), left = today.later.filter(r => r !== next), [open, setOpen] = useState(false)
  const days = week.days.map(([, n]) => week.isoOf(n)), inWeek = iso => iso >= days[0] && iso <= days.at(-1), here = all.filter(a => inWeek(a.iso ? a.iso.slice(0, 10) : week.isoOf(a.date))), n = f => here.filter(f).length, follow = a => /follow/i.test(a.label || '')
  const kinds = [['appointment', 'appointments', n(a => a.kind !== 'training' && !follow(a) && !a.old)], ['follow-up', 'follow-ups', n(follow)], ['recruiting call', 'recruiting calls', rc.filter(c => inWeek(c.at.slice(0, 10))).length], ['old policy to cancel', 'old policies to cancel', book.rows.filter(r => ['now', 'tried'].includes(r.old.state) && !r.ended).length], ['training', 'trainings', n(a => a.kind === 'training')]].filter(r => r[2] > 0)
  return (
    <div className="nw-stats" role="group" aria-label="Today and this week" data-pieces="">
      {next ? <Stat one icon={Phone} title={due ? 'Now' : 'Next'} small={[next.name, next.place].filter(Boolean).join(', ')} fig={timeLabel(next.at)} foot={<CallBtn name={next.name} label={`Call ${next.name.split(' ')[0]}`} {...callOf(next, today.rx)} />} data-next-up />
        : <Stat one icon={Phone} title="Next" small="Nobody is booked right now" fig="Free" data-next-up />}
      <Stat icon={Clock} title="Left today" small={left.length ? left.slice(0, 2).map(r => `${r.name.split(' ')[0]} ${timeLabel(r.at)}`).join(', ') : 'Nothing else on your calendar today'} fig={left.length} go={left.length ? 'See who' : null} onGo={left.length ? () => setOpen(true) : null} act="left" />
      <Stat icon={CalendarDays} title="This week" small={kinds.map(([one, more, k]) => `${k} ${k === 1 ? one : more}`).join(', ') || 'Nothing booked yet'} fig={kinds.reduce((t, r) => t + r[2], 0)} />
      <Drawer open={open} onClose={() => setOpen(false)} title="Left today"><ul className="nw-rows">{left.map(r => <Row key={r.key} to={r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={/follow/i.test(r.line) ? 'gray' : 'blue'} line={r.line} when={timeLabel(r.at)} />)}</ul></Drawer>
    </div>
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
