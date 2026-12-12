import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { User, Mail, Lock, ArrowRight, Loader2, Check, Clock, PhoneCall, ListChecks, Wallet, Link2Off, LayoutDashboard, ShieldCheck, Landmark } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { AuField, PasswordField, AuCheck, AuAlert } from '../components/auth/AuthShell'
import { SignInFrame } from '../components/auth/SignInFrame'
import { PhoneAuthPage } from '../components/auth/PhoneAuth'
import { usePhoneAuth } from '../components/auth/usePhoneAuth'
import { joinName } from '../lib/personName'
import { keepSubmitVisible, EMAIL_RE, SUPPORT_EMAIL, AGENT_PERKS } from '../components/auth/authUtils'
import { joinNotice } from '../lib/agency1131.js'
import { Captcha } from '../components/auth/Captcha'
import { isCaptchaError } from '../lib/captchaGate'

// Create account — Prompt 781 (mockups media/sign-in/Join + JoinPhone in the
// vault). Reached from an invite: /join?t=<token>, the text's short
// /j/<token>, or the older /join/<token>. Name, email, password; no username,
// no step bar. Create account signs them straight in to their role's home.
//
// Email invite: the email is filled from the invite and locked (P731).
// Text invite: no email is known, so they type one; it's confirmed after
// (claim-invite mails a link, the portal shows a banner until it's clicked).
// Role comes from the invite; nobody else ever sees the password.
//
// P1151 (Brayden, Dec 11: Nate's page "didn't look right"): the page now uses the sign-in page's look: the P895
// frame on desktop (SignInFrame) and the phone layout (PhoneAuthPage) under 768 px, light and dark. It was on
// P781's old navy shell, and phones got the desktop layout squeezed.

const PERKS = {
  agent: AGENT_PERKS, // P996: what an agent gets now (was the old cancel-call lines)
  fulfillment: [
    [ListChecks, 'Your calls, lined up', 'Today shows your next call and everything after it.'],
    [PhoneCall, 'Call from the portal', 'Ring the client and carrier, merge, done.'],
    [Wallet, null, 'Paid automatically every Monday.'],
  ],
  // P1004: an admin invite (only the owner sends one). Same admin side as the owner's, every page and permission.
  admin: [
    [LayoutDashboard, 'The whole admin side', 'Every page, every permission. The same portal as the owner.'],
    [ShieldCheck, 'Your own sign-in', 'Your own password, and two-step sign-in in Settings.'],
    [Landmark, 'Your own payout bank', 'Add it in Settings. Owner payouts start once they’re switched on.'],
  ],
}

const dollars = c => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`

function roleWords(role, invite) {
  if (role === 'fulfillment') return 'Fulfillment'
  if (role === 'admin') return 'an admin'
  return invite?.team ? `an agent on ${invite.team}` : 'an agent'
}

function Story({ role, pay, invite }) {
  const perks = PERKS[role] || PERKS.agent
  return (
    <div className="lg-story">
      <span className="lg-pill"><i />{invite ? `Invited as ${roleWords(role, invite)}` : 'Your invite'}</span>
      <h1 className="lg-h1">You’re invited to <span className="lg-grad">Ohvara.</span></h1>
      <p className="lg-lede">
        {role === 'fulfillment' ? 'Make the cancel calls. Get paid every Monday.' : role === 'admin' ? 'Make your account and the admin side opens right away.' : 'Make your account and your portal opens right away.'}
      </p>
      <ul className="lg-perks">
        {perks.map(([Icon, t, sub], i) => {
          // Fulfillment's pay line uses the live pay-per-cancel setting.
          const title = t ?? (pay != null ? `${dollars(pay)} per verified cancel` : 'Paid per verified cancel')
          return (
            <li key={i}>
              <span className="lg-perk-ico" aria-hidden="true"><Icon size={17} strokeWidth={2} /></span>
              <span><b>{title}</b><span>{sub}</span></span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function DeadInvite({ reason }) {
  const used = reason === 'used'
  const expired = reason === 'expired'
  return (
    <>
      <span className="sx-big-ico sx-big-ico--warn">{used ? <Check size={24} strokeWidth={2.2} /> : expired ? <Clock size={24} strokeWidth={2} /> : <Link2Off size={24} strokeWidth={2} />}</span>
      <h2>{used ? 'This invite was already used' : expired ? 'This invite has expired' : 'This invite link isn’t valid'}</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>
        {used ? 'Someone already made an account with it. If that was you, sign in instead.'
          : expired ? 'Invites work for 7 days. Ask whoever invited you to send a new one.'
          : 'Check that you opened the whole link. If it still doesn’t work, ask whoever invited you for a new one.'}
      </p>
      {used
        ? <Link to="/login" className="sx-btn" style={{ marginTop: 20 }}>Go to sign in</Link>
        : <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('New Ohvara invite')}`} className="sx-btn" style={{ marginTop: 20 }}>Email support for a new invite</a>}
      <div className="sx-center-note">Need help? <a className="sx-soft" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></div>
    </>
  )
}

export default function Join() {
  const params = useParams()
  const [search] = useSearchParams()
  const token = params.token || search.get('t') || ''
  const { signIn } = useAuth()
  const phone = usePhoneAuth()
  const navigate = useNavigate()

  const [checking, setChecking] = useState(true)
  const [invite, setInvite] = useState(null) // { role, email, byText, pay } when valid
  const [reason, setReason] = useState(null)
  const [form, setForm] = useState({ first: '', last: '', email: '', password: '' })
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState('')
  const [bad, setBad] = useState({})
  const [submitting, setSubmitting] = useState(false)
  // P1141: the sign-in right after an invite is claimed had no bot-check token, so with the check on it was refused.
  // The token is fetched before the claim, so a failed check stops before an account is made.
  const captchaApi = useRef(null)
  const [botChecking, setBotChecking] = useState(false)
  // P1120: a team invite sent by text only works for that phone: a 6-digit code texted to it.
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function check() {
      if (!token) { setReason('invalid'); setChecking(false); return }
      const { data, error: fnError } = await supabase.functions.invoke('claim-invite', { body: { action: 'check', token } })
      if (cancelled) return
      if (!fnError && data?.valid) {
        setInvite({ role: data.role, email: data.email || null, byText: !!data.by_text, pay: data.pay_per_cancel_cents ?? null, team: data.team || null, agency: data.team_kind === 'agency', owner: data.team_owner || null, needsCode: !!data.needs_code, phoneEnd: data.phone_end || null })
        // Prompt 731: an email invite an agent sent only works for that address.
        if (data.email) setForm(f => ({ ...f, email: data.email }))
      } else {
        setReason(data?.reason || 'invalid')
      }
      setChecking(false)
    }
    check()
    return () => { cancelled = true }
  }, [token])

  const pw = form.password
  const has8 = pw.length >= 8
  const hasNum = /\d/.test(pw)
  const hasSym = /[^A-Za-z0-9]/.test(pw)

  async function handleSubmit(e) {
    e?.preventDefault()
    setError('')
    const name = joinName(form.first, form.last)
    const email = form.email.trim()
    if (!form.first.trim() || !form.last.trim()) { setBad({ name: true }); return setError('Type your first and last name.') }
    if (!EMAIL_RE.test(email)) { setBad({ email: true }); return setError('Type a valid email address.') }
    if (!has8 || !hasNum) { setBad({ pw: true }); return setError('Your password needs 8 or more characters and a number.') }
    if (invite?.needsCode && code.replace(/\D/g, '').length !== 6) { setBad({ code: true }); return setError(codeSent ? 'Type the 6-digit code we texted you.' : 'Send yourself a code first.') }
    if (!agree) { setBad({ agree: true }); return setError('Agree to the Terms and Privacy Policy to continue.') }
    setBad({})
    setSubmitting(true)
    let claimed = false
    try {
      let botToken = ''
      if (captchaApi.current) { setBotChecking(true); try { botToken = await captchaApi.current.getToken() } finally { setBotChecking(false) } }
      const { data, error: fnError } = await supabase.functions.invoke('claim-invite', {
        body: { action: 'claim', token, full_name: name, email, password: pw, ...(invite?.needsCode ? { code: code.replace(/\D/g, '') } : {}) },
      })
      // supabase-js surfaces non-2xx as fnError with the body unread — pull
      // the function's real error message out of the response when present.
      if (fnError) {
        let msg = 'Couldn’t create your account. Try again.'
        try {
          const body = await fnError.context?.json()
          if (body?.error) msg = body.error
        } catch { /* keep generic */ }
        throw new Error(msg)
      }
      if (data?.error) throw new Error(data.error)
      claimed = true

      // Account created — sign them straight in and let RoleRedirect route.
      await signIn(email.toLowerCase(), pw, botToken)
      navigate('/', { replace: true })
    } catch (err) {
      const m = err.message || ''
      if (/already exists/i.test(m)) setBad({ email: true })
      if (isCaptchaError(err)) setError(claimed ? 'Your account is ready. Sign in to continue.' : 'Please try again. Our quick security check didn’t finish.')
      else setError(m || 'Couldn’t create your account. Try again.')
      setSubmitting(false)
    }
  }

  async function sendCode() {
    setError('')
    setSending(true)
    try {
      const { error: fnError } = await supabase.functions.invoke('claim-invite', { body: { action: 'code', token } })
      if (fnError) {
        let msg = 'Couldn’t text the code. Try again.'
        try { const body = await fnError.context?.json(); if (body?.error) msg = body.error } catch { /* keep generic */ }
        throw new Error(msg)
      }
      setCodeSent(true)
    } catch (err) { setError(err.message) }
    setSending(false)
  }

  const role = invite?.role === 'fulfillment' || invite?.role === 'admin' ? invite.role : 'agent'

  const label = checking ? 'Checking your invite' : invite ? 'Create your account' : 'Invite'
  const body = checking ? (
    <div style={{ padding: '48px 0', display: 'flex', justifyContent: 'center', color: 'var(--sh-acc-line)', minHeight: 252, alignItems: 'center' }}>
      <Loader2 size={24} className="animate-spin" aria-label="Checking your invite" />
    </div>
  ) : !invite ? (
    <DeadInvite reason={reason} />
  ) : (
    <form onSubmit={handleSubmit} onFocus={keepSubmitVisible} noValidate>
      <h2>{phone ? 'Create account' : 'Create your account'}</h2>
      <p className="sx-card-sub">You’re invited as {roleWords(role, invite)}. You’ll sign in with your email.</p>
      {error && <AuAlert>{error}</AuAlert>}
      <div className="sx-two">
        <AuField first label="First name" icon={User} name="given-name" autoComplete="given-name" autoCapitalize="words"
          value={form.first} onChange={e => setForm(f => ({ ...f, first: e.target.value }))}
          placeholder="First name" error={!!bad.name} />
        <AuField first label="Last name" icon={User} name="family-name" autoComplete="family-name" autoCapitalize="words"
          value={form.last} onChange={e => setForm(f => ({ ...f, last: e.target.value }))}
          placeholder="Last name" error={!!bad.name} />
      </div>
      <AuField label="Email" icon={Mail} type="email" inputMode="email" name="email" autoComplete="username"
        autoCapitalize="none" spellCheck={false} value={form.email}
        onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder={phone ? 'Email' : 'you@email.com'}
        locked={!!invite.email} required={!invite.email} error={!!bad.email}
        hint={!invite.email && invite.byText ? 'We’ll send a link to confirm it.' : null} hintId="join-email-hint" />
      <PasswordField label="Password" icon={Lock} name="new-password" autoComplete="new-password"
        value={pw} onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
        placeholder={phone ? 'Password' : 'Make a password'} error={!!bad.pw} aria-describedby="join-pw-checks" />
      <div className="sx-checks" id="join-pw-checks" aria-live="polite">
        <span className={has8 ? 'is-on' : ''}>{has8 ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}8+ characters<span className="sx-sr">{has8 ? ' (done)' : ' (needed)'}</span></span>
        <span className={hasNum ? 'is-on' : ''}>{hasNum ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}A number<span className="sx-sr">{hasNum ? ' (done)' : ' (needed)'}</span></span>
        <span className={hasSym ? 'is-on' : ''}>{hasSym ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}A symbol (optional)</span>
      </div>
      {invite.needsCode && (
        <div className="sx-code">
          <AuField label={`Code texted to the phone ending ${invite.phoneEnd || ''}`} icon={Lock} inputMode="numeric" name="one-time-code" autoComplete="one-time-code"
            value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" error={!!bad.code} />
          <button type="button" className="sx-link sx-link--soft" onClick={sendCode} disabled={sending}>{sending ? 'Sending…' : codeSent ? 'Text me a new code' : 'Text me a code'}</button>
        </div>
      )}
      {invite.team && invite.agency && <p className="sx-card-sub sx-join-notice">{joinNotice(invite.team, invite.owner)}</p>}
      <AuCheck terms checked={agree} onChange={setAgree} error={!!bad.agree}>
        I agree to the <a className="sx-link sx-link--soft" href="https://ohvara.com/terms" target="_blank" rel="noreferrer">Terms</a> and <a className="sx-link sx-link--soft" href="https://ohvara.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
      </AuCheck>
      <Captcha api={captchaApi} />
      <button type="submit" className="sx-btn" style={{ marginTop: phone ? 12 : 16 }} disabled={submitting}>
        {submitting ? <><Loader2 size={18} className="animate-spin" />{botChecking ? 'Checking…' : 'Creating your account…'}</> : phone ? 'Create account' : <>Create account<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      {phone
        ? <p className="pa-alt">Already have an account? <Link to="/login">Sign in</Link></p>
        : <div className="sx-center-note">Already have an account? <Link to="/login">Sign in</Link></div>}
    </form>
  )

  if (phone) return <PhoneAuthPage label={label}>{body}</PhoneAuthPage>
  return <SignInFrame label={label} busy={checking} story={<Story role={role} pay={invite?.pay} invite={invite} />}>{body}</SignInFrame>
}
