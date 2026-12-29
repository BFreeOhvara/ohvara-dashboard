import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { byDay, monthOf, shiftMonth, monthName, monthGrid, longDay, dayKey, timeText, zoneText } from '../lib/join1232'
import './join1232.css'

// P1232's month calendar, the same one as saintimperialgroup.com: a day, then a time. Join our team's sheet uses it, and (P1278) the page for
// somebody who isn't licensed yet. slots = open times; pick = the chosen one.
export function MonthPick({ slots, tz, pick, onPick, err }) {
  const days = byDay(slots, tz), keys = [...days.keys()]
  const [day, setDay] = useState(null)
  const [month, setMonth] = useState(null)
  const m0 = monthOf(keys[0]), m1 = monthOf(keys[keys.length - 1])
  const ym = month && month >= m0 && month <= m1 ? month : m0
  const today = dayKey(new Date().toISOString(), tz)
  const sel = day && days.get(day)
  return (
    <div className="j32-cal">
      <div className="j32-mh">
        <button type="button" className="fx-x" aria-label="Previous month" disabled={ym <= m0} onClick={() => setMonth(shiftMonth(ym, -1))}><ChevronLeft size={18} /></button>
        <b aria-live="polite">{monthName(ym)}</b>
        <button type="button" className="fx-x" aria-label="Next month" disabled={ym >= m1} onClick={() => setMonth(shiftMonth(ym, 1))}><ChevronRight size={18} /></button>
      </div>
      <div className="j32-wk" aria-hidden="true">{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => <span key={d}>{d}</span>)}</div>
      <div className="j32-days" role="group" aria-label={`Days in ${monthName(ym)}`}>
        {monthGrid(ym).map((k, i) => (!k ? <span key={`p${i}`} /> : days.has(k)
          ? <button key={k} type="button" className={`j32-d${k === day ? ' is-on' : ''}${k === today ? ' is-today' : ''}`} aria-pressed={k === day} aria-label={`${longDay(k)}, ${days.get(k).length} open`} onClick={() => { setDay(k); onPick(null) }}>{Number(k.slice(8))}</button>
          : <span key={k} className="j32-d is-off" aria-hidden="true">{Number(k.slice(8))}</span>))}
      </div>
      {sel ? (
        <div className="j32-times" key={day}>
          <p><b>{longDay(day)}</b><span>{sel.length} open · {zoneText(sel[0], tz)}</span></p>
          <div role="radiogroup" aria-label={`Times on ${longDay(day)}`}>{sel.map(s => <button key={s} type="button" role="radio" aria-checked={s === pick} className={`j32-t${s === pick ? ' is-on' : ''}`} onClick={() => onPick(s)}>{timeText(s, tz)}</button>)}</div>
        </div>
      ) : <p className="j32-hint"><CalendarDays size={18} aria-hidden="true" />Pick a day to see its open times</p>}
      {err && <p className="j32-err" role="alert">{err}</p>}
    </div>
  )
}
