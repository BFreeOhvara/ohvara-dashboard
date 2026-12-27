import { ArrowRight, ArrowUpRight, Check, FileCheck2, Lock } from 'lucide-react'
import { dayDate } from '../lib/tracker1223.js'
import { firstName } from '../lib/path1234.js'
import { formsToAsk, myForms, okWords, theirsToDo } from '../lib/forms1239.js'
import { useRecruit } from './recruitCtx1246.js'
import './forms1239.css'

// P1239 — the agent's side of the forms: one yes for all of them, each one by name, and what went out. A leader who has it open can look, never answer.
export function TheirForms() {
  const { me, by, save, go } = useRecruit(), list = myForms(me), ask = list.filter(f => f.state === 'ask'), self = theirsToDo(me), name = firstName(me.name)
  const words = okWords(me.team, ask.map(f => f.key))
  const say = (keys, yes, said) => save({ forms: Object.fromEntries(keys.map(k => [k, yes ? list.find(f => f.key === k).form.v : null])), ...(yes ? { words: okWords(me.team, keys) } : null) }, said)
  return <div className="f39-mine" data-my-forms={ask.length ? 'ask' : 'set'}>
    <p className="r46-q">You’d have to fill these in one by one. Say yes once and {me.team} fills them in from what’s here and sends each one when you’re ready for it.</p>
    {me.forms?.practice && <p className="f39-practice"><b>Practice team.</b> These go to practice pages, so nobody real gets them.</p>}
    <ul className="f39-list">{list.map(f => <li key={f.key} data-my-form={f.key} data-state={f.state}>
      <span><b>{f.form.name}</b><small>{f.form.why}. {f.form.when}.</small><small><b>What’s in it:</b> {f.form.what.charAt(0).toLowerCase() + f.form.what.slice(1)}</small><small><b>Who gets it:</b> {f.form.to}</small></span>
      <Where f={f} by={by} name={name} onYes={() => say([f.key], true, 'Thanks. We’ll send it when it’s time.')} onNo={() => say([f.key], false, 'Got it. You’ll send that one yourself.')} />
    </li>)}</ul>
    {ask.length > 0 && (by ? <p className="r46-theirs"><Lock size={15} aria-hidden="true" />Only {name} can say yes to these.</p>
      : !me.agreed_at ? <div className="f39-yes"><p>First, say who can see your info. Then come back here.</p><button type="button" className="tp-primary fx-accent" onClick={() => go('info', 'share')}>Who can see this</button></div>
        : <div className="f39-yes"><p data-ok-words>{words}</p>
          <button type="button" className="tp-primary fx-accent" onClick={() => say(ask.map(f => f.key), true, 'Thanks. We’ll take it from here.')} data-forms-yes>{ask.length === 1 ? 'Yes, send it for me' : `Yes, send all ${ask.length} for me`}</button>
          <button type="button" className="r46-text" onClick={() => say(ask.map(f => f.key), false, 'No problem. You’ll send them yourself.')} data-forms-no>No, I’ll do {ask.length === 1 ? 'it' : 'them'} myself</button></div>)}
    {self.length > 0 && <><h3>Only you can do {self.length === 1 ? 'this one' : 'these'}</h3><ul className="f39-list">{self.map(f => <li key={f.key} data-self-form={f.key}><span><b>{f.name}</b><small>{f.what}. {f.why}.</small></span>
      <a className="r46-soft" href={f.link} target="_blank" rel="noopener noreferrer">Open it<ArrowUpRight size={15} aria-hidden="true" /></a></li>)}</ul></>}
    <p className="r46-never"><Lock size={16} aria-hidden="true" /><span>We never fill in a form that asks for your Social Security number, birth date, bank details, license photo or signature.</span></p>
  </div>
}
function Where({ f, by, name, onYes, onNo }) {
  if (f.state === 'sent') return <em className="is-done"><Check size={14} aria-hidden="true" />Sent for you {dayDate(f.at)}</em>
  if (f.state === 'done') return <em className="is-done"><Check size={14} aria-hidden="true" />Done</em>
  if (f.state === 'going') return <em>Being sent right now</em>
  if (f.state === 'yes') return <em>{by ? `${name} said yes` : 'You said yes'} {dayDate(f.at)}{!by && <button type="button" onClick={onNo} data-take-back={f.key}>Take it back</button>}</em>
  if (f.state === 'no') return <em>{by ? `${name} does this one` : 'You’ll send this one'}{!by && <button type="button" onClick={onYes} data-yes-after-all={f.key}>Send it for me</button>}</em>
  return f.again ? <em>It asks for something new, so we’re asking again</em> : null
}
// Under today's one thing, until it's answered.
export function FormsNudge() {
  const { me, by, go } = useRecruit()
  if (by || !me.agreed_at || !formsToAsk(me).length) return null
  return <button type="button" className="f39-nudge" onClick={() => go('info', 'forms')} data-forms-nudge><FileCheck2 size={20} aria-hidden="true" /><span><b>Want us to send your forms for you?</b><small>Say yes once. Takes a minute.</small></span><ArrowRight size={18} aria-hidden="true" /></button>
}
// On a step that's ours now.
export function DoneForYou({ ours, hero }) {
  const { go } = useRecruit(), file = ours.needs.find(t => /receipt|certificate/i.test(t))
  return <div className="f39-ours" data-ours={ours.form.key}><p className="r46-calm">{ours.needs.length ? <>We send this one for you. We still need: {ours.needs.map(t => t.charAt(0).toLowerCase() + t.slice(1)).join(', ')}.</> : 'We send this one for you. Nothing to do here.'}</p>
    {file && <button type="button" className={hero ? 'r46-go' : 'tp-primary fx-accent'} onClick={() => go('info', 'files')}>Add the file</button>}</div>
}
export function SentForYou({ tk }) { const s = useRecruit().me.forms?.sent?.[tk]; return s?.at ? <span data-sent-for-you={tk}> · Sent for you {dayDate(s.at)}</span> : null }
