import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, FileText, Lock, Phone, Upload } from 'lucide-react'
import { Avatar, Drawer, Field } from './kit'
import { Select } from './Select'
import { BottomSheet } from './m/AppKit'
import { usePhone } from './m/phone'
import { STATE_OPTIONS, timeOptions } from './selectOptions'
import { dayList } from './days1244.js'
import { ago } from '../lib/team1120'
import { dayDate } from '../lib/tracker1223.js'
import { CHAPTERS, RECORDINGS, agreeWords, bringList, chaptersDone, dayTime, firstName, signOffSessions } from '../lib/path1234.js'
import { SAID, accessOf, checkedToday, canStart, planDay, planRules, streakOf, todayWords, twoWeeks } from '../lib/plan1246.js'
import { filledBy, useRecruit } from './recruitCtx1246.js'
import './recruit1246.css'

// P1246 — what the desktop and the phone build of the recruit portal share: the one thing to do, a step, the questions and
// the sheets. The layouts are each their own (Recruit1246.jsx, m/MRecruit1246.jsx).
// me = the recruit. by = the leader's first name while a leader has it open; everything they fill in carries it, and signing,
// agreeing and sharing stay his.
const HELP = ['I can’t get into the course', 'A chapter isn’t making sense', 'No test dates near me', 'Money is tight right now', 'I ran out of time this week', 'Something else']
const ONLY_THEM = ['contracts', 'expectations', 'old_contracts'] // signing

export function Sheet({ open, onClose, title, sub, children, footer }) {
  const phone = usePhone()
  if (!phone) return <Drawer open={open} onClose={onClose} title={title} sub={sub} footer={footer}>{children}</Drawer>
  return <BottomSheet open={open} onClose={onClose} label={title}><div className="r46-sheet"><h2>{title}</h2>{sub && <p className="r46-q">{sub}</p>}{children}{footer && <div className="r46-sheet-f">{footer}</div>}</div></BottomSheet>
}
const Out = ({ href, children, className, onClick, ...p }) => <a className={className} href={href} target="_blank" rel="noopener noreferrer" onClick={onClick} {...p}>{children}<ArrowUpRight size={17} aria-hidden="true" /></a>

// ── The one thing ──────────────────────────────────────────────────────────────────────────────────────────────────
// The only place on the Today screen that says what to do.
export function Now() {
  const c = useRecruit(), { me, t } = c
  const [went, setWent] = useState(false) // they opened the course: ask when they come back
  const [asking, setAsking] = useState(null) // the step waiting for a date, a number or a file
  const w = todayWords(me, t, c.rules), n = t.next
  const said = checkedToday(me)
  const dayN = planDay(me), of = planRules(c.rules, me).days
  const day = dayN && dayN <= of ? `Day ${dayN} of ${of}` : null
  const course = (label = 'Open my course', main = true) => <Out className={main ? 'r46-go' : 'r46-alt'} href={c.course} onClick={() => setWent(true)} data-open-course>{label}</Out>

  if (t.kind === 'course' && !w.resting) return <One kicker={went ? 'Welcome back' : [day, 'today’s plan'].filter(Boolean).join(' · ')} title={went ? 'How far did you get?' : w.title} line={went ? null : w.line} more={went ? null : w.time} kind="course">
    {went ? <CheckIn went onAgain={() => setWent(false)} /> : <>{course()}<CheckIn /></>}
  </One>
  if (t.kind === 'course') return <One done kicker={[day, 'today’s plan'].filter(Boolean).join(' · ')} title={w.title} line={w.line} kind="rest">{course('Keep going', false)}<Streak /></One>
  if (t.kind === 'practice') return <One done={!!said} kicker={dayTime(t.at)} title={said ? 'Practice exam done' : w.title} line={said ? `${t.left} ${t.left === 1 ? 'day' : 'days'} to your test. Another one tomorrow.` : w.line} more={said ? null : 'About an hour · in your XCEL course'} kind="practice">
    {course(said ? 'Take another' : 'Open my course', !said)}{said ? <Streak /> : <Answers list={[['finished', 'I took one'], ['still', 'Not today'], ['stuck', 'I’m stuck']]} onSay={c.say} />}</One>
  if (t.kind === 'testday') return <One kicker={dayTime(t.at)} title={w.title} line="You’re ready. Bring these:" kind="testday"><ul className="r46-bring">{bringList(me.st).map(b => <li key={b}><Check size={15} aria-hidden="true" />{b}</li>)}</ul></One>
  if (t.kind === 'result') return <One kicker={dayTime(t.at)} title={w.title} line={w.line} kind="result"><div className="r46-answers">
    <button type="button" className="is-main" onClick={() => c.save({ result: 'passed' }, 'You passed!')}>I passed</button><button type="button" onClick={() => c.save({ result: 'failed' }, `${me.leader} knows. Next is a new date.`)}>Not this time</button><button type="button" onClick={() => c.save({ result: 'no_show' }, 'Let’s get you a new date.')}>I didn’t take it</button></div></One>
  if (t.kind === 'wait') return <One kicker="Step 4 of 7 · Your license" title={w.title} line={w.line} kind="wait">
    {t.meanwhile.length > 0 && <div className="r46-wait"><p>Do {t.meanwhile.length === 1 ? 'this' : 'these two'} while you wait</p>{t.meanwhile.map(i => <div key={i.key} data-meanwhile={i.key}><span><b>{i.label}</b><small>{i.does}</small></span><button type="button" className="r46-mini" onClick={() => c.look(i)}>Start</button></div>)}</div>}
    <button type="button" className="r46-text" onClick={() => setAsking(n)} data-have-npn>My license came back</button><Ask item={asking} onClose={() => setAsking(null)} /></One>
  if (t.kind === 'leader') return <One kicker={c.where} title={w.title} line={`${w.line} ${n.does || ''}`} kind="leader">{c.by ? <Act item={n} hero /> : <p className="r46-calm">Nothing for you to do on this one.</p>}</One>
  if (t.kind === 'done') return <One done kicker="All 7 steps" title={w.title} line={w.line} kind="done"><Streak /></One>
  if (t.kind === 'out') return <One title="This portal is closed" line={`If you want to come back, message ${me.leader}.`} kind="out" />
  // Any other step.
  const over = { info: ['Tell us about you', 'Three short questions. You only do this once.'], course_exam: ['Take the course exam', 'It’s in your XCEL course. Save the certificate when you pass.'], course_start: ['Start the course', 'It opens in a new tab. Come back here when you’re in.'] }[n.key]
  return <One kicker={day && ['course_exam', 'exam_booked'].includes(n.key) ? `${day} · all 12 chapters done` : c.where} title={over?.[0] || w.title} line={over?.[1] || w.line} more={n.ask} kind={n.key}><Act item={n} hero /></One>
}
export function One({ kicker, title, line, more, children, kind, done }) {
  return <section className={`r46-one fx-tile is-fill is-${done ? 'green' : 'blue'}`} data-one={kind} aria-labelledby="r46-one">
    {kicker && <p className="r46-kick">{done && <Check size={15} aria-hidden="true" />}{kicker}</p>}<h2 id="r46-one">{title}</h2>{line && <p className="r46-line">{line}</p>}{more && <p className="r46-more">{more}</p>}
    <div className="r46-do">{children}</div></section>
}
const Answers = ({ list, onSay }) => <div className="r46-answers" role="group" aria-label="Check in">{list.map(([k, l], i) => <button key={k} type="button" className={i === 0 ? 'is-first' : ''} onClick={() => onSay(k)} data-say={k}>{l}</button>)}</div>
function Streak() { const n = streakOf(useRecruit().me); return n > 1 ? <p className="r46-calm">{n} days in a row. See you tomorrow.</p> : <p className="r46-calm">See you tomorrow.</p> }
// Finished it / Still on it / I'm stuck. Their chapter is already picked; they can say they got further.
function CheckIn({ went, onAgain }) {
  const c = useRecruit(), { me, t } = c
  const at = t.plan?.chapters?.[0] || t.chapter?.n || 1
  const [pick, setPick] = useState(null)
  const n = pick || at, said = checkedToday(me)
  const say = k => { onAgain?.(); setPick(null); c.say(k, n) }
  return <div className={`r46-check${went ? ' is-back' : ''}`} data-checkin={went ? 'back' : 'row'}>
    {went && <div className="r46-pick"><Select label="Which chapter?" value={String(n)} search={false} onChange={v => setPick(+v)} options={Array.from({ length: CHAPTERS - chaptersDone(me.course) }, (_, i) => { const x = chaptersDone(me.course) + i + 1; return { value: String(x), label: `Chapter ${x}` } })} /></div>}
    {!went && <p>{said && said.said !== 'finished' ? 'Thanks for checking in. Tap again if that changes.' : `How’s chapter ${n} going?`}</p>}
    <Answers list={SAID} onSay={say} />
  </div>
}

// ── One step's button ──────────────────────────────────────────────────────────────────────────────────────────────
export function Act({ item, hero }) {
  const c = useRecruit(), [asking, setAsking] = useState(null)
  const main = hero ? 'r46-go' : 'tp-primary fx-accent', alt = hero ? 'r46-alt' : 'r46-soft'
  if (c.by && ONLY_THEM.includes(item.key)) return <Theirs what="sign this" />
  if (item.who === 'leader' && c.by) return <button type="button" className={main} onClick={() => c.save({ done: item.tk || item.key }, 'Done')}>Mark it done</button>
  if (item.who === 'leader') return <p className="r46-calm">{c.me.leader} does this one.</p>
  if (item.recs) return <Recs hero={hero} />
  if (item.key === 'chapters') return <Out className={main} href={c.course} data-open-course>Open my course</Out>
  if (['info', 'profile', 'new_email'].includes(item.key)) return <button type="button" className={main} onClick={() => c.go('info', { info: 'name', profile: 'live', new_email: 'reach' }[item.key])}>{item.button}</button>
  const out = ['course_start', 'course_exam'].includes(item.key) ? { link: c.course, word: 'Open my course' } : item.book || (item.link ? { link: item.link, word: `Open ${item.linkWord}` } : null)
  const tap = () => (item.date || item.up || item.key === 'npn_issued' ? setAsking(item) : c.save({ done: item.key }, 'Done'))
  return <>
    {out && <Out className={main} href={out.link}>{out.word}</Out>}
    <button type="button" className={out ? alt : main} onClick={tap} data-step-done={item.key}>{item.button || 'I did it'}</button>
    <Ask item={asking} onClose={() => setAsking(null)} />
  </>
}
export const Theirs = ({ what }) => { const c = useRecruit(); return <p className="r46-theirs"><Lock size={15} aria-hidden="true" />Only {firstName(c.me.name)} can {what}.</p> }
function Recs({ hero }) {
  const { me, save } = useRecruit()
  return <div className={`r46-recs${hero ? ' is-hero' : ''}`} role="group" aria-label="Practice recordings">{RECORDINGS.map(([k, l]) => { const on = !!me.done[`rec_${k}`]; return <button key={k} type="button" aria-pressed={on} onClick={() => save({ recording: k, on: !on })}><i aria-hidden="true">{on && <Check size={13} />}</i>{l}</button> })}</div>
}
// A date, an NPN or a file: one small question.
function Ask({ item, onClose }) {
  const c = useRecruit()
  const [day, setDay] = useState(''), [time, setTime] = useState(''), [npn, setNpn] = useState(''), [file, setFile] = useState(null)
  const isNpn = item?.key === 'npn_issued', sessions = item?.session ? signOffSessions() : null
  const ok = isNpn ? /^\d{5,10}$/.test(npn) : item?.date ? !!day && !!time : true
  const send = async () => {
    if (file && await c.addFile(item.up, file) === false) return
    if (await c.save(isNpn ? { done: item.key, info: { npn } } : { done: item.key, ...(item.date ? { date: `${day}T${time}` } : null) }, 'Saved') !== false) onClose()
  }
  return <Sheet open={!!item} onClose={onClose} title={isNpn ? 'What’s your NPN?' : sessions ? 'Which session?' : item?.date ? 'When is it?' : 'Got your proof?'} sub={isNpn ? 'It’s your agent number, on your new license.' : item?.label}
    footer={<button type="button" className="tp-primary fx-accent" disabled={!ok} onClick={send}>Save</button>}>
    <div className="r46-form">
      {isNpn && <Field label="NPN"><input className="tp-input" inputMode="numeric" maxLength={10} value={npn} onChange={e => setNpn(e.target.value.replace(/\D/g, ''))} /></Field>}
      {item?.date && (sessions ? <Select label="Session" placeholder="Pick one" value={day && `${day}T${time}`} search={false} options={sessions} onChange={v => { const [d, h] = v.split('T'); setDay(d); setTime(h) }} />
        : <div className="r46-two"><Select label="Day" placeholder="Day" value={day} options={dayList(true)} search={false} onChange={setDay} /><Select label="Time" placeholder="Time" value={time} options={timeOptions(7, 20)} search={false} onChange={setTime} /></div>)}
      {item?.up && c.addFile && <AddFile kind={item.up} name={file?.name} onPick={setFile} />}
    </div>
  </Sheet>
}
export function AddFile({ kind, name, onPick }) {
  return <label className="r46-file"><Upload size={17} aria-hidden="true" /><span><b>{name || `Add your ${kind.toLowerCase()}`}</b><small>{name ? 'Ready to save' : 'A photo or a PDF. You can add it later.'}</small></span><input type="file" accept="image/*,application/pdf" onChange={e => e.target.files[0] && onPick(e.target.files[0])} /></label>
}

// ── A step in a stage ──────────────────────────────────────────────────────────────────────────────────────────────
export function Step({ i }) {
  const c = useRecruit(), { me, t } = c
  const early = canStart(me, i, t.next), open = i.state === 'now' || early
  const d = me.done[i.key] || me.done[i.tk]
  return <li className={`r46-step is-${i.state}${early ? ' is-early' : ''}`} data-step={i.key} aria-current={i.state === 'now' ? 'step' : undefined}>
    <i className="r46-dot" aria-hidden="true">{i.state === 'done' && <Check size={13} />}</i>
    <div><b>{i.label}</b>
      {i.state === 'done' ? <small>{[i.key === 'chapters' ? 'All 12 done' : 'Done', d?.by && filledBy(d.by)].filter(Boolean).join(' · ')}</small>
        : <><p>{i.key === 'chapters' ? `${chaptersDone(me.course)} of ${CHAPTERS} done. ${i.does}` : i.does}{i.ask ? ` ${i.ask}` : ''}</p>{i.code && open && <p>Code: <b>{i.code}</b></p>}</>}
      {open && <div className="r46-acts"><Act item={i} /></div>}</div>
    {i.state !== 'done' && <em>{early ? 'You can start now' : i.state === 'now' ? 'You’re here' : 'Later'}</em>}
  </li>
}

// ── My info: a few questions at a time ─────────────────────────────────────────────────────────────────────────────
export function Group({ g, onNext, next }) {
  const c = useRecruit(), { me, by } = c
  return <div className="r46-group" data-group={g.key}>
    <h2>{g.ask}</h2>{g.sub && <p className="r46-q">{g.sub}</p>}
    {g.f && <div className="r46-fields">{g.f.map(([k, label, auto]) => <Saved key={k} k={k} label={label} auto={auto} />)}</div>}
    {g.key === 'share' && <Share />}
    {g.key === 'files' && <><ul className="r46-files">{me.files.map(f => <li key={f.id}><FileText size={18} aria-hidden="true" /><span><b>{f.kind}</b><small>Added {dayDate(f.at)}</small></span>{c.openFile && <button type="button" className="r46-mini" onClick={() => c.openFile(f)}>Open</button>}</li>)}</ul>{c.addFile ? <AddFile kind="file" onPick={f => c.addFile('Other', f)} /> : <Theirs what="add files" />}<p className="r46-q">Never a photo of your license or your ID.</p></>}
    {g.key === 'remind' && <div className="r46-remind"><p>One email at 7 PM, only on days you haven’t checked in.</p><button type="button" className="tp-btn ov-ghost" onClick={() => c.save({ reminders: me.reminders === false }, me.reminders === false ? 'Reminders are on' : 'Reminders are off')}>{me.reminders === false ? 'Turn them on' : 'Turn them off'}</button></div>}
    {next && <button type="button" className="tp-primary fx-accent r46-next" onClick={onNext}>Next: {next.label.toLowerCase()}</button>}
    {g.f && <p className="r46-q">{by ? `Saves as you type. ${firstName(me.name)} sees that you filled it in.` : 'Saves as you go.'}</p>}
  </div>
}
function Saved({ k, label, auto }) {
  const c = useRecruit(), have = c.me.info[k] || ''
  const [v, setV] = useState(have), [ok, setOk] = useState(false), t = useRef(0)
  useEffect(() => () => clearTimeout(t.current), [])
  const covered = (c.me.covered || []).includes(k) // a leader is looking, and it isn't shared yet
  const keep = async x => { if (x === have || await c.save({ info: { [k]: x } }) === false) return; setOk(true); clearTimeout(t.current); t.current = setTimeout(() => setOk(false), 1800) }
  const who = c.me.info_by?.[k]
  const hint = ok ? <span className="r46-ok"><Check size={13} aria-hidden="true" />Saved</span> : who ? filledBy(who) : null
  if (covered) return <div className="tp-field" data-covered={k}><span>{label}</span><p className="r46-theirs"><Lock size={15} aria-hidden="true" />Filled in. You see it once {firstName(c.me.name)} shares it.</p></div>
  if (k === 'state') return <div className="tp-field"><span>{label}</span><Select label={label} placeholder="Pick your state" value={STATE_OPTIONS.find(s => s.label === have)?.value || ''} options={STATE_OPTIONS} onChange={x => keep(STATE_OPTIONS.find(s => s.value === x).label)} />{hint && <small>{hint}</small>}</div>
  return <Field label={label} hint={hint}><input className="tp-input" value={v} maxLength={160} autoComplete={c.by ? 'off' : auto} inputMode={k === 'phone' ? 'tel' : ['zip', 'npn'].includes(k) ? 'numeric' : undefined} type={k === 'email' ? 'email' : 'text'} onChange={e => setV(e.target.value)} onBlur={() => keep(v.trim())} data-f={k} /></Field>
}
function Share() {
  const { me, by, save } = useRecruit()
  return <div className="r46-share"><ul><li><b>Your leaders</b> at {me.team}, to help you</li><li><b>Eterna</b>, to set up your carrier contracts</li><li><b>VTR</b>, our bigger team, to register you</li></ul>
    {me.agreed_at ? <p className="r46-ok"><Check size={15} aria-hidden="true" />{by ? `${firstName(me.name)} said yes` : 'You said yes'} {dayDate(me.agreed_at)}</p> : by ? <Theirs what="say yes to this" /> : <button type="button" className="tp-primary fx-accent" onClick={() => save({ agree: true, words: agreeWords(me.team) }, 'Thanks. You’re set.')} data-agree>Yes, share my info with them</button>}
    <p className="r46-never"><Lock size={16} aria-hidden="true" /><span>We never ask for your Social Security number, birth date, bank details or passwords. If someone does, tell {me.leader}.</span></p></div>
}

// ── Pieces both builds place where they want ───────────────────────────────────────────────────────────────────────
export function HelpSheet({ open, onClose }) {
  const { me, by, save } = useRecruit(), [why, setWhy] = useState(''), [more, setMore] = useState('')
  const done = () => { onClose(); setWhy(''); setMore('') }
  return <Sheet open={open} onClose={done} title="What’s in the way?" sub={by ? 'This is what your recruit taps when they’re stuck.' : `${me.leader} gets this right away.`}
    footer={<button type="button" className="tp-primary fx-accent" disabled={!!by || !why || (why === 'Something else' && !more.trim())} onClick={async () => { if (await save({ stuck: [why === 'Something else' ? '' : why, more.trim()].filter(Boolean).join(': ') }, `Sent to ${me.leader}`) !== false) done() }} data-help-send>Send it</button>}>
    <div className="r46-why" role="radiogroup" aria-label="What’s in the way">{HELP.map(h => <button key={h} type="button" role="radio" aria-checked={why === h} onClick={() => setWhy(h)}>{h}</button>)}</div>
    <Field label={why === 'Something else' ? 'Tell us in your words' : 'Anything to add? (optional)'}><textarea className="tp-input" rows={2} maxLength={400} value={more} onChange={e => setMore(e.target.value)} /></Field>
  </Sheet>
}
export function LeaderCard({ children }) {
  const { me, help } = useRecruit()
  return <><div className="r46-leader"><Avatar name={me.leader} /><span><b>{me.leader}</b><small>Your leader</small></span>
    {me.leader_phone && <a className="r46-ic" href={`tel:${me.leader_phone.replace(/[^\d+]/g, '')}`} aria-label={`Call ${me.leader}`}><Phone size={17} /></a>}</div>{children}
    <button type="button" className="r46-help" onClick={help} data-help>I need help</button></>
}
export function Days() {
  const { me, rules } = useRecruit(), a = accessOf(me, rules)
  return <><ol className="r46-days">{twoWeeks(me, rules).map(d => <li key={d.n} className={`is-${d.state}`} aria-label={`Day ${d.n}: ${d.what}${d.state === 'done' ? ', checked in' : d.state === 'now' ? ', today' : ''}`} aria-current={d.state === 'now' ? 'date' : undefined}><b>{d.state === 'done' ? <Check size={14} aria-hidden="true" /> : d.n}</b><small>{d.what.replace(/^Chapters? /, 'Ch ')}</small></li>)}</ol>
    {a && <p className={`r46-access${a.warn ? ' is-warn' : ''}`}>{a.warn ? `${a.left} days left on your course. It closes ${dayDate(a.end)}.` : a.word}</p>}</>
}
export function Line({ onPick, on }) {
  const { t } = useRecruit()
  return <ol className="r46-stages">{t.view.stages.map((s, n) => <li key={s.key} className={`is-${s.state}${on === s.key ? ' is-on' : ''}`}><button type="button" onClick={() => onPick(s.key)} aria-label={`${s.label}, ${s.state === 'now' ? 'you’re here' : s.state}`} data-stage={s.key}><i>{s.state === 'done' ? <Check size={16} aria-hidden="true" /> : n + 1}</i><span>{s.label}</span></button></li>)}</ol>
}
export const News = () => useRecruit().news.length === 0 ? <p className="r46-q">Nothing new. Posts from your leaders show up here.</p> : <NewsList />
const NewsList = () => <ul className="r46-news">{useRecruit().news.map(n => <li key={n.id}><b>{n.title}</b><p>{n.body}</p><small>{firstName(n.by)}, {ago(n.at).toLowerCase()}</small></li>)}</ul>
export const Board = () => <ol className="r46-board">{useRecruit().board.map(r => <li key={r.id} className={r.me ? 'is-me' : ''}><em>{r.place}</em><b>{r.me ? 'You' : r.name}</b><span aria-hidden="true">{Array.from({ length: CHAPTERS }, (_, i) => <i key={i} className={i < r.done ? 'is-done' : ''} />)}</span><small>{r.done === CHAPTERS ? 'All 12 done' : `${r.done} done`}</small></li>)}</ol>
