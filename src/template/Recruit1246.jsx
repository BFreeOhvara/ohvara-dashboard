import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarCheck, Check, Eye, Flame, GraduationCap, ListChecks, Lock, LogOut, Moon, Sun, Trash2 } from 'lucide-react'
import { OhvaraMark } from '../components/ui/OhvaraMark'
import { TermsLine } from '../components/auth/TermsLine'
import { useTheme } from '../hooks/useTheme'
import { avatarHue } from './avatarHue'
import { Field, PillTabs, initials } from './kit'
import { CountUp, RollTitle, useExit, wig } from './motion'
import { CHAPTERS, chaptersDone, firstName } from '../lib/path1234.js'
import { planDay, planRules } from '../lib/plan1246.js'
import { Board, CarriersBox, Days, Group, HelpSheet, LeaderCard, Line, News, Now, Step } from './RecruitParts1246'
import { FormsNudge } from './RecruitForms1239'
import { MyLeft } from './Packet1301'
import { TABS, groupDone, groupWord, groupsOf, nextGroup, showCarriers, stepsTitle, useRecruit, whoWord } from './recruitCtx1246.js'

// P1246 — the recruit portal on a computer: the real portal's header, background and tiles, four tabs, no rail.
export default function Recruit() {
  const c = useRecruit(), { me, tab, by } = c
  const root = useRef(null), [menu, setMenu] = useState(false)
  useLayoutEffect(() => { const f = requestAnimationFrame(() => root.current?.classList.add('is-anim')); return () => cancelAnimationFrame(f) }, [])
  return (
    <div className={`tp tp-app fx r46${by ? ' is-lead' : ''}`} ref={root} data-recruit={tab}>
      <div className="tp-sky" aria-hidden="true"><i /><i /><i /></div>
      {by && <LeadBar />}
      <span className="fx-brand fx-brand-page"><OhvaraMark height={30} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /><b>ohvara</b></span>
      <header className="tp-top fx-top">
        <span className="fx-top-gap" aria-hidden="true" />
        <PillTabs as="nav" label="Pages" className="tp-tabs fx-tabs" itemClass="tp-tab fx-tab" value={tab} items={TABS.map(([key, label]) => ({ key, label, to: c.to(key) }))} />
        <div className="fx-tr"><button type="button" className={`tp-me fx-me tp-wig av-${avatarHue(me.name)}`} aria-label={`Your account, ${me.name}`} aria-haspopup="dialog" aria-expanded={menu} {...wig} onClick={e => { wig.onClick(e); setMenu(!menu) }}>{initials(me.name)}</button></div>
      </header>
      <Menu open={menu} onClose={() => setMenu(false)} />
      <div className="tp-col fx-col">
        <div className="tp-head fx-head"><RollTitle key={tab} lines={TABS.find(([k]) => k === tab)[1]} />{tab === 'today' && <Kpis />}</div>
        <main className="tp-main fx-main" key={tab}>{tab === 'today' ? <Today /> : tab === 'steps' ? <Steps /> : tab === 'info' ? <Info /> : <Team />}
          {c.sample && <p className="tp-foot">Sample info. Changes reset when you reload.</p>}</main>
      </div>
      <HelpSheet open={c.helping} onClose={() => c.setHelping(false)} />
    </div>
  )
}
export function LeadBar() {
  const c = useRecruit(), f = firstName(c.me.name)
  return <div className="r46-bar" role="status" data-lead-bar><Eye size={17} aria-hidden="true" /><p><b>You’re in {f}’s portal.</b> <span>This is exactly what {f} sees. Anything you fill in says it was you.</span></p><button type="button" onClick={c.leave}>Close</button></div>
}
function Menu({ open, onClose }) {
  const { me, by, signOut, addPassword, deleteMe } = useRecruit(), [theme, setTheme] = useTheme(), [shown, leaving] = useExit(open, 200)
  if (!shown) return null
  return <div className={`tp fx-layer fx-menu-layer${leaving ? ' is-leaving' : ''}`} role="presentation"><button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close menu" tabIndex={-1} onClick={onClose} />
    <section className="fx-menu" role="dialog" aria-label="Your account"><header className="fx-menu-h"><span className={`fx-av av-${avatarHue(me.name)}`}>{initials(me.name)}</span><span className="tp-grow"><b>{me.name}</b><small>{whoWord(me)}</small></span></header>
      <button type="button" className="fx-mrow" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}<b className="tp-grow">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</b></button><i className="fx-mline" />
      {!by && addPassword && <button type="button" className="fx-mrow" onClick={() => { onClose(); addPassword() }} data-add-password><Lock size={17} /><b className="tp-grow">Add a password</b></button>}
      {!by && <button type="button" className="fx-mrow is-danger" onClick={signOut} data-sign-out><LogOut size={17} /><b className="tp-grow">Sign out</b></button>}
      {!by && deleteMe && <button type="button" className="fx-mrow" onClick={() => { onClose(); deleteMe() }} data-delete-account><Trash2 size={17} /><b className="tp-grow">Delete my account</b></button>}</section></div>
}
function Kpis() {
  const { me, rules, t, run } = useRecruit(), day = planDay(me), r = planRules(rules, me)
  const list = [t.view.step && [ListChecks, t.view.step.n, t.view.step.of, 'Step'], day && day <= r.days && [CalendarCheck, day, r.days, 'Day'], me.course && [GraduationCap, chaptersDone(me.course), CHAPTERS, 'Chapters done'], run > 1 && [Flame, run, null, 'Days in a row']].filter(Boolean)
  return <ul className="fx-kpis" aria-label="Where you are">{list.map(([I, n, tail, l]) => <li key={l}><span className="fx-kpi-ic"><I size={17} aria-hidden="true" /></span><span className="fx-kpi-t"><b className="tp-num"><CountUp value={n} />{tail && <em>/{tail}</em>}</b><span>{l}</span></span></li>)}</ul>
}
const Tile = ({ title, sub, i = 1, className = '', children }) => <section className={`fx-tile ${className}`} style={{ '--i': i }}>{title && <header className="fx-tile-h"><div className="tp-grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</div></header>}{children}</section>

function Today() {
  const c = useRecruit(), { me, t, rules } = c, r = planRules(rules, me)
  const studying = !!me.dates.course_start && ['start', 'course', 'test'].includes(t.next?.stage)
  return <div className="r46-today"><Now />
    <div className="r46-side"><FormsNudge /><MyLeft /><Tile i={1}><LeaderCard /></Tile>
      {showCarriers(c) && <Tile title="Your carriers" i={2}><CarriersBox /></Tile>}
      {studying ? <Tile title={r.days === 14 ? 'Your two weeks' : `Your ${r.days} days`} i={2}><Days /></Tile> : <Tile title="Done so far" i={2}><Lately /></Tile>}</div>
    <Tile title={stepsTitle(t)} sub={t.view.step ? `You’re on step ${t.view.step.n}. Tap any step to look.` : 'All done'} i={3} className="r46-wide"><Line onPick={k => c.go('steps', k)} /></Tile></div>
}
export function Lately() {
  const { t } = useRecruit(), done = t.view.stages.flatMap(s => s.items).filter(i => i.state === 'done').slice(-5).reverse()
  return done.length ? <ul className="r46-lately">{done.map(i => <li key={i.key}><i aria-hidden="true"><Check size={13} /></i>{i.label}</li>)}</ul> : <p className="r46-q">Your first few show up here as you finish them.</p>
}
function Steps() {
  const { t, at, go, me } = useRecruit(), list = t.view.stages
  const s = list.find(x => x.key === at) || list.find(x => x.state === 'now') || list.at(-1)
  return <div className="r46-split"><Tile className="r46-menu"><ol>{list.map((x, n) => <li key={x.key}><button type="button" className={`is-${x.state}${x === s ? ' is-on' : ''}`} aria-current={x === s ? 'true' : undefined} onClick={() => go('steps', x.key)}><i>{x.state === 'done' ? <Check size={15} aria-hidden="true" /> : n + 1}</i><span><b>{x.label}</b><small>{x.state === 'done' ? 'Done' : x.state === 'now' ? 'You’re here' : `${x.of} ${x.of === 1 ? 'thing' : 'things'}`}</small></span></button></li>)}</ol></Tile>
    <Tile key={s.key} className="r46-pane" title={s.label} sub={s.state === 'later' ? 'Have a look. It opens when you get here.' : s.key === 'course' && s.state === 'now' ? `${chaptersDone(me.course)} of ${CHAPTERS} chapters done` : `${s.done} of ${s.of} done`} i={0}><ul className="r46-steps">{s.items.map(i => <Step key={i.key} i={i} />)}</ul></Tile></div>
}
function Info() {
  const { me, at, go } = useRecruit(), GROUPS = groupsOf(me), n = Math.max(0, GROUPS.findIndex(g => g.key === at)), g = GROUPS[at ? n : Math.max(0, GROUPS.findIndex(x => !x.later && !groupDone(x, me)))]
  return <div className="r46-split"><Tile className="r46-menu"><ol>{GROUPS.map(x => <li key={x.key}><button type="button" className={`${groupDone(x, me) ? 'is-done' : ''}${x === g ? ' is-on' : ''}`} aria-current={x === g ? 'true' : undefined} onClick={() => go('info', x.key)}><i>{groupDone(x, me) && <Check size={15} aria-hidden="true" />}</i><span><b>{x.label}</b><small>{groupWord(x, me)}</small></span></button></li>)}</ol></Tile>
    <Tile key={g.key} className="r46-pane" i={0}><Group g={g} next={nextGroup(g, me)} onNext={() => go('info', nextGroup(g, me).key)} onDone={() => go('today')} /></Tile></div>
}
function Team() {
  const { me } = useRecruit()
  return <div className="r46-team"><div className="r46-side"><Tile i={0}><LeaderCard><p className="r46-q">Call or tap I need help. No question is too small.</p></LeaderCard></Tile><Tile title="From the team" i={1}><News /></Tile></div>
    <Tile title="Who’s furthest" sub={`Everyone in the course at ${me.team}`} i={2}><Board /></Tile></div>
}

// ── Before the portal: every screen a link can open to ─────────────────────────────────────────────────────────────
export function Gate({ kind, title, text, children }) {
  return <div className="tp fx r46-gate" data-gate={kind}><div className="tp-sky" aria-hidden="true"><i /><i /><i /></div><section className="fx-tile">
    <OhvaraMark height={40} back="var(--ov-mark-back)" front="var(--ov-mark-front)" /><h1>{title}</h1>{text && <p>{text}</p>}{children}</section></div>
}
// The first time: one hello, one button.
// A licensed recruit skips the course, so theirs says that instead of the two weeks.
// joined (P1278) = they made this account themselves, from an invite: their leader didn't set it up.
export function Welcome({ first, leader, team, licensed, joined, busy, onGo }) {
  return <Gate kind="hello" title={`Welcome, ${first}`} text={`${joined ? `${leader} is your leader. This page` : `${leader} set this up for you. It`} takes you from today to your first call at ${team}.`}>
    <ul data-hello><li><CalendarCheck size={20} aria-hidden="true" /><span><b>One thing a day</b>Open it each day and it tells you what’s next.</span></li><li><GraduationCap size={20} aria-hidden="true" /><span>{licensed ? <><b>You already have your license</b>So you skip the course and the test.</> : <><b>Two weeks to your test</b>One chapter every day. Miss a day and the next one asks for two.</>}</span></li><li><Flame size={20} aria-hidden="true" /><span><b>{firstName(leader)} is one tap away</b>Tap I need help any time you’re stuck.</span></li></ul>
    <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={onGo} data-lets-start>Let’s start<ArrowRight size={18} aria-hidden="true" /></button></Gate>
}
export function Hello() { const { me, save } = useRecruit(); return <Welcome first={firstName(me.name)} leader={me.leader} team={me.team} licensed={me.path === 'licensed'} joined={me.joined} onGo={() => save({ hello: true })} /> }
// The first minute as an agent, and the look back: nothing here can be changed.
// ask = they have no password of their own yet: they pick it here, once, and that's their sign-in from now on.
// P1300: fresh = licensed and new, so nothing came with them. terms = this tap also makes their account: the same line to agree to as on Create account.
export function YoureIn({ name, team, p, steps, ask, terms, fresh, busy, onHome, onSteps, onFile }) {
  const [v, setV] = useState(''), [yes, setYes] = useState(false), ready = v.length >= 8 && (!terms || yes)
  if (!steps) return <Gate kind="youin" title={`${terms ? 'Welcome' : 'You’re in'}, ${name}`} text={!fresh ? `You’re an agent at ${team}. This is your portal from now on.` : terms || ask ? `This is your portal at ${team}. On top it shows your contracts, your training and what’s next, up to your first sale.` : 'One tap and we know this email is yours.'}>
    {!fresh && <ul data-youin-real><li><CalendarCheck size={20} aria-hidden="true" /><span><b>Everything came with you</b>Your name, NPN, states and files are already in.</span></li></ul>}
    {ask ? <form className="r46-pick-pass" onSubmit={e => { e.preventDefault(); if (ready && !busy) onHome(v, !!terms) }}>
      <Field label="Pick a password" hint="8 characters or more. You’ll sign in with your email and this."><input className="tp-input" type="password" autoComplete="new-password" value={v} onChange={e => setV(e.target.value)} data-password /></Field>
      {terms && <div className="r46-terms" data-terms><TermsLine checked={yes} onChange={setYes} /></div>}
      <button type="submit" className="tp-primary fx-accent" disabled={!ready || busy} data-youin-go>Save and open my portal<ArrowRight size={18} aria-hidden="true" /></button></form>
      : <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => onHome()} data-youin-go>Open my portal<ArrowRight size={18} aria-hidden="true" /></button>}
    {onSteps && <button type="button" className="r46-soft" onClick={onSteps} data-youin-steps>See my seven steps</button>}</Gate>
  return <Gate kind="back" title="Your seven steps" text="How you got here. Nothing on this page can be changed.">
    <ol className="r46-back">{p.t.view.stages.map(s => <li key={s.key}><b>{s.label}</b>{s.items.map(i => <small key={i.key} className={i.state === 'done' ? 'is-done' : ''}>{i.state === 'done' && <Check size={14} aria-hidden="true" />}{i.label}</small>)}</li>)}</ol>
    {p.me.files.length > 0 && <div className="r46-backfiles"><b>Your files</b>{p.me.files.map(f => <button key={f.id} type="button" className="r46-soft" onClick={() => onFile(f.id)}>{f.name}</button>)}</div>}
    <button type="button" className="tp-primary fx-accent" onClick={onHome}>Back to my portal</button></Gate>
}
// An old, used or replaced link. It never says whose it was.
// moved (P1264) = the leader who made two portals one: this link was the other one's, and a new link goes to the email that stays. The page never shows that email.
export function OldLink({ moved, onAgain }) {
  const [sent, setSent] = useState(false), [busy, setBusy] = useState(false)
  const again = async () => { setBusy(true); try { await onAgain?.(); setSent(true) } catch { /* the page said why */ } setBusy(false) }
  if (moved) return <Gate kind="moved" title={sent ? 'Check your other email' : 'You have one portal now'} text={sent ? 'A new link is on its way there. Nothing you did is lost.' : `${moved} made your two portals one, with everything from both. It opens with your other email.`}>
    {!sent && <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={again} data-old-link>Send a link to my other email</button>}<p>Not sure which email? Ask {moved}.</p></Gate>
  return <Gate kind="old" title={sent ? 'Check your email' : 'This link has run out'} text={sent ? 'If that link was yours, a new one is on its way. Nothing you did is lost.' : 'We can email a new one to the address we have for you.'}>
    {!sent && <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={again} data-old-link>Send me a new link</button>}</Gate>
}
