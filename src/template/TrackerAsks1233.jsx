import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, Check, ChevronDown, CircleDashed, CircleHelp, Clock3, Minus, X } from 'lucide-react'
import { Field, useNote } from './kit'
import { Select } from './Select'
import { pickDays, timeOptions } from './selectOptions'
import { DraftCard } from './Athena1224'
import { TEAM } from '../hooks/teamReal'
import { STATUS, dayDate } from '../lib/tracker1223.js'
import { firstOf, saidWords, withPrefs } from '../lib/athena1224.js'
import { leadName } from '../lib/athenaWho1224.js'
import { answerTone, askLine, askParts, openAt } from '../lib/trackerNotes1233.js'
import { timeLabel } from '../lib/notifications'
import { paths } from './paths'
import { SAMPLE_TEAM_API } from './useTeamPage'
import { useTracker } from './useTracker1223'
import { useTrackerAsks } from './useTrackerAsks1233'
import './trackerAsks1233.css'

// P1233 (Brayden, Dec 22) — "did Marcus pass?" is a notification with its answers on it, for Team Leaders. The bell shows
// what needs an answer on top; an answered one shrinks to a line with Undo; the person's Tracker page asks the same.
// One question is open at a time, with its two likely answers; the rest are one line each ("too many buttons").
// The questions and their wording: lib/athena1224.js. What gets asked and when: lib/trackerNotes1233.js.

const SHOW = 5
const askText = q => (q.waiting?.mine ? q.waiting.title : q.text)
const ICON = { good: Check, bad: X, wait: Clock3, part: CircleDashed, none: Minus }
// what an answer's colour says, said by its icon too
function Mark({ a, tone = answerTone(a), size = 15 }) {
  const I = a?.unsure ? CircleHelp : a?.date && /^Pick/.test(a.label) ? CalendarDays : ICON[tone]
  return <I className="tn-mark" size={size} strokeWidth={2.4} aria-hidden="true" />
}
const Btn = ({ on, tone, a, children, ...x }) => { const t = tone || answerTone(a); return <button type="button" className={`tn-btn is-${t}${on ? ' is-on' : ''}`} data-tone={t} {...x}><Mark a={a} tone={t} />{children}</button> }
const dayWord = x => (typeof x === 'string' ? dayDate(x.slice(0, 10)) : 'Done')

// The day, the time or the line an answer needs.
function Detail({ a, wait, onSave }) {
  const [day, setDay] = useState(''); const [time, setTime] = useState(''); const [words, setWords] = useState('')
  return (
    <form className="tn-detail" onSubmit={e => { e.preventDefault(); onSave(a.date ? { date: time ? `${day}T${time}` : day } : { text: words }) }}>
      {a.date ? <>
        <Select label={a.ahead ? 'What day?' : 'Which day?'} value={day} placeholder="Pick a day" onChange={setDay} search={false} options={pickDays(a.ahead)} />
        {a.time && <Select label="What time?" value={time} placeholder="Time, if you know it" onChange={setTime} search={false} options={timeOptions(7, 20, 30)} />}
      </> : <input className="tp-input" value={words} onChange={e => setWords(e.target.value)} placeholder={a.words} aria-label={a.words} maxLength={a.as === 'blocker' ? 120 : 300} />}
      <button type="submit" className="tn-btn is-save" disabled={wait || (a.date ? !day : !words.trim())}>Save</button>
    </form>
  )
}

// One open question. Two answers are buttons; "Something else" opens the rest as plain rows. Several things to mark
// (carriers, "which are done?", who came to training) are rows too: a tap shows the choices or ticks it, then Save.
function Question({ q, d, api, wait, run, openPerson }) {
  const [more, setMore] = useState(false)
  const [ask, setAsk] = useState(null) // the answer waiting for a day or a line
  const [row, setRow] = useState(null) // the carrier whose choices are showing
  const [on, setOn] = useState({}) // { id: choice | day | true }
  const { main, ticks, rest } = askParts(q); const picked = Object.keys(on)
  const go = (picks, x) => run(`ask:${q.id}`, () => api.answer(q.id, picks, x || {})).then(ok => { if (ok) { setOn({}); setAsk(null); setRow(null); setMore(false) } })
  const drop = id => setOn(o => { const n = { ...o }; delete n[id]; return n })
  const tap = a => (a.date || a.words ? setAsk(ask?.id === a.id ? null : a) : go([{ id: a.id }]))
  const tick = a => { if (on[a.id]) { drop(a.id); return } if (a.date) { setAsk(ask?.id === a.id ? null : a); return } setOn(o => ({ ...o, [a.id]: true })) }
  const save = x => { if (ticks.some(t => t.id === ask.id)) { setOn(o => ({ ...o, [ask.id]: x.date })); setAsk(null) } else go([{ id: ask.id, ...(x.date ? { date: x.date } : {}) }], x.text ? { text: x.text } : {}) }
  const saveAll = () => go(picked.map(id => ({ id, ...(q.rows ? { is: on[id] } : typeof on[id] === 'string' ? { date: on[id] } : {}) })))
  const choice = id => q.choices.find(c => c.id === on[id])
  const nm = q.call || firstOf(q.name || ''); const at = q.person_id && nm ? q.text.indexOf(nm) : -1
  // who is on it, so everyone can see whose question it probably is
  const p = q.person_id && d.people.find(x => x.id === q.person_id); const lead = p && d.leaders.find(l => l.id === p.handler)
  const detail = ask && <Detail key={ask.id} a={ask} wait={wait} onSave={save} />
  return (
    <div className="tn-ask" data-ask={q.id} data-status="open">
      <div>
        <p className="at-q">{at < 0 || !openPerson ? q.text : <>{q.text.slice(0, at)}<button type="button" className="at-name" onClick={() => openPerson(q.person_id)}>{nm}</button>{q.text.slice(at + nm.length)}</>}</p>
        {p && d.leaders.length > 1 && <small className="at-hand">{!lead ? `Nobody is handling ${nm} yet` : lead.id === d.me ? `You’re handling ${nm}` : `${leadName(lead.name, d.leaders, d.people)} is handling ${nm}`}</small>}
      </div>
      {ticks.length > 0 && <ul className="tn-rows">{ticks.map(r => (
        <li key={r.id}>
          {q.rows ? <button type="button" className="tn-row" aria-expanded={row === r.id} disabled={wait} onClick={() => setRow(row === r.id ? null : r.id)} data-row={r.id}><span><b>{r.label}</b>{r.note && `, ${r.note}`}</span>{on[r.id] && <em className={`tn-tone is-${answerTone(choice(r.id))}`}><Mark a={choice(r.id)} size={14} />{choice(r.id).label}</em>}<ChevronDown size={16} aria-hidden="true" /></button>
            : <button type="button" className="tn-row" aria-pressed={!!on[r.id]} disabled={wait} onClick={() => tick(r)} data-answer={r.id}><span><b>{r.label}</b></span>{on[r.id] && <em>{dayWord(on[r.id])}</em>}<i className="tn-tick" aria-hidden="true">{on[r.id] && <Check size={13} />}</i></button>}
          {q.rows && row === r.id && <div className="tn-choices" role="group" aria-label={r.label}>{q.choices.map(c => <Btn key={c.id} a={c} on={on[r.id] === c.id} aria-pressed={on[r.id] === c.id} disabled={wait} onClick={() => { if (on[r.id] === c.id) drop(r.id); else setOn(o => ({ ...o, [r.id]: c.id })); setRow(null) }} data-pick={`${r.id}:${c.id}`}>{c.label}</Btn>)}</div>}
          {ask?.id === r.id && detail}
        </li>))}</ul>}
      {picked.length > 0 ? <button type="button" className="tn-btn is-save" disabled={wait} onClick={saveAll} data-save>Save {picked.length}</button> : <>
        {main.length > 0 && <div className="tn-two">{main.map(a => <Btn key={a.id} a={a} on={ask?.id === a.id} aria-expanded={a.date || a.words ? ask?.id === a.id : undefined} disabled={wait} onClick={() => tap(a)} data-answer={a.id}>{a.label}</Btn>)}</div>}
        {ask && main.some(a => a.id === ask.id) && detail}
        {rest.length > 0 && <button type="button" className="tn-else" aria-expanded={more} disabled={wait} onClick={() => { setMore(!more); setAsk(null) }} data-more>Something else<ChevronDown size={15} aria-hidden="true" /></button>}
        {more && <ul className="tn-rows">{rest.map(a => <li key={a.id}><button type="button" className={`tn-row tn-tone is-${answerTone(a)}`} aria-expanded={a.date || a.words ? ask?.id === a.id : undefined} disabled={wait} onClick={() => tap(a)} data-answer={a.id}><Mark a={a} /><span>{a.id === 'remove' ? 'Remove from the team…' : a.label}</span></button>{ask?.id === a.id && detail}</li>)}</ul>}
      </>}
    </div>
  )
}

function One({ t, q, openPerson }) {
  const note = useNote()
  const run = useCallback((k, fn) => t.run(k, fn, note), [t, note])
  const clash = t.back[q.id]?.cards?.find(c => c.type === 'clash'); const draft = t.back[q.id]?.cards?.find(c => c.type === 'draft')
  const wait = !!t.busy
  if (clash && q.said === clash.was) {
    const tone = said => { const a = (q.rows ? [] : q.answers).find(x => said === x.label || said.startsWith(`${x.label},`)); return a ? answerTone(a) : 'none' }
    const go = x => run(`ask:${q.id}`, () => t.api.answer(q.id, clash.picks, x))
    return (
      <div className="tn-ask" data-ask={q.id} data-card="clash"><p className="at-q">{t.back[q.id].text}</p>
        <div className="tn-two">
          <Btn tone={tone(clash.theirs)} disabled={wait} onClick={() => go({ keep: true })} data-keep>{clash.by === 'You' ? 'Before' : clash.by}: {clash.theirs}</Btn>
          <Btn tone={tone(clash.mine)} disabled={wait} onClick={() => go({ instead: clash.was, text: clash.text })} data-mine>{clash.by === 'You' ? 'Now' : 'Me'}: {clash.mine}</Btn>
        </div></div>
    )
  }
  if (draft) return <div className="tn-ask"><DraftCard c={draft} phone={t.home.people.find(p => p.id === draft.person_id)?.phone} /><button type="button" className="at-name at-change" onClick={() => t.drop(q.id)}>Done</button></div>
  // taking somebody off is never one tap
  if (q.waiting?.mine) return (
    <div className="tn-ask" data-ask={q.id} data-card="confirm"><div><p className="at-q">{q.waiting.title}</p><small className="at-hand">They stay on file and can come back.</small></div>
      <div className="tn-two">
        <Btn tone="bad" disabled={wait} onClick={() => t.run('confirm', () => t.api.confirm(q.waiting.id, true), note, 'Removed')} data-yes>Remove</Btn>
        <Btn tone="none" disabled={wait} onClick={() => t.run('confirm', () => t.api.undo(q.id), note)} data-no>No, leave it</Btn>
      </div></div>
  )
  return <Question q={q} d={t.home} api={t.api} wait={wait} run={run} openPerson={openPerson} />
}

// The dot in front of a closed question: that person's colour on the Tracker, from the Tracker's own rows.
function Dot({ status = 'none' }) { return <><i className={`tn-dot is-${status}`} data-dot={status} aria-hidden="true" />{status !== 'none' && <span className="tn-sr">{STATUS[status].word}: </span>}</> }

// One question open, the others a line each. Answering the open one opens the next.
function Stack({ t, list, openPerson }) {
  const [was, setWas] = useState(null)
  const { rows } = useTracker(t.real ? TEAM : SAMPLE_TEAM_API)
  const status = useMemo(() => Object.fromEntries(rows.map(r => [r.id, r.status])), [rows])
  const now = openAt(list, was)
  if (now && (now.id !== was?.id || now.at !== was.at)) setWas(now)
  return <ul className="tn-stack">{list.map(q => (
    <li key={q.id}>{q.id === now?.id ? <One t={t} q={q} openPerson={openPerson} />
      : <button type="button" className="tn-one" aria-expanded="false" onClick={() => setWas({ id: q.id, at: 0 })} data-line={q.id}><Dot status={status[q.person_id]} /><span>{q.waiting?.mine ? q.waiting.title : askLine(q)}</span><ChevronDown size={16} aria-hidden="true" /></button>}</li>))}</ul>
}

const useOpenPerson = close => {
  const nav = useNavigate()
  return useCallback(id => { close?.(); nav(`${paths.team()}?tab=agents&person=${id}`) }, [nav, close])
}

export function Needs({ t, close, title = 'Needs you' }) {
  const [all, setAll] = useState(false)
  const openPerson = useOpenPerson(close)
  if (!t.needs.length) return null
  const rows = all ? t.needs : t.needs.slice(0, SHOW)
  return (
    <section className="tn-needs" aria-label={title}>
      <h3 className="nb-h">{title}<span className="tm-mono">{t.needs.length}</span></h3>
      <Stack t={t} list={rows} openPerson={openPerson} />
      {t.needs.length > rows.length && <button type="button" className="tn-else" onClick={() => setAll(true)}>Show {t.needs.length - rows.length} more</button>}
    </section>
  )
}

// "Marcus · Roos answered: Passed" on one line, with Undo. A tap opens the person; the question itself is the tooltip.
export function Settled({ t, q, close }) {
  const note = useNote()
  const openPerson = useOpenPerson(close)
  const name = q.person_id ? q.call || (q.name || '').split(' ')[0] : 'Live training'
  const who = q.by_id === t.home.me ? 'You' : leadName(q.by, t.home.leaders, t.home.people)
  return (
    <div className="tn-done" data-settled={q.id}>
      <Check size={15} aria-hidden="true" />
      <p title={askText(q)}>{q.person_id ? <button type="button" className="at-name" onClick={() => openPerson(q.person_id)} aria-label={`${name}. ${askText(q)}`}>{name}</button> : name} · <b>{who} answered: {saidWords(q)}</b>{q.next ? <span className="tn-next"> · asks again {dayDate(q.next)}</span> : null}{q.waiting ? <span> · waiting for their OK</span> : null}</p>
      <button type="button" className="at-name tn-undo" disabled={!!t.busy} onClick={() => t.run('undo', () => t.api.undo(q.id), note, 'Put back. The question is open again')} aria-label={`Undo: ${askText(q)}`} data-undo>Undo</button>
      <small>{timeLabel(q.said_at)}</small>
    </div>
  )
}

// The person's Tracker page: everything open about them, first thing on the page. The same look as the bell. One this
// leader wasn't sure about is a line that can still be answered.
export function PersonAsks({ t, id, name }) {
  const [sure, setSure] = useState(null) // the unsure one being answered after all
  const asks = t.of(id); const waits = t.needs.filter(q => q.person_id === id && !asks.includes(q)); const all = [...waits, ...asks]
  if (!all.length) return null
  const shut = all.filter(q => q.unsure && q.id !== sure && !q.waiting?.mine && !t.back[q.id])
  return (
    <section className="tn-person" aria-label={`Questions about ${name}`} data-person-asks={all.length}>
      <h3 className="nb-h"><CircleHelp size={14} aria-hidden="true" />Needs an answer</h3>
      <Stack t={t} list={all.filter(q => !shut.includes(q))} />
      {shut.map(q => <div key={q.id} className="tn-shut" data-ask={q.id} data-status="unsure"><p><b>{askLine(q)}</b> You’re not sure. The other leaders can still answer.</p><button type="button" className="at-name at-change" onClick={() => setSure(q.id)} data-change>Answer</button></div>)}
    </section>
  )
}

// Settings › Notifications: when the one alert a day comes.
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: h, label: `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` }))
export function CheckInTime({ className = '' }) {
  const t = useTrackerAsks(); const note = useNote()
  if (!t.on) return null
  const p = withPrefs(t.home.prefs)
  const quiet = h => (p.quiet_from > p.quiet_to ? h >= p.quiet_from || h < p.quiet_to : h >= p.quiet_from && h < p.quiet_to)
  const set = v => t.run('prefs', () => t.api.prefs(v === 'off' ? { on: false } : { on: true, hour: v }).then(() => null), note, v === 'off' ? 'No daily alert. Questions still wait in the bell' : 'Saved')
  return (
    <div className={`tn-time ${className}`}>
      <Field label="Daily alert about your people"><Select label="Daily alert about your people" value={p.on ? p.hour : 'off'} disabled={!!t.busy} onChange={set} search={false} options={[...HOURS.filter(h => !quiet(h.value)), { value: 'off', label: 'Off, bell only' }]} /></Field>
    </div>
  )
}
