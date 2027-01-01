import { ArrowUpRight, Check, LifeBuoy, Lock, Mail, MessageSquareText, Phone } from 'lucide-react'
import { contractsOf, readLine } from '../lib/contracts1300.js'
import { needWord } from '../lib/need1300.js'
import { canRemind, hasIt, sinceWord, turnFor } from '../lib/turns1300.js'
import { firstName } from '../lib/path1234.js'
import { US_STATES } from '../lib/usStates'
import { telOf, useRecruit, whoHas } from './recruitCtx1246.js'
import './parts1300.css'

// P1300 — what the recruit's own portal and the licensed agent's card on Overview share (useRecruit gives both the same things): their carriers, who has
// a step and since when, the team's links, "I'm stuck", what the leader answered, and the states they have. What each of them says: contracts1300.js,
// turns1300.js, need1300.js. by = a leader has it open: they look, and nothing that only the person can say can be tapped.
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
const onDay = w => (/^(today|yesterday)$/.test(w) ? w : `on ${w}`)
export const Out = ({ href, children, className, onClick, ...p }) => <a className={className} href={href} target="_blank" rel="noopener noreferrer" onClick={onClick} {...p}>{children}<ArrowUpRight size={17} aria-hidden="true" /></a>

// ── Whose turn it is ──
// quiet = the page says "Marcus has this one" already: only the reminder.
export function Turn({ k, quiet = false, className = 'r46-soft' }) {
  const { me, by, save } = useRecruit(), t = turnFor(me, k), who = whoHas(me)
  if (by) return null
  return <>{!quiet && <p className="r46-calm" data-has={k}>{hasIt(me, k)}</p>}<Remind k={k} t={t} who={who} can={canRemind(me, k)} save={save} className={className} /></>
}
function Remind({ k, t, who, can, save, className }) {
  if (can) return <button type="button" className={className} onClick={() => save({ remind: k }, `${who} knows you’re waiting`)} data-remind={k}>Remind {who}</button>
  return t?.asked_at ? <p className="r46-calm" data-reminded={k}>You reminded {who} {onDay(sinceWord(t.asked_at))}.</p> : null
}
// The team's answers on a step: links to open. One that isn't filled in yet: one tap asks the leader, and then it says so.
export function NeedLinks({ i, className = 'r46-soft', first = className }) {
  const { me, by, save } = useRecruit(), who = whoHas(me), links = i?.links || [], asks = by ? [] : i?.asks || []
  const open = asks.filter(a => !turnFor(me, `need:${a.key}`)), asked = asks.filter(a => turnFor(me, `need:${a.key}`)), one = asked.find(a => canRemind(me, `need:${a.key}`)) || asked[0]
  return <>
    {links.map((l, n) => <Out key={l.key} className={n ? className : first} href={l.link} data-need={l.key}>{l.word}</Out>)}
    {open.length > 0 && <button type="button" className={className} onClick={() => save({ ask: open.length > 1 ? open.map(a => a.key) : open[0].key }, `${who} has your question`)} data-ask={open.map(a => a.key).join(' ')}>Ask {who} for {list(open.map(a => a.word))}</button>}
    {one && <><p className="r46-calm" data-asked={one.key}>You asked {who} for {list(asked.map(a => a.word))} {onDay(sinceWord(turnFor(me, `need:${one.key}`).since))}.</p><Turn k={`need:${one.key}`} quiet className={className} /></>}
    {i?.later && <p className="r46-calm" data-need-later>{i.later}</p>}
  </>
}

// ── Your carriers ──
// One line each, in plain words. only = 'sign': just the ones that wait for a signature; skip = all but those. max = how many before "All 12".
export function Carriers({ only = null, skip = null, max = 0, onAll = null, foot = true }) {
  const { me, rules, by, save } = useRecruit(), eterna = rules?.eterna !== false
  const every = contractsOf(me, { rules, leader: whoHas(me) }), all = every.filter(c => (!only || c.tone === only) && c.tone !== skip), shown = max && all.length > max ? all.slice(0, max) : all
  if (!all.length) return null
  const raw = n => (me.carriers || []).find(c => c.name === n), say = (name, on, said) => save({ signed: { name, on } }, said)
  return <div className="p13-cars" data-carriers={all.length}>
    <ul>{shown.map(c => <li key={c.name} className={`is-${c.tone}`} data-carrier={c.name}>
      <i aria-hidden="true">{c.tone === 'ok' && <Check size={12} />}</i>
      <span><b>{c.name}</b><small><em>{c.word}.</em>{c.line && ` ${c.line}`}</small></span>
      {!by && (c.tone === 'sign' ? <button type="button" className="p13-do" onClick={() => say(c.name, true, eterna ? 'Thanks. Eterna will show it soon.' : 'Thanks. Your team sees it too.')} data-signed={c.name}>I signed it</button>
        : (c.signed || raw(c.name)?.undo) && <button type="button" className="p13-do is-undo" onClick={() => say(c.name, false, 'Put back')} data-unsigned={c.name}>Not yet</button>)}
    </li>)}</ul>
    {shown.length < every.length && onAll && <button type="button" className="p13-all" onClick={onAll} data-all-carriers>All {every.length} carriers</button>}
    {foot && <p className="p13-foot">{me.read_at && eterna && <span data-read>{readLine(me.read_at)}.</span>} <span>{eterna ? 'Your Social Security number and bank info go to Eterna’s and SureLC’s own pages, never here.' : 'Your Social Security number and bank info go to the carrier’s own page, never here.'}</span></p>}
  </div>
}

// ── On top of the page, until it's done with ──
const Linked = ({ text }) => String(text).split(/(https:\/\/[^\s]+)/).map((t, i) => (i % 2 ? <a key={i} href={t} target="_blank" rel="noopener noreferrer">{t.replace(/^https:\/\//, '')}</a> : t))
// What the leader wrote back to "I'm stuck" or to a question.
export function Answer() {
  const { me, by, save } = useRecruit(), a = me.answer
  if (by || !a?.text) return null
  return <section className="p13-note is-good" data-answer><MessageSquareText size={19} aria-hidden="true" /><div><b>{a.by || whoHas(me)} answered you{String(a.about || '').startsWith('need:') ? ` about ${needWord(a.about.slice(5))}` : ''}</b><p><Linked text={a.text} /></p></div><button type="button" className="r46-soft" onClick={() => save({ answer: 'seen' })} data-answer-seen>Got it</button></section>
}
// "I'm stuck" stays here until somebody answers, or until they solved it themselves.
export function StuckNow() {
  const { me, by, save } = useRecruit(), t = turnFor(me, 'stuck'), who = whoHas(me)
  if (by || !t) return null
  return <section className="p13-note" data-stuck><LifeBuoy size={19} aria-hidden="true" /><div><b>{who} knows you’re stuck</b><p>{t.note ? `“${t.note}” ` : ''}You told {who} {onDay(sinceWord(t.since))}.</p></div>
    <span className="p13-acts">{me.leader_phone && <a className="r46-soft" href={telOf(me.leader_phone)}><Phone size={16} aria-hidden="true" />Call {firstName(me.leader)}</a>}<Turn k="stuck" quiet /><button type="button" className="r46-soft" onClick={() => save({ unstuck: true }, 'Good. We told your team.')} data-unstuck>It’s solved</button></span></section>
}
// The insurance email they typed: a link went there, so Eterna and their page find each other by themselves.
export function MyMail() {
  const { me, by, save } = useRecruit()
  if (by || !me.mail_wait) return null
  return <p className="r46-mail" data-my-mail><Mail size={17} aria-hidden="true" /><span>Is <b>{me.mail_wait}</b> yours? We sent a link there. Tap it once.</span><button type="button" className="r46-text" onClick={() => save({ mail_again: true }, 'Sent. Look in spam too.')} data-mail-again>Send it again</button></p>
}

// ── The states somebody has ──
const STATES = US_STATES.filter(s => s.code.length === 2)
export function PickStates({ value, onChange, from = [] }) {
  const on = new Set(value), more = from.filter(s => !on.has(s)), flip = s => onChange(on.has(s) ? value.filter(x => x !== s) : [...value, s])
  return <div className="p13-states" data-pick-states={on.size}><p className="r46-q">{on.size ? `${on.size} picked` : 'Tap every state you have.'}</p>
    <div role="group" aria-label="Your states">{STATES.map(s => <button key={s.code} type="button" aria-pressed={on.has(s.code)} aria-label={s.name} title={s.name} onClick={() => flip(s.code)}>{s.code}</button>)}</div>
    {more.length > 0 && <button type="button" className="r46-text" onClick={() => onChange([...value, ...more])} data-all-states>I have all {from.length} the team starts with</button>}</div>
}
export const NeverHere = ({ children }) => <p className="r46-never"><Lock size={16} aria-hidden="true" /><span>{children}</span></p>
