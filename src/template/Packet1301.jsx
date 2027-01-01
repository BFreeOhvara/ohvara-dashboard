import { useMemo } from 'react'
import { Check, FilePenLine, Hourglass, ListTodo } from 'lucide-react'
import { fixWords } from '../lib/packet1301.js'
import { readyOf } from '../lib/ready1301.js'
import { useNote } from './kit'
import { Ctx, useRecruit, whoHas } from './recruitCtx1246.js'
import './packet1301.css'

// P1301 (Brayden, Jan 1) — the onboarding packet on the page, in pieces. Each one stands on its own, so a page can put it where it fits, and a new look
// can take it along: FixNow (what Eterna wants fixed), WhatsLeft (the next door and what's missing for it), UplineAsk (who invited them).
// What they say: lib/packet1301.js and lib/ready1301.js, the same for the agent, the leader and Athena. A team without Eterna never sees any of it.

// ── What Eterna wants fixed: on top of somebody's own page ──
// Eterna's own words, for them and their leaders only. by = a leader has the page open: they read it, and "I fixed it" stays the person's.
export function FixNow() {
  const { me, rules, by, save } = useRecruit(), f = fixWords(me, rules)
  if (!f) return null
  const say = on => save({ fixed: on }, on ? `Good. ${whoHas(me)} sees it too.` : 'Put back')
  if (f.said) return <section className="p13-note" data-fix="said"><Hourglass size={19} aria-hidden="true" /><div><b>{f.title}</b><p>{f.line}</p></div>
    {!by && <button type="button" className="r46-soft" onClick={() => say(false)} data-fixed-undo>Not fixed yet</button>}</section>
  return <section className="p13-note pk-fix" data-fix={f.again ? 'again' : 'open'}><FilePenLine size={19} aria-hidden="true" />
    <div><b>{f.title}</b>{f.text && <blockquote>{f.text}</blockquote>}{f.line && <p>{f.line}</p>}<p>{f.how}</p></div>
    {!by && <button type="button" className="r46-soft" onClick={() => say(true)} data-fixed>I fixed it</button>}</section>
}

// Somebody who sells already has no list on their Overview, so the note stands there by itself. w = useWay() (Way1300.jsx), which brings it as data.fix.
export default function FixCard({ w, phone = false }) {
  const note = useNote(), { fix } = w.data, { run } = w
  const c = useMemo(() => ({ ...fix, save: async (x, said) => { try { await run(api => api.save(x)); note(said); return true } catch (e) { note.bad(e.message); return false } } }), [fix, run, note])
  return <Ctx.Provider value={c}><section className={`${phone ? 'ma-glass ma-rise is-phone' : 'fx-tile'} pk-alone`} aria-label="From Eterna" data-fix-alone><FixNow /></section></Ctx.Provider>
}

// ── The next door, and only what's missing for it ──
// you = the person reads it about themselves. Nothing to tap: it only shows.
export function WhatsLeft({ p, rules, you = false }) {
  const r = readyOf(p, rules, { you })
  if (!r) return null
  return <section className={`pk-left${r.ok ? ' is-ok' : ''}`} data-left={r.door} data-left-ok={r.ok ? 'yes' : 'no'}>
    <i aria-hidden="true">{r.ok ? <Check size={16} /> : <ListTodo size={16} />}</i><div><b>{r.title}</b><p>{r.line}</p></div></section>
}
export const MyLeft = () => { const { me, rules } = useRecruit(); return <WhatsLeft p={me} rules={rules} you /> }

// ── Who invited them ──
// Eterna names who invited somebody. Two of the team's leaders with that name, or one it only looks like: one question, for everybody that name invited.
// Nobody answers: the team's owner has them. asks = team_tracker()'s door.uplines.
const listOf = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
export function UplineAsk({ asks, busy, onAnswer }) {
  const a = asks?.[0]
  if (!a) return null
  const more = a.n - a.who.length, twin = o => a.options.some(x => x !== o && x.name === o.name)
  return <div className="t44-card e37-ask" data-upline-ask={a.upline}>
    <p><b>{a.options.length > 1 ? `Which ${a.options.every(twin) ? a.options[0].name : 'leader'} is “${a.name}” in Eterna?` : `Is “${a.name}” in Eterna ${a.options[0].name}?`}</b>
      <small>{asks.length > 1 && `${asks.length} names to check. `}Eterna says they invited {listOf([...a.who, ...(more > 0 ? [`${more} more`] : [])])}. Whoever you pick is their leader here. Nobody gets a message.</small></p>
    <div className="e37-acts">{a.options.map(o => <button key={o.id} type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(a, o)} data-upline-pick={o.id}>{a.options.length > 1 ? o.name : `Yes, ${o.name}`}{twin(o) && (o.end || o.mail) ? `, ${o.end ? `license ending ${o.end}` : o.mail}` : ''}</button>)}
      <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => onAnswer(a, null)} data-upline-nobody>{a.options.length > 1 ? 'None of them' : 'Somebody else'}</button></div></div>
}
