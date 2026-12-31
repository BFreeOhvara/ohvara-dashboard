import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { PillTabs } from '../kit'
import { usePhone } from '../m/phone'
import { useExit } from '../motion'

// P1293 — the few pieces every page of the new version is made of. Rules they hold for the page: one title, one white button at most (main),
// everything else quiet (Btn), one row of tabs (Tabs). Start calling, on the bar, is the only blue one.

// One page: its name with one more fact in gray (n), what it does on the right, then what's on it. main = the one white button. On a phone the
// bar on top says the name, so a page off the menu shows its name only to screen readers.
export function Page({ title, n = null, sub = null, tools = null, main = null, back = null, tabbed = true, className = '', children }) {
  const phone = usePhone(), bare = phone && tabbed && !back
  return (
    <div className={`nw-page ${className}`}>
      <header className={`nw-head${bare ? ' is-bare' : ''}${bare && !tools && !main && !n && !sub ? ' is-none' : ''}`}>
        <div className="nw-title"><h1 className={bare ? 'sr-only' : 'nw-h1'}>{title}{n && <> <span>{n}</span></>}</h1>{bare && n && <p className="nw-h-n" aria-hidden="true">{n}</p>}{sub && <p>{sub}</p>}</div>
        {(tools || main) && <div className="nw-tools">{tools}{main}</div>}
      </header>
      {children}
    </div>
  )
}

// A number, filled with what it means. to / onClick = it opens what's behind it.
export function Stat({ color, title, fig, small, to = null, onClick = null, className = '', children = null, ...rest }) {
  const cls = `nl-fill nl-${color} nw-st ${className}`, inner = <><span className="nw-st-l">{title}</span><span className="nw-fig">{fig}</span><span className="nw-mini">{small}</span>{children}</>
  if (to) return <Link to={to} className={cls} {...rest}>{inner}</Link>
  return onClick ? <button type="button" className={cls} onClick={onClick} {...rest}>{inner}</button> : <section className={cls} aria-label={title} {...rest}>{inner}</section>
}

export const Card = ({ title, aside = null, sub = null, className = '', children, ...rest }) => (
  <section className={`fx-tile nw-card ${className}`} aria-label={typeof title === 'string' ? title : undefined} {...rest}>
    {(title || aside) && <header className="nw-card-h">{title && <div className="tp-grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>}{aside}</header>}
    {children}
  </section>
)

// A quiet button, or (blue) the one the page or the panel is for: white, dark in light mode.
export function Btn({ blue = false, icon: Icon, children, to, className = '', ...rest }) {
  const cls = `${blue ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} nw-b ${className}`, inner = <>{Icon && <Icon size={16} aria-hidden="true" />}{children}</>
  return to ? <Link to={to} className={cls} {...rest}>{inner}</Link> : <button type="button" className={cls} {...rest}>{inner}</button>
}

// The page's one row of tabs. Each has its own address, so Back works and a tab can be sent to somebody. On a phone the ones that don't
// fit are behind More, so nothing scrolls sideways.
export function Tabs({ items, value, label }) {
  const go = useNavigate()
  return <PillTabs label={label} className="nw-tabs" itemClass="nw-tabi" value={value} onChange={k => go(items.find(t => t.key === k).to)} items={items.map(t => ({ key: t.key, label: t.label, count: t.n }))} />
}

// A small menu: beside its button on a computer, a sheet from the bottom on a phone. rows: { key, icon, label, sub, onClick | to, line }.
export function Menu({ open, onClose, at, label, head = null, rows, className = '', hover = false }) {
  const [shown, leaving] = useExit(open, 200), box = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => {
      if (e.key === 'Escape') { onClose(); return }
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
      const all = [...(box.current?.querySelectorAll('.fx-mrow') || [])], i = all.indexOf(document.activeElement)
      e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
    }
    window.addEventListener('keydown', onKey)
    const t = hover ? 0 : setTimeout(() => box.current?.querySelector('.fx-mrow')?.focus({ preventScroll: true }), 30) // opened by pointing: the keyboard stays where it was
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(t) }
  }, [open, onClose, hover])
  if (!shown) return null
  return createPortal(
    <div className={`tp fx-layer fx-menu-layer nw-menu-layer${hover ? ' is-point' : ''}${leaving ? ' is-leaving' : ''}`} role="presentation">
      {!hover && <button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close menu" tabIndex={-1} onClick={onClose} />}
      <section className={`fx-menu nw-menu ${className}`} role="menu" aria-label={label} style={at || undefined} ref={box}>
        {head}
        {rows.filter(Boolean).map(r => {
          if (r.line) return <i key={r.key} className="fx-mline" />
          const Icon = r.icon, inner = <><Icon size={18} aria-hidden="true" /><span className="tp-grow"><b>{r.label}</b>{r.sub && <small>{r.sub}</small>}</span></>, cls = `fx-mrow${r.danger ? ' is-danger' : ''}`
          return r.to ? <Link key={r.key} to={r.to} role="menuitem" className={cls} data-row={r.key} onClick={onClose}>{inner}</Link>
            : <button key={r.key} type="button" role="menuitem" className={cls} data-row={r.key} onClick={() => { onClose(); r.onClick() }}>{inner}</button>
        })}
      </section>
    </div>, document.body)
}
