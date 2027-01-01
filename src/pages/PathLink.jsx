import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
// The same styles, in the same order, as the portal's own frame (template/TemplateFrame.jsx).
import '../template/template.css'
import '../template/glass.css'
import '../template/flow.css'
import '../template/palette.css'
import '../template/fit867.css'
import '../template/p893.css'
import '../template/shell914.css'
import '../template/p969.css'
import '@fontsource/urbanist/500.css'
import '@fontsource/urbanist/600.css'
import '@fontsource/urbanist/700.css'
import '../template/recruit1246.css'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { linkApi, myOldPath, myPortal, readLink } from '../lib/recruitApi1246'
import { firstName } from '../lib/path1234'
import { TERMS_VERSION } from '../lib/oauth'
import { LogoWait } from '../components/shared/Loader'
import { NoteProvider, useNote } from '../template/kit'
import { Gate, OldLink, Welcome, YoureIn } from '../template/Recruit1246'

// P1246 — /path#<private link>: where the emails land (saintimperialgroup.com/path hands over to here). Opening it only looks;
// the link is used up when they tap, so a mail scanner that opens every link can't spend it.
export default function PathLink() { return <NoteProvider><Inside /></NoteProvider> }
function Inside() {
  const { profile, loading, signOut } = useAuth(), nav = useNavigate(), note = useNote()
  const [hash, setHash] = useState(() => window.location.hash), [got, setGot] = useState(null), [busy, setBusy] = useState(false)
  const link = useMemo(() => readLink(hash), [hash]), api = useMemo(() => linkApi(supabase), []), mine = profile?.role === 'recruit', agent = profile?.role === 'agent', inside = useRef(false)
  useEffect(() => {
    const on = () => { setGot(null); setHash(window.location.hash) }
    window.addEventListener('hashchange', on)
    // a private page: not for search engines, and links out never say where they came from
    const tags = [['robots', 'noindex, nofollow'], ['referrer', 'no-referrer']].map(([name, content]) => Object.assign(document.head.appendChild(document.createElement('meta')), { name, content }))
    const was = document.title; document.title = 'My portal'
    return () => { window.removeEventListener('hashchange', on); tags.forEach(t => t.remove()); document.title = was }
  }, [])
  // P1245: the answer they tapped in the email. One that needs a day or a number opens on their page instead.
  const tapped = useCallback(async () => { if (link?.pick) await myPortal(supabase).save({ own: { key: null, pick: { id: link.pick } } }).catch(() => {}) }, [link])
  const look = useCallback(async () => {
    if (!link?.t || inside.current) return // signed in with it a moment ago: they're still picking a password
    try {
      const r = await api.look(link.t)
      // P1300: signed in, and the server says it's their own link. in = nothing left to do with it: straight in. prove = one tap shows the email is theirs.
      if (r.own === 'in') { if (mine && r.state === 'good') await tapped(); nav('/recruit', { replace: true, state: { pick: link.pick } }); return }
      if (r.own) { setGot(r); return }
      if (mine) { // already signed in here: straight in, unless the link is somebody else's
        const me = await myPortal(supabase).home().then(d => (d.me.none ? null : d.me), () => null) // P1264: a sign-in without a portal isn’t in: the link opens the one there is
        if (me && (r.state !== 'good' || firstName(me.name) === r.first)) { if (r.state === 'good') await tapped(); nav('/recruit', { replace: true, state: { pick: link.pick } }); return }
      }
      if (agent) { // the new agent, already signed in here: same screen, and it still asks if they have no password
        const me = await myOldPath(supabase).home().then(d => d?.me, () => null)
        if (me && (r.state !== 'good' || firstName(me.name) === r.first)) { nav('/recruit', { replace: true }); return }
      }
      setGot(r)
    } catch (e) { setGot({ err: e.message }) }
  }, [link, api, mine, agent, nav, tapped])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer arrives later, from the server
  useEffect(() => { if (!loading && !busy) look() }, [loading, look]) // eslint-disable-line react-hooks/exhaustive-deps

  const enter = async () => {
    setBusy(true)
    try {
      if (!await api.enter(link.t)) { setGot({ state: 'old' }); setBusy(false); return }
      if (got.hello) await myPortal(supabase).save({ hello: true }).catch(() => {}) // they just saw it
      await tapped()
      nav('/recruit', { replace: true, state: { pick: link.pick } })
    } catch (e) { if (e.code === 'used') setGot({ state: 'old' }); note.bad(e.message); setBusy(false) }
  }
  // Their first minute as an agent: the link signs them in, then their password is saved. If the password is refused they're still in, and try again.
  // P1300: their own link, opened where they're signed in already: nothing to pick, unless the server says they have no password.
  const start = async (pass, terms) => {
    setBusy(true)
    try {
      setGot(g => ({ ...g, in: true }))   // from here on this browser is theirs
      if (!inside.current) {
        const r = await api.enter(link.t, terms ? TERMS_VERSION : null)
        if (!r) { setGot({ state: 'old' }); setBusy(false); return }
        inside.current = true
        if (r.ask && !pass) { setGot(g => ({ ...g, own: null, ask: true })); setBusy(false); return }
      }
      if (pass) await myPortal(supabase).password(pass)
      nav('/', { replace: true })
    } catch (e) { if (e.code === 'used') setGot({ state: 'old' }); note.bad(e.message); setBusy(false) }
  }
  const go = <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={enter} data-open-mine>{link?.pick ? 'Save my answer' : 'Open my portal'}</button>
  if (link?.stop) return <Stop onStop={() => api.stop(link.stop)} />
  if (link?.mail) return <MyEmail onYes={() => api.mailOk(link.mail)} />
  if (!link) return <Gate kind="bad" title="This link doesn’t work" text="Open the newest email from your leader, or ask them for a new link." />
  if (got?.err) return <Gate kind="err" title="We couldn’t open your portal" text={got.err}><button type="button" className="tp-primary fx-accent" onClick={() => { setGot(null); look() }}>Try again</button></Gate>
  if (loading || !got) return <LogoWait size="page" onRetry={look} />
  if (got.state === 'signin') return <Gate kind="signin" title="You’re an agent now" text="This link did its job. Sign in with your email and your password."><button type="button" className="tp-primary fx-accent" onClick={() => nav(profile ? '/' : '/login')}>{profile ? 'Open my portal' : 'Sign in'}</button></Gate>
  if (got.state !== 'good') return <OldLink moved={got.state === 'moved' && got.leader} onAgain={async () => { try { await api.again(link.t) } catch (e) { note.bad(e.message); throw e } }} />
  // A leader trying the link they copied: opening it would sign them out of their own portal.
  if (profile && !mine && !got.in && !got.own) return <Gate kind="not-yours" title={`This is ${got.first}’s link`} text={`You’re signed in as ${profile.full_name}. Opening it here uses it up and signs you out, so send it to ${got.first} instead.`}>
    <button type="button" className="tp-primary fx-accent" onClick={() => nav('/', { replace: true })}>Back to my portal</button><button type="button" className="r46-text" disabled={busy} onClick={async () => { setBusy(true); await signOut(); if (got.agent) { setGot({ ...got, in: true }); setBusy(false) } else await enter() }}>Sign me out and open it</button></Gate>
  if (got.agent) return <YoureIn name={got.first} team={got.team} ask={got.ask && !got.own} terms={got.terms} fresh={got.terms || !!got.own} busy={busy} onHome={start} />
  if (got.hello) return <Welcome first={got.first} leader={got.leader} team={got.team} licensed={got.licensed} busy={busy} onGo={enter} />
  return <Gate kind="back" title={`Hi ${got.first}`} text={link.pick ? 'One tap saves it and opens your portal.' : 'Everything you did is where you left it.'}>{go}</Gate>
}
function Stop({ onStop }) {
  const [done, setDone] = useState(false), note = useNote(), [busy, setBusy] = useState(false)
  return <Gate kind="stop" title={done ? 'Reminders are off' : 'Stop reminder emails?'} text={done ? 'You can turn them back on in your portal, under My info.' : 'Your portal keeps working. We just won’t email you about it.'}>
    {!done && <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={async () => { setBusy(true); try { await onStop(); setDone(true) } catch (e) { note.bad(e.message) } setBusy(false) }} data-stop-yes>Stop reminders</button>}</Gate>
}
// P1300: from "Is this your insurance email?". Only a tap counts, so a mail scanner that opens the link can't say yes. It never signs anybody in.
function MyEmail({ onYes }) {
  const [got, setGot] = useState(null), note = useNote(), [busy, setBusy] = useState(false)
  const yes = async () => { setBusy(true); try { setGot(await onYes()) } catch (e) { note.bad(e.message) } setBusy(false) }
  if (got && !got.ok) return <Gate kind="mail-old" title="This link has run out" text="Open your page and tap Send it again. We’ll email you a new one." />
  return <Gate kind="mail" title={got ? 'Thanks, that’s all' : 'Is this your insurance email?'} text={got ? `We know ${got.email} is yours. You can close this page.` : 'You typed it on your page. Tap yes if you’re the one reading it.'}>
    {!got && <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={yes} data-mail-yes>Yes, it’s mine</button>}</Gate>
}
