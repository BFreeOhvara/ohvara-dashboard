import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Check, Copy, FileText, Lock, Mail, Phone, Plus, Trash2, Upload, X } from 'lucide-react'
import { Avatar, Drawer, Field, useNote } from './kit'
import { Select } from './Select'
import { BottomSheet } from './m/AppKit'
import { usePhone } from './m/phone'
import { STATE_OPTIONS, timeOptions } from './selectOptions'
import { dayList } from './days1244.js'
import { ago } from '../lib/team1120'
import { dayDate, stepIndex } from '../lib/tracker1223.js'
import { CHAPTERS, FILE_KINDS, RECORDINGS, RELEASE, TERMINATION, agreeWords, bringList, chaptersDone, dayTime, firstName, groupMessage, hasNpn, insuranceMail, lastMonths, lastWord, listItem, liveSessions, messageReady, oldContracts, releaseWord } from '../lib/path1234.js'
import { SAID, accessOf, checkedToday, canStart, planDay, planRules, todayWords, twoWeeks } from '../lib/plan1246.js'
import { needsFor } from '../lib/need1300.js'
import { MUST, infoScreens, openScreens, screenWords } from '../lib/way1300.js'
import { sure } from '../lib/licensed1278.js'
import { GROUPS, filledBy, firstScreen, groupsOf, screenNo, telOf, upAlready, useRecruit, whoHas } from './recruitCtx1246.js'
import { Answers as OwnAnswers, Saved as OwnSaved } from './Own1245'
import { doneForThem } from '../lib/forms1239.js'
import { DoneForYou, SentForYou, TheirForms } from './RecruitForms1239'
import { Answer, Carriers, MyMail, NeedLinks, Out, PickStates, StuckNow, Turn } from './Parts1300'
import { howKnown } from '../lib/packet1301.js'
import { FixNow } from './Packet1301'
import './recruit1246.css'
// P1301: how we know a step is done. "From Eterna, Dec 30", "You said so", "Marcus said so". i = one step of theirs, d = its tick.
const knownOf = (c, i, d) => howKnown(c.me, i.tk || i.key, c.rules, { you: !c.by, tick: d })

// P1246 — what the desktop and the phone build of the recruit portal share: the one thing to do, a step, the questions and
// the sheets. The layouts are each their own (Recruit1246.jsx, m/MRecruit1246.jsx).
// me = the recruit. by = the leader's first name while a leader has it open; everything they fill in carries it, and signing,
// agreeing and sharing stay his.
const ELSE = 'Something else'
const HELP = ['I can’t get into the course', 'A chapter isn’t making sense', 'No test dates near me', 'Money is tight right now', 'I ran out of time this week', ELSE]
// P1300: somebody with a license has other things in the way.
const helpFor = (me, rules) => (me.path !== 'licensed' && !me.way ? HELP : rules?.eterna === false ? ['I can’t find the email about a contract', 'A carrier said no', 'I don’t know what to do next', 'I ran out of time this week', ELSE]
  : ['I can’t find the email from Eterna or SureLC', 'I can’t get into Eterna or the Academy', 'A carrier said no', 'I don’t know what to do next', 'I ran out of time this week', ELSE])
const ONLY_THEM = ['contracts', 'expectations', 'old_contracts', 'eterna_form', 'eterna_sign'] // signing, and what goes on Eterna's own page

export function Sheet({ open, onClose, title, sub, children, footer }) {
  const phone = usePhone()
  if (!phone) return <Drawer open={open} onClose={onClose} title={title} sub={sub} footer={footer}>{children}</Drawer>
  return <BottomSheet open={open} onClose={onClose} label={title}><div className="r46-sheet"><h2>{title}</h2>{sub && <p className="r46-q">{sub}</p>}{children}{footer && <div className="r46-sheet-f">{footer}</div>}</div></BottomSheet>
}

// ── The one thing ──────────────────────────────────────────────────────────────────────────────────────────────────
// The only place on the Today screen that says what to do.
export function Now({ last = null }) { // last (P1300) = said in place of today's step: the agent's first call and first sale
  const c = useRecruit()
  // P1245: what the email or the leader's list is waiting on goes first, unless it's the very thing the page already asks.
  const ask = !c.by && c.own?.ask, same = ask && c.t.kind === 'result' && ask.kind === 'result'
  return <>{!c.by && c.own?.last && <div className="r46-undo"><OwnSaved said={c.own.last.said} onUndo={() => c.save({ own_undo: c.own.last.key }, 'Put back')} /></div>}
    {!c.by && c.mail && <ConfirmMail key={c.mail.to} {...c.mail} />}<FixNow /><Answer /><StuckNow />{!c.mail && <MyMail />}
    {ask && !same ? <One kicker="Quick question" title={ask.text} kind="ask"><OwnAnswers key={ask.key} answers={ask.answers} first={c.pick} onPick={pick => c.save({ own: { key: ask.key, pick } })} /></One> : last || <Today />}</>
}
function Today() {
  const c = useRecruit(), { me, t } = c
  const [went, setWent] = useState(false) // they opened the course: ask when they come back
  const [asking, setAsking] = useState(null) // the step waiting for a date, a number or a file
  const w = todayWords(me, t, c.rules), n = t.next
  const said = checkedToday(me)
  const dayN = planDay(me), of = planRules(c.rules, me).days
  const day = dayN && dayN <= of ? `Day ${dayN} of ${of}` : null, big = !c.small, got = said?.said === 'finished'
  const course = (label = 'Open my course', main = true) => <Out className={main ? 'r46-go' : 'r46-alt'} href={c.course} onClick={() => setWent(true)} data-open-course>{label}</Out>

  if (t.kind === 'course' && !w.resting) return <One kicker={went ? 'Welcome back' : day} title={went ? 'How far did you get?' : w.title} line={went ? null : w.line} more={went ? null : w.time} kind="course">
    {went ? <CheckIn went onAgain={() => setWent(false)} /> : <>{course()}<CheckIn />{t.early && <Also list={[t.early]} word="Book it" />}</>}
  </One>
  if (t.kind === 'course') return <One done kicker={day} title={w.title} line={w.line} kind="rest">{course('Keep going', false)}<Streak />{t.early && <Also list={[t.early]} word="Book it" />}</One>
  // P1300: "Not today" is an answer, not a practice exam: it stays open, and it doesn't count as a day.
  if (t.kind === 'practice') return <One done={got} kicker={dayTime(t.at)} title={got ? 'Practice exam done' : w.title} line={got ? `${t.left} ${t.left === 1 ? 'day' : 'days'} to your test. Another one tomorrow.` : w.line} more={got ? null : said?.said === 'still' ? 'Not today is fine. It’s here if you change your mind.' : 'About an hour · in your XCEL course'} kind="practice">
    {course(got ? 'Take another' : 'Open my course', !got)}{got ? <Streak /> : <Answers list={[['finished', 'I took one'], ['still', 'Not today'], ['stuck', 'I’m stuck']]} onSay={c.say} />}</One>
  if (t.kind === 'testday') return <One kicker={dayTime(t.at)} title={w.title} line="You’re ready. Bring these:" kind="testday"><ul className="r46-bring">{bringList(me.st).map(b => <li key={b}><Check size={15} aria-hidden="true" />{b}</li>)}</ul></One>
  if (t.kind === 'result') return <One kicker={dayTime(t.at)} title={w.title} line={w.line} kind="result"><div className="r46-answers">
    <button type="button" className="is-main" onClick={() => c.save({ result: 'passed' }, 'You passed!')}>I passed</button><button type="button" onClick={() => c.save({ result: 'failed' }, `${me.leader} knows. Next is a new date.`)}>Not this time</button><button type="button" onClick={() => c.save({ result: 'no_show' }, 'Let’s get you a new date.')}>I didn’t take it</button></div></One>
  if (t.kind === 'wait') return <One kicker={c.where} title={w.title} line={w.line} kind="wait"><Also list={t.meanwhile} waiting />
    <button type="button" className="r46-text" onClick={() => setAsking(n)} data-have-npn>My license came back</button><Ask item={asking} onClose={() => setAsking(null)} /></One>
  // P1300: a contract waits for their signature: first on the page, whatever step they're on. held = only a carrier can finish it.
  if (t.kind === 'sign') return <One kicker={c.where} title={w.title} line={w.line} kind="sign"><Carriers only="sign" foot={false} /><Also list={t.meanwhile} waiting /></One>
  if (t.kind === 'held') return <One kicker={c.where} title={w.title} line={w.line} kind="held"><Also list={t.meanwhile} waiting /></One>
  if (t.kind === 'leader') { const ready = messageReady(me, c.rules); return <One kicker={c.where} title={w.title} line={`${w.line} ${n.does || ''}`} kind="leader">{c.by ? <Act item={n} hero /> : <>{!ready && !t.meanwhile.length && !n.links?.length && <p className="r46-calm">Nothing for you to do on this one.</p>}<NeedLinks i={n} first={big ? 'r46-go' : 'tp-primary fx-accent'} className={big ? 'r46-alt' : 'r46-soft'} /><Turn k={n.tk || n.key} quiet className={big ? 'r46-alt' : 'r46-soft'} /></>}<Also list={t.meanwhile} waiting />{ready && <GroupMessage p={me} />}</One> }
  if (t.kind === 'done') return <One done kicker="Every step" title={w.title} line={w.line} kind="done"><Turn k="agent" quiet className="r46-alt" /><GroupMessage p={me} /></One>
  if (t.kind === 'out') return <One title="This portal is closed" line={`If you want to come back, message ${me.leader}.`} kind="out" />
  // Any other step.
  const over = { info: ['Tell us about you', screenWords(infoScreens(me).length)], course_exam: ['Take the course exam', 'It’s in your XCEL course. Save the certificate when you pass.'], course_start: ['Start the course', ['It opens in a new tab. Come back here when you’re in.', needsFor('course_start', c.rules).say].filter(Boolean).join(' ')] }[n.key]
  const first = ['npn_issued', 'before'].includes(n.key) && me.path === 'licensed' && !me.agreed_at ? screenWords(openScreens(me).length) : null // P1300: what's ahead of somebody licensed on their first day
  return <One kicker={day && ['course_exam', 'exam_booked'].includes(n.key) ? `${day} · all 12 chapters done` : c.where} title={over?.[0] || w.title} line={over?.[1] || w.line} more={[w.late, n.ask, first].filter(Boolean).join(' ')} kind={n.key}><Act item={n} hero /><Src s={n.src} />{t.meanwhile?.length > 0 && <Also list={t.meanwhile} word="Start" />}{!me.dates.course_start && me.path !== 'licensed' && <HaveIt />}</One>
}
// P1278: they made this account from an invite and their email isn't confirmed yet. It never stops them.
function ConfirmMail({ to, send }) {
  const note = useNote(), [sent, setSent] = useState(false)
  const go = async () => { try { await send(); setSent(true) } catch (e) { note.bad(e.message) } }
  return <p className="r46-mail" data-confirm-mail><Mail size={17} aria-hidden="true" /><span>Confirm your email. We sent a link to <b>{to}</b>.</span><button type="button" className="r46-text" disabled={sent} onClick={go}>{sent ? 'Sent' : 'Send it again'}</button></p>
}
// P1278: "I already have my license", easy to find until the course starts (after that it's in My info): no course, straight to contracts. And back, until
// there's an NPN. Their leader can do the same from here. can_say = the question is on for their team.
function HaveIt() {
  const { me, by, save, agent } = useRecruit(), [open, setOpen] = useState(false), [busy, setBusy] = useState(false)
  const has = me.path === 'licensed', f = firstName(me.name), w = sure(!has)
  if (agent) return null // an agent changes that in Settings
  if (!me.can_say || hasNpn(me) || (me.covered || []).includes('npn') || (!has && stepIndex(me.step) >= stepIndex('npn'))) return null
  const go = async () => { setBusy(true); const ok = await save({ licensed: !has }, has ? 'Saved. The course is back.' : 'Saved. No course, straight to contracts.'); setBusy(false); if (ok) setOpen(false) }
  return <><button type="button" className="r46-text" onClick={() => setOpen(true)} data-have-license={has ? 'no' : 'yes'}>{has ? by ? `${f} isn’t licensed yet` : 'I’m not licensed yet' : by ? `${f} already has a license` : 'I already have my license'}</button>
    <Sheet open={open} onClose={() => !busy && setOpen(false)} title={by ? has ? `${f} isn’t licensed yet, right?` : `${f} is licensed, right?` : w.title}
      footer={<><button type="button" className="r46-soft" disabled={busy} onClick={() => setOpen(false)}>Go back</button><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={go} data-have-license-yes>{by ? has ? 'Right, not yet' : 'Yes, licensed' : w.go}</button></>}>
      <p className="r46-q">{has ? 'The course and the state test come back as the next steps.' : by ? `${f} skips the course and the test, and goes straight to the carrier contracts.` : 'You skip the course and the test, and go straight to your carrier contracts.'}</p></Sheet></>
}
// Small rows under the one thing: what can be done today too, or while somebody else has it. Each opens its step.
function Also({ list, waiting, word = 'Start' }) {
  const c = useRecruit()
  return list.length > 0 && <div className="r46-wait">{waiting && <p>Do {list.length === 1 ? 'this' : 'these two'} while you wait</p>}{list.map(i => <div key={i.key} data-meanwhile={i.key}><span><b>{i.label}</b><small>{i.does}</small></span><button type="button" className="r46-mini" onClick={() => c.look(i)}>{word}</button></div>)}</div>
}
// Where a price comes from, and the day it was read.
const Src = ({ s }) => (s ? <a className="r46-src" href={s.link} target="_blank" rel="noopener noreferrer">{s.word}</a> : null)
// small (P1300) = on an agent's Overview: the same thing to do, in today's card instead of the big one.
export function One({ kicker, title, line, more, children, kind, done }) {
  const { small, agent } = useRecruit()
  if (agent && kind !== 'ask') kicker = 'What’s next' // their five steps have other names than the portal's (way1300.js)
  if (small) return <div className="w13-one" data-one={kind}><small>{kicker}</small><h2>{title}</h2>{line && <p>{line}</p>}{more && <p>{more}</p>}<div className="w13-do">{children}</div></div>
  return <section className={`r46-one fx-tile is-fill is-${done ? 'green' : 'blue'}`} data-one={kind} aria-labelledby="r46-one">
    {kicker && <p className="r46-kick">{done && <Check size={15} aria-hidden="true" />}{kicker}</p>}<h2 id="r46-one">{title}</h2>{line && <p className="r46-line">{line}</p>}{more && <p className="r46-more">{more}</p>}
    <div className="r46-do">{children}</div></section>
}
const Answers = ({ list, onSay }) => <div className="r46-answers" role="group" aria-label="Check in">{list.map(([k, l], i) => <button key={k} type="button" className={i === 0 ? 'is-first' : ''} onClick={() => onSay(k)} data-say={k}>{l}</button>)}</div>
function Streak() { const n = useRecruit().run; return n > 1 ? <p className="r46-calm">{n} days in a row. See you tomorrow.</p> : <p className="r46-calm">See you tomorrow.</p> }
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
  const c = useRecruit(), [asking, setAsking] = useState(null), big = hero && !c.small
  const main = big ? 'r46-go' : 'tp-primary fx-accent', alt = big ? 'r46-alt' : 'r46-soft'
  if (c.by && ONLY_THEM.includes(item.key)) return <Theirs what={item.key === 'eterna_form' ? 'fill this in' : 'sign this'} />
  if (item.who === 'leader' && c.by) { const link = listItem(item)?.link; return <>{link && <Out className={main} href={link}>Open the form</Out>}<button type="button" className={link ? alt : main} onClick={() => c.save({ done: item.tk || item.key }, 'Done')} data-lead-done={item.key}>{item.key === 'cleared' ? `Clear ${firstName(c.me.name)} for calls` : 'Mark it done'}</button></> }
  // P1300: it waits for somebody else, and says so above. Contracts from Eterna tick themselves: the list is the step.
  if (item.list) return <Carriers />
  if (item.waits) return null
  if (item.who === 'leader') return <><NeedLinks i={item} first={item.daily || item.key === 'mocks' ? main : alt} className={alt} />{!item.daily && <Turn k={item.tk || item.key} quiet={hero} className={alt} />}</>
  if (item.key === 'headshot' && c.addFile) return <><AddFile kind="photo" small="A photo from your phone is fine." onPick={async f => { if (await c.addFile('Headshot', f) !== false) await c.save({ done: 'headshot' }, 'Got it. Your team sees it.') }} /><button type="button" className={alt} onClick={() => c.save({ done: 'headshot' }, 'Done')} data-step-done="headshot">I sent it</button></>
  const ours = !c.by && doneForThem(c.me, item.tk, c.rules) // P1239: they said yes, so we send it
  if (ours) return <><DoneForYou ours={ours} hero={big} /><button type="button" className={alt} onClick={() => setAsking(item)} data-step-done={item.key}>I sent it myself</button><Ask item={asking} onClose={() => setAsking(null)} /></>
  if (item.recs) return <Recs hero={big} />
  if (item.key === 'exam_passed') return <p className="r46-calm">After the test, Today asks how it went.</p>
  if (item.key === 'chapters') return <Out className={main} href={c.course} data-open-course>Open my course</Out>
  const also = (item.also || []).map(l => <Out key={l.link} className={alt} href={l.link} data-also={item.key}>{l.word}</Out>) // P1301: the other page for the same step
  if (['info', 'before', 'profile', 'new_email'].includes(item.key)) return <><button type="button" className={main} onClick={() => c.go('info', { info: firstScreen(c.me), before: 'before', profile: 'live', new_email: 'reach' }[item.key])} data-step-go={item.key}>{item.button}</button>{also}</>
  const out = ['course_start', 'course_exam'].includes(item.key) ? { link: c.course, word: 'Open my course' } : item.book || (item.link ? { link: item.link, word: `Open ${item.linkWord}` } : null)
  const tap = () => (item.date || item.up || item.picks || item.key === 'npn_issued' ? setAsking(item) : c.save({ done: item.key }, 'Done'))
  return <>
    {out && <Out className={main} href={out.link}>{out.word}</Out>}
    <NeedLinks i={item} first={out ? alt : main} className={alt} />{also}
    <button type="button" className={out || item.links?.length ? alt : main} onClick={tap} data-step-done={item.key}>{item.button || 'I did it'}</button>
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
  const [day, setDay] = useState(''), [time, setTime] = useState(''), [typed, setNpn] = useState(null), [file, setFile] = useState(null), [picked, setPicked] = useState(null)
  // P1300: picks = the states they have by now, with what we know already on. pair = their license number and the states, on one screen.
  const isNpn = item?.key === 'npn_issued', picks = !!(item?.picks || item?.pair), npn = typed ?? (item?.pair && (c.me.info.npn || c.me.npn) || ''), states = picked ?? (c.me.states?.length ? c.me.states : c.me.st ? [c.me.st] : [])
  const sessions = item?.session ? liveSessions(item.session, undefined, (c.by && c.me.tz) || undefined, 6, c.by ? firstName(c.me.name) : 'you') : null
  const why = isNpn && !/^\d{5,10}$/.test(npn) ? 'An NPN is 5 to 10 digits.' : picks && !states.length ? 'Pick at least one state.' : item?.date && !sessions ? !day ? 'Pick the day.' : !time ? 'Add a time too.' : '' : item?.date && !day ? 'Pick one.' : ''
  const after = item?.pair && !c.by && !c.me.agreed_at ? groupsOf(c.me).find(g => g.key === (c.me.before ? firstScreen(c.me) : 'before')) : null // the first of their short screens leads to the next one, like the others do
  const send = async () => {
    if (file && await c.addFile(item.up, file) === false) return
    if (await c.save({ done: item.key, ...(isNpn ? { info: { npn } } : item.date ? { date: `${day}T${time}` } : null), ...(picks ? { states } : null) }, 'Saved') === false) return
    onClose(); if (after) c.go('info', after.key)
  }
  return <Sheet open={!!item} onClose={onClose} title={item?.pair ? 'Your license' : isNpn ? 'What’s your NPN?' : picks ? 'Which states do you have?' : sessions ? (item.session === 'orientation' ? 'Which week?' : 'Which session?') : item?.date ? 'When is it?' : 'Got your proof?'} sub={isNpn ? item.pair ? 'Your agent number. It’s on your license.' : 'It’s your agent number, on your new license.' : item?.label}
    footer={<><button type="button" className="tp-primary fx-accent" disabled={!!why} onClick={send} data-ask-save>{after ? `Next: ${after.label.toLowerCase()}` : 'Save'}</button>{why && <small className="r46-q" data-why>{why}</small>}</>}>
    <div className="r46-form">
      {isNpn && <Field label="NPN"><input className="tp-input" inputMode="numeric" maxLength={10} value={npn} onChange={e => setNpn(e.target.value.replace(/\D/g, ''))} data-npn /></Field>}
      {picks && <PickStates value={states} onChange={setPicked} from={item.pair ? [] : item.from} />}
      {item?.date && (sessions ? <Select label={item.session === 'orientation' ? 'It starts' : 'Session'} placeholder="Pick one" value={day && `${day}T${time}`} search={false} options={sessions} onChange={v => { const [d, h] = v.split('T'); setDay(d); setTime(h) }} />
        : <div className="r46-two"><Select label="Day" placeholder="Day" value={day} options={dayList(true)} search={false} onChange={setDay} /><Select label="Time" placeholder="Time" value={time} options={timeOptions(7, 20)} search={false} onChange={setTime} /></div>)}
      {item?.up && c.addFile && <AddFile kind={item.up} name={file?.name} onPick={setFile} />}
    </div>
  </Sheet>
}
// What is it, then the file. The recruit's own page and the leader's panel both use it.
export function NewFile({ onAdd, busy }) {
  const [kind, setKind] = useState(''), [on, setOn] = useState(false)
  const pick = async f => { setOn(true); if (await onAdd(kind, f) !== false) setKind(''); setOn(false) }
  return <div className="r46-newfile" data-new-file><Select label="What is it?" placeholder="Add a file: what is it?" value={kind} search={false} options={FILE_KINDS.map(k => ({ value: k, label: k === 'Other' ? 'Something else' : k }))} onChange={setKind} />
    {kind && (on || busy ? <p className="r46-q" role="status">Adding it…</p> : <AddFile kind={kind === 'Other' ? 'file' : kind} onPick={pick} />)}<p className="r46-q">Never a photo of a license or an ID.</p></div>
}
export function AddFile({ kind, name, small, onPick }) {
  return <label className="r46-file"><Upload size={17} aria-hidden="true" /><span><b>{name || `Add the ${/^[A-Z]{2}|&/.test(kind) ? kind : kind.toLowerCase()}`}</b><small>{name ? 'Ready to save' : small || 'A photo or a PDF. You can add it later.'}</small></span><input type="file" accept="image/*,application/pdf" onChange={e => e.target.files[0] && onPick(e.target.files[0])} /></label>
}

// ── A step in a stage ──────────────────────────────────────────────────────────────────────────────────────────────
export function Step({ i }) {
  const c = useRecruit(), { me, t } = c
  const early = canStart(me, i, t.next, !!c.by), open = i.state === 'now' || early
  const d = me.done[i.key] || me.done[i.tk]
  return <li className={`r46-step is-${i.state}${early ? ' is-early' : ''}`} data-step={i.key} aria-current={i.state === 'now' ? 'step' : undefined}>
    <i className="r46-dot" aria-hidden="true">{i.state === 'done' && <Check size={13} />}</i>
    <div><b>{i.label}</b>
      {i.state === 'done' ? <small>{[i.key === 'chapters' ? 'All 12 done' : 'Done', knownOf(c, i, d)].filter(Boolean).join(' · ')}<SentForYou tk={i.tk} /></small>
        : <>{i.why && <p className="pk-again" data-open-again>{i.why}</p>}<p>{i.key === 'chapters' ? `${chaptersDone(me.course)} of ${CHAPTERS} done. ${i.does}` : i.does}{i.ask ? ` ${i.ask}` : ''}</p>{i.code && open && <p>Code: <b>{i.code}</b></p>}</>}
      {i.state !== 'done' && <Src s={i.src} />}{open && <div className="r46-acts"><Act item={i} /></div>}{i.key === 'cleared' && messageReady(me, c.rules) && <GroupMessage p={me} />}</div>
    {i.state !== 'done' && <em>{early ? 'You can start now' : i.state === 'now' ? 'You’re here' : 'Later'}</em>}
  </li>
}

// ── My info: a few questions at a time ─────────────────────────────────────────────────────────────────────────────
// P1300: Next is never gray. It waits for what was just typed, and when a box that a later step needs is empty it says which one and puts them in it.
export function Group({ g, onNext, next, onDone }) {
  const c = useRecruit(), { me, by } = c, root = useRef(null), boxes = useRef({}), [miss, setMiss] = useState(null), [busy, setBusy] = useState(false)
  const no = by ? '' : screenNo(g, me), mail = g.key === 'reach' && !by && !me.agreed_at ? c.known.email ? 'This is the email you sign in with. Change it if your carriers have another one.' : me.path === 'licensed' ? '' : `No email for insurance yet? Make a free one at gmail.com, like ${insuranceMail(me.name, c.rules?.eterna !== false)}. We send a link there, so we know it’s yours.` : ''
  const onwards = async () => {
    const all = (g.f || []).map(([k]) => boxes.current[k]).filter(Boolean), empty = !by && (MUST[g.key] || []).find(k => boxes.current[k] && !boxes.current[k].value())
    if (empty) { setMiss(empty); const el = root.current?.querySelector(`[data-f="${empty}"]`); (el?.matches('input') ? el : el?.querySelector('button, input'))?.focus(); return }
    setBusy(true); const ok = await Promise.all(all.map(b => b.save())); setBusy(false)
    if (!ok.includes(false)) onNext()
  }
  return <div className="r46-group" data-group={g.key} ref={root}>
    {no && <p className="r46-no" data-screen={no}>{no}</p>}<h2>{g.ask}</h2>{g.sub && <p className="r46-q">{g.sub}</p>}
    {g.f && <div className="r46-fields">{g.f.map(([k, label, auto]) => <Saved key={k} ref={b => { boxes.current[k] = b }} k={k} label={label} auto={auto} miss={miss === k} onType={() => setMiss(null)} />)}</div>}
    {mail && <p className="r46-q" data-mail-how>{mail}</p>}
    {g.key === 'work' && <HaveIt />}
    {g.key === 'before' && <Before key={me.before?.at || 'new'} />}
    {g.key === 'share' && <Share />}{g.key === 'forms' && <TheirForms />}
    {g.key === 'files' && <><ul className="r46-files">{me.files.map(f => <li key={f.id}><FileText size={18} aria-hidden="true" /><span><b>{f.kind}</b><small>{f.by ? `${firstName(f.by)} added this` : 'Added'} {dayDate(f.at)}</small></span>{c.openFile && <button type="button" className="r46-mini" onClick={() => c.openFile(f)}>Open</button>}</li>)}</ul>{c.addFile && <NewFile onAdd={c.addFile} />}</>}
    {g.key === 'remind' && <div className="r46-remind"><p>{me.path === 'licensed' ? 'One email a day at most, and only when something is waiting for you.' : 'One email at 7 PM, only on days you haven’t checked in.'}</p><button type="button" className="tp-btn ov-ghost" onClick={() => c.save({ reminders: me.reminders === false }, me.reminders === false ? 'Reminders are on' : 'Reminders are off')}>{me.reminders === false ? 'Turn them on' : 'Turn them off'}</button></div>}
    {next ? <button type="button" className="tp-primary fx-accent r46-next" disabled={busy} onClick={onwards} data-next={next.key}>Next: {next.label.toLowerCase()}</button>
      : onDone && !by && g.key === 'share' && me.agreed_at && <button type="button" className="tp-primary fx-accent r46-next" onClick={onDone} data-next="done">Done, what’s next?</button>}
    {g.f && <p className="r46-q">{by ? `Saves as you type. ${firstName(me.name)} sees that you filled it in.` : 'Saves as you go.'}</p>}
  </div>
}
function Saved({ k, label, auto, miss, onType, ref }) {
  const c = useRecruit(), have = c.me.info[k] || ''
  const [v, setV] = useState(have), [ok, setOk] = useState(false), t = useRef(0), last = useRef({ v: c.known[k] ? '' : have, p: null }) // what we sent last. Filled in for them (known) = not sent yet.
  useEffect(() => () => clearTimeout(t.current), [])
  const covered = (c.me.covered || []).includes(k) // a leader is looking, and it isn't shared yet
  const keep = x => {
    const was = last.current
    if (x === was.v) return was.p || Promise.resolve(true)
    const p = Promise.resolve(c.save({ info: { [k]: x } })).then(y => { if (y === false) { last.current = { v: was.v, p: null }; return false } setOk(true); clearTimeout(t.current); t.current = setTimeout(() => setOk(false), 1800); return true })
    last.current = { v: x, p }
    return p
  }
  useImperativeHandle(ref, () => (covered ? null : k === 'state' ? { value: () => last.current.v || have, save: () => keep(last.current.v || have) } : { value: () => v.trim(), save: () => keep(v.trim()) })) // for Next
  const who = c.me.info_by?.[k]
  const hint = miss ? <span className="r46-err" role="alert">We need this one.</span> : ok ? <span className="r46-ok"><Check size={13} aria-hidden="true" />Saved</span> : who ? filledBy(who) : null
  if (covered) return <div className="tp-field" data-covered={k}><span>{label}</span><p className="r46-theirs"><Lock size={15} aria-hidden="true" />Filled in. You see it once {firstName(c.me.name)} shares it.</p></div>
  if (k === 'state') return <div className="tp-field" data-f="state"><span>{label}</span><Select label={label} placeholder="Pick your state" value={STATE_OPTIONS.find(s => s.label === have)?.value || ''} options={STATE_OPTIONS} onChange={x => { onType?.(); keep(STATE_OPTIONS.find(s => s.value === x).label) }} />{hint && <small>{hint}</small>}</div>
  return <Field label={label} hint={hint}><input className="tp-input" value={v} maxLength={160} autoComplete={c.by ? 'off' : auto} inputMode={k === 'phone' ? 'tel' : ['zip', 'npn'].includes(k) ? 'numeric' : undefined} type={k === 'email' ? 'email' : 'text'} onChange={e => { setV(e.target.value); onType?.() }} onBlur={() => keep(v.trim())} data-f={k} /></Field>
}
// ── Their last agency: one yes or no, and only a yes asks for more ──
const EMPTY = { name: '', number: '', last: '' }
const Pills = ({ label, list, value, onPick }) => <div className="r46-pills" role="radiogroup" aria-label={label}>{list.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onPick(k)} data-pick={k}>{l}</button>)}</div>
function Before() {
  const c = useRecruit(), { me, by } = c, b = me.before || {}
  const [had, setHad] = useState(b.had ? 'yes' : b.had === false ? 'no' : null), [agency, setAgency] = useState(b.agency || ''), [release, setRelease] = useState(b.release || '')
  const [list, setList] = useState(b.carriers?.length ? b.carriers : [EMPTY]), [busy, setBusy] = useState(false), [months] = useState(() => lastMonths())
  if (b.covered) return <p className="r46-theirs" data-covered="before"><Lock size={15} aria-hidden="true" />Answered. You see it once {firstName(me.name)} shares it.</p>
  const send = async (x, said) => { setBusy(true); await c.save({ before: x }, said); setBusy(false) }
  const put = (n, x) => setList(l => l.map((r, i) => (i === n ? { ...r, ...x } : r)))
  const used = list.filter(r => r.name.trim() || r.number.trim() || r.last), half = used.some(r => r.name.trim().length < 2 || !r.last)
  const why = agency.trim().length < 2 ? 'Add the agency’s name.' : half ? 'Each carrier needs a name and when you last sent it business.' : !release ? 'Pick if you can get a release.' : ''
  return <div className="r46-before" data-before>
    <Pills label="Were you with another agency?" list={[['yes', 'Yes'], ['no', 'No']]} value={had} onPick={k => { setHad(k); if (k === 'no' && b.had !== false) send({ had: false }, 'Saved') }} />
    {had === 'no' && <p className="r46-ok"><Check size={15} aria-hidden="true" />That’s all we need here.</p>}
    {had === 'yes' && <>
      <Field label="Agency name"><input className="tp-input" value={agency} maxLength={120} onChange={e => setAgency(e.target.value)} data-agency /></Field>
      <div className="r46-cars"><b>Carriers you’re contracted with</b><p className="r46-q">Leave this blank if you have none. Your writing number is on your old contract emails. Skip it if you can’t find it.</p>
        {list.map((r, n) => <div key={n} className="r46-car" role="group" aria-label={`Carrier ${n + 1}`} data-car={n}>
          <Field label="Carrier"><input className="tp-input" value={r.name} maxLength={80} onChange={e => put(n, { name: e.target.value })} data-car-name /></Field>
          <Field label="Writing number (optional)"><input className="tp-input" value={r.number} maxLength={40} autoComplete="off" onChange={e => put(n, { number: e.target.value })} data-car-number /></Field>
          <div className="tp-field"><span>Last sent them business</span><Select label={`Last business with ${r.name || `carrier ${n + 1}`}`} placeholder="Pick a month" value={r.last} options={months.some(m => m.value === r.last) || !r.last ? months : [{ value: r.last, label: lastWord(r.last) }, ...months]} onChange={last => put(n, { last })} /></div>
          {list.length > 1 && <button type="button" className="r46-x" onClick={() => setList(l => l.filter((_, i) => i !== n))} aria-label={`Remove ${r.name || `carrier ${n + 1}`}`}><X size={17} aria-hidden="true" /></button>}</div>)}
        {list.length < 40 && <button type="button" className="r46-soft" onClick={() => setList(l => [...l, EMPTY])} data-car-add><Plus size={16} aria-hidden="true" />Add another carrier</button>}</div>
      <div className="tp-field"><span>Can you get a release from them?</span><p className="r46-q">With a release, you can move over without ending your contracts first.</p><Pills label="Can you get a release?" list={RELEASE} value={release} onPick={setRelease} /></div>
      {oldContracts({ had: true, release, carriers: used }) && <Terminate release={release} eterna={c.rules?.eterna !== false} />}
      <button type="button" className="tp-primary fx-accent r46-next" disabled={busy || !!why} onClick={() => send({ had: true, agency: agency.trim(), release, carriers: used.map(r => ({ name: r.name.trim(), number: r.number.trim(), last: r.last })) }, 'Saved')} data-before-save>Save</button>
      {why && <p className="r46-q" data-why>{why}</p>}</>}
    {b.by && <p className="r46-q">{filledBy(b.by)}</p>}
    <p className="r46-q">{by ? `${firstName(me.name)} sees that you filled it in.` : `${me.leader} sees this once you share your info.`} Never a Social Security number.</p>
  </div>
}
// The form is Eterna's. A team without Eterna hears what has to happen, without it.
export const Terminate = ({ release, eterna = true }) => <div className="r46-note" data-terminate><p>{release === 'unsure' ? `Ask your old agency first. If they say no, ${eterna ? 'end your old contracts with this form' : 'your old contracts have to end first'}.` : `Without a release, your old contracts have to end first.${eterna ? ' There’s a form for it.' : ''}`}</p>{eterna && <Out className="r46-soft" href={TERMINATION}>Open the form</Out>}</div>
// What a leader reads on their page.
export function BeforeCard({ b, first, rules }) {
  if (!b) return null
  return <div className="l46-card" data-before-card><b>{b.had ? `Came from ${b.agency}` : 'No agency before this one'}</b>
    {b.had && <><p>{releaseWord(b)}{b.by ? `. ${filledBy(b.by)}.` : ''}</p>{b.carriers.length > 0 ? <ul>{b.carriers.map((c, n) => <li key={n}><span>{c.name}{c.number && <em>{c.number}</em>}</span><small>{c.last === 'never' || c.last === 'unsure' ? lastWord(c.last).replace(/^./, x => x.toUpperCase()) : `Last sent ${lastWord(c.last)}`}</small></li>)}</ul> : <p>No carriers yet.</p>}
      {oldContracts(b) && <p>{first} may need to end these contracts first.{rules?.eterna !== false && <> <a href={TERMINATION} target="_blank" rel="noopener noreferrer">Eterna’s form</a></>}</p>}</>}</div>
}

// ── "Onboarding complete": ready to paste into the VTR group. They can fix a line first. ──
// P1300: only on their own page, with the group's name and link once their leader filled those in.
export function GroupMessage({ p }) {
  const note = useNote(), [t, setT] = useState(() => groupMessage(p)), need = needsFor('message', useRecruit().rules)
  const copy = async () => { try { await navigator.clipboard.writeText(t); note('Copied. Paste it in the VTR group.') } catch { note.bad('Couldn’t copy. Press and hold the words to copy them.') } }
  return <div className="r46-msg" data-group-message><b>Send this to {need.say || 'the VTR group'}</b><p>Check your states and your SureLC line, copy it, then paste it in the group.</p>
    <textarea className="tp-input" rows={7} value={t} maxLength={900} aria-label="Onboarding complete message" onChange={e => setT(e.target.value)} /><button type="button" className="r46-mini" onClick={copy} data-copy-message><Copy size={16} aria-hidden="true" />Copy message</button><NeedLinks i={need} className="r46-mini" /><p>VTR’s welcome email often lands in spam, so look there too.</p></div>
}

// ── Delete my account: type DELETE, like every other account ──
// other (P1264) = this sign-in's portal is under their other email now: only this sign-in goes, and what came from it.
export function DeleteMe({ open, onClose, team, leader, other, onDelete }) {
  const [v, setV] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const close = () => { if (busy) return; setV(''); setErr(''); onClose() }
  const go = async () => { setBusy(true); setErr(''); try { await onDelete('DELETE') } catch (e) { setErr(e.message); setBusy(false) } }
  return <Sheet open={open} onClose={close} title="Delete my account" sub="This can’t be undone."
    footer={<><button type="button" className="r46-soft" disabled={busy} onClick={close}>Keep my account</button><button type="button" className="r46-del" disabled={busy || v.trim() !== 'DELETE'} onClick={go} data-delete-yes><Trash2 size={16} aria-hidden="true" />{busy ? 'Deleting…' : 'Delete my account'}</button></>}>
    <div className="r46-gone" data-delete-me={other === 'new' ? 'new' : other ? 'other' : 'all'}>{other === 'new' ? <div><b>What goes away</b><ul><li>Your sign-in, name, phone and email</li><li>The call you booked, if you booked one</li></ul></div>   /* P1278: they never had a portal */
      : other ? <><div><b>What goes away</b><ul><li>This sign-in and every link we emailed it</li>{leader && <li>What you filled in, answered and added with it</li>}</ul></div>
      <div><b>What stays</b><ul><li>{leader ? 'Your portal, with everything from your other email' : 'Your portal, if you have one with another email'}</li></ul></div>
      <p className="r46-q">To delete that too, sign in with your other email and delete your account there.</p></>
      : <><div><b>What goes away</b><ul><li>Your sign-in and every link we emailed you</li><li>Your phone, email, address and NPN</li><li>Your steps, chapters, check-ins and dates</li><li>Your files, and any your leader added for you</li><li>What you told us about your last agency</li></ul></div>
      <div><b>What stays</b><ul><li>Your name on {team ? `${team}’s` : 'the team’s'} list, as someone who left</li><li>Notes your leaders wrote themselves</li><li>If you applied on the team’s site, that application</li></ul></div>
      <p className="r46-q">Your XCEL course, licenses and contracts aren’t ours, so nothing happens to them. You can come back later if {leader || 'your leader'} sends a new link.</p></>}
      <Field label="Type DELETE to confirm"><input className="tp-input" value={v} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={busy} onChange={e => { setErr(''); setV(e.target.value) }} data-delete-word /></Field>
      {err && <p role="alert" className="r46-err">{err}</p>}</div></Sheet>
}
const BOX = Object.fromEntries(GROUPS.flatMap(g => (g.f || []).map(([k, l]) => [k, k === 'zip' ? 'ZIP code' : l.toLowerCase()])))
function Share() {
  const { me, by, save, go, rules, known } = useRecruit(), eterna = rules?.eterna !== false
  const open = by || me.agreed_at ? null : infoScreens(me).find(k => MUST[k]), miss = open && MUST[open].filter(k => !me.info[k]) // P1300: what's missing comes first, with a button to it
  return <div className="r46-share"><ul><li><b>Your leaders</b> at {me.team}, to help you</li>{eterna && <><li><b>Eterna</b>, to set up your carrier contracts</li><li><b>VTR</b>, our bigger team, to register you</li></>}</ul>
    {open ? <div className="r46-note" data-share-first={open}><p>First we need your {miss.map(k => BOX[k]).join(miss.length > 2 ? ', ' : ' and ')}.</p><button type="button" className="tp-primary fx-accent" onClick={() => go('info', open)}>Add {miss.length > 1 ? 'them' : 'it'}</button></div>
      : me.agreed_at ? <p className="r46-ok"><Check size={15} aria-hidden="true" />{by ? `${firstName(me.name)} said yes` : 'You said yes'} {dayDate(me.agreed_at)}</p> : by ? <Theirs what="say yes to this" /> : <button type="button" className="tp-primary fx-accent" onClick={() => save({ agree: true, words: agreeWords(me.team, eterna), ...(Object.keys(known).length ? { info: known } : null) }, 'Thanks. You’re set.')} data-agree>Yes, share my info with them</button>}
    <p className="r46-never"><Lock size={16} aria-hidden="true" /><span>We never ask for your Social Security number, birth date, bank details or passwords. If someone does, tell {me.leader}.</span></p></div>
}

// ── Pieces both builds place where they want ───────────────────────────────────────────────────────────────────────
// open = 'stuck' (P1300): they tapped "I'm stuck", so their leader has it already, with what it's about; here they can say more. Once it's sent it says
// who has it and how to call them, and it stays on top of their page until somebody answers (StuckNow).
export function HelpSheet({ open, onClose }) {
  const { me, by, save, rules } = useRecruit(), [why, setWhy] = useState(''), [more, setMore] = useState(''), [sent, setSent] = useState(false), who = whoHas(me), told = open === 'stuck' && !by
  const done = () => { onClose(); setWhy(''); setMore(''); setSent(false) }
  const send = async () => { if (await save({ stuck: [why === ELSE ? '' : why, more.trim()].filter(Boolean).join('. ') }) !== false) setSent(true) }
  const call = !by && me.leader_phone && <a className="r46-soft r46-call" href={telOf(me.leader_phone)} data-help-call><Phone size={16} aria-hidden="true" />Call {firstName(me.leader)}</a>
  if (sent) return <Sheet open={open} onClose={done} title={`${who} has it`} sub="It stays on top of your page until you get an answer." footer={<>{call}<button type="button" className="tp-primary fx-accent" onClick={done} data-help-done>Done</button></>}>{null}</Sheet>
  return <Sheet open={!!open} onClose={done} title={told ? `${who} knows you’re stuck` : 'What’s in the way?'} sub={by ? 'This is what your recruit taps when they’re stuck.' : told ? 'Want to say what it is? It helps them answer.' : `${who} gets this right away.`}
    footer={<>{call}<button type="button" className="tp-primary fx-accent" disabled={!!by || !why || (why === ELSE && !more.trim())} onClick={send} data-help-send>Send it</button></>}>
    <div className="r46-why" role="radiogroup" aria-label="What’s in the way">{helpFor(me, rules).map(h => <button key={h} type="button" role="radio" aria-checked={why === h} onClick={() => setWhy(h)}>{h}</button>)}</div>
    <Field label={why === ELSE ? 'Tell us in your words' : 'Anything to add? (optional)'}><textarea className="tp-input" rows={2} maxLength={400} value={more} onChange={e => setMore(e.target.value)} /></Field>
  </Sheet>
}
// Their carriers, four of them, and all of them in a sheet.
export function CarriersBox({ max = 4 }) {
  const c = useRecruit(), [all, setAll] = useState(false)
  return <><Carriers max={max} skip={upAlready(c)} onAll={() => setAll(true)} /><Sheet open={all} onClose={() => setAll(false)} title="Your carriers"><Carriers /></Sheet></>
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
