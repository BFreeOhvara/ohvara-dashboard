import { useState, useRef } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { User, Mail, Lock, Phone as PhoneIco, ArrowRight, Loader2, Check, Clock, Info } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { isNativeApp } from '../lib/native'
import { fetchSignupOpen, useSignup } from '../lib/signupStatus'
import { useAuth } from '../hooks/useAuth'
import { AuthPage, AuField, PasswordField, PhoneField, AuAlert } from '../components/auth/AuthShell'
import { keepSubmitVisible, EMAIL_RE, SUPPORT_EMAIL, AGENT_PERKS, validUsPhone } from '../components/auth/authUtils'
import { PhoneAuthPage } from '../components/auth/PhoneAuth'
import { usePhoneAuth } from '../components/auth/usePhoneAuth'
import { SocialButtons } from '../components/auth/SocialButtons'
import { LicensedQuestion } from '../components/auth/Licensed'
import { useSure } from '../components/auth/useSure'
import { Captcha } from '../components/auth/Captcha'
import { isCaptchaError } from '../lib/captchaGate'
import { TermsLine } from '../components/auth/TermsLine'
import { markTermsAgreed } from '../lib/oauth'
import { PICK_ONE, forgetLicensed, holdLicensed } from '../lib/licensed1278'
import { joinNameCased } from '../lib/personName'
import { toE164 } from '../template/phoneMask'

// Create your account. Anyone can make a portal account here, but only while the
// server's sign-up switch is on: the page asks self-signup for its status and
// fails closed (an error or anything but open shows "Sign-up isn't open yet").
// ?early=1 shows the form regardless; that is a convenience, the server still
// refuses. In the phone app the form is never shown.
//
// One message for every failed sign-up (an email that already has an account
// included), so the page can't be used to learn whether an email is registered.
//
// P999 let the phone app make accounts; P1007 (Dec 1) took that back: the app is sign-in only and /signup there goes
// to /login. Paying stays on the website. Phones
// get the approved mockup's card (PhoneAuth), with Apple / Google under the form. A throwaway email is refused and,
// once its key is set, the bot check runs on every sign-up.
//
// P996: rebuilt on /login's look (AuthShell). No flash: the story never changes, and the card waits (same size)
// until both the sign-in check and the sign-up switch have answered, so a signed-in visitor goes straight to the
// portal and a closed switch never shows the form first. The switch is asked as soon as this file loads on /signup.
//
// P1278 (Brayden, Dec 26): "Are you licensed to sell life insurance?" first, and once more when they send it. A yes is an agent, as before. "Not yet" is
// never one: /recruit takes them from there. The server decides; the page only sends the answer.

if (typeof location !== 'undefined' && location.pathname === '/signup') fetchSignupOpen()

function Story({ asks }) {
  return (
    <>
      <span className="sx-pill"><i />{asks ? 'For life insurance agents, new and licensed' : 'For licensed life insurance agents'}</span>
      <h1 className="sx-h1" style={{ marginTop: 20 }}>Create your <span className="sx-grad">Ohvara</span> account.</h1>
      <p className="sx-lede">{asks ? 'Licensed? Your portal opens right away. Not yet? We’ll help you get your license.' : 'Make your account and your portal opens right away.'}</p>
      <div className="sx-perks">
        {AGENT_PERKS.map(([Icon, t, s]) => (
          <div className="sx-perk" key={t}>
            <span className="sx-perk-ico" aria-hidden="true"><Icon size={18} strokeWidth={2} /></span>
            <span><b>{t}</b><span>{s}</span></span>
          </div>
        ))}
      </div>
    </>
  )
}

function ClosedBody({ phone }) {
  return (
    <>
      <span className={`sx-big-ico sx-big-ico--warn${phone ? ' pa-center-ico' : ''}`}><Clock size={24} strokeWidth={2} aria-hidden="true" /></span>
      <h2>Sign-up isn’t open yet</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>
        New accounts can’t be made right now. If you already have an account, sign in. If you were sent an invite, use the link in it.
      </p>
      <Link to="/login" className="sx-btn" style={{ marginTop: 20, textDecoration: 'none' }}>Go to sign in</Link>
      <div className={phone ? 'pa-alt' : 'sx-center-note'}>Need help? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></div>
    </>
  )
}

export default function Signup() {
  const { signIn, session, loading } = useAuth()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const phone = usePhoneAuth()
  const early = !isNativeApp() && search.get('early') === '1'
  const status = useSignup() // null while asking
  const open = status && status.open, asks = status?.askLicensed === true
  const [serverClosed, setServerClosed] = useState(false)

  // P1162: only name, email, phone and password here; everything else is asked after sign-up.
  const [form, setForm] = useState({ first: '', last: '', email: '', phone: '', password: '' })
  const [agree, setAgree] = useState(false)
  const [licensed, setLicensed] = useState(null) // P1278: true | false, never picked for them
  const [sure, sureBox] = useSure()
  const [error, setError] = useState(null) // { field: 'licensed' | 'name' | 'email' | 'phone' | 'pw' | 'agree', msg }
  const [banner, setBanner] = useState(null) // 'rate' | 'neutral'
  const [submitting, setSubmitting] = useState(false)
  // P1141: a fresh bot-check token for each send (Captcha's getToken). Sign-up spends one; the sign-in right after
  // needs its own, which used to be missing, so a new account landed on "something went wrong".
  const captchaApi = useRef(null)
  const [checking, setChecking] = useState(false)
  const botToken = async () => {
    if (!captchaApi.current) return ''
    setChecking(true)
    try { return await captchaApi.current.getToken() } finally { setChecking(false) }
  }

  const pw = form.password
  const has8 = pw.length >= 8
  const hasNum = /\d/.test(pw)
  const hasSym = /[^A-Za-z0-9]/.test(pw)

  async function handleSubmit(e) {
    e?.preventDefault()
    setError(null); setBanner(null)
    const name = joinNameCased(form.first, form.last)
    const email = form.email.trim()
    if (asks && licensed === null) return setError({ field: 'licensed', msg: PICK_ONE })
    if (!form.first.trim() || !form.last.trim()) return setError({ field: 'name', msg: 'Type your first and last name.' })
    if (!EMAIL_RE.test(email)) return setError({ field: 'email', msg: 'Type a valid email address.' })
    if (!validUsPhone(form.phone)) return setError({ field: 'phone', msg: 'Type a valid US cell number.' })
    if (!has8 || !hasNum) return setError({ field: 'pw', msg: 'Your password needs 8 or more characters and a number.' })
    if (!agree) return setError({ field: 'agree', msg: 'Agree to the Terms and Privacy Policy to continue.' })
    if (asks && !(await sure(licensed))) return

    setSubmitting(true)
    let leaving = false
    try {
      let token
      try { token = await botToken() } catch { return setError({ field: null, msg: 'Please try again. Our quick security check didn’t finish.' }) }
      const { data, error: fnError } = await supabase.functions.invoke('self-signup', {
        body: { action: 'signup', full_name: name, email, phone: toE164(form.phone), password: pw, agree_terms: true, captcha_token: token || undefined, ...(asks ? { licensed } : null) },
      })
      if (fnError) {
        const status = fnError.context?.status
        if (status === 429) return setBanner('rate')
        if (status === 403) return setServerClosed(true)
        // P999: a refused field (throwaway email, bot check) says what to fix.
        if (status === 400) {
          let msg = ''
          try { msg = (await fnError.context.json())?.error || '' } catch { /* no body */ }
          if (/throwaway/i.test(msg)) return setError({ field: 'email', msg })
          if (/phone|cell/i.test(msg)) return setError({ field: 'phone', msg })
          if (/licensed/i.test(msg)) return setError({ field: 'licensed', msg })
          if (msg) return setError({ field: null, msg })
        }
        return setBanner('neutral')
      }
      if (data?.ok !== true && data?.success !== true) return setBanner('neutral')

      // Account made (or the email already had one: the answer is the same).
      // Sign in; if that doesn't work, say so without saying why.
      try {
        await signIn(email.toLowerCase(), pw, await botToken())
      } catch (err) {
        // The account is made; only the sign-in's check failed. Say so plainly: signing in from the login page works.
        if (isCaptchaError(err)) return setError({ field: null, msg: 'Your account is ready. Sign in to continue.' })
        return setBanner('neutral')
      }
      leaving = true
      navigate('/', { replace: true })
    } catch {
      setBanner('neutral')
    } finally {
      if (!leaving) setSubmitting(false)
    }
  }

  if (!loading && session) return <Navigate to="/" replace />
  // P1007 (Brayden, Dec 1): the phone app is sign-in only; accounts are made on the website.
  if (isNativeApp()) return <Navigate to="/login" replace />

  const waiting = loading || (!serverClosed && !early && open === null)
  const showForm = !serverClosed && (open === true || early)
  const limited = banner === 'rate'
  const bad = error?.field
  const clearRate = () => { if (limited) setBanner(null) }
  const check = (ok, label, optional) => (
    <span className={ok ? 'is-on' : ''}>
      {ok ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}{label}
      {!optional && <span className="sx-sr">{ok ? ' (done)' : ' (needed)'}</span>}
    </span>
  )
  // Apple / Google: the same agreement first. Ticked here, the sign-in that comes back skips the terms step.
  // P1278: and the same question, asked and confirmed here. /recruit uses the answer when they're back.
  const socialFirst = async () => {
    if (asks && licensed === null) { setError({ field: 'licensed', msg: PICK_ONE }); return false }
    if (!agree) { setError({ field: 'agree', msg: 'Agree to the Terms and Privacy Policy to continue.' }); return false }
    setError(null)
    if (!asks) forgetLicensed()
    else if (await sure(licensed)) holdLicensed(licensed)
    else return false
    markTermsAgreed()
    return true
  }

  const body = waiting ? (
    <div className="pub-wait" aria-busy="true"><Loader2 size={24} className="animate-spin" aria-label="Loading" /></div>
  ) : !showForm ? (
    <ClosedBody phone={phone} />
  ) : (
    <form aria-label="Create your account" onSubmit={handleSubmit} onFocus={keepSubmitVisible} noValidate>
      <h2>{phone ? 'Create account' : 'Create your account'}</h2>
      {!phone && <p className="sx-card-sub">You’ll sign in with your email.</p>}
      {banner === 'rate' && <div className="sx-note" role="alert"><b>Too many tries.</b> Wait a few minutes, then try again.</div>}
      {banner === 'neutral' && (
        <div className="sx-note" role="alert">
          <Info size={16} strokeWidth={2} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />
          <b>We couldn’t sign you in.</b> If you already have an account, <Link className="sx-link sx-link--soft" to="/login">sign in</Link> or <Link className="sx-link sx-link--soft" to="/login?forgot=1">reset your password</Link>.
        </div>
      )}
      {error && <AuAlert>{error.msg}</AuAlert>}
      {asks && <LicensedQuestion value={licensed} onPick={v => { setLicensed(v); if (bad === 'licensed') setError(null) }} error={bad === 'licensed'} />}
      <div className="sx-two">
        <AuField first label="First name" icon={User} name="given-name" autoComplete="given-name" autoCapitalize="words"
          autoFocus={!phone && !asks} value={form.first}
          onChange={e => { setForm(f => ({ ...f, first: e.target.value })); clearRate() }}
          placeholder="First name" error={bad === 'name'} />
        <AuField first label="Last name" icon={User} name="family-name" autoComplete="family-name" autoCapitalize="words"
          value={form.last}
          onChange={e => { setForm(f => ({ ...f, last: e.target.value })); clearRate() }}
          placeholder="Last name" error={bad === 'name'} />
      </div>
      <AuField label="Email" icon={Mail} type="email" inputMode="email" name="email" autoComplete="username"
        autoCapitalize="none" spellCheck={false} value={form.email}
        onChange={e => { setForm(f => ({ ...f, email: e.target.value })); clearRate() }}
        placeholder={phone ? 'Email' : 'you@email.com'} error={bad === 'email'} />
      <PhoneField label="Cell phone" icon={PhoneIco} name="tel" value={form.phone}
        onChange={d => { setForm(f => ({ ...f, phone: d })); clearRate() }}
        placeholder="(555) 123-4567" error={bad === 'phone'} />
      <PasswordField label="Password" icon={Lock} name="new-password" autoComplete="new-password"
        value={pw} onChange={e => { setForm(f => ({ ...f, password: e.target.value })); clearRate() }}
        placeholder={phone ? 'Password' : 'Choose a password'} error={bad === 'pw'} aria-describedby="su-pw-checks" />
      <div className="sx-checks" id="su-pw-checks" aria-live="polite">
        {check(has8, '8+ characters')}{check(hasNum, 'A number')}{check(hasSym, 'A symbol (optional)', true)}
      </div>
      <TermsLine checked={agree} onChange={v => { setAgree(v); if (bad === 'agree') setError(null) }} error={bad === 'agree'} />
      <Captcha api={captchaApi} />
      <button type="submit" className="sx-btn" style={{ marginTop: phone ? 12 : 16 }} disabled={submitting || limited}>
        {submitting ? <><Loader2 size={18} className="animate-spin" />{checking ? 'Checking…' : 'Creating your account…'}</> : phone ? 'Create account' : <>Create account<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      <SocialButtons phone={phone} create beforeStart={socialFirst} onError={msg => setError({ field: null, msg })} />
      {phone
        ? <p className="pa-alt">Already have an account? <Link to="/login">Sign in</Link><span className="pa-small">VAs and admins join by invite from Ohvara.</span></p>
        : <div className="sx-center-note">Already have an account? <Link to="/login">Sign in</Link></div>}
      {sureBox}
    </form>
  )

  if (phone) return <PhoneAuthPage label="Create account">{body}</PhoneAuthPage>

  return (
    <AuthPage left={<Story asks={status?.askLicensed !== false} />} waiting={waiting}>
      <section className="sx-card" aria-label={waiting ? 'Checking sign-up' : 'Create your account'} aria-busy={waiting || undefined}>{body}</section>
    </AuthPage>
  )
}
