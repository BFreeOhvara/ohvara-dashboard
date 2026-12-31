import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Video } from 'lucide-react'
import { useSampleAppointments, useWeek } from '../data'
import { timeLabel } from '../leadLifecycle'
import { useIsHouseLeader, useRecruitCalls } from '../recruitCalls1211'
import { Drawer, useNote } from '../kit'
import { TRAININGS } from './agency.js'
import { day } from './book.js'
import { Dot } from './bits'
import { callOf } from './callOf'
import { CallBtn, Row } from './people'
import { useBook } from './useBook'
import { useToday } from './useToday'
import Grid from './Grid'
import { Btn, Card, Page } from './ui'

// P1296 — Calendar: the week (Grid.jsx), and beside it who's next, who's left today and what this week holds. Their agency's trainings sit on it like a call does, and Training in the left menu is the same ones as a list.
export default function Calendar() {
  return new URLSearchParams(useLocation().search).get('show') === 'training' ? <Trainings /> : <Week />
}
function Week() {
  const { data: all } = useSampleAppointments(), [training, setTraining] = useState(null)
  return <><Grid side={<Beside all={all} />} onTraining={setTraining} /><Training t={training} onClose={() => setTraining(null)} /></>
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

// Who's next, who's left today, and how much of each this week. The colors are the boxes' own.
function Beside({ all }) {
  const today = useToday(), book = useBook(), week = useWeek(), rc = useRecruitCalls(useIsHouseLeader()).data?.calls || [], due = today.call.find(r => r.kind === 'due'), next = due || today.later.find(r => r.lead), left = today.later.filter(r => r !== next)
  const days = week.days.map(([, n]) => week.isoOf(n)), inWeek = iso => iso >= days[0] && iso <= days.at(-1), here = all.filter(a => inWeek(a.iso ? a.iso.slice(0, 10) : week.isoOf(a.date))), n = f => here.filter(f).length, follow = a => /follow/i.test(a.label || '')
  const rows = [['blue', 'Appointments', n(a => a.kind !== 'training' && !follow(a))], ['yellow', 'Follow-ups', n(follow)], ['purple', 'Recruiting', rc.filter(c => inWeek(c.at.slice(0, 10))).length], ['orange', 'Old policies to cancel', book.rows.filter(r => ['now', 'tried'].includes(r.old.state) && !r.ended).length], ['gray', 'Trainings', n(a => a.kind === 'training')]].filter(r => r[2] > 0)
  return (
    <aside className="nw-side is-flat" aria-label="Today and this week">
      {next && <section className={`nl-fill nl-${next.line.startsWith('Follow') ? 'yellow' : 'blue'} nw-nextup`} aria-label="Next" data-next-up><span className="nw-mini">{due ? 'Now' : 'Next'}, {timeLabel(next.at)}</span><h2>{next.name}</h2><p>{next.line}{next.place && <><br />{next.place}</>}</p><CallBtn blue name={next.name} label={`Call ${next.name.split(' ')[0]}`} {...callOf(next, today.rx)} /></section>}
      <Card title="Left today" aside={<span className="nw-mini">{left.length}</span>}>
        {left.length ? <ul className="nw-rows">{left.map(r => <Row key={r.key} to={r.client ? `/clients/${r.id}` : `/leads/${r.id}`} name={r.name} tone={/follow/i.test(r.line) ? 'yellow' : 'blue'} line={r.line} when={timeLabel(r.at)} />)}</ul> : <p className="nw-quiet">Nothing else on your calendar today.</p>}
      </Card>
      {rows.length > 0 && <Card title="This week"><ul className="nw-week-l">{rows.map(([c, w, k]) => <li key={w}><Dot color={c} />{w}<span className="nw-mini">{k}</span></li>)}</ul></Card>}
    </aside>
  )
}

// The trainings on their calendar, as a list. The way in is on each line.
function Trainings() {
  const note = useNote(), { today } = useBook(), on = t => new Date(t.iso).toLocaleDateString('en-CA', { timeZone: t.tz }), list = TRAININGS.filter(t => on(t) >= today)
  return (
    <Page title="Training" n={list.length ? `${list.length} coming up` : null} tabbed={false} className="nw-train">
      <Card aria-label="Trainings coming up">
        {list.length ? <ul className="nw-rows">{list.map(t => { const d = on(t), time = new Date(t.iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: t.tz }); return (
          <li key={t.id} className="nw-row" data-training-row={t.id}>
            <span className="nw-date" aria-hidden="true">{Number(d.slice(8))}<small>{day(d).slice(0, 3)}</small></span>
            <span className="nw-row-t"><b>{t.who}</b><small>{day(d)}, {time} · {t.mins} minutes · with {t.by}</small><p>{t.about}</p></span>
            <span className="nw-row-e"><Btn icon={Video} onClick={() => note('It opens the training in a new tab. Sample only')} aria-label={`Join ${t.who}`}>Join</Btn></span>
          </li>) })}</ul> : <div className="nw-none"><b>No trainings coming up</b><p>When one is planned, it shows here and on your calendar.</p></div>}
      </Card>
    </Page>
  )
}
