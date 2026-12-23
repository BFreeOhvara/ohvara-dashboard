import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, CircleHelp, RotateCcw } from 'lucide-react'
import { Field, useNote } from './kit'
import { Select } from './Select'
import { Ask, DraftCard } from './Athena1224'
import { dayDate } from '../lib/tracker1223.js'
import { saidWords, withPrefs } from '../lib/athena1224.js'
import { leadName } from '../lib/athenaWho1224.js'
import { timeLabel } from '../lib/notifications'
import { paths } from './paths'
import { useTrackerAsks } from './useTrackerAsks1233'
import './trackerAsks1233.css'

// P1233 (Brayden, Dec 22) — "did Marcus pass?" is a notification with its answers on it, for Team Leaders. The bell shows
// what needs an answer on top; an answered one shrinks to a line with Undo; the person's Tracker page asks the same.
// The questions and their wording: lib/athena1224.js. What gets asked and when: lib/trackerNotes1233.js.

const SHOW = 5
const askText = q => (q.waiting?.mine ? q.waiting.title : q.text)

// One question. few = the bell: the first two answers and "Something else"; the person's page shows them all.
function One({ t, q, few, openPerson }) {
  const note = useNote()
  const run = useCallback((k, fn) => t.run(k, fn, note), [t, note])
  const clash = t.back[q.id]?.cards?.find(c => c.type === 'clash'); const draft = t.back[q.id]?.cards?.find(c => c.type === 'draft')
  const wait = !!t.busy
  if (clash && q.said === clash.was) {
    const go = x => run(`ask:${q.id}`, () => t.api.answer(q.id, clash.picks, x))
    return (
      <div className="at-ask" data-ask={q.id} data-card="clash"><p className="at-q">{t.back[q.id].text}</p>
        <div className="at-ans">
          <button type="button" className="fx-pillbtn" disabled={wait} onClick={() => go({ keep: true })} data-keep>{clash.by === 'You' ? 'Before' : clash.by}: {clash.theirs}</button>
          <button type="button" className="fx-pillbtn" disabled={wait} onClick={() => go({ instead: clash.was, text: clash.text })} data-mine>{clash.by === 'You' ? 'Now' : 'Me'}: {clash.mine}</button>
        </div></div>
    )
  }
  if (draft) return <div className="at-ask"><DraftCard c={draft} phone={t.home.people.find(p => p.id === draft.person_id)?.phone} /><button type="button" className="at-name at-change" onClick={() => t.drop(q.id)}>Done</button></div>
  // taking somebody off is never one tap
  if (q.waiting?.mine) return (
    <div className="at-ask" data-ask={q.id} data-card="confirm"><div><p className="at-q">{q.waiting.title}</p><small className="at-hand">They stay on file and can come back.</small></div>
      <div className="at-ans">
        <button type="button" className="tp-btn tp-danger" disabled={wait} onClick={() => t.run('confirm', () => t.api.confirm(q.waiting.id, true), note, 'Removed')} data-yes>Remove</button>
        <button type="button" className="fx-pillbtn" disabled={wait} onClick={() => t.run('confirm', () => t.api.undo(q.id), note)} data-no>No, leave it</button>
      </div></div>
  )
  return <Ask q={q} d={t.home} api={t.api} busy={t.busy} run={run} openPerson={openPerson} few={few} />
}

const useOpenPerson = close => {
  const nav = useNavigate()
  return useCallback(id => { close?.(); nav(`${paths.team()}?tab=tracker&person=${id}`) }, [nav, close])
}

export function Needs({ t, close }) {
  const [all, setAll] = useState(false)
  const openPerson = useOpenPerson(close)
  if (!t.needs.length) return null
  const rows = all ? t.needs : t.needs.slice(0, SHOW)
  return (
    <section className="tn-needs" aria-label="Needs you">
      <h3 className="nb-h">Needs you<span className="tm-mono">{t.needs.length}</span></h3>
      <ul>{rows.map(q => <li key={q.id}><One t={t} q={q} few openPerson={openPerson} /></li>)}</ul>
      {t.needs.length > rows.length && <button type="button" className="fx-pillbtn tn-more" onClick={() => setAll(true)}>Show {t.needs.length - rows.length} more</button>}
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
      <button type="button" className="fx-pillbtn" disabled={!!t.busy} onClick={() => t.run('undo', () => t.api.undo(q.id), note, 'Put back. The question is open again')} aria-label={`Undo: ${askText(q)}`} data-undo><RotateCcw size={13} aria-hidden="true" />Undo</button>
      <small>{timeLabel(q.said_at)}</small>
    </div>
  )
}

// The person's Tracker page: everything open about them, first thing on the page.
export function PersonAsks({ t, id, name }) {
  const asks = t.of(id); const waits = t.needs.filter(q => q.person_id === id && !asks.includes(q))
  if (!asks.length && !waits.length) return null
  return (
    <section className="tn-person" aria-label={`Questions about ${name}`} data-person-asks={asks.length + waits.length}>
      <h3 className="nb-h"><CircleHelp size={14} aria-hidden="true" />Needs an answer</h3>
      {[...waits, ...asks].map(q => <One key={q.id} t={t} q={q} openPerson={() => {}} />)}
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
