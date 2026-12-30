import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { X, Check, ArrowLeft, AlertCircle, Eye } from 'lucide-react'
import { useStretchPill } from '../hooks/useStretchPill'
import { useFitTabs, MoreTab } from './m/FitTabs'
import { usePhone } from './m/phone'
import { hueFor, avatarHue, isSupportPerson } from './avatarHue'
import { SupportAvatar } from '../components/ui/SupportAvatar'
import { useExit, still } from './motion'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import { LOOK_ONLY, onLookNo, saidJustNow } from '../lib/onlyLooks1288'

// Small pieces every template screen shares. Drawers, modals and the note are portaled to document.body: the
// page ease-in wrapper keeps a transform, which would pin position: fixed to the wrapper instead of the window.

// note(words) = it worked, with a check mark. note.bad(words) = it didn't, with a warning sign: never a check mark on a failure.
const ToastCtx = createContext(Object.assign(() => {}, { bad: () => {} }))
export const useNote = () => useContext(ToastCtx)

// Who is signed in. At /template it's the sample agent and nothing leaves the browser; at the real agent URLs
// AgentShell passes the real name, the real sign-out and the existing delete-account dialog (live: true).
const SAMPLE_ACCOUNT = { live: false, name: 'Dana Whitfield', signOut: null, DeleteDialog: null }
const AccountCtx = createContext(SAMPLE_ACCOUNT)
export const useAccount = () => useContext(AccountCtx)
export function AccountProvider({ value, children }) {
  return <AccountCtx.Provider value={value || SAMPLE_ACCOUNT}>{children}</AccountCtx.Provider>
}

export function NoteProvider({ children }) {
  const [note, setNote] = useState(null)
  const say = useCallback((text, bad = false) => { if (!saidJustNow()) setNote({ text, bad, k: Date.now() }) }, [])
  // P1288: an account that only looks tapped something that would save, send, call or message. That sentence, not the button's own.
  useEffect(() => onLookNo(() => setNote({ text: LOOK_ONLY, look: true, k: Date.now() })), [])
  const show = useMemo(() => Object.assign(text => say(text), { bad: text => say(text, true) }), [say])
  useEffect(() => {
    if (!note) return undefined
    const t = setTimeout(() => setNote(null), note.bad || note.look ? 6000 : 3200) // longer when there's something to do about it
    return () => clearTimeout(t)
  }, [note])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {note && createPortal(<div className={`tp tp-note-toast${note.bad ? ' is-bad' : ''}`} role={note.bad ? 'alert' : 'status'} key={note.k}>{note.look ? <Eye size={16} aria-hidden="true" /> : note.bad ? <AlertCircle size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}{note.text}</div>, document.body)}
    </ToastCtx.Provider>
  )
}

// P914: a drawer or pop-up never just vanishes. X, Escape and clicking outside play its way out first (one shared
// motion, shell914.css), then call onClose, so it slides out even when the caller unmounts it on close. A caller that
// closes it from its own button (Cancel, Save) keeps it on screen for the play-out with useKeep(open) below.
// P1011: locked = it can't be closed (no X, no scrim click, no Escape) until the caller closes it, e.g. the Dialer's
// result pop-up.
// P1215: onBack shows a back arrow top-left (a two-step sheet's second step); Escape then goes back a step, even when
// locked (locked only stops it from closing).
export function Drawer({ open, onClose, center = false, locked = false, onBack = null, title: t, sub: s, children: c, footer: f }) {
  const [shown, leaving] = useExit(open)
  const [shutting, setShutting] = useState(false)
  // Played out by shut: once the caller closes it, don't play the way out a second time (useExit's leave).
  const [gone, setGone] = useState(false)
  if (open && gone) setGone(false)
  const timer = useRef(0)
  const layer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const shut = useCallback(() => {
    if (still()) { onClose(); return }
    if (timer.current) return
    setShutting(true)
    timer.current = setTimeout(() => { timer.current = 0; setShutting(false); setGone(true); onClose() }, 220)
  }, [onClose])
  // While it plays out it keeps showing what it showed while open (callers often clear that state on close). Kept
  // with React's "adjust state during render" pattern: it re-renders at once with the same props, so it settles.
  const [held, setHeld] = useState({ t, s, c, f })
  if (open && !shutting && (held.t !== t || held.s !== s || held.c !== c || held.f !== f)) setHeld({ t, s, c, f })
  const { t: title, s: sub, c: children, f: footer } = open && !shutting ? { t, s, c, f } : held
  useEffect(() => {
    if (!open || (locked && !onBack)) return undefined
    // P1160: Escape closes only the top one (the payment window over a Start drawer closes alone).
    const onKey = e => { if (e.key === 'Escape') { const all = document.querySelectorAll('.tp-layer'); if (!layer.current || all[all.length - 1] === layer.current) { if (onBack) onBack(); else shut() } } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, shut, locked, onBack])
  if (!shown || (gone && !open)) return null
  const out = leaving || shutting
  return createPortal(
    <div ref={layer} className={`tp tp-layer${out ? ' is-leaving' : ''}`} role="presentation">
      {locked ? <div className="tp-scrim tp-bare" aria-hidden="true" /> : <button type="button" className="tp-scrim tp-bare" aria-label="Close" tabIndex={out ? -1 : undefined} onClick={shut} />}
      <section className={`tp-sheet ov-card${center ? ' is-center' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="tp-sheet-h">
          {onBack && !out && <button type="button" className="fx-x tp-back" aria-label="Back" onClick={onBack}><ArrowLeft size={18} /></button>}
          <div className="tp-grow"><h2 className="tp-h2">{title}</h2>{sub && <p className="tp-sub">{sub}</p>}</div>
          {/* The record drawer's round X: turns a quarter on hover (flow.css .fx-x) */}
          {!locked && <button type="button" className="fx-x" aria-label="Close" onClick={shut}><X size={18} /></button>}
        </header>
        <div className="tp-sheet-b">{children}</div>
        {footer && <footer className="tp-sheet-f">{footer}</footer>}
      </section>
    </div>,
    document.body,
  )
}

// P1188: words that start with a letter or number only (a WhatsApp name like "Roos 🔥" → "R", never half an emoji)
export const initials = name => name.split(/\s+/).filter(w => /^[\p{L}\p{N}]/u.test(w)).map(w => w[0]).slice(0, 2).join('') || Array.from(name.trim())[0] || ''
// tone: a lead's or client's current stage tone (P843); without it the person's stable palette colour (P842).
// P1001: Ohvara Support is the logo; everyone else one colour per person (avatarHue: their user id when known).
export const Avatar = ({ name, tone, id = null }) => (isSupportPerson(name)
  ? <SupportAvatar className="tp-av" />
  : <span className={`tp-av av-${tone ? hueFor(name, tone) : avatarHue(name, id)}${tone ? ' is-status' : ''}`} aria-hidden="true">{initials(name)}</span>)
export const Chip = ({ tone = 'blue', children }) => <span className={`tp-chip is-${tone}`}><i />{children}</span>
// P929: test accounts never see a "sample" label.
// P1017: never on real data (a real account has no sample prices); test accounts never see it either (P929).
export const SampleTag = ({ children = 'Sample price' }) => { const real = useContext(AccountCtx)?.view?.mode === 'real'; return useIsTestAccount() ? null : real ? null : <span className="tp-tag">{children}</span> }
export const Money = ({ v, cents = true, size = '' }) => (
  <span className={`tp-money ${size}`}>{`$${Number(v).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`}</span>
)
// Legal, terms, privacy and consent wording is never written here: it stays a visible placeholder.
export const Pending = ({ children = 'Consent wording pending' }) => <p className="tp-pending">{children}</p>

// P842: the one tab / segmented control. Every tab group in the shell renders through it (top bar, Leads, Activity,
// Calendar, Settings, Billing and plan toggles, Clients status, the day and result pickers), so they all share the
// same stretch (useStretchPill) and the same selected colour (flow.css P842 .fx-pt.is-on).
//   items: [{ key, label, count?, to?, icon?, className?, extra?, title? }]
//   as: 'nav' renders router links (aria-current); otherwise buttons with role tab (or radio when role="radiogroup").
// P1230: on a phone the bar never scrolls or squeezes: what fully fits shows, the rest is behind More (m/FitTabs).
//   fit: false = this row wraps instead (answer chips in a form); a radio group only fits when asked (its answers all show).
//   an item's attn puts a dot on More while that item is hidden.
export function PillTabs({ items, value, onChange, label, className = '', itemClass = '', role = 'tablist', as, persistKey, innerRef, fit: canFit = role === 'tablist' }) {
  const ownRef = useRef(null)
  const ref = innerRef || ownRef
  const phone = usePhone()
  const fit = useFitTabs(ref, items, value, phone && canFit && as !== 'nav')
  useStretchPill(ref, { activeKey: value, selector: '.is-on', persistKey })
  const cls = o => `fx-pt ${itemClass} ${o.className || ''}${value === o.key ? ' is-on on' : ''}`.replace(/\s+/g, ' ').trim()
  const inner = o => <>{o.icon && <o.icon size={15} aria-hidden="true" />}{o.label}{o.count != null && <b className="fx-pt-n">{o.count}</b>}{o.extra}</>
  if (as === 'nav') {
    return (
      <nav className={className} ref={ref} aria-label={label}>
        {items.map(o => <Link key={o.key} to={o.to} className={cls(o)} aria-current={value === o.key ? 'page' : undefined}>{inner(o)}</Link>)}
      </nav>
    )
  }
  const radio = role === 'radiogroup'
  return (
    <div className={`${className}${fit.row}`} ref={ref} role={role} aria-label={label}>
      {/* P843: every item stays a <button>, selected or not. Swapping the selected one to a <span> (P842) made React
          replace the element on every click, so the hook lost the old pill's position and nothing flew. The selected
          one is disabled: there is nothing to do on it, as with the old span. */}
      {fit.shown.map(o => {
        const on = value === o.key
        return (
          <button key={o.key} type="button" data-ft-i={fit.row ? '' : undefined} role={radio ? 'radio' : 'tab'} title={o.title}
            {...(radio ? { 'aria-checked': on } : { 'aria-selected': on })} className={cls(o)} disabled={on} onClick={on ? undefined : () => onChange(o.key)}>
            {inner(o)}
          </button>
        )
      })}
      <MoreTab fit={fit} value={value} onPick={onChange} label={label} role={radio ? 'radio' : 'tab'} className={cls(fit.active || {}).replace(' is-on on', '') + (fit.active ? ' on' : '')} />
    </div>
  )
}

export function Seg({ options, value, onChange, label, className = '', role }) {
  return <PillTabs items={options} value={value} onChange={onChange} label={label} role={role} className={`tp-seg ${className}`.trim()} />
}

export function Switch({ on, onChange, label }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`tp-switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}><span /></button>
}

export function Field({ label, children, hint }) {
  return <label className="tp-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Empty({ title, sub }) {
  return <div className="tp-empty"><b>{title}</b><span>{sub}</span></div>
}
