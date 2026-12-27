import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { User, Users, Mail, Lock, Phone as PhoneIco, ArrowRight, Loader2, Check, Clock, PhoneCall, ListChecks, Wallet, Link2Off, LayoutDashboard, ShieldCheck, Landmark } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { AuField, PasswordField, PhoneField, AuCheck, AuAlert } from '../components/auth/AuthShell'
import { SignInFrame } from '../components/auth/SignInFrame'
import { PhoneAuthPage } from '../components/auth/PhoneAuth'
import { usePhoneAuth } from '../components/auth/usePhoneAuth'
import { joinName, joinNameCased, splitName, personName, hasRealName } from '../lib/personName'
import { phoneDigits, toE164 } from '../template/phoneMask'
import { SocialButtons } from '../components/auth/SocialButtons'
import { isNativeApp } from '../lib/native'
import { holdInviteToken, pendingInviteToken, inviteFromSignIn, forgetInviteToken, markTermsAgreed } from '../lib/oauth'
import { LicensedQuestion } from '../components/auth/Licensed'
import { TakeInvite } from '../components/auth/TakeInvite'
import { useSure } from '../components/auth/useSure'
import { PICK_ONE, forgetLicensed, heldLicensed, holdLicensed } from '../lib/licensed1278'
import { isRecruitToken } from '../lib/deviceGuard'
import { keepSubmitVisible, EMAIL_RE, SUPPORT_EMAIL, AGENT_PERKS, validUsPhone } from '../components/auth/authUtils'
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
//
// P1162 (Brayden, Dec 12): only name, email, phone and password. The field the invite went to is filled in and locked
// (email invite → Email, text invite → Phone; that phone counts as verified, so P1120's texted join code is gone).
// Agent invites also offer "Create with Google / Apple": the token is kept through the sign-in (claim-invite holds one
// new account, oauth.js keeps the token), and back here the page takes the invite as that account (claim_oauth), then
// asks on "One more thing" only for what's still missing (the name, the phone).

// P1184 (Brayden, Dec 15): /join/<code> is also a team's permanent sign-up link (e.g. /join/saint-imperial, pinned in
// the Saint Imperial Discord). claim-invite answers check with link: true when no invite has that token. The page is the
// same Create account with a "You're joining <team>" line; the account is on the team the moment it's made. The bot
// check runs on the create itself (a public link), then again for the sign-in. Signed in already (or back from Sign in
// / Google with an older account): "Join <team>?" one tap (team_link_join), saying which team they'd leave. A switched
// off or replaced link: "This link is no longer active".

// P1278 (Brayden, Dec 26): an agent invite and a team link ask "Are you licensed to sell life insurance?" first, and once more when they send it. A yes joins
// as an agent, as before. "Not yet" gets that leader's recruit portal. Signed in already to an account with no portal: TakeInvite. The server decides.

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
// P1278: until they've said they're licensed nobody calls them an agent.
const invitedAs = (role, invite) => (invite?.askLicensed ? `to ${invite.team || 'Ohvara'}` : `as ${roleWords(role, invite)}`)

function Story({ role, pay, invite, asks }) {
  const perks = PERKS[role] || PERKS.agent
  return (
    <div className="lg-story">
      <span className="lg-pill"><i />{invite?.link ? `Joining ${invite.team}` : invite ? `Invited ${invitedAs(role, invite)}` : 'Your invite'}</span>
      <h1 className="lg-h1">{invite?.link ? <>Join {invite.team} on <span className="lg-grad">Ohvara.</span></> : <>You’re invited to <span className="lg-grad">Ohvara.</span></>}</h1>
      <p className="lg-lede">
        {role === 'fulfillment' ? 'Make the cancel calls. Get paid every Monday.' : role === 'admin' ? 'Make your account and the admin side opens right away.' : asks ? 'Tell us if you’re licensed, and the right portal opens.' : 'Make your account and your portal opens right away.'}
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
  if (reason === 'off') return (
    <>
      <span className="sx-big-ico sx-big-ico--warn"><Link2Off size={24} strokeWidth={2} /></span>
      <h2>This link is no longer active</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>Ask your team leader for the new link.</p>
      <Link to="/login" className="sx-btn" style={{ marginTop: 20 }}>Go to sign in</Link>
      <div className="sx-center-note">Need help? <a className="sx-soft" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></div>
    </>
  )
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
  const { signIn, signOut, session, profile, loading: authLoading, refreshProfile } = useAuth()
  const phone = usePhoneAuth()
  const navigate = useNavigate()

  const [checking, setChecking] = useState(true)
  const [invite, setInvite] = useState(null) // { role, email, byText, pay } when valid
  const [reason, setReason] = useState(null)
  const [form, setForm] = useState({ first: '', last: '', email: '', phone: '', password: '' })
  const [agree, setAgree] = useState(false)
  const [licensed, setLicensed] = useState(null) // P1278: true | false, never picked for them
  const [sure, sureBox] = useSure()
  const [error, setError] = useState('')
  const [bad, setBad] = useState({})
  const [submitting, setSubmitting] = useState(false)
  // P1141: the sign-in right after an invite is claimed had no bot-check token, so with the check on it was refused.
  // The token is fetched before the claim, so a failed check stops before an account is made.
  const captchaApi = useRef(null)
  const [botChecking, setBotChecking] = useState(false)
  // P1162: back from Google / Apple: 'more' (One more thing) | 'existing' | 'failed'; null = the form (or claiming).
  const [oauth, setOauth] = useState(null)
  const [needs, setNeeds] = useState({ name: false, phone: false })
  // P1184: a team link while signed in: { state: ask|here|leader|not_agent|off|joined, team, from } (team_link_join).
  const [ask, setAsk] = useState(null)
  const [joining, setJoining] = useState(false)
  const madeHere = useRef(false) // P1184: this page just made the account (already on the team): straight to the portal

  useEffect(() => {
    let cancelled = false
    async function check() {
      if (!token) { setReason('invalid'); setChecking(false); return }
      const { data, error: fnError } = await supabase.functions.invoke('claim-invite', { body: { action: 'check', token } })
      if (cancelled) return
      if (!fnError && data?.valid) {
        setInvite({ role: data.role, email: data.email || null, byText: !!data.by_text, pay: data.pay_per_cancel_cents ?? null, team: data.team || null, agency: data.team_kind === 'agency', owner: data.team_owner || null, phone: data.phone ? phoneDigits(data.phone) : null, oauth: data.oauth === true, link: data.link === true, askLicensed: data.ask_licensed === true })
        // Prompt 731: an email invite an agent sent only works for that address. P1162: a text invite, that phone.
        if (data.email) setForm(f => ({ ...f, email: data.email }))
        if (data.phone) setForm(f => ({ ...f, phone: phoneDigits(data.phone) }))
        // P1164: an approved Saint Imperial application opens with their name and phone filled in (not locked).
        const pre = data.prefill
        if (pre) setForm(f => ({ ...f, first: f.first || pre.first || '', last: f.last || pre.last || '', phone: f.phone || (pre.phone ? phoneDigits(pre.phone) : '') }))
      } else {
        setReason(data?.reason || 'invalid')
      }
      setChecking(false)
    }
    check()
    return () => { cancelled = true }
  }, [token])

  // P1162: signed in and this is the invite they left for Google / Apple from → take it as this account.
  const returning = !!token && pendingInviteToken() === token
  const claimStarted = useRef(false)
  const recruit = !authLoading && !!session && profile?.role === 'recruit' // P1278: TakeInvite, below
  useEffect(() => {
    if (!returning || authLoading || !session || oauth || claimStarted.current || profile?.role === 'recruit') return
    claimStarted.current = true
    // P1278: they went to Sign in from the invite and have an agent account: their portal, like before the invite was kept for them.
    if (inviteFromSignIn()) { forgetInviteToken(); navigate('/', { replace: true }); return }
    supabase.functions.invoke('claim-invite', { body: { action: 'claim_oauth', token, licensed: heldLicensed() ?? undefined } }).then(async ({ data, error: fnError }) => {
      if (fnError || !data?.ok) {
        let body = null
        try { body = await fnError?.context?.json() } catch { /* none */ }
        forgetInviteToken(); forgetLicensed()
        if (body?.code === 'existing' && invite?.link) return setOauth('ask')
        if (body?.code === 'off') { setReason('off'); setInvite(null); return setOauth(null) }
        if (body?.code === 'existing') return setOauth('existing')
        setError(body?.error || 'Couldn’t finish joining. Try again.')
        return setOauth('failed')
      }
      forgetLicensed()
      await refreshProfile?.()
      if (!data.need_name && !data.need_phone) { forgetInviteToken(); return navigate('/', { replace: true }) }
      setNeeds({ name: !!data.need_name, phone: !!data.need_phone })
      setOauth('more')
    })
  }, [returning, authLoading, session, profile?.role, oauth, token, navigate, refreshProfile, invite?.link])

  // P1278: signed in with no portal yet, and this invite is used up: don't send them back here from /login.
  useEffect(() => { if (recruit && !checking && !invite) forgetInviteToken() }, [recruit, checking, invite])

  // P1184: signed in on a team link (opened it signed in, came back from Sign in, or an older Google account): ask
  // first. Waits for the check, so a plain invite never gets here.
  const linkAsk = !!invite?.link && !!session && !authLoading && !recruit && (!returning || oauth === 'ask')
  useEffect(() => {
    if (!linkAsk || ask) return
    let gone = false
    supabase.rpc('team_link_join', { p_code: token, p_confirm: false }).then(({ data, error: e }) => {
      if (gone) return
      if (e || !data) return setAsk({ state: 'failed' })
      if (data.state === 'off') { setReason('off'); setInvite(null); return }
      if (data.state === 'here' && madeHere.current) return navigate('/', { replace: true })
      setAsk(data)
    })
    return () => { gone = true }
  }, [linkAsk, ask, token, navigate])

  async function confirmJoin() {
    setJoining(true); setError('')
    const { data, error: e } = await supabase.rpc('team_link_join', { p_code: token, p_confirm: true })
    if (e || !data) { setJoining(false); return setError('Couldn’t join. Try again.') }
    if (data.state === 'off') { setReason('off'); setInvite(null); return }
    forgetInviteToken()
    await refreshProfile?.()
    setAsk(data)
    setJoining(false)
  }

  const pw = form.password
  const has8 = pw.length >= 8
  const hasNum = /\d/.test(pw)
  const hasSym = /[^A-Za-z0-9]/.test(pw)

  async function handleSubmit(e) {
    e?.preventDefault()
    setError('')
    const name = joinNameCased(form.first, form.last)
    const email = form.email.trim()
    const asks = invite.askLicensed
    if (asks && licensed === null) { setBad({ licensed: true }); return setError(PICK_ONE) }
    if (!form.first.trim() || !form.last.trim()) { setBad({ name: true }); return setError('Type your first and last name.') }
    if (!EMAIL_RE.test(email)) { setBad({ email: true }); return setError('Type a valid email address.') }
    if (!validUsPhone(form.phone)) { setBad({ phone: true }); return setError('Type a valid US cell number.') }
    if (!has8 || !hasNum) { setBad({ pw: true }); return setError('Your password needs 8 or more characters and a number.') }
    if (!agree) { setBad({ agree: true }); return setError('Agree to the Terms and Privacy Policy to continue.') }
    setBad({})
    if (asks && !(await sure(licensed))) return
    setSubmitting(true)
    let claimed = false
    try {
      const getBot = async () => {
        if (!captchaApi.current) return ''
        setBotChecking(true)
        try { return await captchaApi.current.getToken() } finally { setBotChecking(false) }
      }
      // P1184: a team link checks the bot token on the create (a public link), so the sign-in gets a fresh one.
      let botToken = await getBot()
      const { data, error: fnError } = await supabase.functions.invoke('claim-invite', {
        body: { action: 'claim', token, full_name: name, email, phone: toE164(form.phone), password: pw, ...(asks ? { licensed } : {}), ...(invite.link ? { captcha_token: botToken || undefined } : {}) },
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
      if (invite.link) { madeHere.current = true; botToken = await getBot() }

      // Account created — sign them straight in and let RoleRedirect route.
      try {
        await signIn(email.toLowerCase(), pw, botToken)
      } catch (err) {
        // P1184: a team link answers the same for an email that already has an account, so a wrong password lands here.
        if (invite.link && !isCaptchaError(err)) { setBad({ email: true }); setSubmitting(false); return setError('We couldn’t sign you in. If you already have an account, use Sign in below.') }
        throw err
      }
      // P1184: an existing account that signed in here: the page asks "Join <team>?" (the effect above).
      if (invite.link) {
        // P1278: just made and not licensed yet: their portal. An account from before, with no portal: it takes this link, with the answer they gave here.
        const { data: { session: s } } = await supabase.auth.getSession()
        if (isRecruitToken(s?.access_token)) {
          if (Date.now() - new Date(s.user.created_at).getTime() < 5 * 60e3) return navigate('/', { replace: true })
          if (asks) holdLicensed(licensed)
        }
        setSubmitting(false); return
      }
      navigate('/', { replace: true })
    } catch (err) {
      const m = err.message || ''
      if (/already exists/i.test(m)) setBad({ email: true })
      if (/cell number/i.test(m)) setBad({ phone: true })
      if (isCaptchaError(err)) setError(claimed ? 'Your account is ready. Sign in to continue.' : 'Please try again. Our quick security check didn’t finish.')
      else setError(m || 'Couldn’t create your account. Try again.')
      setSubmitting(false)
    }
  }

  // P1162: Apple / Google from an invite: the terms box first, then hold a spot for the new account and keep the token.
  async function socialFirst() {
    if (invite?.askLicensed && licensed === null) { setBad({ licensed: true }); setError(PICK_ONE); return false }
    if (!agree) { setBad({ agree: true }); setError('Agree to the Terms and Privacy Policy to continue.'); return false }
    setError(''); setBad({})
    if (invite?.askLicensed && !(await sure(licensed))) return false
    let botToken = ''
    if (invite?.link && captchaApi.current) { try { botToken = await captchaApi.current.getToken() } catch { /* the function says so */ } }
    const { error: fnError } = await supabase.functions.invoke('claim-invite', { body: { action: 'oauth_start', token, ...(invite?.link ? { captcha_token: botToken || undefined } : {}) } })
    if (fnError) {
      let msg = 'That didn’t work. Try again, or use your email and a password.'
      try { const body = await fnError.context?.json(); if (body?.error) msg = body.error } catch { /* keep */ }
      setError(msg)
      return false
    }
    markTermsAgreed()
    holdInviteToken(token)
    if (invite?.askLicensed) holdLicensed(licensed); else forgetLicensed()
    return true
  }

  // P1184: Sign in from a team link comes back here (Login sends a kept token to /join) and asks "Join <team>?".
  // P1278: and from any agent invite, for somebody whose account has no portal yet.
  const keepLink = () => { if (invite?.link || invite?.askLicensed) { holdInviteToken(token, !invite.link); forgetLicensed() } }

  const role = invite?.role === 'fulfillment' || invite?.role === 'admin' ? invite.role : 'agent'

  const label = checking ? 'Checking your invite' : invite?.link && linkAsk ? `Join ${invite.team}` : invite ? 'Create your account' : 'Invite'
  const body = checking ? (
    <div style={{ padding: '48px 0', display: 'flex', justifyContent: 'center', color: 'var(--sh-acc-line)', minHeight: 252, alignItems: 'center' }}>
      <Loader2 size={24} className="animate-spin" aria-label="Checking your invite" />
    </div>
  ) : !invite ? (
    <DeadInvite reason={reason} />
  ) : (
    <form onSubmit={handleSubmit} onFocus={keepSubmitVisible} noValidate>
      <h2>{phone ? 'Create account' : 'Create your account'}</h2>
      {invite.link
        ? <p className="sx-card-sub sx-join-team" data-joining><Users size={15} strokeWidth={2.2} aria-hidden="true" /><span>You’re joining <b>{invite.team}</b></span></p>
        : <p className="sx-card-sub">You’re invited {invitedAs(role, invite)}. You’ll sign in with your email.</p>}
      {error && <AuAlert>{error}</AuAlert>}
      {invite.askLicensed && <LicensedQuestion value={licensed} onPick={v => { setLicensed(v); if (bad.licensed) { setBad({}); setError('') } }} error={!!bad.licensed} />}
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
      <PhoneField label="Cell phone" icon={PhoneIco} name="tel" value={form.phone}
        onChange={d => setForm(f => ({ ...f, phone: d }))} placeholder="(555) 123-4567"
        locked={!!invite.phone} error={!!bad.phone} />
      <PasswordField label="Password" icon={Lock} name="new-password" autoComplete="new-password"
        value={pw} onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
        placeholder={phone ? 'Password' : 'Make a password'} error={!!bad.pw} aria-describedby="join-pw-checks" />
      <div className="sx-checks" id="join-pw-checks" aria-live="polite">
        <span className={has8 ? 'is-on' : ''}>{has8 ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}8+ characters<span className="sx-sr">{has8 ? ' (done)' : ' (needed)'}</span></span>
        <span className={hasNum ? 'is-on' : ''}>{hasNum ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}A number<span className="sx-sr">{hasNum ? ' (done)' : ' (needed)'}</span></span>
        <span className={hasSym ? 'is-on' : ''}>{hasSym ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <i className="sx-dot" aria-hidden="true" />}A symbol (optional)</span>
      </div>
      {invite.team && invite.agency && <p className="sx-card-sub sx-join-notice">{joinNotice(invite.team, invite.owner)}</p>}
      <AuCheck terms checked={agree} onChange={setAgree} error={!!bad.agree}>
        I agree to the <a className="sx-link sx-link--soft" href="https://ohvara.com/terms" target="_blank" rel="noreferrer">Terms</a> and <a className="sx-link sx-link--soft" href="https://ohvara.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
      </AuCheck>
      <Captcha api={captchaApi} />
      <button type="submit" className="sx-btn" style={{ marginTop: phone ? 12 : 16 }} disabled={submitting}>
        {submitting ? <><Loader2 size={18} className="animate-spin" />{botChecking ? 'Checking…' : 'Creating your account…'}</> : phone ? 'Create account' : <>Create account<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      {invite.oauth && !isNativeApp() && (
        <SocialButtons phone={phone} create beforeStart={socialFirst} onError={msg => setError(msg)} />
      )}
      {phone
        ? <p className="pa-alt">Already have an account? <Link to="/login" onClick={keepLink}>Sign in</Link></p>
        : <div className="sx-center-note">Already have an account? <Link to="/login" onClick={keepLink}>Sign in</Link>{invite.link ? ` to join ${invite.team}` : ''}</div>}
      {sureBox}
    </form>
  )
  const askBody = linkAsk && invite ? (
    !ask ? (
      <div style={{ padding: '48px 0', display: 'flex', justifyContent: 'center', color: 'var(--sh-acc-line)', minHeight: 252, alignItems: 'center' }}>
        <Loader2 size={24} className="animate-spin" aria-label="Checking the link" />
      </div>
    ) : <LinkAsk view={ask} team={invite.team} agency={invite.agency} owner={invite.owner} error={error} joining={joining}
        onJoin={confirmJoin} onOpen={() => { forgetInviteToken(); navigate('/', { replace: true }) }}
        onOther={async () => { forgetInviteToken(); await signOut(); setAsk(null); setOauth(null) }} />
  ) : null
  const switchTo = async () => { forgetLicensed(); await signOut(); setAsk(null); setOauth(null) }
  const takeBody = recruit && !submitting && invite && role === 'agent' ? (
    <TakeInvite key={token} token={token} team={invite.team} phone={phone} session={session} onOther={switchTo} onOff={() => { setReason('off'); setInvite(null) }} />
  ) : null
  const oauthBody = takeBody || askBody || (returning && !oauth && (authLoading || (session && !recruit)) ? (
    <div style={{ padding: '48px 0', display: 'flex', justifyContent: 'center', color: 'var(--sh-acc-line)', minHeight: 252, alignItems: 'center' }}>
      <Loader2 size={24} className="animate-spin" aria-label="Finishing your account" />
    </div>
  ) : oauth === 'more' ? (
    <OneMoreThing phone={phone} needs={needs} lockedPhone={invite?.phone} session={session} profile={profile}
      onDone={async () => { forgetInviteToken(); await refreshProfile?.(); navigate('/', { replace: true }) }} />
  ) : oauth === 'existing' ? (
    <>
      <span className="sx-big-ico sx-big-ico--warn"><User size={24} strokeWidth={2} /></span>
      <h2>You already have an account</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>This Google or Apple account already has an Ohvara account, so the invite wasn’t used. Open your portal, or sign out and join with a different account.</p>
      <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={() => navigate('/', { replace: true })}>Open my portal</button>
      <div className="sx-center-note"><button type="button" className="sx-link" onClick={async () => { await signOut(); setOauth(null) }}>Use a different account</button></div>
    </>
  ) : null)
  const shown = oauthBody || body

  if (phone) return <PhoneAuthPage label={label}>{shown}</PhoneAuthPage>
  return <SignInFrame label={label} busy={checking} story={<Story role={role} pay={invite?.pay} invite={invite} asks={!!invite?.askLicensed && !linkAsk} />}>{shown}</SignInFrame>
}

// P1162: after Google / Apple from an invite, only what's still missing: the name (Apple often sends none) and the
// phone (an email invite; a text invite's phone is already theirs).
function OneMoreThing({ phone, needs, session, profile, onDone }) {
  const meta = session?.user?.user_metadata || {}
  const [start] = useState(() => {
    const g = [meta.given_name, meta.first_name].find(hasRealName), f = [meta.family_name, meta.last_name].find(hasRealName)
    return g || f ? [g?.trim() || '', f?.trim() || ''] : splitName(personName(profile?.full_name, meta.full_name, meta.name))
  })
  const [first, setFirst] = useState(start[0])
  const [last, setLast] = useState(start[1])
  const [cell, setCell] = useState('')
  const [bad, setBad] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function save() {
    setError('')
    if (needs.name && (!first.trim() || !last.trim() || joinName(first, last).includes('@'))) { setBad({ name: true }); return setError('Type your first and last name.') }
    if (needs.phone && !validUsPhone(cell)) { setBad({ phone: true }); return setError('Type a valid US cell number.') }
    setBad({}); setSaving(true)
    const patch = { ...(needs.name ? { full_name: joinNameCased(first, last) } : {}), ...(needs.phone ? { phone: toE164(cell) } : {}) }
    const { error: fail } = await supabase.from('profiles').update(patch).eq('id', session.user.id)
    if (fail) { setSaving(false); return setError('Couldn’t save that. Try again.') }
    await onDone()
  }
  return (
    <>
      <span className={`sx-big-ico sx-big-ico--ok${phone ? ' pa-center-ico' : ''}`}><Check size={24} strokeWidth={2.2} /></span>
      <h2>One more thing</h2>
      <p className="sx-card-sub">{needs.name ? 'This is how your team and clients will see you.' : 'Just this, and your portal opens.'}</p>
      {error && <AuAlert>{error}</AuAlert>}
      {needs.name && (
        <div className="sx-two">
          <AuField first label="First name" icon={User} name="given-name" autoComplete="given-name" autoCapitalize="words"
            value={first} onChange={e => setFirst(e.target.value)} placeholder="First name" error={!!bad.name && !first.trim()} />
          <AuField first label="Last name" icon={User} name="family-name" autoComplete="family-name" autoCapitalize="words"
            value={last} onChange={e => setLast(e.target.value)} placeholder="Last name" error={!!bad.name && !last.trim()} />
        </div>
      )}
      {needs.phone && (
        <PhoneField first={!needs.name} label="Cell phone" icon={PhoneIco} name="tel" value={cell}
          onChange={setCell} placeholder="(555) 123-4567" error={!!bad.phone} />
      )}
      <button type="button" className="sx-btn" style={{ marginTop: 16 }} onClick={save} disabled={saving}>
        {saving ? <Loader2 size={18} className="animate-spin" /> : <>Continue<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
    </>
  )
}

// P1184: signed in on a team link. One tap to join; someone on another team is told they'll leave it (no silent switch).
function LinkAsk({ view, team, agency, owner, error, joining, onJoin, onOpen, onOther }) {
  const st = view.state
  if (st === 'joined' || st === 'here') return (
    <>
      <span className="sx-big-ico sx-big-ico--ok"><Check size={24} strokeWidth={2.2} /></span>
      <h2>{st === 'joined' ? `You’re on ${team}` : `You’re already on ${team}`}</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>{st === 'joined' ? 'Team prices apply, and your Team tab is ready.' : 'Nothing to do. Your Team tab has everyone on it.'}</p>
      <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={onOpen} data-link-open>Open my portal<ArrowRight size={17} strokeWidth={2.4} /></button>
    </>
  )
  if (st === 'leader' || st === 'not_agent' || st === 'failed') return (
    <>
      <span className="sx-big-ico sx-big-ico--warn"><Users size={24} strokeWidth={2} /></span>
      <h2>{st === 'failed' ? 'Couldn’t check this link' : `You can’t join ${team} from this link`}</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>{st === 'leader' ? 'You lead your own team, so you can’t join another one.' : st === 'not_agent' ? 'This link is for agents. Sign in with your agent account to join.' : 'Reload the page and try again.'}</p>
      <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={onOpen}>Open my portal</button>
      <div className="sx-center-note"><button type="button" className="sx-link" onClick={onOther}>Use a different account</button></div>
    </>
  )
  return (
    <>
      <span className="sx-big-ico sx-big-ico--ok"><Users size={24} strokeWidth={2} /></span>
      <h2>Join {team}?</h2>
      <p className="sx-card-sub" style={{ marginTop: 8 }}>
        {view.from
          ? <>You’re on <b>{view.from}</b> now. Joining {team} takes you off {view.from}. Its leader will see that you left.</>
          : <>You’ll be on {team} right away, with team prices.</>}
      </p>
      {agency && <p className="sx-card-sub sx-join-notice">{joinNotice(team, owner)}</p>}
      {error && <AuAlert>{error}</AuAlert>}
      <button type="button" className="sx-btn" style={{ marginTop: 20 }} onClick={onJoin} disabled={joining} data-link-join>
        {joining ? <Loader2 size={18} className="animate-spin" /> : <>Join {team}<ArrowRight size={17} strokeWidth={2.4} /></>}
      </button>
      <div className="sx-center-note"><button type="button" className="sx-link" onClick={onOpen}>Not now</button> · <button type="button" className="sx-link" onClick={onOther}>Use a different account</button></div>
    </>
  )
}
