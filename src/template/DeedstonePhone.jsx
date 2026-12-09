import { useState } from 'react'
import { Smartphone, MessageSquareText, PhoneCall, Check } from 'lucide-react'
import { Chip, useNote } from './kit'
import { PhoneInput } from './PhoneInput'
import { useDeedstone, useDataSource } from './data'
import { CODE_WORDS, codeOk, shown } from '../lib/deedstoneCall'
import { SAMPLE_CODE } from './deedstone.js'
import './deedstone916.css'

// P1139 (Brayden, Dec 9) — one verified cell per agent. The Dialer rings it on desktop, live transfers ring it, and for
// a team agent it's how a call to their Kinward number knows it's them. The code comes by text first (Twilio Verify,
// cell-verify), with "Call me instead" as the backup. Changing the number needs a new code.
// CellVerify is the box itself: Settings (DeedstonePhone), the Dialer's red "Connect your phone number" and the sign-up
// gate (CellGate) all use it. P1126 history: it used to be a voice call only (deedstone_code_begin, now unused).
export function CellVerify({ me, onDone, autoFocus = false, cancel = null }) {
  const ds = useDeedstone()
  const sample = useDataSource() === 'sample'
  const note = useNote()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [channel, setChannel] = useState('sms')
  const [restart, setRestart] = useState(false)
  const waiting = me.pending && !!me.pendingPhone && !restart

  const send = async (how = 'sms') => {
    setBusy(true); setErr('')
    try {
      await ds.sendCode(restart || !me.pendingPhone ? phone : me.pendingPhone, how)
      setChannel(how); setRestart(false); setCode('')
      await me.refresh()
      note(how === 'call' ? 'Calling you now with your code' : 'Code sent. Check your texts')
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
      {!waiting && (
        <div className="ds-phone-row">
          <PhoneInput className="tp-input ds-tel-in" value={phone} onChange={d => setPhone(d)} aria-label="Your cell number" autoFocus={autoFocus}
            onKeyDown={e => { if (e.key === 'Enter' && phone.length === 10 && !busy) send('sms') }} />
          <button type="button" className="tp-primary fx-accent" onClick={() => send('sms')} disabled={busy || phone.length !== 10}>
            <MessageSquareText size={16} aria-hidden="true" />{busy ? 'Sending…' : 'Text me a code'}
          </button>
          {cancel}
        </div>
      )}
      {waiting && (
        <>
          <p className="ds-hint">
            {channel === 'call' ? 'We’re calling ' : 'We texted a 6-digit code to '}<b className="ds-phone-n">{shown(me.pendingPhone)}</b>.
            {channel === 'call' ? ' Answer it and type the code you hear.' : ' Type it here.'}
            {' '}<button type="button" className="ds-link" onClick={() => { setRestart(true); setErr('') }} disabled={busy}>Wrong number?</button>
          </p>
          <div className="ds-phone-row">
            <input className="tp-input ds-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" aria-label="6-digit code"
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={e => { if (e.key === 'Enter' && codeOk(code) && !busy) confirm() }} />
            <button type="button" className="tp-primary fx-accent" onClick={confirm} disabled={busy || !codeOk(code)}><Check size={16} aria-hidden="true" />Confirm</button>
          </div>
          <div className="ds-phone-row ds-again">
            <button type="button" className="tp-btn ov-ghost sm" onClick={() => send('sms')} disabled={busy}><MessageSquareText size={14} aria-hidden="true" />Text me again</button>
            <button type="button" className="tp-btn ov-ghost sm" onClick={() => send('call')} disabled={busy}><PhoneCall size={14} aria-hidden="true" />Call me instead</button>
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
            ? 'The Dialer and live transfers ring it, and when you call your Kinward number from it we know it’s you.'
            : 'The Dialer and live transfers ring it. You call clients from it like any call.'}</p>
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
