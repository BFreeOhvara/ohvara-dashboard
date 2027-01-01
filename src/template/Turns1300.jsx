import { useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, Copy, MessageSquare, Phone, RotateCcw } from 'lucide-react'
import { useNote } from './kit'
import { useTurnPlaces } from './useTurns1300'
import { turnDetail, sinceWord } from '../lib/turns1300.js'
import { groupMessage } from '../lib/path1234.js'
import './trackerAsks1233.css'
import './turns1300.css'
import './packet1301.css'

// P1300 (Brayden, Dec 31) — when it's the leader's turn, the leader knows. One line a person in "Needs you": what's waiting, since when, and the button
// that does it or opens the right place. The same lines are in the bell, on the Agents page, and on the person's own page. What's open, and when it
// started, is the database's (path_turns); the words are lib/turns1300.js.
const SHOW = 5
const firstOf = n => String(n || '').trim().split(/\s+/)[0] || 'them'
const telOf = p => String(p || '').replace(/[^\d+]/g, '')
const B = ({ main, children, ...x }) => <button type="button" className={`tn-btn${main ? ' is-save' : ' is-none'}`} data-tone={main ? undefined : 'none'} {...x}>{children}</button>

// One thing that waits, with its buttons. page = on the person's own page: their name isn't a link, and Call and Text are there already. p = their row
// there, for the message that gets copied (P1301); anywhere else that button opens their page.
export function Turn({ l, a = l.top, t, to, page = false, p = null, onDone }) {
  const note = useNote(), [say, setSay] = useState(false), [words, setWords] = useState(''), n = firstOf(l.name), id = l.person_id, tel = telOf(l.phone), busy = t.busy
  const go = (fn, done) => t.run(fn, note, done), at = a.text.indexOf(n)
  const answer = text => go(api => api.answer(id, a.key, text), text ? `Sent. ${n} sees it on their page` : `Done. ${n}’s page moves on`)
  const done = async () => { if (await go(api => api.done(id, a.done), 'Saved')) onDone?.({ id, key: a.done, text: a.was }) }
  const copy = async () => { const words = groupMessage(p); try { await navigator.clipboard.writeText(words); note('Copied. Paste it in the VTR group.') } catch { note.bad('Couldn’t copy. Try again on a computer.') } }
  const reach = tel && !page && <a className="tn-btn is-none" data-tone="none" href={`tel:${tel}`} data-turn-call><Phone size={15} aria-hidden="true" />Call</a>
  return <div className="tn-ask tu-one" data-turn={a.key} data-turn-person={id}>
    <div><p className="at-q">{page || at < 0 ? a.text : <>{a.text.slice(0, at)}<button type="button" className="at-name" onClick={() => to.person(id)}>{n}</button>{a.text.slice(at + n.length)}</>}</p>
      <small className="at-hand">{a.again ? `${n} reminded you ${sinceWord(a.again)}. It’s been waiting since ${sinceWord(a.since)}.` : `Since ${sinceWord(a.since)}. ${a.says ? '' : a.kind === 'fix' ? 'What to change is in the note on their row in My Requests.' : turnDetail({ ...l, top: a, more: 0 })}`}</small>{a.says && <blockquote className="tu-says" data-turn-says>{a.says}</blockquote>}</div>
    {say ? <form className="tn-detail" onSubmit={async e => { e.preventDefault(); if (words.trim() && await answer(words.trim())) setSay(false) }}>
      <input className="tp-input" autoFocus value={words} onChange={e => setWords(e.target.value)} maxLength={300} placeholder={`What should ${n} do?`} aria-label={`Your answer to ${n}`} data-turn-words /><button type="submit" className="tn-btn is-save" disabled={busy || !words.trim()} data-turn-send>Send</button></form>
      : <div className="tn-two">
        {a.do === 'call' && <><B main disabled={busy} onClick={() => setSay(true)} data-turn-answer>Answer</B>{reach}{page && tel && <a className="tn-btn is-none" data-tone="none" href={`sms:${tel}`}><MessageSquare size={15} aria-hidden="true" />Text</a>}<B disabled={busy} onClick={() => answer(null)} data-turn-sorted>It’s sorted out</B></>}
        {a.do === 'fill' && <><B main disabled={busy} onClick={() => to.need(a.need)} data-turn-fill>Fill it in for everybody</B><B disabled={busy} onClick={() => setSay(true)} data-turn-answer>Answer {n} only</B></>}
        {a.do === 'seen' && <>{a.link && <a className="tn-btn is-save" href={a.link} target="_blank" rel="noopener noreferrer" data-turn-link>{a.go}<ArrowUpRight size={15} aria-hidden="true" /></a>}
          {a.copy && (p ? <B main onClick={copy} data-turn-copy><Copy size={15} aria-hidden="true" />Copy the VTR message</B> : <B main onClick={() => to.person(id)} data-turn-open>Open {n}</B>)}
          <B main={!a.link && !a.copy} disabled={busy} onClick={() => go(api => api.seen(id, a.key))} data-turn-seen>{a.ok || 'Got it'}</B>{reach}</>}
        {a.do === 'who' && <><B main disabled={busy} onClick={() => go(api => api.who(id, true), `Good. ${n}’s steps are open`)} data-turn-yes>Yes, that’s {n}</B><B disabled={busy} onClick={() => go(api => api.who(id, false), 'Two people. They have their own line now')} data-turn-no>No, somebody else</B></>}
        {a.do === 'tick' && <B main disabled={busy} onClick={done} data-turn-tick><Check size={15} aria-hidden="true" />{a.tick}</B>}
        {a.do === 'form' && <>{a.go && <B main disabled={busy} onClick={() => to.person(id)} data-turn-open>{a.go}</B>}<B main={!a.go} disabled={busy} onClick={done} data-turn-done>I did it</B></>}
        {a.do === 'person' && <B main disabled={busy} onClick={() => to.person(id)} data-turn-open>{a.go}</B>}
      </div>}
    {!page && l.more > 0 && <button type="button" className="at-name tu-more" onClick={() => to.person(id)} data-turn-more>And {l.more === 1 ? 'one more thing' : `${l.more} more things`} for {n}</button>}
  </div>
}

// "Needs you": one person open with the buttons, the others a line each, like the bell's questions.
export function TurnsNeed({ t, lines = t.mine, close, card = false }) {
  const note = useNote(), [pick, setPick] = useState(null), [all, setAll] = useState(false), [last, setLast] = useState(null), to = useTurnPlaces(close) // last = just ticked, so a wrong tap can be put back
  if (!lines.length && !last) return null
  const list = all ? lines : lines.slice(0, SHOW), now = lines.some(l => l.person_id === pick) ? pick : lines[0]?.person_id, title = lines.some(l => l.mine) || !lines.length ? 'Needs you' : 'Waiting for their leader'
  return <section className={`tn-needs${card ? ' tu-card' : ''}`} aria-label={title} data-turns={lines.length}>
    <h3 className="nb-h">{title}{lines.length > 0 && <span className="tm-mono">{lines.length}</span>}</h3>
    <ul className="tn-stack">{list.map(l => <li key={l.person_id}>{l.person_id === now ? <Turn key={l.top.key} l={l} t={t} to={to} onDone={setLast} />
      : <button type="button" className="tn-one" aria-expanded="false" onClick={() => setPick(l.person_id)} data-turn-line={l.person_id}><i className={`tu-dot${l.top.kind === 'stuck' || l.top.kind === 'no' ? ' is-hot' : ''}`} aria-hidden="true" /><span>{l.top.text}<small>{l.mine ? '' : `${firstOf(l.who)} has it · `}since {sinceWord(l.top.since)}{l.more > 0 && ` · and ${l.more} more`}</small></span><ChevronDown size={16} aria-hidden="true" /></button>}</li>)}</ul>
    {last && <p className="tu-last" role="status"><span>{last.text}.</span><button type="button" className="at-name" disabled={t.busy} onClick={async () => { if (await t.run(api => api.undo(last.id, last.key), note, 'Put back on the list')) setLast(null) }} data-turn-undo><RotateCcw size={14} aria-hidden="true" />Undo</button></p>}
    {lines.length > list.length && <button type="button" className="tn-else" onClick={() => setAll(true)}>Show {lines.length - list.length} more</button>}
  </section>
}

// First thing on the person's own page: what they asked, and what only a leader can answer. The leader's own steps are in their list below, with the forms.
export function PersonTurns({ t, id, p = null }) {
  const to = useTurnPlaces(), l = t.of(id), list = l?.all.filter(a => a.kind !== 'step') || []
  if (!list.length) return null
  return <section className="tn-person" aria-label={`What ${firstOf(l.name)} needs from you`} data-person-turns={list.length}>{list.map(a => <Turn key={a.key} l={l} a={a} t={t} to={to} page p={p} />)}</section>
}
