import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { PillTabs } from '../kit'
import { usePhone } from '../m/phone'
import { RollTitle, useExit } from '../motion'

// P1293 — the few pieces every page of the new version is made of. Rules they hold for the page: one title, one blue button at most (main),
// everything else quiet (Btn), one row of tabs (Tabs).

// One page. main = the one blue button. On a phone the lit tab up top already says the page, so its title only shows on pages with no tab.
export function Page({ title, sub = null, tools = null, main = null, back = null, tabbed = true, className = '', children }) {
  const phone = usePhone(), bare = phone && tabbed && !back
  return (
    <div className={`nw-page ${className}`}>
      {(!bare || tools || main) && (
        <header className={`nw-head${bare ? ' is-bare' : ''}`}>
          {back && <Link to={back.to} className="nw-back" aria-label={`Back to ${back.label}`}><ChevronLeft size={18} aria-hidden="true" /><span>{back.label}</span></Link>}
          {bare ? <h1 className="sr-only">{title}</h1> : <div className="nw-title"><RollTitle lines={title} />{sub && <p>{sub}</p>}</div>}
          {(tools || main) && <div className="nw-tools">{tools}{main}</div>}
        </header>
      )}
      {bare && !tools && !main && <h1 className="sr-only">{title}</h1>}
      {children}
    </div>
  )
}

export const Card = ({ title, aside = null, sub = null, className = '', children, ...rest }) => (
  <section className={`fx-tile nw-card ${className}`} aria-label={typeof title === 'string' ? title : undefined} {...rest}>
    {(title || aside) && <header className="nw-card-h">{title && <div className="tp-grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>}{aside}</header>}
    {children}
  </section>
)

// A quiet button, or the page's one blue one.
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
          const Icon = r.icon, inner = <><Icon size={17} aria-hidden="true" /><span className="tp-grow"><b>{r.label}</b>{r.sub && <small>{r.sub}</small>}</span></>, cls = `fx-mrow${r.danger ? ' is-danger' : ''}`
          return r.to ? <Link key={r.key} to={r.to} role="menuitem" className={cls} data-row={r.key} onClick={onClose}>{inner}</Link>
            : <button key={r.key} type="button" role="menuitem" className={cls} data-row={r.key} onClick={() => { onClose(); r.onClick() }}>{inner}</button>
        })}
      </section>
    </div>, document.body)
}
