import { useState } from 'react'

// P1298 — one bar for each month, the last one in blue. P1302: the amounts are on the side, and the blue bar says its own (tip). Point at a bar (or tap it)
// and it says that month's. rows: { key, name, v }
const STEPS = [1, 2, 2.5, 5, 10]
// The top of the side: a round number just over the highest bar.
const roof = n => { const p = 10 ** Math.floor(Math.log10(Math.max(1, n))); return STEPS.map(s => s * p).find(x => x >= n) || 10 * p }
const side = n => (n >= 1000 ? `$${Number((n / 1000).toFixed(1))}K` : `$${Math.round(n)}`)
export default function Bars({ rows, say, tip = say, label, height = 190 }) {
  const [at, setAt] = useState(null), high = Math.max(0, ...rows.map(r => r.v)), top = roof(high || 1000), last = rows.length - 1
  return (
    <div className="nw-ax" role="img" aria-label={`${label}. ${rows.map(r => `${r.name}: ${say(r)}`).join('. ')}.`} style={{ '--bars': `${height}px` }} onPointerLeave={() => setAt(null)}>
      <div className="nw-ax-y" aria-hidden="true">{[1, .5, 0].map(k => <span key={k} style={{ bottom: `${k * 100}%` }}>{side(top * k)}</span>)}</div>
      <div className="nw-ax-g" aria-hidden="true">{[1, .5, 0].map(k => <i key={k} style={{ bottom: `${k * 100}%` }} />)}</div>
      <div className="nw-bars">
        {rows.map((r, i) => { const h = r.v ? Math.max(2, (r.v / top) * 100) : 1, on = at === i || (at === null && i === last && r.v > 0); return (
          <span key={r.key} className={`${i === last ? 'is-now' : ''}${at === i ? ' is-at' : ''}`} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
            <i data-grow="" style={{ height: `${h}%` }} />{on && <em style={{ bottom: `min(calc(${h}% + 7px), calc(100% - 20px))` }}>{at === i ? say(r) : tip(r)}</em>}<small>{r.name}</small>
          </span>) })}
      </div>
    </div>
  )
}
