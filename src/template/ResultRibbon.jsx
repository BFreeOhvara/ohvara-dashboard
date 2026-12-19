import { useRef } from 'react'
import { BadgeCheck, CalendarX2, CalendarClock, Ban, PhoneMissed, CalendarCheck } from 'lucide-react'
import './ribbon1213.css'

// P1213 (Brayden, Dec 19: "on one row, and like ribboned"): the result buttons as ONE connected strip. Equal segments,
// thin dividers, each its own soft colour + icon + label (Sold green, No show grey, Follow up yellow, Not interested
// orange; No answer grey, Booked blue). Hover lifts, press sinks, the picked one (value) fills solid. Never wraps:
// the strip measures itself (container queries in ribbon1213.css) and goes icon-over-label, then short labels.
// A toolbar for screen readers: Tab lands on one segment, arrow keys / Home / End move between them.
// Used by the lead panel (also the Calendar's appointment card), the live call card, Hot leads and the phone app.
// The Dialer's own result buttons get the same look from ribbon1213.css until P1011's files are free.
const RIBBON_ICON = { sold: BadgeCheck, no_show: CalendarX2, follow_up: CalendarClock, not_interested: Ban, no_answer: PhoneMissed, booked: CalendarCheck }
const RIBBON_LABEL = { sold: 'Sold', no_show: 'No show', follow_up: 'Follow up', not_interested: 'Not interested', no_answer: 'No answer', booked: 'Booked' }
const SHORT = { not_interested: 'Not int.' }

// items: result keys, or [key, label] pairs when a screen uses its own words.
export function ResultRibbon({ items, value = null, onPick, label = 'How did it go?', size = 'md', disabled = false, className = '' }) {
  const box = useRef(null)
  const list = items.map(it => (Array.isArray(it) ? { key: it[0], label: it[1] } : { key: it, label: RIBBON_LABEL[it] || it }))
  if (!list.length) return null
  const at = Math.max(0, list.findIndex(it => it.key === value))
  const onKeyDown = e => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    const btns = [...(box.current?.querySelectorAll('.rb-seg') || [])]
    const i = btns.indexOf(document.activeElement)
    if (i < 0) return
    let n = null
    if (e.key in keys) n = (i + keys[e.key] + btns.length) % btns.length
    else if (e.key === 'Home') n = 0
    else if (e.key === 'End') n = btns.length - 1
    if (n === null) return
    e.preventDefault()
    btns.forEach((b, j) => { b.tabIndex = j === n ? 0 : -1 })
    btns[n].focus()
  }
  return (
    <div ref={box} role="toolbar" aria-label={label} aria-orientation="horizontal" className={`rb is-${size}${className ? ` ${className}` : ''}`}
      onKeyDown={onKeyDown}>
      <div className="rb-in" style={{ '--rb-n': list.length }}>
      {list.map((it, i) => {
        const Icon = RIBBON_ICON[it.key]
        const on = value === it.key
        const short = SHORT[it.key] && it.label === RIBBON_LABEL[it.key] ? SHORT[it.key] : null
        return (
          <button key={it.key} type="button" className={`rb-seg is-${it.key}${on ? ' is-on' : ''}`} data-result={it.key}
            tabIndex={i === at ? 0 : -1} aria-pressed={value != null ? on : undefined} aria-label={short ? it.label : undefined} title={short ? it.label : undefined}
            disabled={disabled} onClick={() => onPick(it.key)}>
            {Icon && <Icon className="rb-ic" size={size === 'lg' ? 20 : 16} aria-hidden="true" />}
            <span className="rb-l" aria-hidden={short ? 'true' : undefined}>{it.label}</span>
            {short && <span className="rb-s" aria-hidden="true">{short}</span>}
          </button>
        )
      })}
      </div>
    </div>
  )
}
