import { useState } from 'react'

// P1298 — one bar for each month, the last one in blue. Point at a bar (or tap it) and it says that month's number. rows: { key, name, v }
export default function Bars({ rows, say, label, height = 150 }) {
  const [at, setAt] = useState(null), max = Math.max(1, ...rows.map(r => r.v)), last = rows.length - 1
  return (
    <div className="nw-bars" role="img" aria-label={`${label}. ${rows.map(r => `${r.name}: ${say(r)}`).join('. ')}.`} style={{ '--bars': `${height}px` }} onPointerLeave={() => setAt(null)}>
      {rows.map((r, i) => (
        <span key={r.key} className={`${i === last ? 'is-now' : ''}${at === i ? ' is-at' : ''}`} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
          <span className="nw-bars-c"><i data-grow="" style={{ height: `${r.v ? Math.max(4, (r.v / max) * 100) : 1.5}%` }} />{at === i && <em>{say(r)}</em>}</span>{r.name}
        </span>
      ))}
    </div>
  )
}
