import { useId, useState } from 'react'
import { useWidth } from './useWidth'
import { KINDS } from './months.js'
import { Dot } from './bits'

// P1296 — "Leads worked": four lines by month, and under them the same months the time before, upside down and gray. Point at a month (or tap it,
// or use the arrow keys) and it says that month's numbers. Drawn at the width it has, so its words are never stretched.
const curve = pts => pts.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const [px, py] = pts[i - 1], m = (px + x) / 2; return `C${m} ${py} ${m} ${y} ${x} ${y}` }).join('')
export default function Worked({ m }) {
  const [box, w] = useWidth(700), id = useId().replace(/:/g, ''), [at, setAt] = useState(null), last = m.names.length - 1, i = at ?? last
  const small = w < 520, L = 30, R = 16, top = 12, H = small ? 170 : 200, base = top + H, most = Math.max(4, ...m.rows.flat()), step = most > 16 ? 5 : most > 8 ? 4 : 2, max = Math.ceil(most / step) * step
  const x = k => L + 14 + (k * (w - L - R - 14)) / last, y = v => base - (v / max) * H, low = base + 34, down = v => low + (v / max) * H * .5, floor = low + H * .3, all = floor + 22, gap = (w - L - R) / last
  const seen = KINDS.map((_, k) => k).filter(k => m.rows.some(r => r[k]))
  const key = e => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); setAt(Math.min(last, Math.max(0, i + by))) } }
  return (
    <div className="nw-worked" ref={box}>
      <svg width={w} height={all} viewBox={`0 0 ${w} ${all}`} role="img" tabIndex={0} onKeyDown={key} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)}
        aria-label={`Leads worked by month. ${m.names.map((n, k) => `${n}: ${KINDS.map(([, l], j) => `${m.rows[k][j]} ${l.toLowerCase()}`).join(', ')}`).join('. ')}.`}>
        <defs>{seen.map(k => <linearGradient key={k} id={`${id}${k}`} x1="0" x2="0" y1="0" y2="1" className={`nl-${KINDS[k][2]}`}><stop offset="0" stopColor="var(--b)" stopOpacity={k ? .1 : .24} /><stop offset="1" stopColor="var(--b)" stopOpacity="0" /></linearGradient>)}</defs>
        {Array.from({ length: max / step + 1 }, (_, k) => k * step).map(v => <g key={v}><path d={`M${L} ${y(v)}H${w}`} className="is-grid" /><text x={L - 10} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {seen.map(k => <path key={k} d={`${curve(m.rows.map((r, j) => [x(j), y(r[k])]))}L${x(last)} ${base}L${x(0)} ${base}Z`} fill={`url(#${id}${k})`} />)}
        {[...seen].reverse().map(k => <path key={k} d={curve(m.rows.map((r, j) => [x(j), y(r[k])]))} className={`is-line is-${KINDS[k][0]} nl-${KINDS[k][2]}`} />)}
        {m.names.map((n, k) => <text key={n} x={x(k)} y={base + 20} textAnchor="middle" className={k === i ? 'is-at' : ''}>{n}</text>)}
        {seen.slice(0, 3).map((k, j) => <path key={k} d={curve(m.before.map((r, q) => [x(q), down(r[k])]))} className="is-was" style={{ opacity: [.5, .36, .24][j] }} />)}
        <text x={x(0)} y={all - 4}>the 8 months before</text>
        <path d={`M${x(i)} ${top}V${floor}`} className="is-now" />
        {seen.map(k => <circle key={k} cx={x(i)} cy={y(m.rows[i][k])} r="4" className={`is-end nl-${KINDS[k][2]}`} />)}
        {m.names.map((n, k) => <rect key={n} x={x(k) - gap / 2} y="0" width={gap} height={all} fill="transparent" onPointerEnter={() => setAt(k)} onPointerDown={() => setAt(k)} />)}
      </svg>
      {at != null && <div className="nw-tipbox" style={{ left: `${Math.min(w - 168, Math.max(0, x(i) + (i > last / 2 ? -180 : 12)))}px` }} aria-hidden="true"><b>{m.names[i]}</b>{KINDS.map(([k, l, c], j) => <span key={k}><Dot color={c} />{l}<i>{m.rows[i][j]}</i></span>)}</div>}
    </div>
  )
}
