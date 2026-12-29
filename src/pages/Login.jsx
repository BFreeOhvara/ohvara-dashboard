import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { Mail, Lock, ShieldCheck, ShieldAlert, Loader2, ArrowRight, ArrowLeft, MailCheck, User, Phone as PhoneIco } from 'lucide-react'
import { joinName, joinNameCased, splitName, personName, hasRealName } from '../lib/personName'
import { useAuth } from '../hooks/useAuth'
import { usePublicTheme } from '../hooks/useTheme'
import { supabase, setKeepSignedIn, keepSignedIn } from '../lib/supabase'
import { isNativeApp, webUrl } from '../lib/native'
import { CodeBoxes } from '../components/agent/AgentUI'
import { AuField, PasswordField, PhoneField, AuCheck, AuAlert } from '../components/auth/AuthShell'
import { toE164 } from '../template/phoneMask'
import { PhoneAuthPage } from '../components/auth/PhoneAuth'
import { usePhoneAuth } from '../components/auth/usePhoneAuth'
import { SocialButtons } from '../components/auth/SocialButtons'
import { Captcha } from '../components/auth/Captcha'
import { isCaptchaError } from '../lib/captchaGate'
import { TermsLine } from '../components/auth/TermsLine'
import { parseAuthReturn, oauthErrorText, needsTerms, acceptTerms, OAUTH_ERROR_EVENT, takeOauthError, termsAgreedHere, APP_NO_ACCOUNT, pendingInviteToken } from '../lib/oauth'
import { forgetLicensed } from '../lib/licensed1278'
import { SERVER_DOWN, isServerDown } from '../lib/serverDown'
import { SignInFrame } from '../components/auth/SignInFrame'
import { LIMIT_KEYS, limitNote, safeReturnPath } from '../lib/sessionLimits'
import { OUT_KEYS, outText } from '../lib/deviceGuard'
import { keepSubmitVisible, EMAIL_RE, SUPPORT_EMAIL, validUsPhone } from '../components/auth/authUtils'

// P1153: the browser-side wrong-password wait (P999) is gone. Free any browser it left stuck. Supabase Auth's own
// per-IP limit and the bot check stay.
try { localStorage.removeItem('ohvara-signin-fails') } catch { /* storage blocked */ }

// Sign-in — Prompt 895: a fresh page on the agent shell's look (DESIGN.md v17:
// Urbanist, the --sh-* palette, frosted glass, the shell backdrop), in light
// and dark. The card sits in the middle of the screen; the story sits to its
// left and a sample of the lead flow (a lead called in seconds, a live call,
// a booked call) to its right. On phones and tablets the card comes first.
// Layout and tokens: ./login.css. The fields still come from AuthShell (the
// other signed-out pages keep P781's navy shell untouched).
//
// Logic unchanged from P781: the field says Email; the three legacy accounts
// still type their username into it and useAuth.signIn resolves it on the
// server (username-sign-in), unlisted. Two-step accounts get the code card
// after the password, and nothing past /login opens until it checks out.
// Forgot password goes through account-email: same answer whoever asks, and
// it only mails an account whose email is confirmed.

const WRONG = 'That email and password don’t match. Check them and try again.'
// P1141: the bot check itself failing is never a wrong password.
const CHECK_FAILED = 'Please try again. Our quick security check didn’t finish.'

// P970 — the page an agent was on when the portal signed them out (read here, cleared when they get there).
function peekReturnPath() {
  try { return safeReturnPath(sessionStorage.getItem(LIMIT_KEYS.back)) } catch { return null }
}

// DRAFT copy (P895) — for Brayden to OK or reword.
function Story() {
  return (
    <div className="lg-story">
      <span className="lg-pill"><i />For agents, VAs and admins</span>
      <h1 className="lg-h1">Every lead called <span className="lg-grad">in seconds.</span></h1>
      <p className="lg-lede">Ready now, they ring your phone. Not yet, they’re on your calendar.</p>
    </div>
  )
}

// P1007 (Brayden, Dec 1): an Apple / Google sign-up confirms its first and last name here, pre-filled from the
// provider when it sent one, before anything else opens. Only these sign-ups reach this step (email sign-ups type
// their name and accept the terms on Create account), so it shows exactly once, right after sign-up. Ticked the terms
// on Create account before choosing Apple / Google: the box starts ticked (the step still shows, for the name).
function prefillName(session, profile) {
  const meta = session?.user?.user_metadata || {}
  const given = [meta.given_name, meta.first_name].find(hasRealName)
  const family = [meta.family_name, meta.last_name].find(hasRealName)
  if (given || family) return [given?.trim() || '', family?.trim() || '']
  return splitName(personName(profile?.full_name, meta.full_name, meta.name))
}

function ConfirmNameStep({ phone, session, profile, refreshProfile, onSwitch }) {
  // P1162 (Brayden, Dec 12): "One more thing" asks only for what's still missing: the name if Google / Apple didn't
  // send both parts, the cell (Create account asks for it), and the terms box unless it was ticked on Create account.
  // Nothing missing: it finishes by itself.
  const [start] = useState(() => prefillName(session, profile))
  const [ask] = useState(() => ({ name: !start[0] || !start[1], phone: !profile?.phone, terms: !termsAgreedHere() }))
  const [first, setFirst] = useState(start[0])
  const [last, setLast] = useState(start[1])
  const [cell, setCell] = useState('')
  const [agree, setAgree] = useState(termsAgreedHere)
  const [agreeErr, setAgreeErr] = useState(false)
  const [nameErr, setNameErr] = useState('')
  const [phoneErr, setPhoneErr] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function finish() {
    const nameBad = !first.trim() || !last.trim()
    if (nameBad) setNameErr('Type your first and last name.')
    else if (joinName(first, last).includes('@')) return setNameErr('Type your name, not an email address.')
    const phoneBad = ask.phone && !validUsPhone(cell)
    if (phoneBad) setPhoneErr('Type a valid US cell number.')
    if (!agree) setAgreeErr(true)
    if (nameBad || phoneBad || !agree) return
    setSaving(true); setError(''); setNameErr(''); setPhoneErr('')
    try {
      // Name (and cell) first: if the terms save fails, the step shows again with them already kept.
      const patch = { full_name: joinNameCased(first, last), ...(ask.phone ? { phone: toE164(cell) } : {}) }
      const { error: nameFail } = await supabase.from('profiles').update(patch).eq('id', profile.id)
      if (nameFail) throw nameFail
      await acceptTerms(); await refreshProfile()
    } catch { setError('Couldn’t save that. Try again.') } finally { setSaving(false) }
  }
  const auto = !ask.name && !ask.phone && !ask.terms
  const ran = useRef(false)
  useEffect(() => { if (auto && !ran.current) { ran.current = true; finish() } })

  if (auto && !error) return <div className="pub-wait" aria-busy="true"><Loader2 size={24} className="animate-spin" aria-label="Loading" /></div>
  return (
    <>
      <span className={`sx-big-ico sx-big-ico--ok${phone ? ' pa-center-ico' : ''}`}><User size={24} strokeWidth={2} /></span>
      <h2>One more thing</h2>
      <p className="sx-card-sub">{ask.name ? 'This is how your team and clients will see you.' : 'Just this, and your portal opens.'}</p>
      {error && <AuAlert>{error}</AuAlert>}
      {nameErr && <AuAlert>{nameErr}</AuAlert>}
      {phoneErr && <AuAlert>{phoneErr}</AuAlert>}
      {(ask.name || !!nameErr) && (
        <div className="sx-two">
          <AuField first label="First name" icon={User} name="given-name" autoComplete="given-name" autoCapitalize="words"
            value={first} onChange={e => { setFirst(e.target.value); setNameErr('') }} placeholder="First name" error={!!nameErr && !first.trim()} />
          <AuField first label="Last name" icon={User} name="family-name" autoComplete="family-name" autoCapitalize="words"
            value={last} onChange={e => { setLast(e.target.value); setNameErr('') }} placeholder="Last name" error={!!nameErr && !last.trim()} />
        </div>
      )}
      {ask.phone && (
        <PhoneField first={!ask.name} label="Cell phone" icon={PhoneIco} name="tel" value={cell}
          onChange={d => { setCell(d); setPhoneErr('') }} placeholder="(555) 123-4567" error={!!phoneErr} />
      )}
      {ask.terms && <TermsLine checked={agree} onChange={v => { setAgree(v); setAgreeErr(false) }} error={agreeErr} />}
      <button type="button" className="sx-btn" style={{ marginTop: 16 }} onClick={finish} disabled={saving}>
        {saving ? <Loader2 size={18} className="animate-spin" /> : <>Continue<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      <div className={phone ? 'pa-alt' : 'sx-center-note'}><button type="button" className="sx-link" onClick={onSwitch}>Use a different account</button></div>
    </>
  )
}

// Sample only (decoration): the new lead flow, never a cancellation.
export default function Login() {
  const { signIn, signOut, session, profile, loading, mfaRequired, refreshProfile } = useAuth()
  const phone = usePhoneAuth()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  // Prompt 775 — Delete my account lands here; the note shows once.
  const [deleted] = useState(() => {
    try { const v = sessionStorage.getItem('ohvara-deleted') === '1'; sessionStorage.removeItem('ohvara-deleted'); return v } catch { return false }
  })
  // P970 — an agent signed out for being away: the note shows once, and the page they were on is kept for after login.
  const [outNote] = useState(() => {
    try { const v = sessionStorage.getItem(LIMIT_KEYS.note); sessionStorage.removeItem(LIMIT_KEYS.note); return v } catch { return null }
  })
  const limitText = limitNote(outNote)
  // P1172: signed out because the account signed in on another computer / phone: a screen of its own first.
  const out = outText(outNote)
  const [outOpen, setOutOpen] = useState(!!out)
  const [backTo] = useState(peekReturnPath)
  const [identifier, setIdentifier] = useState(() => {
    try { const v = sessionStorage.getItem(OUT_KEYS.email) || ''; sessionStorage.removeItem(OUT_KEYS.email); return v } catch { return '' }
  })
  const [password, setPassword] = useState('')
  const [keep, setKeep] = useState(() => keepSignedIn())
  // P999: a Google / Apple sign-in that came back refused (web: in the address) shows on arrival.
  const [error, setError]       = useState(() => {
    const r = parseAuthReturn(window.location.href)
    if (r?.error) {
      try { window.history.replaceState(null, '', window.location.pathname) } catch { /* fine */ }
      return oauthErrorText(r.error, { invite: !!pendingInviteToken() })
    }
    return takeOauthError()
  })
  const [wrong, setWrong]       = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [forgotMode, setForgotMode]   = useState(() => search.get('forgot') === '1') // /signup's "Reset your password" link
  const [resetEmail, setResetEmail]   = useState('')
  const [resetSent, setResetSent]     = useState(false)
  const [resetError, setResetError]   = useState('')
  const [resetSending, setResetSending] = useState(false)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [verifying, setVerifying] = useState(false)
  // P999: the bot check (on once its key is set), Google / Apple errors, and the one-time terms step.
  // P1141: the token is fetched right when a form is sent (Captcha's getToken), so the first click never goes out
  // without one. `checking` shows "Checking…" on the button while it waits.
  const captchaApi = useRef(null)
  const [checking, setChecking] = useState(false)
  const botToken = async () => {
    if (!captchaApi.current) return ''
    setChecking(true)
    try { return await captchaApi.current.getToken() } finally { setChecking(false) }
  }

  // The app's link handler announces a refused Apple / Google sign-in.
  useEffect(() => {
    const on = e => setError(e.detail || oauthErrorText('failed'))
    window.addEventListener(OAUTH_ERROR_EVENT, on)
    return () => window.removeEventListener(OAUTH_ERROR_EVENT, on)
  }, [])

  // Marks <html> while mounted so overscroll shows the page colour in either theme.
  useEffect(() => {
    const el = document.documentElement
    el.classList.add('lg-root')
    el.style.background = '' // P996: index.html's first-paint colour; lg-root paints it from here
    return () => el.classList.remove('lg-root')
  }, [])
  usePublicTheme() // P996: light unless a theme was saved

  // Role redirect — held while the two-step code is still owed.
  useEffect(() => {
    if (loading || !profile || mfaRequired) return
    // P1162: back from Google / Apple started on an invite: finish joining there.
    const invite = pendingInviteToken()
    if (invite) { navigate(`/join?t=${encodeURIComponent(invite)}`, { replace: true }); return }
    if (needsTerms(profile)) return
    if (profile.role === 'recruit') { navigate('/recruit', { replace: true }); return }
    if (profile.role === 'admin')            navigate('/admin',               { replace: true })
    else if (profile.role === 'agent') {
      try { sessionStorage.removeItem(LIMIT_KEYS.back) } catch { /* storage blocked */ }
      navigate(backTo || '/agent', { replace: true })
    }
    else if (profile.role === 'fulfillment') navigate('/fulfillment',         { replace: true })
  }, [profile, loading, mfaRequired, navigate, backTo])

  useEffect(() => {
    if (!loading && session && !profile && !submitting && !mfaRequired) {
      setError('Signed in but your profile didn’t load. Refresh the page, or write to ' + SUPPORT_EMAIL + '.')
    }
  }, [loading, session, profile, submitting, mfaRequired])

  async function handleSubmit(e) {
    e?.preventDefault()
    setError(''); setWrong(false)
    if (!identifier.trim() || !password) { setWrong(true); return setError('Enter your email and password.') }
    setSubmitting(true)
    try {
      const token = await botToken()
      setKeepSignedIn(keep || phone)
      await signIn(identifier.trim(), password, token)
    } catch (err) {
      const m = err.message || ''
      // Server down or paused: not a wrong password.
      if (isServerDown(err)) setError(SERVER_DOWN)
      // P1141: checked before "wrong password".
      else if (isCaptchaError(err)) setError(CHECK_FAILED)
      else if (/invalid login credentials/i.test(m) || !m) { setWrong(true); setError(WRONG) }
      // Supabase Auth's own per-IP limit (P1153: the browser-side wait is gone; this one stays).
      else if (/rate limit|too many/i.test(m)) setError('Too many tries from here. Wait a few minutes and try again.')
      else setError(m)
    } finally {
      setSubmitting(false)
    }
  }

  function openForgot() {
    setForgotMode(true); setResetSent(false); setResetError('')
    if (!resetEmail && identifier.includes('@')) setResetEmail(identifier.trim())
  }

  async function handleReset(e) {
    e?.preventDefault()
    setResetError('')
    const email = resetEmail.trim().toLowerCase()
    if (!EMAIL_RE.test(email)) return setResetError('Type the email you joined with.')
    setResetSending(true)
    try {
      const token = await botToken()
      const { error: fnError } = await supabase.functions.invoke('account-email', {
        body: { action: 'reset', email, redirect_to: webUrl('/reset-password'), captcha_token: token || undefined },
      })
      if (fnError) {
        let code = ''
        try { code = (await fnError.context?.json())?.error || '' } catch { /* no body */ }
        if (code === 'captcha_failed') throw Object.assign(new Error('captcha_failed'), { code })
        throw fnError
      }
      setResetSent(true)
    } catch (err) {
      setResetError(isCaptchaError(err) ? CHECK_FAILED : 'Couldn’t send the reset link. Try again.')
    } finally {
      setResetSending(false)
    }
  }

  async function verifyCode(c = code) {
    if (c.length !== 6) return
    setCodeError(''); setVerifying(true)
    try {
      const { data, error: le } = await supabase.auth.mfa.listFactors()
      if (le) throw le
      const factor = data.totp.find(f => f.status === 'verified')
      if (!factor) throw new Error('No authenticator is set up on this account.')
      const { error: ve } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: c })
      if (ve) throw ve
      // useAuth re-reads the assurance level on MFA_CHALLENGE_VERIFIED; the
      // redirect effect above takes it from there.
    } catch {
      setCode('')
      setCodeError("That code didn't work. Codes change every 30 seconds.")
    } finally {
      setVerifying(false)
    }
  }

  async function switchAccount() {
    setCode(''); setCodeError(''); setPassword('')
    await signOut()
  }

  const codeStep = session && mfaRequired && !loading
  const termsStep = !codeStep && !loading && needsTerms(profile) && !pendingInviteToken()

  const label = termsStep && !isNativeApp() ? 'One more thing' : codeStep ? 'Two-step check' : forgotMode ? 'Reset your password' : outOpen && out ? 'Signed out' : 'Sign in'

  // P1007: the app is sign-in only. A Google / Apple account that was never finished on the website (or was just
  // made while sign-up is open) is signed straight back out with the website message; nothing is deleted, so it can
  // still finish on the website.
  const appBlocked = termsStep && isNativeApp()
  useEffect(() => {
    if (!appBlocked) return
    signOut().finally(() => setError(APP_NO_ACCOUNT))
  }, [appBlocked, signOut])

  const body = termsStep && !appBlocked ? (
    <ConfirmNameStep phone={phone} session={session} profile={profile} refreshProfile={refreshProfile} onSwitch={switchAccount} />
  ) : codeStep ? (
    <>
      <span className={`sx-big-ico sx-big-ico--ok${phone ? ' pa-center-ico' : ''}`}><ShieldCheck size={24} strokeWidth={2} /></span>
      <h2>Two-step check</h2>
      <p className="sx-card-sub">Open your authenticator app and enter the 6-digit code for Ohvara.</p>
      <div style={{ marginTop: 20 }}>
        <CodeBoxes value={code} onChange={setCode} onComplete={verifyCode} autoFocus disabled={verifying} invalid={!!codeError} height={58} />
      </div>
      {codeError && <AuAlert>{codeError}</AuAlert>}
      <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={() => verifyCode()} disabled={verifying || code.length !== 6}>
        {verifying ? <Loader2 size={18} className="animate-spin" /> : 'Verify'}
      </button>
      <div className={phone ? 'pa-alt' : 'sx-center-note'}><button type="button" className="sx-link" onClick={switchAccount}>Use a different account</button></div>
    </>
  ) : outOpen && out && !forgotMode ? (
    <div data-testid="signed-out-elsewhere">
      <span className={`sx-big-ico sx-big-ico--warn${phone ? ' pa-center-ico' : ''}`}><ShieldAlert size={24} strokeWidth={2} /></span>
      <h2>{out.title}</h2>
      <p className="sx-card-sub">{out.body}</p>
      <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={() => setOutOpen(false)}>Sign in again</button>
      <button type="button" className="sx-btn sx-btn--ghost" style={{ marginTop: 12 }} onClick={() => { setOutOpen(false); openForgot() }}>Change password</button>
    </div>
  ) : forgotMode ? (
    <>
      <button type="button" className="sx-link sx-link--back" onClick={() => { setForgotMode(false); setResetSent(false); setResetError('') }}>
        <ArrowLeft size={16} strokeWidth={2.2} />Back to sign in
      </button>
      <h2 style={{ marginTop: 10 }}>{resetSent ? 'Check your email' : 'Reset your password'}</h2>
      <p className="sx-card-sub">
        {resetSent
          ? <>We sent a link to <strong>{resetEmail.trim()}</strong>.</>
          : 'Type the email you joined with and we’ll send you a link to set a new password.'}
      </p>
      {resetSent ? (
        <>
          <div className="sx-ok" role="status">
            <span className="sx-ok-ico"><MailCheck size={22} strokeWidth={2} /></span>
            <span>If that email has an Ohvara account, a reset link is on its way. It works for 1 hour.</span>
          </div>
          <button type="button" className="sx-btn sx-btn--ghost" style={{ marginTop: 16 }}
            onClick={() => { setForgotMode(false); setResetSent(false) }}>Back to sign in</button>
        </>
      ) : (
        <form onSubmit={handleReset} onFocus={keepSubmitVisible} noValidate>
          {resetError && <AuAlert>{resetError}</AuAlert>}
          <AuField first label="Email" icon={Mail} type="email" inputMode="email" name="email" autoComplete="email"
            autoCapitalize="none" spellCheck={false} value={resetEmail} onChange={e => setResetEmail(e.target.value)}
            placeholder={phone ? 'Email' : 'you@email.com'} autoFocus={!isNativeApp()} error={!!resetError} />
          <Captcha api={captchaApi} />
          <button type="submit" className="sx-btn" style={{ marginTop: phone ? 12 : 20 }} disabled={resetSending}>
            {resetSending ? <><Loader2 size={18} className="animate-spin" />{checking ? 'Checking…' : 'Sending…'}</> : 'Send reset link'}
          </button>
        </form>
      )}
    </>
  ) : (
    <form onSubmit={handleSubmit} onFocus={keepSubmitVisible} noValidate>
      <h2>Welcome back</h2>
      {!phone && <p className="sx-card-sub">Sign in to your Ohvara account.</p>}
      {deleted && <div className="sx-note" role="status">Your account was deleted. Thanks for working with Ohvara.</div>}
      {limitText && <div className="sx-note" role="status">{limitText}</div>}
      {error && <AuAlert>{error}</AuAlert>}
      <AuField first label="Email" icon={Mail} type="text" inputMode="email" name="email" autoComplete="username"
        autoCapitalize="none" autoCorrect="off" spellCheck={false} value={identifier}
        onChange={e => setIdentifier(e.target.value)} placeholder={phone ? 'Email' : 'you@email.com'} autoFocus={!phone} error={wrong} />
      <PasswordField label="Password" icon={Lock} name="password" autoComplete="current-password"
        value={password} onChange={e => setPassword(e.target.value)} placeholder={phone ? 'Password' : 'Your password'} error={wrong} />
      {phone
        ? <div className="pa-forgot"><button type="button" className="sx-link" onClick={openForgot}>Forgot password?</button></div>
        : <button type="button" className="sx-link sx-link--forgot" onClick={openForgot}>Forgot password?</button>}
      {!phone && (
        <div><AuCheck checked={keep} onChange={setKeep}>Keep me signed in</AuCheck></div>
      )}
      <Captcha api={captchaApi} />
      <button type="submit" className="sx-btn" disabled={submitting || (loading && !!session)}>
        {submitting ? <><Loader2 size={18} className="animate-spin" />{checking ? 'Checking…' : 'Signing in…'}</>
          : loading && session ? 'Signing in…'
          : phone ? 'Sign in' : <>Sign in<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      {/* P1278: signing in, not joining: an answer left from Create account isn't theirs to reuse */}
      <SocialButtons phone={phone} onError={setError} beforeStart={forgetLicensed} />
      {isNativeApp() ? null : phone ? (
        <p className="pa-alt">New to Ohvara? <Link to="/signup">Create account</Link></p>
      ) : (
        <div className="sx-invite-note lg-join">
          New agent? <Link to="/signup">Create an account</Link>
          <small>VAs and admins join by invite from Ohvara.</small>
        </div>
      )}
    </form>
  )

  if (phone) return <PhoneAuthPage label={label}>{body}</PhoneAuthPage>

  return <SignInFrame label={label} story={<Story />}>{body}</SignInFrame>
}
