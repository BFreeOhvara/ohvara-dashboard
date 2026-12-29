import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CalendarCheck, GraduationCap, Link2, Loader2, MailCheck, MapPin, PhoneCall, Rocket, User } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { isNativeApp } from '../lib/native'
import { useAuth } from '../hooks/useAuth'
import { AuAlert, AuField, AuthPage } from '../components/auth/AuthShell'
import { PhoneAuthPage } from '../components/auth/PhoneAuth'
import { usePhoneAuth } from '../components/auth/usePhoneAuth'
import { LicensedCard } from '../components/auth/Licensed'
import { useSure } from '../components/auth/useSure'
import { MonthPick } from '../template/MonthPick1232'
import { APP_NO_ACCOUNT, forgetTermsAgreed } from '../lib/oauth'
import { forgetLicensed, holdLicensed, inviteIn, licensedApi } from '../lib/licensed1278'
import { longWhen, myZone, shortWhen } from '../lib/join1232'
import { phoneShown } from '../lib/recruit1210'
import { US_STATES } from '../lib/usStates'

// P1278 (Brayden, Dec 26) — an account with no portal yet, at /recruit. Never asked (Google / Apple from the sign-in page, or a page that was open before
// the question) = "Are you licensed?", and nothing else opens until they answer. "Not yet", and no team with a recruit portal = the short page: book a
// call, or use their leader's invite. A leader's yes opens their portal on this same sign-in.
// me = recruit_home's `me`: { ask, need_name, … } or { short, … } (licensed_me, migration 403).

const NEXT = [
  [PhoneCall, 'A 15-minute call', 'A Team Leader calls you and answers your questions.'],
  [GraduationCap, 'Your license', 'The course, the test and the paperwork, one step at a time.'],
  [Rocket, 'Your first call', 'Your agent portal opens with this same sign-in.'],
]
function Story({ ask }) {
  if (ask) return <><h1 className="sx-h1">Welcome to <span className="sx-grad">Ohvara.</span></h1><p className="sx-lede">Agents and people getting licensed each have their own portal. This opens yours.</p></>
  return (
    <>
      <h1 className="sx-h1">Your license <span className="sx-grad">comes first.</span></h1>
      <p className="sx-lede">You need one to sell life insurance. Here’s how it goes.</p>
      <div className="sx-perks">
        {NEXT.map(([Icon, t, s]) => <div className="sx-perk" key={t}><span className="sx-perk-ico" aria-hidden="true"><Icon size={18} strokeWidth={2} /></span><span><b>{t}</b><span>{s}</span></span></div>)}
      </div>
    </>
  )
}
const dayWords = d => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))

export default function NotLicensed({ me, reload, onSignOut, onDelete }) {
  const phone = usePhoneAuth(), { session } = useAuth(), nav = useNavigate(), tz = myZone()
  const [api] = useState(() => licensedApi(supabase))
  const [view, setView] = useState('home') // home | about | pick | leader
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [f, setF] = useState({ state: me.state || '', last: '', link: '' })
  const [cal, setCal] = useState(null) // { t, slots }
  const [at, setAt] = useState(null)
  const [sent, setSent] = useState(false)
  const [looked, setLooked] = useState(false)
  const [sure, box] = useSure()

  // The app only signs in (P1007): a Google / Apple account that was never finished on the website goes back out with the same words as before.
  const app = isNativeApp() && !!me.ask && !!me.need_terms
  const once = useRef(false)
  const again = useCallback(async () => { await api.answer({ licensed: false }); await reload() }, [api, reload])
  useEffect(() => {
    if (once.current || !(app || me.try)) return
    once.current = true
    if (app) onSignOut(APP_NO_ACCOUNT)
    else again().catch(() => {})   // their team has portals now, or a leader made one for this email: it opens by itself
  }, [app, me.try, again, onSignOut])

  const answer = async body => {
    const r = await api.answer(body)
    forgetLicensed(); forgetTermsAgreed()
    if (r.role === 'agent') return api.open()
    await reload()
  }
  const go = async (what, fn) => { if (busy) return; setBusy(what); setErr(''); try { await fn() } catch (e) { setErr(e.message) } setBusy('') }
  const to = v => { setErr(''); setView(v) }
  const openTimes = async t => { const v = await api.times(t); setCal({ t, slots: v?.slots || [] }); setAt(null); setView('pick') }
  const start = () => (me.book ? go('call', () => openTimes(me.book)) : to('about'))
  const about = e => {
    e.preventDefault()
    if (me.need_last && !f.last.trim()) return setErr('Type your last name.')
    if (!f.state) return setErr('Pick your state.')
    go('about', async () => openTimes(await api.book(f.state, f.last.trim() || null)))
  }
  const book = () => go('book', async () => { await api.pick(cal.t, at, tz); await reload(); setView('home') })
  const licensed = async () => { if (await sure(true)) go('yes', () => answer({ licensed: true })) }
  const useInvite = e => {
    e.preventDefault()
    const link = inviteIn(f.link)
    if (!link) return setErr('That isn’t an invite link. Copy the whole link from your leader’s email or text.')
    if (link.startsWith('/join')) holdLicensed(false)   // they just told us, so the invite doesn't ask again
    nav(link)
  }
  const resend = () => go('resend', async () => { await api.resend(); setSent(true) })
  const out = me.mailed || sent   // a link that opens it is in their inbox
  const spin = <Loader2 size={18} className="animate-spin" aria-label="One moment" />
  const back = <button type="button" className="sx-link sx-link--back" onClick={() => to('home')}><ArrowLeft size={16} strokeWidth={2.2} />Back</button>
  const alert = err && <AuAlert>{err}</AuAlert>
  const more = <div className="lc-more"><button type="button" className="sx-link" onClick={() => onSignOut()}>Sign out</button><button type="button" className="sx-link" onClick={onDelete} data-delete-account>Delete my account</button></div>
  const calls = me.phone ? phoneShown(me.phone) : 'your cell'

  const body = app ? <div className="pub-wait" aria-busy="true">{spin}</div> : me.ask ? (
    <LicensedCard phone={phone} session={session} name={me.name} need={{ name: me.need_name, phone: me.need_phone, terms: me.need_terms }} sub={me.team ? `You’re joining ${me.team}.` : null} onSend={answer} onSwitch={() => onSignOut()} />
  ) : me.wait ? (
    <>
      <span className={`sx-big-ico sx-big-ico--ok${phone ? ' pa-center-ico' : ''}`}><MailCheck size={24} strokeWidth={2} /></span>
      <h2>Confirm your email</h2>
      <p className="sx-card-sub">{out ? <>We sent a link to <strong>{me.email}</strong>. Tap it, and your portal opens.</> : <>Your portal is ready. We’ll send a link that opens it to <strong>{me.email}</strong>.</>}</p>
      {alert}
      {looked && !busy && !err && <p className="lc-line" role="status">Not yet. Tap the link in your email first, then come back here.</p>}
      {out && <button type="button" className="sx-btn" style={{ marginTop: 18 }} disabled={!!busy} onClick={() => go('wait', async () => { await reload(); setLooked(true) })} data-wait-look>{busy === 'wait' ? spin : 'I tapped it'}</button>}
      <button type="button" className={`sx-btn${out ? ' sx-btn--ghost' : ''}`} style={{ marginTop: out ? 10 : 18 }} disabled={!!busy || sent} onClick={resend} data-wait-mail>{sent ? 'Sent. Check your email.' : busy === 'resend' ? spin : out ? 'Send it again' : 'Email me the link'}</button>
      {more}
    </>
  ) : view === 'about' ? (
    <form onSubmit={about} noValidate>
      {back}
      <h2 style={{ marginTop: 6 }}>Where do you live?</h2>
      <p className="sx-card-sub">Your license comes from your state. Next, pick a time.</p>
      {alert}
      {me.need_last && <AuField first label="Last name" icon={User} name="family-name" autoComplete="family-name" autoCapitalize="words" value={f.last} onChange={e => setF({ ...f, last: e.target.value })} placeholder="Last name" />}
      <label className={`sx-field${me.need_last ? '' : ' sx-field--first'}`}><span className="sx-label">State</span>
        <span className="sx-box"><MapPin size={18} strokeWidth={2} className="sx-ico" aria-hidden="true" />
          <select className="lc-state" value={f.state} onChange={e => setF({ ...f, state: e.target.value })} data-licensed-state><option value="">Pick your state</option>{US_STATES.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}</select></span></label>
      <button type="submit" className="sx-btn" style={{ marginTop: 18 }} disabled={!!busy} data-licensed-next>{busy === 'about' ? spin : <>Pick a time<ArrowRight size={17} strokeWidth={2.4} /></>}</button>
    </form>
  ) : view === 'pick' ? (
    <>
      {back}
      <h2 style={{ marginTop: 6 }}>{me.call ? 'Pick a new time' : 'Pick a time'}</h2>
      <p className="sx-card-sub">{cal.slots.length ? `A Team Leader calls you at ${calls} for 15 minutes.` : 'There are no open times right now. A Team Leader will call you to set one up.'}</p>
      {cal.slots.length > 0 ? <><div className="lc-cal"><MonthPick slots={cal.slots} tz={tz} pick={at} onPick={v => { setAt(v); setErr('') }} err={err} /></div>
        <button type="button" className="sx-btn" style={{ marginTop: 18 }} disabled={!at || !!busy} onClick={book} data-licensed-book>{busy === 'book' ? spin : at ? `Book ${shortWhen(at, tz)}` : 'Pick a day, then a time'}</button></>
        : <button type="button" className="sx-btn" style={{ marginTop: 18 }} onClick={() => go('home', async () => { await reload(); setView('home') })}>Done</button>}
    </>
  ) : view === 'leader' ? (
    <form onSubmit={useInvite} noValidate>
      {back}
      <h2 style={{ marginTop: 6 }}>Your leader’s invite</h2>
      <p className="sx-card-sub">Paste the link from their email or text. No invite yet? Ask them to send one to <strong>{me.email}</strong>.</p>
      {alert}
      <AuField first label="Invite link" icon={Link2} type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={f.link} onChange={e => { setF({ ...f, link: e.target.value }); setErr('') }} placeholder="portal.ohvara.com/join…" data-licensed-link />
      <button type="submit" className="sx-btn" style={{ marginTop: 18 }} disabled={!f.link.trim()} data-licensed-open>Open my invite</button>
    </form>
  ) : (
    <>
      <h2>First, let’s get you licensed.</h2>
      <p className="sx-card-sub">You need a state license to sell life insurance. A Team Leader calls you and shows you how to get it.</p>
      {alert}
      {me.told && <p className="lc-line">We told <b>{me.team}</b> you’re working on your license.</p>}
      {me.call ? <div className="lc-when" data-licensed-call><b>{longWhen(me.call.at, tz)}</b>A Team Leader calls you at {calls} for {me.call.minutes} minutes.</div>
        : me.invited ? <div className="lc-when"><b>You’re in. Check your email.</b>We sent your next step to {me.email}.</div>
          : me.again ? <p className="lc-line">You can book a call again on <b>{dayWords(me.again)}</b>.</p>
            : <button type="button" className="sx-btn" style={{ marginTop: 18 }} disabled={!!busy} onClick={start} data-licensed-start>{busy === 'call' ? spin : <><CalendarCheck size={18} aria-hidden="true" />Book a call</>}</button>}
      {me.confirm && <p className="lc-line">{out ? <>Confirm your email: we sent a link to <b>{me.email}</b>. </> : <>Confirm your email. We’ll send a link to <b>{me.email}</b>. </>}{sent ? 'Check your email.' : <button type="button" className="sx-link" disabled={!!busy} onClick={resend}>{out ? 'Send it again' : 'Send it'}</button>}</p>}
      {me.call && <button type="button" className="sx-btn sx-btn--ghost" style={{ marginTop: 12 }} disabled={!!busy} onClick={start} data-licensed-move>{busy === 'call' ? spin : 'Pick a new time'}</button>}
      <button type="button" className="sx-btn sx-btn--ghost" style={{ marginTop: 10 }} onClick={() => to('leader')} data-licensed-leader>I already have a leader</button>
      <p className={phone ? 'pa-alt' : 'sx-center-note'}>Picked the wrong one? <button type="button" className="sx-link" disabled={!!busy} onClick={licensed} data-licensed-fix>I’m licensed</button></p>
      {more}{box}
    </>
  )
  const label = me.ask ? 'Are you licensed?' : 'Getting licensed'
  if (phone) return <PhoneAuthPage label={label}>{body}</PhoneAuthPage>
  return <AuthPage left={<Story ask={!!me.ask} />}><section className="sx-card" aria-label={label}>{body}</section></AuthPage>
}
