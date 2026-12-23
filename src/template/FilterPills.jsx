// P893: the status filter pills on Leads and Clients. Each pill sits in its own status colour with its count; the
// picked one turns a darker shade of that colour. No sliding fill (that is the header tabs' motion only).
// Clicking the picked pill again, or All, clears the filter.
import { useRef } from 'react'
import { useFitTabs, MoreTab } from './m/FitTabs'
import { usePhone } from './m/phone'
import './p893.css'

export function FilterPills({ items, value, onChange, label, allKey = 'all', className = '' }) {
  // P1230: on a phone the row never scrolls sideways; what doesn't fully fit is behind More.
  const row = useRef(null)
  const fit = useFitTabs(row, items, value, usePhone())
  const cls = o => `fx-fpill is-${o.key === allKey ? 'mute' : o.tone}${o.key === allKey ? ' is-all' : ''}`
  return (
    <div className={`fx-fpills ${className}${fit.row}`.trim()} role="group" aria-label={label} ref={row}>
      {fit.shown.map(o => {
        const on = value === o.key
        return (
          <button key={o.key} type="button" aria-pressed={on} title={o.title} data-ft-i={fit.row ? '' : undefined}
            className={`${cls(o)}${on ? ' is-on' : ''}`}
            onClick={() => onChange(on || o.key === allKey ? allKey : o.key)}>
            {o.label}{o.count != null && <b className="tp-num">{o.count}</b>}
          </button>
        )
      })}
      <MoreTab fit={fit} value={value} label={label} role="press" className={fit.active ? cls(fit.active) : 'fx-fpill is-mute is-all'} onPick={onChange} onAgain={() => onChange(allKey)} />
    </div>
  )
}
