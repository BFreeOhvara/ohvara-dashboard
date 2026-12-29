import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Loader2, Phone as PhoneIco, User } from 'lucide-react'
import { AuAlert, AuField, PhoneField } from './AuthShell'
import { TermsLine } from './TermsLine'
import { validUsPhone } from './authUtils'
import { TERMS_VERSION, termsAgreedHere } from '../../lib/oauth'
import { hasRealName, joinName, joinNameCased, personName, splitName } from '../../lib/personName'
import { toE164 } from '../../template/phoneMask'
import { CHOICES, PICK_ONE, QUESTION, forgetLicensed, heldLicensed } from '../../lib/licensed1278'
import { useSure } from './useSure'
import './licensed.css'

// P1278 — the question, and the card for somebody who's signed in and hasn't answered yet. Its one confirm: Sure.jsx.

export function LicensedQuestion({ value, onPick, error }) {
  return (
    <fieldset className={`lc-ask${error ? ' is-err' : ''}`} data-licensed-ask>
      <legend>{QUESTION}</legend>
      <div className="lc-two">
        {CHOICES.map(c => (
          <label key={c.title} className={`lc-pick${value === c.yes ? ' is-on' : ''}`}>
            <input type="radio" name="licensed" checked={value === c.yes} onChange={() => onPick(c.yes)} data-licensed={c.yes ? 'yes' : 'no'} />
            <i aria-hidden="true"><Check size={13} strokeWidth={3.2} /></i>
            <span><b>{c.title}</b><small>{c.sub}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// What Google or Apple told us about their name.
function nameOf(session, name) {
  const m = session?.user?.user_metadata || {}
  const g = [m.given_name, m.first_name].find(hasRealName), f = [m.family_name, m.last_name].find(hasRealName)
  return g || f ? [g?.trim() || '', f?.trim() || ''] : splitName(personName(name, m.full_name, m.name))
}
// Signed in, not answered yet: the question, and only what we don't have. An answer they confirmed before Google or Apple isn't asked again, and with
// nothing missing it goes by itself. need = { name, phone, terms }. onSend throws what to show.
export function LicensedCard({ phone, session, name, need, sub, onSend, onSwitch }) {
  const [held] = useState(heldLicensed)
  const [open, setOpen] = useState(held === null)
  const [yes, setYes] = useState(held)
  const [start] = useState(() => nameOf(session, name))
  const [first, setFirst] = useState(start[0]), [last, setLast] = useState(start[1])
  const [cell, setCell] = useState('')
  const [agree, setAgree] = useState(termsAgreedHere)
  const [bad, setBad] = useState(null) // { k, msg }
  const [busy, setBusy] = useState(false)
  const [confirm, box] = useSure()
  const askName = need.name && !(start[0] && start[1]), askTerms = need.terms && !termsAgreedHere()

  async function send(sureAlready) {
    if (busy) return
    if (yes === null) return setBad({ k: 'licensed', msg: PICK_ONE })
    if (need.name && (!first.trim() || !last.trim() || joinName(first, last).includes('@'))) return setBad({ k: 'name', msg: 'Type your first and last name.' })
    if (need.phone && !validUsPhone(cell)) return setBad({ k: 'phone', msg: 'Type a valid US cell number.' })
    if (need.terms && !agree) return setBad({ k: 'terms', msg: 'Agree to the Terms and Privacy Policy to continue.' })
    setBad(null)
    if (!sureAlready && !(await confirm(yes))) return
    setBusy(true)
    try {
      await onSend({ licensed: yes, ...(need.name ? { full_name: joinNameCased(first, last) } : null), ...(need.phone ? { phone: toE164(cell) } : null), ...(need.terms ? { terms: TERMS_VERSION } : null) })
    } catch (e) { setBusy(false); setBad({ k: e.code, msg: e.message }); if (e.code === 'licensed') setOpen(true) }
  }
  const auto = held !== null && !askName && !need.phone && !askTerms, ran = useRef(false)
  useEffect(() => { if (auto && !ran.current) { ran.current = true; send(true) } })

  if (auto && !bad) return <div className="pub-wait" aria-busy="true"><Loader2 size={24} className="animate-spin" aria-label="Loading" /></div>
  return (
    <form onSubmit={e => { e.preventDefault(); send(!open && yes === held) }} noValidate data-licensed-card>
      <h2>{open ? 'First, one question' : 'One more thing'}</h2>
      <p className="sx-card-sub">{open ? sub || 'It opens the right portal for you.' : 'Just this, and you’re in.'}</p>
      {bad && <AuAlert>{bad.msg}</AuAlert>}
      {open ? <LicensedQuestion value={yes} onPick={v => { setYes(v); setBad(null) }} error={bad?.k === 'licensed'} />
        : <p className="lc-said"><span>{yes ? 'You’re licensed' : 'You’re not licensed yet'}</span><button type="button" className="sx-link" onClick={() => { forgetLicensed(); setYes(null); setOpen(true) }}>Change</button></p>}
      {askName && (
        <div className="sx-two">
          <AuField first label="First name" icon={User} name="given-name" autoComplete="given-name" autoCapitalize="words" value={first} onChange={e => setFirst(e.target.value)} placeholder="First name" error={bad?.k === 'name' && !first.trim()} />
          <AuField first label="Last name" icon={User} name="family-name" autoComplete="family-name" autoCapitalize="words" value={last} onChange={e => setLast(e.target.value)} placeholder="Last name" error={bad?.k === 'name' && !last.trim()} />
        </div>
      )}
      {need.phone && <PhoneField first={!askName} label="Cell phone" icon={PhoneIco} name="tel" value={cell} onChange={setCell} placeholder={phone ? 'Cell phone' : '(555) 123-4567'} error={bad?.k === 'phone'} />}
      {askTerms && <TermsLine checked={agree} onChange={v => { setAgree(v); if (bad?.k === 'terms') setBad(null) }} error={bad?.k === 'terms'} />}
      <button type="submit" className="sx-btn" style={{ marginTop: 16 }} disabled={busy} data-licensed-go>
        {busy ? <Loader2 size={18} className="animate-spin" aria-label="Saving" /> : <>Continue<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      {onSwitch && <div className={phone ? 'pa-alt' : 'sx-center-note'}><button type="button" className="sx-link" onClick={onSwitch}>Use a different account</button></div>}
      {box}
    </form>
  )
}
