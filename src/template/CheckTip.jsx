import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, X } from 'lucide-react'
import { tipKey } from '../lib/clientCheck.js'

// P1106 — under a "Still on the books?" ask: connecting carrier emails means we stop asking. Shown once per ask (the
// key is the set of draft dates asked about), gone for that ask once dismissed, back with the next ask.
// to = a link (portal pages); onOpen = a tap handler (the app, which opens its own Settings screen).
const seen = key => { try { return localStorage.getItem(key) === '1' } catch { return false } }

export function CheckTip({ drafts, to, onOpen, className = '' }) {
  const key = tipKey(drafts)
  const [hidden, setHidden] = useState(() => seen(key))
  if (hidden) return null
  const close = () => { setHidden(true); try { localStorage.setItem(key, '1') } catch { /* private mode: hides for now */ } }
  const label = 'connect your carrier emails'
  return (
    <p className={`ck-tip ${className}`.trim()} data-check-tip>
      <Mail size={14} aria-hidden="true" />
      <span className="tp-grow">Tip: {onOpen
        ? <button type="button" className="ck-tip-a" onClick={onOpen}>{label}</button>
        : <Link className="ck-tip-a" to={to}>{label}</Link>} and we{'’'}ll catch this for you, so we won{'’'}t need to ask.</span>
      <button type="button" className="ck-tip-x" aria-label="Hide this tip" onClick={close}><X size={14} aria-hidden="true" /></button>
    </p>
  )
}
