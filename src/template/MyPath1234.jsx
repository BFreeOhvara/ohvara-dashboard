import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Copy, Download, ExternalLink, Flame, LifeBuoy, Lock, Paperclip, Trophy } from 'lucide-react'
import { Drawer, Field, useNote } from './kit'
import { Select } from './Select'
import { timeOptions } from './selectOptions'
import { US_STATES } from '../lib/usStates'
import { dayDate } from '../lib/tracker1223.js'
import { CHAPTERS, FORM, NEVER, agreeWords, board, bringList, chapterBlocks, chaptersDone, completeMessage, countdown, currentChapter, dayTime, firstName, paceLine, pathView, testQuestion } from '../lib/path1234.js'
import LOGO from '../assets/sig-logo.png'
import './path1234.css'

// P1234 (Brayden, Dec 22) — My Path: the recruit's own page. One next step, one button, the countdown, then the whole
// path so nothing is a surprise. Opens from their private link (pages/PathLink.jsx) or on samples (PathPreview1234.jsx).
// api = { save(change), addFile(kind, file), openFile(file) }; each throws with words the recruit can read.
// It never shows other recruits (only the board's first name, initial and chapter), money the team makes, or notes.

const pad = n => String(n).padStart(2, '0')
const DAYS = Array.from({ length: 60 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); const value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; return { value, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayDate(value) } })
const STUCK = ['I can’t get into the course', 'A chapter isn’t making sense', 'No test dates near me', 'Money is tight right now', 'I ran out of time this week', 'Something else']

export default function MyPath({ me, rules, group = [], costs = [], api, sheet: first = null }) {
  const note = useNote()
  const [sheet, setSheet] = useState(first)
  const [win, setWin] = useState(null)
  const [busy, setBusy] = useState(false)
  const want = useRef(''); const pick = useRef(null)
  if (me.out) return <Goodbye me={me} />
  const v = pathView(me)
  const cd = countdown(me, rules)
  const asking = testQuestion(me)
  const test = !asking && (me.step === 'exam' ? me.dates?.exam_at : me.step === 'studying' ? me.dates?.retake_at : null)
  const mine = board([...group, me], me.id)
  const spot = mine.find(r => r.me)
  const studying = me.step === 'studying' && !!me.course && !me.dates?.exam_result
  // true = saved. One at a time, so a double tap can't finish two chapters.
  const act = async f => {
    if (busy) return false
    setBusy(true)
    try { await f(); return true } catch (e) { note(e?.message || 'That didn’t save. Try again.'); return false } finally { setBusy(false) }
  }
  const save = async (c, said) => { const ok = await act(() => api.save(c)); if (ok && said) setWin(said); return ok }
  const add = kind => { want.current = kind; pick.current?.click() }
  const picked = async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f && await act(() => api.addFile(want.current, f))) note(`${want.current} added`) }
  const close = () => setSheet(null)
  return (
    <div className="p34" data-my-path={me.id} aria-busy={busy}>
      <header className="p34-top">
        <img src={LOGO} alt={me.team} />
        {me.streak > 1 && <span className="p34-streak"><Flame size={16} aria-hidden="true" /><b>{me.streak}</b> days in a row</span>}
      </header>
      <h1>{v.next ? `Hi ${firstName(me.name)}` : `You made it, ${firstName(me.name)}`}</h1>

      {cd && <section className="p34-count" aria-label="Countdown">
        {cd.n != null && <b>{cd.n}</b>}
        <p><strong>{cd.text}</strong><span>{cd.sub}</span></p>
      </section>}

      {win ? <Win said={win} next={v.next} onGo={() => setWin(null)} />
        : asking ? <HowDidItGo me={me} at={asking.at} save={save} />
          : v.next ? <Next me={me} rules={rules} i={v.next} save={save} open={setSheet} add={add} /> : <Finished me={me} />}

      <div className="p34-duo">
        <button type="button" className="p34-soft" onClick={() => setSheet('stuck')} data-open="stuck"><LifeBuoy size={18} aria-hidden="true" />I’m stuck</button>
        {studying && spot && mine.length > 1 && <button type="button" className="p34-soft" onClick={() => setSheet('board')} data-open="board"><Trophy size={18} aria-hidden="true" />{place(spot.place)} of {mine.length}</button>}
      </div>

      {test && <section className="p34-card" aria-labelledby="p34-bring"><h2 id="p34-bring">Bring to your test</h2><ul className="p34-list">{bringList(me.st).map(b => <li key={b}><Check size={16} aria-hidden="true" />{b}</li>)}</ul>
        <button type="button" className="p34-link" onClick={() => setSheet({ key: 'exam_booked', label: 'Your state test' })} data-move>My test date changed</button></section>}

      <section className="p34-all" aria-labelledby="p34-path">
        <h2 id="p34-path">Your whole path<span>{v.done} of {v.total} done</span></h2>
        <ol>{v.stages.map(s => <Stage key={s.key} s={s} me={me} />)}</ol>
      </section>

      {costs.length > 0 && <section className="p34-card" aria-labelledby="p34-cost"><h2 id="p34-cost">What it costs</h2>
        <dl className="p34-costs">{costs.map(c => <div key={c.label}><dt>{c.label}{c.sub && <small>{c.sub}</small>}</dt><dd className={c.wait ? 'is-wait' : ''}>{c.wait || c.amount}</dd></div>)}</dl></section>}

      <section className="p34-card" aria-labelledby="p34-mine"><h2 id="p34-mine">Your files</h2>
        {me.files?.length ? <ul className="p34-files">{me.files.map(f => <li key={f.id}><Paperclip size={16} aria-hidden="true" /><span>{f.kind}</span><button type="button" onClick={() => act(() => api.openFile(f))} aria-label={`Download your ${f.kind}`}><Download size={18} aria-hidden="true" /></button></li>)}</ul>
          : <p className="p34-quiet">Your certificates and receipts show here. Only you and your leaders can see them.</p>}</section>

      <footer className="p34-foot">
        <button type="button" onClick={() => setSheet('info')} data-open="info">My info</button>
        <button type="button" onClick={async () => { const on = me.reminders === false; if (await save({ reminders: on })) note(on ? 'Reminders are on' : 'Reminders are off') }} data-reminders>{me.reminders === false ? 'Turn reminders on' : 'Stop reminders'}</button>
        <p>This page is only for you. Don’t forward the link.</p>
      </footer>

      <input ref={pick} type="file" hidden accept="application/pdf,image/*" onChange={picked} data-file />
      <Stop open={sheet === 'stop'} me={me} onClose={close} save={save} />
      <Stuck open={sheet === 'stuck'} me={me} onClose={close} save={save} />
      <Board open={sheet === 'board'} rows={mine} onClose={close} />
      <Where open={sheet === 'chapters'} me={me} onClose={close} save={save} />
      <Info key={sheet === 'info' ? 'on' : 'off'} open={sheet === 'info'} me={me} onClose={close} save={save} />
      <DateSheet key={sheet?.key || 'none'} item={sheet?.key ? sheet : null} me={me} onClose={close} save={save} />
    </div>
  )
}
const place = n => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`

// The one next step, and the one button.
function Next({ me, rules, i, save, open, add }) {
  const cur = i.key === 'chapters' ? currentChapter(me.course) : null
  const go = () => {
    if (cur) return save({ chapters: cur.n }, { title: `Chapter ${cur.n} done`, sub: cur.n === CHAPTERS ? 'That’s all 12. The course exam is next.' : `${CHAPTERS - cur.n} to go.` })
    if (['info', 'profile', 'npn_issued', 'new_email'].includes(i.key)) return open('info')
    if (i.date) return open(i)
    return save({ done: i.tk || i.key }, { title: 'Nice work', sub: `${i.label} is done.` })
  }
  return (
    <section className="p34-next" aria-label="Your next step" data-next={i.key}>
      <p className="p34-say">Next</p>
      <h2>{cur ? `Finish chapter ${cur.n}` : i.label}</h2>
      <p>{cur ? paceLine(me, rules) : i.does}</p>
      {cur && <Blocks course={me.course} onOpen={() => open('chapters')} />}
      {i.who === 'leader' ? <p className="p34-wait">{me.leader} does this one.{i.key === 'eterna' && ' We’ll email you when it’s ready.'}</p>
        : i.key === 'exam_passed' ? <p className="p34-wait">We’ll ask how it went afterward.</p>
          : <button type="button" className="p34-go" onClick={go} data-go>{cur ? `I finished chapter ${cur.n}` : i.button}{i.date || ['info', 'profile', 'npn_issued', 'new_email'].includes(i.key) ? <ArrowRight size={19} aria-hidden="true" /> : <Check size={19} aria-hidden="true" />}</button>}
      {cur ? rules?.path?.course_link && <a className="p34-link" href={rules.path.course_link} target="_blank" rel="noopener noreferrer">Open the course<ExternalLink size={14} aria-hidden="true" /></a>
        : i.link && <a className="p34-link" href={i.link} target="_blank" rel="noopener noreferrer">Go to {i.linkWord}<ExternalLink size={14} aria-hidden="true" /></a>}
      {i.up && <button type="button" className="p34-link" onClick={() => add(i.up)} data-add><Paperclip size={14} aria-hidden="true" />Add your {i.up.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}</button>}
    </section>
  )
}
const Blocks = ({ course, onOpen }) => (
  <button type="button" className="p34-blocks" onClick={onOpen} data-open="chapters" aria-label={`${chaptersDone(course)} of ${CHAPTERS} chapters done. Change your chapter`}>
    {chapterBlocks(course).map(c => <span key={c.n} className={`is-${c.state}`}>{c.state === 'done' ? <Check size={15} aria-hidden="true" /> : c.n}</span>)}
  </button>
)
function Win({ said, next, onGo }) {
  const h = useRef(null)
  useEffect(() => { h.current?.focus() }, [])
  return (
    <section className="p34-next is-win" data-win>
      <span className="p34-ok"><Check size={30} aria-hidden="true" /></span>
      <h2 ref={h} tabIndex={-1}>{said.title}</h2><p>{said.sub}</p>
      <button type="button" className="p34-go" onClick={onGo}>{next ? 'See what’s next' : 'Done'}<ArrowRight size={19} aria-hidden="true" /></button>
    </section>
  )
}
function HowDidItGo({ me, at, save }) {
  const say = (result, title, sub) => save({ result }, { title, sub })
  return (
    <section className="p34-next" data-ask="result">
      <h2>How did the test go?</h2><p>{dayTime(at)}. We’ll tell {me.leader} for you.</p>
      <button type="button" className="p34-go is-good" onClick={() => say('passed', 'You passed!', 'That was the hard part. Your license is next.')}>I passed</button>
      <button type="button" className="p34-alt" onClick={() => say('failed', 'You’re still in this', 'It happens. Your next step is a new date.')}>Not this time</button>
      <button type="button" className="p34-link" onClick={() => say('no_show', 'Thanks for telling us', 'Let’s get you a new date.')}>I didn’t take it</button>
    </section>
  )
}

function Stage({ s, me }) {
  const [open, setOpen] = useState(s.state === 'now')
  return (
    <li className={`p34-stage is-${s.state}`} data-stage={s.key}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="p34-dot" aria-hidden="true">{s.state === 'done' && <Check size={15} />}</span><b>{s.label}</b>
        <small>{s.state === 'done' ? 'Done' : s.key === 'course' && me.course ? `${chaptersDone(me.course)} of ${CHAPTERS} chapters` : `${s.done} of ${s.items.length}`}</small><ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && <ul>{s.items.map(i => <li key={i.key} className={`is-${i.state}`}>
        <i aria-hidden="true">{i.state === 'done' && <Check size={12} />}</i>
        <span><b>{i.label}</b><small>{i.key === 'chapters' && me.course ? `${chaptersDone(me.course)} done` : i.does}{i.who === 'leader' && !i.label.startsWith('Your leader') ? ` ${me.leader} marks this one done.` : ''}</small></span>
      </li>)}</ul>}
    </li>
  )
}

// From "Stop reminders" in an email: one more tap, so an email app that opens links by itself can't do it.
function Stop({ open, me, onClose, save }) {
  return (
    <Drawer open={open} onClose={onClose} title={me.reminders === false ? 'Reminders are off' : 'Stop reminder emails?'} sub="Your page still works the same."
      footer={me.reminders === false ? <button type="button" className="tp-primary fx-accent" onClick={onClose}>OK</button> : <button type="button" className="tp-primary fx-accent" onClick={() => save({ reminders: false })} data-stop>Stop reminders</button>}>
      <p className="p34-quiet">You can turn them back on at the bottom of your page.</p>
    </Drawer>
  )
}
function Stuck({ open, me, onClose, save }) {
  const [why, setWhy] = useState(''); const [more, setMore] = useState(''); const [sent, setSent] = useState(false)
  const send = async () => { if (await save({ stuck: [why, more.trim()].filter(Boolean).join(': ') })) setSent(true) }
  return (
    <Drawer open={open} onClose={() => { onClose(); setSent(false); setWhy(''); setMore('') }} title={sent ? `${me.leader} knows` : 'What’s in the way?'} sub={sent ? undefined : `This goes straight to ${me.leader}.`}
      footer={sent ? <button type="button" className="tp-primary fx-accent" onClick={onClose}>OK</button> : <button type="button" className="tp-primary fx-accent" disabled={!why || (why === 'Something else' && !more.trim())} onClick={send}>Send to {me.leader}</button>}>
      {sent ? <p className="p34-quiet">They’ll reach out to you. You can keep going in the meantime.</p> : <div className="p34-why">
        <div role="radiogroup" aria-label="What’s in the way">{STUCK.map(w => <button key={w} type="button" role="radio" aria-checked={why === w} onClick={() => setWhy(w)}>{w}</button>)}</div>
        <Field label={why === 'Something else' ? 'Tell us in your words' : 'Anything to add? (optional)'}><textarea className="tp-input" rows={3} maxLength={400} value={more} onChange={e => setMore(e.target.value)} /></Field>
      </div>}
    </Drawer>
  )
}
function Board({ open, rows, onClose }) {
  return (
    <Drawer open={open} onClose={onClose} title="Who’s furthest" sub="First name and chapter only">
      <ol className="p34-board">{rows.map(r => <li key={r.id} className={r.me ? 'is-me' : ''}><em>{r.place}</em><b>{r.me ? 'You' : r.name}</b>
        <span className="p34-mini" aria-hidden="true">{Array.from({ length: CHAPTERS }, (_, i) => <i key={i} className={i < r.done ? 'is-done' : ''} />)}</span><small>{r.done === CHAPTERS ? 'All 12 done' : `Chapter ${r.done + 1}`}</small></li>)}</ol>
    </Drawer>
  )
}
// They did more than one, or tapped too far.
function Where({ open, me, onClose, save }) {
  const done = chaptersDone(me.course)
  const [n, setN] = useState(null)
  const at = n ?? done
  return (
    <Drawer open={open} onClose={onClose} title="Which chapters are done?" sub="Tap the last one you finished"
      footer={<button type="button" className="tp-primary fx-accent" disabled={at === done} onClick={async () => { if (await save({ chapters: at }, { title: at > done ? `Chapter ${at} done` : 'Fixed', sub: at >= CHAPTERS ? 'That’s all 12. The course exam is next.' : `${CHAPTERS - at} to go.` })) { setN(null); onClose() } }}>Save</button>}>
      <div className="p34-pick" role="group" aria-label="Last chapter you finished">{Array.from({ length: CHAPTERS }, (_, i) => <button key={i} type="button" aria-pressed={i < at} onClick={() => setN(i + 1 === at ? i : i + 1)}>{i + 1}</button>)}</div>
    </Drawer>
  )
}
function DateSheet({ item, me, onClose, save }) {
  const [day, setDay] = useState(''); const [time, setTime] = useState('')
  return (
    <Drawer open={!!item} onClose={onClose} title="When is it?" sub={item?.label}
      footer={<button type="button" className="tp-primary fx-accent" disabled={!day || !time} onClick={async () => { if (await save({ done: item.tk || item.key, date: `${day}T${time}` }, { title: 'It’s booked', sub: `${dayTime(`${day}T${time}`)}.${me.reminders === false ? '' : ' We’ll remind you before it.'}` })) onClose() }}>Save</button>}>
      <div className="p34-form"><div className="p34-two"><Select label="Day" placeholder="Pick a day" value={day} options={DAYS} search={false} onChange={setDay} /><Select label="Time" placeholder="Time" value={time} options={timeOptions(7, 20)} search={false} onChange={setTime} /></div></div>
    </Drawer>
  )
}

// The one form. They fill it in once, see who gets it, and agree before a leader can use it.
function Info({ open, me, onClose, save }) {
  const [f, setF] = useState({ name: me.name, npn: me.npn || '', state: US_STATES.find(s => s.code === me.st)?.name || '', ...me.info })
  const [ok, setOk] = useState(false)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const need = ['name', 'email', 'phone', 'state'].filter(k => !String(f[k] || '').trim())
  return (
    <Drawer open={open} onClose={onClose} title="Your info" sub="Fill it in once. We use it for the rest."
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!!need.length || !ok} onClick={async () => { if (await save({ info: f, agree: true, words: agreeWords(me.team) }, { title: 'Saved', sub: 'You won’t have to type this again.' })) onClose() }}>Save and agree</button></>}>
      <div className="p34-form">
        {FORM.map(([k, label, hint]) => (k === 'state'
          ? <div key={k} className="tp-field"><span>{label}</span><Select label={label} value={US_STATES.find(s => s.name === f.state)?.code || ''} placeholder="Pick your state" onChange={c => { const s = US_STATES.find(x => x.code === c); set('state', s.name) }} options={US_STATES.map(s => ({ value: s.code, label: s.name }))} /></div>
          : <Field key={k} label={label} hint={hint}><input className="tp-input" value={f[k] || ''} maxLength={160} inputMode={k === 'phone' ? 'tel' : k === 'npn' ? 'numeric' : undefined} type={k === 'email' ? 'email' : 'text'} onChange={e => set(k, e.target.value)} /></Field>))}
        <section className="p34-share"><h3>Who gets this</h3>
          <ul><li><b>Your leaders</b> at {me.team}, to help you</li><li><b>Eterna</b>, to set up your carrier contracts</li><li><b>VTR</b>, our bigger team, to register you</li></ul>
          <label><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /><span>Yes, share my info with them to get me set up.</span></label></section>
        <p className="p34-never"><Lock size={16} aria-hidden="true" /><span>We’ll never ask for your {NEVER.slice(0, -1).join(', ')} or {NEVER.at(-1)} here. Those go straight from you to Eterna.</span></p>
      </div>
    </Drawer>
  )
}

// Everything is done: Quincy's message, ready to paste.
function Finished({ me }) {
  const note = useNote()
  const text = completeMessage({ name: me.info?.name || me.name, states: me.states?.length ? me.states : [me.info?.state].filter(Boolean), npn: me.npn || me.info?.npn || '', surelc: !!me.done?.contracts })
  return (
    <section className="p34-next is-win" data-finished>
      <h2>Post this in the VTR group</h2><pre>{text}</pre>
      <button type="button" className="p34-go" onClick={async () => { try { await navigator.clipboard.writeText(text); note('Copied') } catch { note('Press and hold the text to copy it') } }}>Copy<Copy size={18} aria-hidden="true" /></button>
    </section>
  )
}
const Goodbye = ({ me }) => (
  <div className="p34 is-bye" data-my-path="gone"><header className="p34-top"><img src={LOGO} alt={me.team} /></header>
    <h1>This page is closed</h1><p>Thanks for the time you put in. If you think this is a mistake or you want to come back, message your leader.</p></div>
)
