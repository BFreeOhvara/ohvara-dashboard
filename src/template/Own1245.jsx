import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ArrowUpRight, BellRing, Check, ChevronDown, Clock3, Footprints, Mail, Phone, RotateCcw, Upload, UserMinus, X } from 'lucide-react'
import { useNote } from './kit'
import { Select } from './Select'
import { pickDays, timeOptions } from './selectOptions'
import { TEAM } from '../hooks/teamReal'
import { goneQuiet, ownParts, quietText, whenAgo } from '../lib/own1245.js'
import { firstOf } from '../lib/athena1224.js'
import { useMyStep } from './useMyStep1245'
import { useTracker } from './useTracker1223'
import './own1245.css'

// P1245 (Brayden, Dec 23) — agents update themselves, leaders just look. Their side: one question or one next step, answered with
// one tap wherever they are (Overview, the bell, a recruit's portal), with Undo. The leader's side: who has gone quiet, how we
// know what we know, and what still needs proof. What gets asked and when: lib/own1245.js.
const ICON = { good: Check, bad: X, wait: Clock3 }

// The answers. a tap saves; an answer that needs a day, a line or a number opens it right there. first = the answer they tapped in an email.
export function Answers({ answers, busy, onPick, first = null }) {
  const [open, setOpen] = useState(() => answers.find(a => a.id === first) || null)
  const [more, setMore] = useState(() => answers.slice(2).some(a => a.id === first))
  const [day, setDay] = useState(''), [time, setTime] = useState(''), [words, setWords] = useState('')
  const { main, rest } = ownParts(answers), needs = a => a.date || a.words || a.npn
  const tap = a => { if (!needs(a)) { onPick({ id: a.id }); return } setOpen(open?.id === a.id ? null : a); setDay(''); setTime(''); setWords('') }
  const ready = open && (open.date ? day : open.npn ? /^\d{5,10}$/.test(words) : words.trim())
  const save = e => { e.preventDefault(); if (ready && !busy) onPick({ id: open.id, ...(open.date ? { date: time ? `${day}T${time}` : day } : open.npn ? { npn: words } : { text: words.trim() }) }) }
  const Btn = a => { const I = ICON[a.tone]; return <button key={a.id} type="button" className={`ow-btn is-${a.tone || 'none'}${open?.id === a.id ? ' is-on' : ''}`} disabled={busy} aria-expanded={needs(a) ? open?.id === a.id : undefined} onClick={() => tap(a)} data-own-pick={a.id}>{I && <I size={16} aria-hidden="true" />}{a.label}</button> }
  return (
    <div className="ow-answers">
      <div className="ow-two">{main.map(Btn)}</div>
      {rest.length > 0 && !more && <button type="button" className="ow-more" onClick={() => setMore(true)} data-own-more>More answers<ChevronDown size={15} aria-hidden="true" /></button>}
      {more && <div className="ow-two">{rest.map(Btn)}</div>}
      {open && needs(open) && <form className="ow-form" onSubmit={save}>
        {open.date ? <><Select label="What day?" value={day} placeholder="Pick a day" onChange={setDay} search={false} options={pickDays(true)} />
          {open.time && <Select label="What time?" value={time} placeholder="Time, if you know it" onChange={setTime} search={false} options={timeOptions(7, 20, 30)} />}</>
          : <input className="tp-input" autoFocus aria-label={open.npn ? 'Your NPN' : open.words} placeholder={open.npn ? 'Your NPN, 5 to 10 digits' : open.words} inputMode={open.npn ? 'numeric' : undefined} maxLength={open.npn ? 10 : 120} value={words} onChange={e => setWords(open.npn ? e.target.value.replace(/\D/g, '') : e.target.value)} />}
        <button type="submit" className="ow-btn is-save" disabled={!ready || busy} data-own-save>Save</button></form>}
    </div>
  )
}
export function Saved({ said, busy, onUndo }) {
  return <p className="ow-saved" role="status" data-own-saved><Check size={17} aria-hidden="true" /><span>Saved: <b>{said}</b></span><button type="button" disabled={busy} onClick={onUndo} data-own-undo><RotateCcw size={14} aria-hidden="true" />Undo</button></p>
}

// ── An agent's own card ────────────────────────────────────────────────────────────────────────────────────────────
function Body({ m, small = false }) {
  const note = useNote(), file = useRef(null), { card: c, said } = m, s = c?.step
  const answer = pick => m.run(() => m.api.answer(c.key, pick), note)
  const undo = () => m.run(() => m.api.undo(said.key), note)
  const add = async f => { if (f && await m.run(async () => { await m.api.addFile(s.file, f); return m.api.home() }, note)) note('Added. Your team sees it too.') }
  return <>
    {said && <Saved said={said.said} busy={m.busy} onUndo={undo} />}
    {c && <div className="ow-q" data-own-card={c.key} data-own-kind={c.kind}>
      <div className="ow-words"><h2>{c.text}</h2>
      {!small && c.does && <p>{c.does}</p>}</div>
      <Answers key={c.key} answers={c.answers} busy={m.busy} onPick={answer} />
      {!small && s && (s.link || s.file) && <div className="ow-links">
        {s.link && <a href={s.link} target="_blank" rel="noopener noreferrer">Open {s.linkWord}<ArrowUpRight size={15} aria-hidden="true" /></a>}
        {s.file && <><button type="button" disabled={m.busy} onClick={() => file.current.click()} data-own-file><Upload size={15} aria-hidden="true" />Add your {s.file.replace(/^[A-Z](?=[a-z])/, x => x.toLowerCase())}</button>
          <input ref={file} type="file" hidden accept="application/pdf,image/jpeg,image/png,image/heic,image/webp" onChange={e => { const f = e.target.files[0]; e.target.value = ''; add(f) }} /></>}</div>}
    </div>}
  </>
}
// On top of Overview. Nothing to do = no card.
export function NextStep({ phone = false }) {
  const m = useMyStep(), at = useRef(null), asked = new URLSearchParams(useLocation().search).get('step') === '1'
  const show = !!m.card || !!m.said
  useEffect(() => { if (asked && show) at.current?.scrollIntoView({ block: 'center' }) }, [asked, show])
  if (!show) return null
  return <section ref={at} className={`${phone ? 'ma-glass ma-rise is-phone' : 'fx-tile'} ow-tile`} aria-label="Your next step" data-next-step>
    <span className="ow-ic" aria-hidden="true"><Footprints size={18} /></span><div className="tp-grow"><small className="ow-kick">{m.card?.kind === 'ask' ? 'Quick question' : 'Your next step'}</small><Body m={m} /></div></section>
}
// In the bell: only a question. The next step waits on Overview.
export function BellStep({ m }) {
  if (m.card?.kind !== 'ask' && !m.said) return null
  return <section className="ow-bell" aria-label="A question for you"><Body m={m.card?.kind === 'ask' ? m : { ...m, card: null }} small /></section>
}

// ── A Team Leader's side ───────────────────────────────────────────────────────────────────────────────────────────
const telOf = p => String(p.phone || '').replace(/[^\d+]/g, '')
// Nudge, Call, Not in anymore. News, never a question: nothing here has to be answered.
export function QuietActs({ p, api, busy, run, page = false }) { // page: Call and Text are already there
  const [sure, setSure] = useState(false), note = useNote(), f = firstOf(p.name), tel = telOf(p)
  const nudge = () => run(async () => { const r = await api.own.nudge(p.id); if (r.how === 'mail') { const m = await api.portal.nudge(p.id); if (m?.sent === false) throw new Error('The email didn’t go out. Call or text instead.') } }, `Nudge sent to ${f}`)
  if (sure) return <div className="ow-sure"><span>Take {f} off the list? {f}’s history stays, and you can bring {f} back.</span><div className="ow-two"><button type="button" className="ow-btn is-bad" disabled={busy} onClick={() => run(() => api.change(p.id, { out: 'left' }), `${f} is off the list`)} data-quiet-out>Yes, take {f} off</button><button type="button" className="ow-btn is-none" onClick={() => setSure(false)}>Keep</button></div></div>
  return <div className="ow-acts">
    <button type="button" className="ow-btn is-none" disabled={busy} onClick={nudge} data-quiet-nudge><BellRing size={15} aria-hidden="true" />Nudge</button>
    {page ? null : tel ? <a className="ow-btn is-none" href={`tel:${tel}`} data-quiet-call><Phone size={15} aria-hidden="true" />Call</a> : <button type="button" className="ow-btn is-none" onClick={() => note(`There’s no phone number for ${f} yet`)}><Phone size={15} aria-hidden="true" />Call</button>}
    <button type="button" className="ow-btn is-none" disabled={busy} onClick={() => setSure(true)} data-quiet-not><UserMinus size={15} aria-hidden="true" />Not in anymore</button></div>
}
const askedWord = p => (p.quiet.why === 'asked' && p.own?.ask?.text ? `We asked: “${p.own.ask.text}”` : `Last check-in ${whenAgo(`${p.quiet.since}T12:00:00`)}`)
// In a leader's bell, under nothing that counts: it adds nothing to the badge.
export function QuietNow({ close, openPerson }) {
  const t = useTracker(TEAM), note = useNote(), [busy, setBusy] = useState(false), [all, setAll] = useState(false)
  const list = goneQuiet(t.rows)
  if (!list.length || !t.api?.own) return null
  const run = async (fn, done) => { setBusy(true); try { await fn(); if (done) note(done); await t.reload() } catch (e) { note.bad(e.message) } setBusy(false) }
  return <section className="ow-quiet" aria-label="Gone quiet" data-gone-quiet={list.length}>
    <h3 className="nb-h">Gone quiet<span className="tm-mono">{list.length}</span></h3>
    <ul>{(all ? list : list.slice(0, 3)).map(p => <li key={p.id} data-quiet-row={p.id}><div><button type="button" className="ow-name" onClick={() => { close?.(); openPerson(p.id) }}>{p.name}</button><small>{quietText(p.quiet)}. {askedWord(p)}</small></div><QuietActs p={p} api={t.api} busy={busy} run={run} /></li>)}</ul>
    {list.length > 3 && !all && <button type="button" className="ow-more" onClick={() => setAll(true)}>Show {list.length - 3} more<ChevronDown size={15} aria-hidden="true" /></button>}
  </section>
}

// On a person's page: how we know, what still needs proof, the quiet buttons, and a way to reach them when there is none.
export function PersonOwn({ p, api, busy, run, eterna = true }) {
  const f = firstOf(p.name), [email, setEmail] = useState(null), note = useNote()
  if (!p.own || !p.know && !p.says?.length) return null
  const none = p.know?.tone === 'none' && p.own.how !== 'off', good = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email || '').trim())
  const send = async e => { e.preventDefault(); if (!good) return; let r; if (await run(async () => { r = await api.portal.send(p.id, email.trim()) })) { setEmail(null); if (r?.sent === false) note.bad('The email didn’t go out. Check the address and try again.'); else note(`Sent. ${f} can update things from there.`) } }
  return <section className={`ow-person is-${p.know?.tone || 'ok'}`} data-own-person={p.know?.tone || 'says'}>
    {p.know && <p className="ow-know" data-own-know>{p.quiet ? askedWord(p) : p.know.text}{p.know.tone === 'wait' && p.own.ask?.text && <small>We asked: “{p.own.ask.text}” If you already know, tap it in below.</small>}</p>}
    {p.quiet && <QuietActs p={p} api={api} busy={busy} run={run} page />}
    {(p.says || []).map(s => <p key={s.key} className="ow-says" data-own-says={s.key}><span><b>{f} says</b> “{s.word}”<small>{f} told us {whenAgo(s.at)}. {eterna ? 'A receipt, the NPN or Eterna' : 'A receipt or the NPN'} proves it by itself.</small></span><button type="button" className="ow-btn is-good" disabled={busy} onClick={() => run(() => api.own.confirm(p.id, s.key), 'Confirmed')} data-own-confirm><Check size={15} aria-hidden="true" />It’s true</button></p>)}
    {none && api.portal && (email == null ? <button type="button" className="ow-btn is-none ow-wide" onClick={() => setEmail(p.email || '')} data-own-email><Mail size={15} aria-hidden="true" />{p.own.how === 'none' ? 'Add email' : `Send ${f}’s portal`}</button>
      : <form className="ow-form" onSubmit={send}><input className="tp-input" type="email" autoFocus autoComplete="off" aria-label={`${f}’s email`} placeholder={`${f}’s email`} value={email} onChange={e => setEmail(e.target.value)} /><button type="submit" className="ow-btn is-save" disabled={!good || busy} data-own-send>Send {f}’s portal</button></form>)}
  </section>
}

// The gear's Status rules: when people are asked, and when somebody counts as quiet.
const HOURS = Array.from({ length: 15 }, (_, i) => i + 7).map(h => ({ value: h, label: `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` }))
export function OwnRules({ v, set }) {
  const num = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={v[k]} onChange={e => set({ [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })} />
  return <section className="t23-sec" data-own-rules><h3>Agents update themselves</h3>
    <div className="t23-rule"><span className="tp-grow"><b>Reminders</b><small>friendly nudges after the first ask, one a day</small></span>{num('nudges', 'Reminders')}<i /></div>
    <div className="t23-rule"><span className="tp-grow"><b>Gone quiet</b><small>days with no answer before they turn Watch</small></span>{num('quiet_days', 'Gone quiet after')}<i /></div>
    <div className="t23-rule"><span className="tp-grow"><b>Ask between</b><small>their own clock, never at night</small></span><Select label="First hour" value={v.from} search={false} onChange={from => set({ from })} options={HOURS} /><Select label="Last hour" value={v.to} search={false} onChange={to => set({ to })} options={HOURS} /></div></section>
}
