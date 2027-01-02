import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { PillTabs } from '../kit'
import { still, useExit } from '../motion'
import { Dot } from './bits'
import { turn } from './move'

// P1293 — the few pieces every page of the new version is made of. P1302: every page goes the same way down: its name, one row of numbers (Stat, or Pick when
// a number is the tab of the list below), then one list or one picture. Only Overview and Pay have more than one box under the numbers. What's looked at
// now and then is one tap deeper. One blue button (main), everything else quiet (Btn), one row of tabs (Tabs).

// The name of the page, letter by letter for the eye and in one piece for a screen reader.
const Words = ({ children }) => (typeof children !== 'string' ? children : <span aria-hidden="true">{children.split(' ').map((w, i) => <Fragment key={i}>{i > 0 && ' '}<span className="nw-w">{[...w].map((x, k) => <i key={k} data-letter="">{x}</i>)}</span></Fragment>)}</span>)

// One page: its name with one more fact in gray (n), what it does on the right, then what's on it. main = the one blue button. view = which tab, day or
// filter shows: when it changes, the rows come in again and nothing else moves. under = what's under the name instead of one line.
export function Page({ title, n = null, sub = null, under = null, tools = null, main = null, back = null, view = null, className = '', children }) {
  const body = useRef(null), was = useRef(view), to = typeof back === 'string' ? { to: back, label: 'Back' } : back
  useLayoutEffect(() => { if (was.current !== view) { was.current = view; turn(body.current) } }, [view])
  return (
    <div className={`nw-page ${className}`} data-lay="">
      <header className="nw-head">
        {to && <Link to={to.to} className="nw-back" aria-label={`Back to ${to.label}`}><ArrowLeft size={19} aria-hidden="true" /></Link>}
        <div className="nw-title"><h1 className="nw-h1">{typeof title === 'string' && <span className="sr-only">{title}</span>}<Words>{title}</Words>{n && <> <small>{n}</small></>}</h1>{sub && <p>{sub}</p>}{under}</div>
        {(tools || main) && <div className="nw-tools">{tools}{main}</div>}
      </header>
      <div className="nw-body" ref={body} data-pieces="">{children}</div>
    </div>
  )
}

// A number that counts up the first time it's seen, and never again on this visit. k = which number it is.
const seen = new Set()
export function Count({ k, value, format = n => Math.round(n).toLocaleString('en-US') }) {
  const to = Number(value) || 0, [run, setRun] = useState(() => !seen.has(k) && !still() && !document.hidden), [n, setN] = useState(0)
  useEffect(() => {
    seen.add(k)
    if (!run) return undefined
    let raf = 0; const t0 = performance.now(), end = () => setRun(false), tick = t => { const q = Math.min(1, Math.max(0, (t - t0) / 720)); if (q >= 1) { end(); return } setN(1 - (1 - q) ** 4); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick); const land = setTimeout(end, 800)
    return () => { cancelAnimationFrame(raf); clearTimeout(land) }
  }, [k, run])
  return run ? <><span className="sr-only">{format(to)}</span><span aria-hidden="true">{format(to * n)}</span></> : <>{format(to)}</>
}

// A number: a small picture, its name, one short line, the number, and one way on at its foot (go). onGo = the foot is a button of its own, and only that is pressed (act: its data-act). one = the page's blue card. color = a dot, when the word says where somebody stands.
export function Stat({ one = false, color = null, icon: Icon = null, title, fig, small, to = null, onClick = null, go = null, onGo = null, act = undefined, className = '', children = null, ...rest }) {
  const cls = `nw-st${one ? ' nw-one' : ''}${go ? ' has-go' : ''} ${className}`, inner = <><span className="nw-st-b"><span className="nw-st-h">{Icon && <span className="nw-tile" aria-hidden="true"><Icon size={20} /></span>}<span><span className="nw-st-l">{color && <Dot color={color} />}{title}</span>{small && <span className="nw-st-s">{small}</span>}</span></span><span className="nw-fig">{fig}</span>{children}</span>{go && (onGo ? <button type="button" className="nw-st-go" onClick={onGo} data-act={act}>{go}<ChevronRight size={17} aria-hidden="true" /></button> : <span className="nw-st-go">{go}<ChevronRight size={17} aria-hidden="true" /></span>)}</>
  if (to) return <Link to={to} className={cls} {...rest}>{inner}</Link>
  return onClick ? <button type="button" className={cls} onClick={onClick} {...rest}>{inner}</button> : <section className={cls} aria-label={title} {...rest}>{inner}</section>
}
// A number that is a tab: the blue one (on) is the list below it. color = the dot that says what it means. away = it opens another page.
export function Pick({ on = false, color = null, title, fig, small, to, away = false, ...rest }) {
  return <Link to={to} className={`nw-st nw-pick${on ? ' nw-one' : ''}`} aria-current={on ? 'true' : undefined} {...rest}><span className="nw-st-b"><span className="nw-st-l">{color && <Dot color={color} />}{title}{away && <ChevronRight size={17} aria-hidden="true" />}</span><span className="nw-fig">{fig}</span>{small && <span className="nw-st-s">{small}</span>}</span></Link>
}
// Numbers in one line. rows: [value, word, key, to, on]
export const Quick = ({ rows, label, ...rest }) => (
  <ul className="nw-quick" aria-label={label} {...rest}>{rows.filter(Boolean).map(([v, l, k, to, on]) => { const inner = <><b>{v}</b> {l}</>; return <li key={k || l}>{to ? <Link to={to} className={on ? 'is-on' : ''} aria-current={on ? 'true' : undefined} data-quick={k}>{inner}</Link> : <span data-quick={k}>{inner}</span>}</li> })}</ul>
)

// What's one tap deeper: a quiet tile with what's behind it. rows: { k, icon, label, line, to | onClick, dot }
export function Deep({ rows, label = 'More' }) {
  const list = rows.filter(Boolean)
  return list.length > 0 && <nav className="nw-deep" aria-label={label} data-pieces="">{list.map(({ k, icon: Icon, label: l, line, to, onClick, dot }) => {
    const inner = <><Icon size={19} aria-hidden="true" /><span><b>{l}{dot && <i className="nw-dot" role="img" aria-label="New" />}</b><small>{line}</small></span><ChevronRight size={16} aria-hidden="true" /></>
    return to ? <Link key={k} to={to} data-deep={k}>{inner}</Link> : <button key={k} type="button" aria-haspopup="dialog" onClick={onClick} data-deep={k}>{inner}</button>
  })}</nav>
}

export const Card = ({ title, aside = null, sub = null, className = '', children, ...rest }) => (
  <section className={`fx-tile nw-card ${className}`} aria-label={typeof title === 'string' ? title : undefined} {...rest}>
    {(title || aside) && <header className="nw-card-h">{title && <div className="tp-grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>}{aside}</header>}
    {children}
  </section>
)

// A quiet button, or (blue) the one the page or the panel is for.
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

// A small menu: beside its button on a computer, a sheet from the bottom on a phone. rows: { key, icon, label, sub, onClick | to, line }. foot = what's
// under the rows.
export function Menu({ open, onClose, at, label, head = null, foot = null, rows, className = '', hover = false }) {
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
        {foot}
      </section>
    </div>, document.body)
}
