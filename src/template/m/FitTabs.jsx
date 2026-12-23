import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { fitCount } from '../../lib/fitTabs'
import { useExit } from '../motion'
import { useSheetDrag } from './useBackSwipe'
import './fittabs.css'

// P1230 — THE phone tab bar rule (DESIGN.md "Phone tab bars"). A tab bar on a phone never scrolls sideways and its tabs
// are never squeezed or cut off: the ones that fully fit show, the rest sit behind a "More" button that slides up a list
// with their counts. An open tab that's behind More gives the button its name and the selected look; a hidden tab that
// needs attention puts a dot on it. Everything fits = no More. Nothing in the bar scrolls, so a swipe that starts on it
// still turns the page.
//   <FitTabs items value onChange label className itemClass />  the bar itself
//   useFitTabs + <MoreTab />                                    for a bar with its own buttons (PillTabs, PillBar)
// items: [{ key, label, count?, attn?, icon?, title?, className? }]
const words = x => (Array.isArray(x) ? x.map(words).join('') : x == null || typeof x === 'boolean' ? '' : typeof x === 'object' ? words(x.props?.children) : String(x))

export function useFitTabs(ref, items, value, on = true) {
  const sig = items.map(o => `${o.key}|${words(o.label)}|${o.count ?? ''}`).join('~')
  const [m, setM] = useState(null)
  const [turn, setTurn] = useState(0)
  const measuring = on && (!m || m.sig !== sig || m.turn !== turn)
  const settled = useRef(null)
  const again = useCallback(() => setTurn(t => t + 1), [])

  useLayoutEffect(() => {
    const row = ref.current
    if (!on || !row) return
    if (measuring) {
      const cs = getComputedStyle(row)
      // The laid-out width: a tab that's still popping in, or a sheet still sliding, is scaled on screen.
      const w = el => parseFloat(getComputedStyle(el).width) || el.offsetWidth || 0
      const kids = [...row.querySelectorAll(':scope > [data-ft-i]')]
      const more = row.querySelector(':scope > [data-ft-more]')
      const arrow = more?.querySelector('[data-ft-arrow]')
      setM({
        sig, turn, widths: kids.map(w), more: more ? w(more) : 0,
        extra: arrow ? w(arrow) + (parseFloat(getComputedStyle(more).columnGap) || 0) : 0,
        gap: parseFloat(cs.columnGap) || 0,
        // +1: widths are fractions of a pixel, the room is a whole number
        avail: row.clientWidth ? row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 1 : Infinity,
      })
      return
    }
    settled.current = sizes(row)
  })

  useEffect(() => {
    const row = ref.current
    if (!on || !row || typeof ResizeObserver !== 'function') return undefined
    const look = () => { const a = settled.current; const b = sizes(row); if (a && a !== b) { settled.current = b; again() } }
    const ro = new ResizeObserver(look)
    ro.observe(row)
    if (row.parentElement) ro.observe(row.parentElement)
    // The real font landing changes every tab's width, but not the row's.
    document.fonts?.addEventListener?.('loadingdone', again)
    // Back from the phone's settings with a new text size.
    const back = () => { if (!document.hidden) again() }
    document.addEventListener('visibilitychange', back)
    return () => { ro.disconnect(); document.fonts?.removeEventListener?.('loadingdone', again); document.removeEventListener('visibilitychange', back) }
  }, [ref, on, again])

  if (!on) return { shown: items, rest: [], more: false, measuring: false, active: null, row: '' }
  if (measuring) return { shown: items, rest: items, more: true, measuring: true, active: null, row: ' ft-row is-fitting' }
  const at = items.findIndex(o => o.key === value)
  const n = fitCount({ ...m, active: at })
  const rest = items.slice(n)
  return { shown: items.slice(0, n), rest, more: rest.length > 0, measuring: false, active: at >= n ? items[at] : null, row: ' ft-row' }
}
const sizes = row => `${row.parentElement?.clientWidth}|${row.offsetWidth}|${row.offsetHeight}`

// The last button of the bar, with its list. onAgain: the chosen one was picked again (a filter clears).
export function MoreTab({ fit, value, onPick, onAgain, label = 'More', className = '', role = 'tab' }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const btn = useRef(null)
  if (!fit.more) return null
  const a = fit.active
  const dot = !fit.measuring && fit.rest.some(o => o.attn && o.key !== value)
  const n = fit.rest.length
  return (
    <>
      <button ref={btn} type="button" role={role === 'radio' ? 'radio' : role === 'tab' ? 'tab' : undefined} data-ft-more
        {...(role === 'tab' ? { 'aria-selected': !!a } : role === 'radio' ? { 'aria-checked': !!a } : { 'aria-pressed': !!a })}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-label={`${a ? `${words(a.label)}, open. ` : ''}More tabs, ${n}${dot ? '. Something needs you' : ''}`}
        className={`${className}${a ? ' is-on' : ''}`.trim()} onClick={() => setOpen(true)}>
        {a ? <Face o={a} /> : 'More'}
        <ChevronDown data-ft-arrow size={15} strokeWidth={2.4} className="ft-arrow" aria-hidden="true" />
        {dot && <i className="ft-dot" aria-hidden="true" />}
      </button>
      <MoreSheet id={id} open={open} label={label} items={fit.rest} value={value}
        onClose={() => { setOpen(false); btn.current?.focus({ preventScroll: true }) }} onPick={k => { setOpen(false); if (k !== value) onPick(k); else onAgain?.() }} />
    </>
  )
}
const Face = ({ o }) => <>{o.icon && <o.icon size={15} aria-hidden="true" />}{o.label}{o.count != null && o.count !== '' && <span className="ft-n">{o.count}</span>}</>

function MoreSheet({ id, open, label, items, value, onClose, onPick }) {
  const [shown, leaving] = useExit(open)
  const sheet = useRef(null)
  const scrim = useRef(null)
  useSheetDrag({ sheetRef: sheet, scrimRef: scrim, onClose, on: shown && !leaving })
  useEffect(() => {
    if (!open) return undefined
    sheet.current?.querySelector('button')?.focus({ preventScroll: true })
    // First in line, so Escape closes only this list and not the page's sheet under it.
    const onKey = e => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])
  if (!shown) return null
  return createPortal(
    <div className={`tp fx ft-layer${leaving ? ' is-leaving' : ''}`} role="presentation" data-no-swipe>
      <button type="button" className="ft-scrim" aria-label="Close" onClick={onClose} ref={scrim} tabIndex={-1} />
      <section id={id} className="ft-sheet" role="dialog" aria-modal="true" aria-label={`More: ${label}`} ref={sheet}>
        <i className="ft-grab" aria-hidden="true" />
        <h2>{label}</h2>
        <ul>{items.map(o => {
          const on = o.key === value
          return (
            <li key={o.key}><button type="button" className={on ? 'is-on' : undefined} aria-current={on || undefined} onClick={() => onPick(o.key)} data-ft-pick={o.key}>
              {o.icon && <o.icon size={19} aria-hidden="true" />}
              <span>{o.label}{o.attn && <i className="ft-need" role="img" aria-label="Needs you" />}</span>
              {o.count != null && o.count !== '' && <b>{o.count}</b>}
              {on && <Check size={19} aria-hidden="true" />}
            </button></li>
          )
        })}</ul>
      </section>
    </div>,
    document.body,
  )
}

export default function FitTabs({ items, value, onChange, label, className = '', itemClass = '', role = 'tablist', style, innerRef, sheet }) {
  const own = useRef(null)
  const ref = innerRef || own
  const fit = useFitTabs(ref, items, value)
  const kind = role === 'tablist' ? 'tab' : role === 'radiogroup' ? 'radio' : 'press'
  return (
    <div className={`${className}${fit.row}`} role={role} aria-label={label} style={style} ref={ref}>
      {fit.shown.map(o => {
        const on = o.key === value
        return (
          <button key={o.key} type="button" title={o.title} data-ft-i data-key={o.key} role={kind === 'press' ? undefined : kind}
            {...(kind === 'tab' ? { 'aria-selected': on } : kind === 'radio' ? { 'aria-checked': on } : { 'aria-pressed': on })}
            className={`${itemClass} ${o.className || ''}${on ? ' is-on' : ''}`.trim() || undefined} onClick={() => { if (!on) onChange(o.key) }}>
            <Face o={o} />
          </button>
        )
      })}
      <MoreTab fit={fit} value={value} onPick={onChange} label={sheet || label} className={`${itemClass} ${fit.active?.className || ''}`.trim()} role={kind} />
    </div>
  )
}
