import { useState } from 'react'
import { Smartphone, MessageSquareText, Check } from 'lucide-react'
import { Chip, useNote } from './kit'
import { PhoneInput } from './PhoneInput'
import { phoneDigits } from './phoneMask'
import { useDeedstone, useDataSource } from './data'
import { CODE_WORDS, codeOk, shown } from '../lib/deedstoneCall'
import { SAMPLE_CODE } from './deedstone.js'
import './deedstone916.css'

// P1139 (Brayden, Dec 9) — one verified cell per agent. The Dialer rings it on desktop, live transfers ring it, and for
// a team agent it's how a call to their Kinward number knows it's them. The code comes by text first (Twilio Verify,
// cell-verify). Text only (Brayden, Dec 9: the voice-code backup was taken out). Changing the number needs a new code.
// CellVerify is the box itself: Settings (DeedstonePhone), the Dialer's verify / connect card and the sign-up
// cell wall (CellGate, removed in P1011) used it. P1126 history: it used to be a voice call only (deedstone_code_begin, now unused).
// P1162: `initial` = the cell typed on Create account (profiles.phone), so the sign-up check starts filled in.
// P1176: `onFile` = the number from sign-up (10 digits), shown filled in with one "Text me a code" tap.
export function CellVerify({ me, onDone, autoFocus = false, cancel = null, initial = '', onFile = '' }) {
  const ds = useDeedstone()
  const sample = useDataSource() === 'sample'
  const note = useNote()
  const [phone, setPhone] = useState(() => phoneDigits(initial))
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [restart, setRestart] = useState(false)
  const [other, setOther] = useState(false)
  const waiting = me.pending && !!me.pendingPhone && !restart
  const oneTap = !!onFile && !other && !restart && !waiting

  const send = async () => {
    setBusy(true); setErr('')
    try {
      await ds.sendCode(waiting ? me.pendingPhone : oneTap ? onFile : phone)
      setRestart(false); setCode('')
      await me.refresh()
      note('Code sent. Check your texts')
    } catch (e) { setErr(e.message || 'Couldn’t send the code. Try again.') }
    setBusy(false)
  }
  const confirm = async () => {
    setBusy(true); setErr('')
    try {
      const r = await ds.confirm(code)
      if (r?.ok) { setCode(''); setPhone(''); await me.refresh(); note('Your cell is verified'); onDone?.() }
      else setErr(CODE_WORDS[r?.reason] || 'That didn’t work. Try again.')
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <div className="ds-verify">
      {oneTap && (
        <>
          <div className="ds-phone-row">
            <input className="tp-input ds-tel-in" value={shown(onFile)} readOnly aria-label="Your cell number" />
            <button type="button" className="tp-primary fx-accent" onClick={send} disabled={busy}>
              <MessageSquareText size={16} aria-hidden="true" />{busy ? 'Sending…' : 'Text me a code'}
            </button>
          </div>
          <button type="button" className="ds-link ds-other" onClick={() => { setOther(true); setErr('') }} disabled={busy}>Use a different number</button>
        </>
      )}
      {!waiting && !oneTap && (
        <div className="ds-phone-row">
          <PhoneInput className="tp-input ds-tel-in" value={phone} onChange={d => setPhone(d)} aria-label="Your cell number" autoFocus={autoFocus || other}
            onKeyDown={e => { if (e.key === 'Enter' && phone.length === 10 && !busy) send() }} />
          <button type="button" className="tp-primary fx-accent" onClick={send} disabled={busy || phone.length !== 10}>
            <MessageSquareText size={16} aria-hidden="true" />{busy ? 'Sending…' : 'Text me a code'}
          </button>
          {cancel}
          {onFile && other && <button type="button" className="tp-btn ov-ghost" onClick={() => { setOther(false); setErr('') }} disabled={busy}>Cancel</button>}
        </div>
      )}
      {waiting && (
        <>
          <p className="ds-hint">
            We texted a 6-digit code to <b className="ds-phone-n">{shown(me.pendingPhone)}</b>. Type it here.
            {' '}<button type="button" className="ds-link" onClick={() => { setRestart(true); setErr('') }} disabled={busy}>Wrong number?</button>
          </p>
          <div className="ds-phone-row">
            <input className="tp-input ds-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" aria-label="6-digit code"
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={e => { if (e.key === 'Enter' && codeOk(code) && !busy) confirm() }} />
            <button type="button" className="tp-primary fx-accent" onClick={confirm} disabled={busy || !codeOk(code)}><Check size={16} aria-hidden="true" />Confirm</button>
          </div>
          <div className="ds-phone-row ds-again">
            <button type="button" className="tp-btn ov-ghost sm" onClick={send} disabled={busy}><MessageSquareText size={14} aria-hidden="true" />Text me again</button>
          </div>
          {sample && <p className="ds-hint">Sample: nothing is sent. The code is {SAMPLE_CODE}.</p>}
        </>
      )}
      {err && <p className="ds-err" role="alert">{err}</p>}
    </div>
  )
}

// Settings: "Your cell".
export function DeedstonePhone({ team = false }) {
  const ds = useDeedstone()
  const me = ds.usePhone()
  const [editing, setEditing] = useState(false)
  const asking = editing || !me.phone

  return (
    <section className="ds-phone" aria-labelledby="ds-phone-h">
      <div className="ds-phone-h">
        <div className="tp-grow">
          <b id="ds-phone-h">Your cell</b>
          <p className="tp-sub">{team
            ? 'Every Call rings it first, then we connect them from your Kinward number. The Dialer and live transfers ring it too, and when you dial your Kinward number from it we know it’s you.'
            : 'Every Call rings it first, then we connect them from your Kinward number. The Dialer and live transfers ring it too.'}</p>
        </div>
        {me.loading ? null : me.phone ? <Chip tone="green">Verified</Chip> : <Chip tone="red">Add your cell</Chip>}
      </div>

      {me.phone && !asking && (
        <div className="ds-phone-row">
          <Smartphone size={16} aria-hidden="true" /><span className="ds-phone-n">{shown(me.phone)}</span>
          <button type="button" className="tp-btn ov-ghost sm" onClick={() => setEditing(true)}>Change</button>
        </div>
      )}
      {asking && (
        <>
          {editing && <p className="ds-hint">A new number needs a new code. Your current number stays until the new one is verified.</p>}
          <CellVerify me={me} onDone={() => setEditing(false)}
            cancel={editing ? <button type="button" className="tp-btn ov-ghost" onClick={() => setEditing(false)}>Cancel</button> : null} />
        </>
      )}
    </section>
  )
}
