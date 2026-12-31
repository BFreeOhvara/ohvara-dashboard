import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { monthGrid, shiftMonth, trimGrid } from '../m/appModel'
import { minOf } from '../hoursModel'
import { Av } from './bits'
import { day as dayWord } from './book.js'
import { Btn, Card } from './ui'

// P1298 — the month: every day with who's on it, and beside it the day you tapped. The same calls as the week.
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], ROWS = 2
export default function Month({ events, today, onOpen }) {
  const [ym, setYm] = useState(() => [Number(today.slice(0, 4)), Number(today.slice(5, 7))]), [on, setOn] = useState(today), cells = useMemo(() => trimGrid(monthGrid(ym[0], ym[1])), [ym])
  const by = useMemo(() => { const m = {}; for (const e of events) (m[e.on] ||= []).push(e); Object.values(m).forEach(l => l.sort((a, b) => minOf(a.time) - minOf(b.time))); return m }, [events]), list = by[on] || [], go = n => setYm(shiftMonth(ym[0], ym[1], n)), title = `${MONTHS[ym[1] - 1]} ${ym[0]}`
  const first = cells[0] ? new Date(`${cells[0].iso}T12:00:00Z`).getUTCDay() : 0
  return (
    <div className="nw-two">
      <Card title={title} className="nw-month" aside={<span className="nw-month-n"><Btn className="is-icon" aria-label="The month before" onClick={() => go(-1)}><ChevronLeft size={18} aria-hidden="true" /></Btn><Btn onClick={() => { setYm([Number(today.slice(0, 4)), Number(today.slice(5, 7))]); setOn(today) }}>Today</Btn><Btn className="is-icon" aria-label="The month after" onClick={() => go(1)}><ChevronRight size={18} aria-hidden="true" /></Btn></span>}>
        <div className="nw-month-h" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i}>{DOW[(first + i) % 7]}</span>)}</div>
        <div className="nw-month-g">{cells.map(c => {
          const l = c.inMonth ? by[c.iso] || [] : []
          return <button key={c.iso} type="button" className={`tp-bare${c.iso === today ? ' is-today' : ''}${c.inMonth ? '' : ' is-out'}`} disabled={!c.inMonth} aria-pressed={c.iso === on} aria-label={`${dayWord(c.iso)}, ${l.length ? `${l.length} ${l.length === 1 ? 'call' : 'calls'}` : 'free'}`} onClick={() => setOn(c.iso)} data-month-day={c.iso}>
            <b>{c.n}</b>{l.slice(0, l.length > ROWS + 1 ? ROWS : ROWS + 1).map(e => <span key={e.id} className={`nl-${e.box.color}`}>{e.who}</span>)}{l.length > ROWS + 1 && <small>{l.length - ROWS} more</small>}<i aria-hidden="true">{l.slice(0, 3).map(e => <i key={e.id} className={`nl-${e.box.color}`} />)}</i>
          </button>
        })}</div>
      </Card>
      <Card title={on === today ? 'Today' : dayWord(on)} aside={<span className="nw-mini">{list.length || ''}</span>} data-month-list={on}>
        {list.length ? <ul className="nw-rows">{list.map(e => <li key={e.id} className="nw-row"><button type="button" className="nw-cover tp-bare" aria-label={`${e.time}, ${e.who}, ${e.label}`} onClick={() => onOpen(e)} /><Av name={e.who} color={e.box.color} /><span className="nw-row-t"><b>{e.who}</b><small>{[e.label, e.box.faint && e.box.word].filter(Boolean).join(', ')}</small></span><span className="nw-mini">{e.time}</span></li>)}</ul>
          : <p className="nw-quiet">Nothing booked.</p>}
      </Card>
    </div>
  )
}
