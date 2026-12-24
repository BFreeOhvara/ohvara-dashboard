import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, BellRing, Check, Eye, Link2, Mail, Phone, RotateCcw } from 'lucide-react'
import { AccountProvider, Drawer, Field, useNote } from './kit'
import { Select } from './Select'
import { dayDate } from '../lib/tracker1223.js'
import { firstName, pathView } from '../lib/path1234.js'
import { missingFor, planRules, quietDays } from '../lib/plan1246.js'
import { paths } from './paths'
import './recruit1246.css'

// P1246 — the leader's side: one part on a recruit's page (Person1244.jsx). Open their portal, send it, see how far they are in
// the same seven steps they see, nudge when they go quiet, and make them an agent.
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
export function TheirPortal({ p: row, rules, api, busy }) {
  const p = { ...row, leader: row.handler_name } // on the leader's list `leader` means "is a Team Leader"
  const note = useNote(), [email, setEmail] = useState(null), [make, setMake] = useState(false)
  const f = firstName(p.name), l = p.path_link, view = pathView(p, rules), missing = missingFor(p, rules)
  const r = planRules(rules, p), quiet = quietDays(p), isQuiet = p.step === 'studying' && quiet >= r.quiet_days
  const good = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email || '').trim()), tel = String(p.phone || '').replace(/[^\d+]/g, '')
  const send = async () => { await api.send(p.id, email.trim()); setEmail(null); note('Sent. If they don’t see it, have them check Promotions or spam.') }
  const copy = async () => { try { await navigator.clipboard.writeText('https://ohvara.com/r/sample-link'); note('Link copied. It only works for ' + f + '.') } catch { note('Couldn’t copy. Try again.') } }
  if (p.agent_now) return <section className="t23-sec l46" data-portal="agent"><div className="l46-card is-ready"><b>{f} is an agent now</b><p>Same sign-in. {f}’s name, NPN, states, files and history came along, and {f} can still look back at the seven steps.</p>
    <div className="l46-acts"><button type="button" className="r46-soft" disabled={busy} onClick={() => api.agent(p.id, false)}><RotateCcw size={15} aria-hidden="true" />Make {f} a recruit again</button></div></div></section>
  return (
    <section className="t23-sec l46" aria-labelledby="l46-h" data-portal={l ? 'on' : 'new'}>
      <h3 id="l46-h">{f}’s portal</h3>
      <div><ol className="l46-line" aria-hidden="true">{view.stages.map(s => <li key={s.key} className={`is-${s.state}`} />)}</ol>
        <p className="l46-word" data-same-step>{view.step ? `Step ${view.step.n} of ${view.step.of} · ${view.step.label}` : 'All 7 steps done'} <small>{view.next ? `Next: ${view.next.label}` : ''}</small></p></div>
      {isQuiet && <div className="l46-card is-quiet" data-quiet={quiet}><b>{f} hasn’t checked in for {many(quiet, 'day')}</b><p>We emailed {f} at 7 PM both days.</p><div className="l46-acts"><button type="button" className="tp-primary fx-accent" onClick={() => note(`Nudge sent to ${f}`)} data-nudge><BellRing size={16} aria-hidden="true" />Nudge</button>{tel && <a className="r46-soft" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a>}</div></div>}
      {!l ? (email == null && <button type="button" className="tp-primary fx-accent is-wide" onClick={() => setEmail(p.info?.email || '')} data-send><Mail size={17} aria-hidden="true" />Send {f}’s portal</button>)
        : missing.length > 0 && <Link className={`${isQuiet ? 'r46-soft' : 'tp-primary fx-accent'} is-wide`} to={paths.recruit(p.sample, { leader: true })} data-open-portal><Eye size={17} aria-hidden="true" />Open {f}’s portal</Link>}
      {missing.length === 0 ? <div className="l46-card is-ready" data-ready><b>{f} is ready</b><p>All 7 steps are done and you cleared {f} for calls.</p><button type="button" className="tp-primary fx-accent is-wide" onClick={() => setMake(true)} data-make>Make {f} an agent<ArrowRight size={17} aria-hidden="true" /></button></div>
        : missing.length <= 6 && <div className="l46-card" data-missing={missing.length}><b>{many(missing.length, 'thing')} left before {f} is an agent</b><ul>{missing.map(m => <li key={m.key}><span>{m.key === 'upline' ? `Clear ${f} for calls` : m.label}</span><small>{m.who === 'leader' ? 'You' : f}</small></li>)}</ul></div>}
      {email != null && <form className="l46-card" onSubmit={e => { e.preventDefault(); if (good) send() }}><Field label={`Is this ${f}’s email?`}><input className="tp-input" type="email" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} /></Field><div className="l46-acts"><button type="submit" className="tp-primary fx-accent" disabled={!good || busy}>Send</button><button type="button" className="r46-soft" onClick={() => setEmail(null)}>Cancel</button></div></form>}
      <div className="l46-acts">{l && missing.length === 0 && <Link className="r46-soft" to={paths.recruit(p.sample, { leader: true })} data-open-portal><Eye size={15} aria-hidden="true" />Open {f}’s portal</Link>}
        <button type="button" className="r46-soft" onClick={copy} data-copy><Link2 size={15} aria-hidden="true" />Copy link</button>{l && email == null && <button type="button" className="r46-soft" onClick={() => setEmail(l.email || '')}><Mail size={15} aria-hidden="true" />Email it again</button>}</div>
      {l && <p>{l.mailed === false ? 'The email didn’t go out. Check the address, or copy the link.' : l.opened_at ? `Emailed to ${l.email}. First opened ${dayDate(l.opened_at)}.` : `Emailed to ${l.email} ${dayDate(l.sent_at)}. Not opened yet.`}</p>}
      {p.step === 'studying' && !p.dates?.exam_result && <Select label="Plan" value={p.pace || 'std'} search={false} onChange={v => api.pace(p.id, v)} options={[{ value: 'std', label: '14-day plan, about a chapter a day' }, { value: 'fast', label: '7-day plan, 2 to 3 chapters a day' }]} />}
      <MakeAgent open={make} p={p} f={f} busy={busy} onClose={() => setMake(false)} onYes={async () => { await api.agent(p.id, true); setMake(false); note(`${f} is an agent now`) }} />
    </section>
  )
}
function MakeAgent({ open, p, f, busy, onClose, onYes }) {
  const rows = [['Name', p.name], ['NPN', p.info?.npn], ['States', (p.states || []).join(', ') || p.st], ['Files', many(p.files?.length || 0, 'file')], ['Sign-in', 'Stays the same']]
  return <Drawer center open={open} onClose={onClose} title={`Make ${f} an agent?`} sub="The full portal opens for them right away. You can undo this." footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={onYes} data-make-yes>Make {f} an agent</button><button type="button" className="r46-soft" onClick={onClose}>Not yet</button></>}>
    <div className="l46-in"><ul>{rows.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}</ul></div></Drawer>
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
