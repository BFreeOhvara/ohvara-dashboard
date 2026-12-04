import { useState } from 'react'
import { RESULT_SPANS, resultRows } from '../lib/leadResults'
import { useLeadResults } from './useLeadResults'
import { Seg } from './kit'
import './freshleads1119.css'

// P1119 — "Your fresh leads": what the agent's lead spend brought in over 7 or 30 days (leads, booked, live transfers,
// lead spend, cost per lead). Overview and Leads. Real data only: in sample mode it renders nothing (Team1120 does the
// same). Agents only ever see these plain words, never what runs behind them.
export function FreshLeadsCard({ className = '', i = 0 }) {
  const data = useLeadResults()
  const [span, setSpan] = useState('d7')
  if (!data) return null
  const rows = resultRows(data[span])
  return (
    <section className={`fx-tile fl-card ${className}`.trim()} style={{ '--i': i }} aria-label="Your fresh leads">
      <header className="fx-tile-h">
        <span className="tp-grow"><h2>Your fresh leads</h2><p>What your lead spend brought in</p></span>
        <Seg label="Time span" className="fl-span" value={span} onChange={setSpan} options={RESULT_SPANS} />
      </header>
      <ul className="fl-stats">
        {rows.map(r => (
          <li key={r.key}><small>{r.label}</small><b className={r.money ? 'tp-money' : r.key === 'cpl' ? 'fl-none' : 'tp-num'}>{r.value}</b></li>
        ))}
      </ul>
    </section>
  )
}
