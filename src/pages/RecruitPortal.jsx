import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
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
import '../template/m/m.css' // the phone build's own frame
import '../template/m/app.css'
import '../template/recruit1246.css'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { GONE, myOldPath, myPortal, theirPortal } from '../lib/recruitApi1246'
import { firstName } from '../lib/path1234'
import { isRecruitToken } from '../lib/deviceGuard'
import { LogoWait } from '../components/shared/Loader'
import { Field, NoteProvider, useNote } from '../template/kit'
import { usePhone } from '../template/m/phone'
import { Ctx, TABS, portalOf, stuckOn } from '../template/recruitCtx1246'
import { DeleteMe, Sheet } from '../template/RecruitParts1246'
import Recruit, { Gate, Hello, YoureIn } from '../template/Recruit1246'
import MRecruit from '../template/m/MRecruit1246'
import NotLicensed from './NotLicensed'
import { leaveOauthError } from '../lib/oauth'
import { licensedApi } from '../lib/licensed1278'

// P1246 — /recruit = a signed-in recruit's portal. /recruits/<id> = the same page with their leader looking (leader).
// Every read and save goes through migration 378's few calls; nothing else in Ohvara answers a recruit's sign-in.
export default function RecruitPortal({ leader = false }) {
  const { session, profile, loading } = useAuth(), { id } = useParams()
  return <NoteProvider>{loading ? <LogoWait size="page" />
    : leader ? <Portal key={id} api={theirPortal(supabase, id)} id={id} by={firstName(profile?.full_name) || 'Their leader'} />
      : profile?.role === 'recruit' ? <Portal key={session.user.id} api={myPortal(supabase)} />
        : profile?.role === 'agent' ? <OldPath key={session.user.id} name={firstName(profile.full_name)} /> : <SignedOut agent={!!profile} />}</NoteProvider>
}
const SignedOut = ({ agent }) => { const nav = useNavigate(); return agent
  ? <Gate kind="agent" title="This page is for people getting licensed" text="You’re already an agent, so your own portal is what you want."><button type="button" className="tp-primary fx-accent" onClick={() => nav('/')}>Open my portal</button></Gate>
  : <Gate kind="out" title="You’re signed out" text="Open the newest email from your leader and tap the link. If you added a password, sign in with it."><button type="button" className="tp-primary fx-accent" onClick={() => nav('/login')}>Sign in with a password</button></Gate> }

// They became an agent: hello and a password, then a read-only copy of the seven steps (/recruit/steps). P1300: with a password already, and for
// anyone else who is an agent, this address is the agent's own portal.
function OldPath({ name }) {
  const [busy, setBusy] = useState(false), [got, setGot] = useState(null), [api] = useState(() => myOldPath(supabase)), nav = useNavigate(), note = useNote(), { tab } = useParams()
  useEffect(() => { let on = true; api.home().then(d => on && setGot({ d }), () => on && setGot({})); return () => { on = false } }, [api])
  if (!got) return <LogoWait size="page" />
  if (!got.d || got.d.me?.out || (!got.d.ask && tab !== 'steps')) return <Navigate to="/" replace />
  const p = portalOf(got.d)
  const home = async pass => {
    if (pass) { setBusy(true); try { await myPortal(supabase).password(pass) } catch (e) { note.bad(e.message); setBusy(false); return } }
    nav('/')
  }
  return <YoureIn name={name} team={p.me.team} p={p} steps={tab === 'steps'} ask={got.d.ask} busy={busy} onHome={home} onSteps={() => nav('/recruit/steps')}
    onFile={async id => { try { window.location.assign(await api.openFile(id)) } catch (e) { note.bad(e.message) } }} />
}

function Portal({ api: api0, id = null, by = null }) {
  const { tab: t0, at = null } = useParams(), nav = useNavigate(), note = useNote(), phone = usePhone(), { signOut, session } = useAuth(), pick = useLocation().state?.pick || null, inbox = session?.user?.email
  const [api] = useState(api0), [got, setGot] = useState(null), [helping, setHelping] = useState(false), [pass, setPass] = useState(false), [later, setLater] = useState(false), [del, setDel] = useState(false)
  const tab = TABS.some(([k]) => k === t0) ? t0 : 'today'
  const line = useRef(Promise.resolve()) // one save at a time, in the order they were tapped
  const base = id ? `/recruits/${id}` : '/recruit'
  const lost = useCallback(async e => { if (e.code !== GONE || id) return false
    // Made an agent a moment ago: the same sign-in, now an agent's. Anything else signs them out.
    const { data } = await supabase.auth.refreshSession().catch(() => ({ data: null }))
    if (data?.session && !isRecruitToken(data.session.access_token)) { window.location.replace('/recruit'); return true }
    await signOut(); return true }, [id, signOut])
  const load = useCallback(quiet => api.home().then(d => setGot({ d }), async e => { if (!await lost(e)) setGot(g => (quiet && g?.d ? g : { err: e.message })) }), [api, lost])
  const again = useCallback(() => load(true), [load])
  // Fresh whenever they come back to it: the other phone, or their leader, may have changed something.
  useEffect(() => {
    load()
    const on = () => { if (document.visibilityState === 'visible') load(true) }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [load])
  useEffect(() => {
    const was = document.title, tag = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' })
    document.head.appendChild(tag); document.title = 'My portal'
    return () => { tag.remove(); document.title = was }
  }, [])

  const d = got?.d
  const c = useMemo(() => {
    if (!d || d.me.out || d.me.none) return null
    const todo = (f, said) => { const p = line.current.then(f).then(x => { setGot({ d: x }); if (said) note(said); return true }, async e => { if (!await lost(e)) note.bad(e.message); return false }); line.current = p; return p }
    const save = (x, said) => todo(() => api.save(x), said), to = (tab, at) => `${base}/${tab}${at ? `/${at}` : ''}`
    const p = portalOf(d, by)
    return { ...p, pick, note, save, to, mail: !id && (d.me.confirm || d.me.held) ? { to: inbox, send: licensedApi(supabase).resend } : null, go: (k, sub) => nav(to(k, sub)), look: i => nav(to('steps', i.stage)), help: () => setHelping(true),
      leave: () => nav(`/agent/team?tab=agents&person=${id}`),
      say: async (said, n) => { if (await save({ said, ...(said === 'finished' && n ? { chapters: n } : null), ...(said === 'stuck' ? { stuck: stuckOn(p.t, n) } : null) }) && said === 'stuck') setHelping('stuck') }, // P1300: their leader has it on the first tap
      addFile: api.addFile && ((kind, f) => todo(() => api.addFile(kind, f), 'File added')),
      openFile: async f => { try { window.location.assign(await api.openFile(f.id)) } catch (e) { note.bad(e.message) } },
      signOut: async () => { await signOut(); nav('/recruit') }, addPassword: api.password && (() => setPass(true)), deleteMe: api.deleteMe && (() => setDel(true)) }
  }, [d, by, pick, id, base, api, nav, note, lost, signOut, inbox])

  // Gone: the sign-in page says "Your account was deleted" once, like for every other account.
  const goodbye = async word => { await api.deleteMe(word); try { sessionStorage.setItem('ohvara-deleted', '1') } catch { /* private mode */ } await signOut().catch(() => {}); nav('/login', { replace: true }) }
  const bye = api.deleteMe && <DeleteMe open={del} onClose={() => setDel(false)} team={d?.me.team} leader={d?.me.leader} other={d?.me.short || d?.me.ask ? 'new' : d?.me.none} onDelete={goodbye} />
  if (got?.err) return <Gate kind="err" title="We couldn’t open this page" text={got.err}><button type="button" className="tp-primary fx-accent" onClick={() => { setGot(null); load() }}>Try again</button></Gate>
  if (!d) return <LogoWait size="page" onRetry={() => load()} />
  const deleteIt = bye && <><button type="button" className="r46-soft" onClick={() => setDel(true)} data-delete-account>Delete my account</button>{bye}</>
  if (d.me.out) return <Gate kind="closed" title="This portal is closed" text="If you want to come back, message your leader.">{deleteIt}</Gate>
  // P1278: they made the account themselves and have no portal yet.
  if (d.me.ask || d.me.short) return <><NotLicensed me={d.me} reload={again} onDelete={() => setDel(true)} onSignOut={async why => { if (why) leaveOauthError(why); await signOut().catch(() => {}); nav('/login') }} />{bye}</>
  // P1264: signed in, but the portal is under another sign-in now. Their leader made two into one, or this one never got a portal.
  if (d.me.none) return <Gate kind="none" title={d.me.leader ? 'You have one portal now' : 'Your portal isn’t on this sign-in'} text={d.me.leader ? `${d.me.leader} made your two portals one, with everything from both. Sign in with your other email, or ask ${d.me.leader} for a new link.` : 'Sign in with your other email if you have one, or ask your leader for a new link.'}>
    <button type="button" className="tp-primary fx-accent" onClick={async () => { await signOut().catch(() => {}); nav('/login') }} data-other-email>Sign in with my other email</button>{deleteIt}</Gate>
  return <Ctx.Provider value={{ ...c, tab, at, helping, setHelping }}>{d.me.hello && !by ? <Hello /> : phone ? <MRecruit /> : <Recruit />}
    {api.password && <Password open={pass || (!!d.me.new_pass && !later)} fresh={!!d.me.new_pass} onClose={() => { setPass(false); setLater(true) }} save={api.password} />}{bye}</Ctx.Provider>
}
// fresh (P1278) = the password this account was made with stopped working when its email was confirmed somewhere else. Asked once; it stays in the menu.
function Password({ open, onClose, save, fresh = false }) {
  const note = useNote(), [v, setV] = useState(''), [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { await save(v); setV(''); note('Password added. Your email link still works too.'); onClose() } catch (e) { note.bad(e.message) } setBusy(false) }
  return <Sheet open={open} onClose={onClose} title={fresh ? 'Pick a password' : 'Add a password'} sub={fresh ? 'You sign in with your email and this. A password from before doesn’t work anymore.' : 'So you can sign in with your email any time.'} footer={<button type="button" className="tp-primary fx-accent" disabled={v.length < 8 || busy} onClick={go} data-password-save>Save</button>}>
    <Field label="Password" hint="8 characters or more"><input className="tp-input" type="password" autoComplete="new-password" value={v} onChange={e => setV(e.target.value)} data-password /></Field></Sheet>
}
