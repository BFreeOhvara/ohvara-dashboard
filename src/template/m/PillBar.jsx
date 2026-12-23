import { useRef } from 'react'
import { useFitTabs, MoreTab } from './FitTabs'
import './p1015.css'

// P1015 — the phone's ONE-ROW pill filter. One rounded bar, the options side by side, the chosen one filled. It never
// wraps and (P1230) never scrolls: what doesn't fully fit sits behind More (FitTabs.jsx). Phone screens only (the desktop's own tabs are untouched).
// value = the chosen key, or null/'' for nothing chosen (= everything shown). With `clear` (the default) tapping the
// chosen pill again clears it, so no "All" pill is needed. Pass clear={false} for a switch that always has one chosen.
// options: [{ key, label, count?, title?, hue? }]; a hue (a phone tone: sky, apricot ...) adds that colour's dot. `kind`: 'filter' (a group of toggle buttons) or 'tabs' (a tablist).
export default function PillBar({ options, value = null, onChange, label, clear = true, kind = 'filter', className = '', style }) {
  const box = useRef(null)
  const items = options.map(o => (o.hue ? { ...o, label: <><i className="pb-dot" aria-hidden="true" />{o.label}</> } : o))
  const fit = useFitTabs(box, items, value)
  const tabs = kind === 'tabs'
  return (
    <div ref={box} style={style} className={`pb-bar ma-rise${fit.row}${className ? ` ${className}` : ''}`} role={tabs ? 'tablist' : 'group'} aria-label={label}>
      {fit.shown.map(o => {
        const on = value === o.key
        return (
          <button
            key={o.key} type="button" title={o.title} data-ft-i
            {...(tabs ? { role: 'tab', 'aria-selected': on } : { 'aria-pressed': on })}
            className={`pb-pill${o.hue ? ` is-${o.hue}` : ''}${on ? ' is-on' : ''}`}
            onClick={() => onChange(on && clear ? null : o.key)}
          >
            <span className="pb-w">{o.label}</span>
            {o.count != null && <span className="pb-n tp-num">{o.count}</span>}
          </button>
        )
      })}
      <MoreTab fit={fit} value={value} label={label} role={tabs ? 'tab' : 'press'} className={`pb-pill${fit.active?.hue ? ` is-${fit.active.hue}` : ''}`}
        onPick={onChange} onAgain={clear ? () => onChange(null) : undefined} />
    </div>
  )
}
