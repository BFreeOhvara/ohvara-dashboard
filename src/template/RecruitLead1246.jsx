import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, BellRing, Check, ExternalLink, Eye, Link2, Mail, Phone, RotateCcw } from 'lucide-react'
import { CopyForm, TheirFiles } from './Chapters1234'
import { AccountProvider, Drawer, Field, useNote } from './kit'
import { Select } from './Select'
import { FORMS } from '../lib/forms1239.js'
import { dayDate } from '../lib/tracker1223.js'
import { eternaForm, firstName, forLeader, listItem, messageReady, pathView, vtrRows } from '../lib/path1234.js'
import { wayOf } from '../lib/way1300.js'
import { missingFor, notInYet, planRules, quietDays } from '../lib/plan1246.js'
import { BeforeCard, NewFile } from './RecruitParts1246'
import { WhatsLeft } from './Packet1301'
import { paths } from './paths'
import './recruit1246.css'

// P1246 — the leader's side: one part on a recruit's page (Person1244.jsx). Open their portal, send it, see how far they are in
// the same seven steps they see, nudge when they go quiet, and make them an agent.
const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: n % 1 ? 2 : 0 }).format(n)
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
export function TheirPortal({ p: row, rules, me, api, run, busy, change }) {
  const p = { ...row, leader: row.handler_name } // on the leader's list `leader` means "is a Team Leader"
  const note = useNote(), [email, setEmail] = useState(null), [how, setHow] = useState('email'), [made, setMade] = useState(''), [sure, setSure] = useState(false), [make, setMake] = useState(false)
  const f = firstName(p.name), l = p.path_link, view = pathView(p, rules), missing = missingFor(p, rules)
  const r = planRules(rules, p), quiet = quietDays(p), isQuiet = p.step === 'studying' && quiet >= r.quiet_days, unopened = notInYet(p)
  const good = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email || '').trim()), tel = String(p.phone || '').replace(/[^\d+]/g, '')
  const known = l?.email || p.email || p.info?.email || '', open = paths.recruitOf(p), mine = l ? forLeader(p, rules) : []
  const ask = to => { setHow(to); setEmail(known); setSure(false) }
  const send = async (to, replace = false) => {
    let r
    if (!await run(async () => { r = await api.send(p.id, to, { replace }) })) return
    setEmail(null); setSure(false)
    if (r?.sent === false) note.bad('The email didn’t go out. Check the address, or copy the link for them.')
    else note('Sent. If they don’t see it, have them check Promotions or spam.')
  }
  const copy = async to => {
    let link
    if (!await run(async () => { link = await api.copy(p.id, to) })) return
    setEmail(null)
    try { await navigator.clipboard.writeText(link); note(`Link copied. It works once, and only for ${f}.`) } catch { setMade(link) } // some phones only copy on a tap: show it instead
  }
  const nudge = async () => {
    let r
    if (!await run(async () => { r = await api.nudge(p.id) })) return
    if (r?.sent === false) note.bad('The email didn’t go out. Call or text instead.'); else note(`Nudge sent to ${f}`)
  }
  if (p.agent_now) return <section className="t23-sec l46" data-portal="agent"><div className="l46-card is-ready"><b>{f} is an agent now</b><p>{f}’s name, NPN, states, files and history came along, and {f} can still look back at the seven steps.</p></div>
    {!p.way && <NoPass p={p} f={f} api={api} run={run} busy={busy} />}
    <p>Was that a mistake? Going back signs {f} out. Send a new link after.</p>
    <div className="l46-acts"><button type="button" className="r46-soft" disabled={busy} onClick={() => run(() => api.agent(p.id, false))} data-unmake><RotateCcw size={15} aria-hidden="true" />Make {f} a recruit again</button></div></section>
  const unsent = l?.copied ? `You copied ${f}’s link. Reminders go to ${l.email}.` : 'No email has gone out. Check the address, or copy the link.'
  return (
    <section className="t23-sec l46" aria-labelledby="l46-h" data-portal={l ? 'on' : 'new'}>
      <h3 id="l46-h">{f}’s portal</h3>
      <div><ol className="l46-line" aria-hidden="true">{view.stages.map(s => <li key={s.key} className={`is-${s.state}`} />)}</ol>
        <p className="l46-word" data-same-step>{view.step ? `Step ${view.step.n} of ${view.step.of} · ${view.step.label}` : 'All 7 steps done'} <small>{view.next ? `Next: ${view.next.who === 'leader' ? mineName(listItem(view.next) || view.next, f) : view.next.label}` : ''}</small></p></div>
      <WhatsLeft p={p} rules={rules} />
      {unopened && <div className="l46-card is-quiet" data-unopened><b>{f} hasn’t opened their portal yet</b><p>{l.mailed === false ? unsent : `Emailed to ${l.email} ${dayDate(l.sent_at)}. Email it again, or ask them to look in Promotions and spam.`}</p>{tel && <div className="l46-acts"><a className="r46-soft" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a></div>}</div>}
      {isQuiet && <div className="l46-card is-quiet" data-quiet={quiet}><b>{f} hasn’t checked in for {many(quiet, 'day')}</b><p>{l?.reminders === false ? `${f} turned emails off, so call or text.` : `We email ${f} at 7 PM on a day with no check-in.`}</p><div className="l46-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={nudge} data-nudge><BellRing size={16} aria-hidden="true" />Nudge</button>{tel && <a className="r46-soft" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a>}</div></div>}
      {!l ? (email == null && (row.guess || !['none', 'unsent'].includes(p.own?.how)) && <button type="button" className="tp-primary fx-accent is-wide" disabled={busy} onClick={() => ask('email')} data-send><Mail size={17} aria-hidden="true" />Send {f}’s portal</button>)
        : open && missing.length > 0 && <Link className={`${isQuiet ? 'r46-soft' : 'tp-primary fx-accent'} is-wide`} to={open} data-open-portal><Eye size={17} aria-hidden="true" />Open {f}’s portal</Link>}
      {missing.length === 0 ? <div className="l46-card is-ready" data-ready><b>{f} is ready</b><p>All 7 steps are done and you cleared {f} for calls.</p>{api.agent && <button type="button" className="tp-primary fx-accent is-wide" onClick={() => setMake(true)} data-make>Make {f} an agent<ArrowRight size={17} aria-hidden="true" /></button>}</div>
        : <Left p={p} f={f} me={me} rules={rules} mine={mine} missing={missing} busy={busy} change={change} onCleared={() => setMake(true)} />}
      {email != null && <form className="l46-card" onSubmit={e => { e.preventDefault(); if (good) (how === 'copy' ? copy : send)(email.trim()) }}><Field label={`Is this ${f}’s email?`}><input className="tp-input" type="email" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} data-portal-email /></Field><div className="l46-acts"><button type="submit" className="tp-primary fx-accent" disabled={!good || busy} data-portal-go>{how === 'copy' ? 'Copy link' : 'Send'}</button><button type="button" className="r46-soft" onClick={() => setEmail(null)}>Cancel</button></div></form>}
      <div className="l46-acts">{l && open && missing.length === 0 && <Link className="r46-soft" to={open} data-open-portal><Eye size={15} aria-hidden="true" />Open {f}’s portal</Link>}
        <button type="button" className="r46-soft" disabled={busy} onClick={() => (l ? copy(null) : ask('copy'))} data-copy><Link2 size={15} aria-hidden="true" />Copy link</button>{l && email == null && <button type="button" className="r46-soft" disabled={busy} onClick={() => ask('email')} data-again><Mail size={15} aria-hidden="true" />Email it again</button>}{l && email == null && !sure && <button type="button" className="r46-soft" disabled={busy} onClick={() => setSure(true)} data-replace><RotateCcw size={15} aria-hidden="true" />Replace link</button>}</div>
      {sure && <div className="l46-card" role="group" aria-label="Replace the link"><p>Every link {f} has stops working, {f} is signed out everywhere, and a new link goes to {l.email}.</p><div className="l46-acts"><button type="button" className="r46-soft" disabled={busy} onClick={() => send(l.email, true)} data-replace-yes>Replace it</button><button type="button" className="r46-soft" onClick={() => setSure(false)}>Keep it</button></div></div>}
      {made && <Field label={`${f}’s link. It works once.`}><input className="tp-input" readOnly value={made} onFocus={e => e.target.select()} data-made-link /></Field>}
      {l && !unopened && <p>{l.mailed === false && !l.opened_at ? unsent : l.opened_at ? `${l.email} · first opened ${dayDate(l.opened_at)}.` : `Emailed to ${l.email} ${dayDate(l.sent_at)}. Not opened yet.`}{l.reminders === false && ` ${f} turned reminders off.`}</p>}
      {p.step === 'studying' && !p.dates?.exam_result && <Select label="Plan" value={p.pace || 'std'} search={false} onChange={v => run(() => api.pace(p.id, v))} options={[{ value: 'std', label: '14-day plan, about a chapter a day' }, { value: 'fast', label: '7-day plan, 2 to 3 chapters a day' }]} />}
      <MakeAgent open={make} p={p} f={f} busy={busy} onClose={() => setMake(false)} look={api.agentLook}
        onYes={async cents => { let r; if (!await run(async () => { r = await api.agent(p.id, true, cents) }, `${f} is an agent now`)) return false; setMake(false); if (r?.sent === false) note.bad(`${f} is an agent now, but the email didn’t go out. Tap Email it again.`); return true }} />
      <GroupLine p={p} f={f} rules={rules} />
      <BeforeCard b={p.before} first={f} rules={rules} />
      <TheirFiles p={p} me={me} api={api} run={run} busy={busy} form={rules.eterna !== false && !mine.some(i => i.key === 'eterna')} />
      {api.addFile && <NewFile busy={busy} onAdd={(kind, file) => run(() => api.addFile(p.id, kind, file), `Added to ${f}’s files`)} />}
    </section>
  )
}
// The link that signs a new agent in and asks for a password: it can go out again until there is one.
function NoPass({ p, f, api, run, busy }) {
  const note = useNote(), to = p.path_link?.email || f
  if (p.agent_pass !== false) return null
  const again = async () => {
    let r
    if (!await run(async () => { r = await api.agentMail(p.id) })) return
    if (r?.sent === false) note.bad('The email didn’t go out. Try again in a minute.'); else note(`Sent to ${to}`)
  }
  return <div className="l46-card" data-no-pass><b>{f} hasn’t picked a password yet</b><p>We emailed {to} a link that signs them in and asks for one. It works once, for 7 days.</p><div className="l46-acts"><button type="button" className="r46-soft" disabled={busy} onClick={again} data-agent-mail><Mail size={15} aria-hidden="true" />Email it again</button></div></div>
}
// P1300 (gap 20): one of them sends "Onboarding complete" to the VTR group, and it's the new person. Their page has it ready to copy.
const GroupLine = ({ p, f, rules }) => messageReady(p, rules) && <p data-group-line>{f}’s “Onboarding complete” message for the VTR group is on their page. They paste it in, so you don’t have to.</p>

// P1300 — a licensed agent who hasn't sold yet has the same steps on their Overview, in five words. This is that for their leader: how far they are,
// what's next, and what's the leader's own. They came with a license, so it never says a word about getting one. It goes away with the first sale.
export function TheirWay({ p: row, rules, me, api, run, busy, change }) {
  const p = { ...row, leader: row.handler_name }, f = firstName(p.name), w = wayOf(p, rules), now = w.steps.find(s => s.state === 'now') || w.steps.find(s => s.state === 'going') || w.steps.at(-1)
  const missing = missingFor(p, rules), mine = forLeader(p, rules), next = w.t.next, open = paths.recruitOf(p), tel = String(p.phone || '').replace(/[^\d+]/g, ''), unopened = p.agent_pass !== false && notInYet(p)
  const then = w.t.kind === 'call' ? 'their first call' : w.t.kind === 'sale' ? 'their first sale' : w.t.kind === 'sign' ? w.words.title : next ? (next.who === 'leader' ? mineName(listItem(next) || next, f) : next.label) : ''
  return <section className="t23-sec l46" aria-labelledby="l46-w" data-portal="way" data-way-of={now.key}>
    <h3 id="l46-w">{f}’s way to the first sale</h3>
    <div><ol className="l46-line is-5" aria-hidden="true">{w.steps.map(s => <li key={s.key} className={`is-${s.state}`} />)}</ol>
      <p className="l46-word" data-same-step>Step {w.steps.indexOf(now) + 1} of {w.of} · {now.label} {then && <small>Next: {then}</small>}</p></div>
    <WhatsLeft p={p} rules={rules} />
    <NoPass p={p} f={f} api={api} run={run} busy={busy} />
    {unopened && <div className="l46-card is-quiet" data-unopened><b>{f} hasn’t been in yet</b><p>Their steps are on their Overview. They sign in at portal.ohvara.com{p.path_link?.email ? ` with ${p.path_link.email}` : ''}.</p>{tel && <div className="l46-acts"><a className="r46-soft" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a></div>}</div>}
    {missing.length > 0 && <Left p={p} f={f} me={me} rules={rules} mine={mine} missing={missing} busy={busy} change={change} way />}
    {open && missing.length > 0 && <div className="l46-acts"><Link className="r46-soft" to={open} data-open-portal><Eye size={15} aria-hidden="true" />Open {f}’s steps</Link></div>}
    <GroupLine p={p} f={f} rules={rules} />
    <BeforeCard b={p.before} first={f} rules={rules} />
    <TheirFiles p={p} me={me} api={api} run={run} busy={busy} form={rules.eterna !== false && !mine.some(i => i.key === 'eterna')} />
  </section>
}
// A leader's own step, said to the leader.
// The same words the bell uses for it (lib/turns1300.js).
const MINE = { eterna: f => `Start ${f}’s carrier contracts`, vtr: f => `Fill out VTR’s form for ${f}`, upline: f => `Send Eterna your form for ${f}`, mocks: f => `Run ${f}’s 8 practice calls`, cleared: f => `Clear ${f} for calls` }
const mineName = (i, f) => MINE[i.key]?.(f) || i.label
// P1276: the steps that are the leader's own, each with its form, and everything that's left once it's only a few things. One card.
// P1300: each form has its answers under it, a copy button on every line (gap 31). Cleared for calls = the next question is right there (gap 34).
function Left({ p, f, me, rules, mine, missing, busy, change, onCleared, way = false }) {
  const [last, setLast] = useState(null) // the one they just tapped, so a wrong tap can be put back
  const few = missing.length <= 6, rest = few ? missing.filter(m => !mine.some(i => i.key === m.key)) : [], name = i => mineName(i, f)
  if (!few && !mine.length && !last) return null
  const tap = async i => { if (!await change({ done: i.tk }, `${name(i)}: done`)) return; setLast(i); if (i.key === 'cleared') onCleared?.() }
  const form = i => (!p.agreed_at ? null : i.key === 'vtr' && !p.forms ? { rows: vtrRows(p), 'data-copy-vtr': '' } : i.key === 'eterna' && rules?.eterna !== false && p.info ? { rows: eternaForm(p, me), 'data-copy-eterna': '' } : null)
  return <div className="l46-card" data-missing={few ? missing.length : undefined} data-mine={mine.length}><b>{few ? `${many(missing.length, 'thing')} left before ${way ? `${f}’s first call` : `${f} is an agent`}` : mine.length ? `${many(mine.length, 'thing')} for you to do` : 'Nothing else for you right now'}</b>
    {mine.length > 0 && <ul className="t23-needs l46-mine">{mine.map(i => <li key={i.key} data-need={i.tk}><span className="tp-grow"><b>{name(i)}</b>{p.forms && FORMS.some(x => x.tk === i.tk) ? <small>It’s under Forms, at the top. Tap Done only if you sent it yourself.</small> : i.hint && <small>{i.hint}</small>}{i.link && !(p.forms && FORMS.some(x => x.tk === i.tk)) && <a href={i.link} target="_blank" rel="noopener noreferrer">Open the form<ExternalLink size={11} aria-hidden="true" /></a>}</span>
      <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => tap(i)} aria-label={`${name(i)}: done`}><Check size={14} aria-hidden="true" />Done</button>
      {form(i) && <div className="c34 l46-form"><CopyForm title="What it asks for" first={f} foot={`Same order as the form. ${f} agreed to share this ${dayDate(p.agreed_at)}.`} {...form(i)} /></div>}</li>)}</ul>}
    {rest.length > 0 && <ul>{rest.map(m => <li key={m.key}><span>{name(m)}</span><small>{m.who === 'leader' ? 'You' : f}</small></li>)}</ul>}
    {last && <div className="l46-acts"><button type="button" className="r46-soft" disabled={busy} onClick={async () => { if (await change({ undo: last.tk }, 'Put back on the list')) setLast(null) }} data-undo-mine><RotateCcw size={15} aria-hidden="true" />Undo: {name(last)}</button></div>}
  </div>
}
// Before the yes: is every step really done, and does it cost this leader anything? The server answers both.
function MakeAgent({ open, p, f, busy, look, onClose, onYes }) {
  const [got, setGot] = useState(null), [ask, setAsk] = useState(0)
  useEffect(() => {
    if (!open) return
    let on = true
    look(p.id).then(x => on && setGot(x), e => on && setGot({ err: e.message }))
    return () => { on = false; setGot(null) }
  }, [open, look, p.id, ask])
  const d = got?.dialer, price = d && money(d.cents / 100), blocked = !got || got.err || got.missing.length > 0 || (d && !d.mine)
  const rows = [['Name', p.name], ['NPN', p.info?.npn || p.npn || 'Not added'], ['States', (p.states || []).join(', ') || p.st], ['Files', many(p.files?.length || 0, 'file')], ['Sign-in', 'Stays the same']]
  return <Drawer center open={open} onClose={onClose} title={`Make ${f} an agent?`} sub="The full portal opens for them right away. You can undo this." footer={<><button type="button" className="tp-primary fx-accent" disabled={busy || blocked} onClick={async () => { if (!await onYes(d ? d.cents : null)) setAsk(n => n + 1) }} data-make-yes>{d?.mine ? `Yes, pay ${price} a week` : `Make ${f} an agent`}</button><button type="button" className="r46-soft" onClick={onClose}>Not yet</button></>}>
    <div className="l46-in" data-make-in={got ? (d ? 'price' : got.err ? 'err' : 'free') : 'wait'}><ul>{rows.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}
      {got && !got.err && <li data-make-cost><span>Cost today</span><b>{!d || d.paid_to ? '$0' : price}</b></li>}</ul>
      {d && (d.mine ? <p data-make-price>You pay for your team’s Dialer, so {f} gets it too. That adds <b>{price} a week</b> to your bill, {d.paid_to ? `from ${dayDate(d.paid_to)}` : 'starting today'}. Nothing else is charged.</p>
        : <p data-make-payer>{d.payer_name} pays for the team’s Dialer, so {d.payer_name} has to do this one.</p>)}
      {got?.missing?.length > 0 && <p>Still to do: {got.missing.map(m => m.label).join(', ')}.</p>}
      {got?.err && <p role="alert">{got.err}</p>}</div></Drawer>
}

// The preview's own people: ?marcus=<day> = Casey looking at the Agents page, ?youin=1 = Marcus's first minute as an agent.
export function PreviewWho({ children }) {
  const [q, setQ] = useSearchParams(), nav = useNavigate(), [now] = useState(() => (q.get('youin') ? 'agent' : q.get('marcus') ? 'leader' : null)), [open, setOpen] = useState(true)
  if (!now) return children
  const account = { live: false, name: now === 'agent' ? 'Marcus Dunn' : 'Casey Rivers', signOut: null, DeleteDialog: null }
  const done = () => { setOpen(false); setQ(x => { x.delete('youin'); return x }, { replace: true }) }
  return <AccountProvider value={account}>{children}{now === 'agent' && <Drawer center open={open} onClose={done} title="" footer={<><button type="button" className="tp-primary fx-accent" onClick={done} data-youin-go>Show me around</button><button type="button" className="r46-soft" onClick={() => { done(); nav(paths.recruit('ready', { tab: 'steps' })) }}>See my seven steps</button></>}>
    <div className="l46-in" data-youin><i aria-hidden="true"><Check size={34} /></i><h2>You’re in, Marcus</h2><p>You’re an agent at Saint Imperial Group. This is your portal from now on, and your sign-in is the same.</p>
      <ul><li><span>NPN</span><b>20010046</b></li><li><span>States</span><b>10 states</b></li><li><span>Your files</span><b>All here</b></li></ul></div></Drawer>}</AccountProvider>
}
