import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react'
import { useNote } from './kit'
import { interviewSub, interviewSnap, SAMPLE_INTERVIEW } from './interviewSample1242.js'
import { questionProblem, answeredCount, oldAnswers, MAX_QUESTIONS, Q_MAX, A_MAX } from '../lib/interview1242.js'
import { useRealInterview } from '../hooks/news1242'
import './interview1242.css'

// P1242 — "Questions to ask" on the recruiting call: a short answer under each, kept on the applicant, leaders only.
// Answering is optional. It saves by itself a moment after typing stops. Another leader's call is read-only.
// On a real account it shows only once the team is switched on (migration 371).

// A text box as tall as its words.
function Grow({ value, ...rest }) {
  const box = useRef(null)
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px` } }, [value])
  return <textarea ref={box} className="tp-input" value={value} {...rest} />
}

function Answer({ x, value, onSave, readOnly }) {
  const [v, setV] = useState(value)
  const [state, setState] = useState('')
  const timer = useRef(0); const last = useRef(value); const latest = useRef(value)
  const save = async () => {
    clearTimeout(timer.current)
    const next = latest.current.trim()
    if (next === last.current.trim()) return
    last.current = next; setState('saving')
    try { await onSave(next); setState('saved') } catch { last.current = ''; setState('failed') }
  }
  const saver = useRef(save)
  useEffect(() => { saver.current = save })
  useEffect(() => () => { saver.current() }, [])   // closing the panel mid-word still saves it
  if (readOnly) return <p className="iv42-read">{value}</p>
  return (
    <div className="iv42-a">
      <Grow rows={1} maxLength={A_MAX} placeholder="Short answer" aria-label={`Answer: ${x.q}`} value={v}
        onChange={e => { setV(e.target.value); latest.current = e.target.value; setState(''); clearTimeout(timer.current); timer.current = setTimeout(() => saver.current(), 900) }} onBlur={save} />
      <span className="iv42-st" role="status">{state === 'saved' ? <><Check size={12} aria-hidden="true" />Saved</> : state === 'saving' ? 'Saving…' : state === 'failed' ? 'Didn’t save. Type again to retry.' : ''}</span>
    </div>
  )
}

function EditList({ list, onDone, onSave }) {
  const [rows, setRows] = useState(list)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const bad = rows.map(r => questionProblem(r.q))
  const save = async () => { setTried(true); if (bad.some(Boolean) || !rows.length) return; setBusy(true); await onSave(rows.map(r => ({ ...r, q: r.q.trim() }))); setBusy(false) }
  return (
    <div className="iv42-edit" data-iv-edit>
      <ol>{rows.map((r, i) => (
        <li key={r.id}>
          <Grow rows={1} maxLength={Q_MAX} aria-label={`Question ${i + 1}`} value={r.q} onChange={e => setRows(rows.map(y => (y.id === r.id ? { ...y, q: e.target.value } : y)))} />
          <button type="button" className="iv42-x" aria-label={`Remove question ${i + 1}`} onClick={() => setRows(rows.filter(y => y.id !== r.id))}><Trash2 size={15} aria-hidden="true" /></button>
          {bad[i] && (tried || r.q.trim().length >= 5) && <small role="alert">{bad[i]}</small>}
        </li>
      ))}</ol>
      {rows.length < MAX_QUESTIONS && <button type="button" className="fx-pillbtn" onClick={() => setRows([...rows, { id: `q${Date.now()}`, q: '' }])}><Plus size={14} aria-hidden="true" />Add a question</button>}
      <p className="iv42-hint">Every leader on your team sees this list. Answers you already have stay.</p>
      <div className="iv42-acts">
        <button type="button" className="tp-primary fx-accent" disabled={busy || !rows.length} onClick={save}>Save questions</button>
        <button type="button" className="tp-btn ov-ghost" onClick={onDone}>Cancel</button>
      </div>
    </div>
  )
}

export function InterviewQuestions({ real = false, ...rest }) { return real ? <Real {...rest} /> : <Sample {...rest} /> }
function Real(p) {
  const s = useRealInterview(p.app.id, true)
  return s ? <Questions {...p} s={s} said="" /> : null
}
function Sample(p) {
  const all = useSyncExternalStore(interviewSub, interviewSnap, interviewSnap)
  const s = { list: all.list, answers: all.answers[p.app.id] || {}, answer: (x, a) => SAMPLE_INTERVIEW.answer(p.app.id, x, a), save: SAMPLE_INTERVIEW.list }
  return <Questions {...p} s={s} said=". Sample only" />
}

function Questions({ s, said, readOnly = false, owner = '' }) {
  const note = useNote()
  const [edit, setEdit] = useState(false)
  const { answers } = s
  const old = oldAnswers(s.list, answers)
  const n = answeredCount(s.list, answers)
  const shown = readOnly ? s.list.filter(x => answers[x.id]?.a) : s.list
  return (
    <section className="iv42" aria-labelledby="iv42-h" data-iv={n}>
      <header>
        <ListChecks size={16} aria-hidden="true" />
        <span className="tp-grow"><h3 id="iv42-h">Questions to ask</h3><small>{edit ? 'Your team’s list' : `Optional. Only Team Leaders see the answers.${n ? ` ${n} of ${s.list.length} answered.` : ''}`}</small></span>
        {!edit && !readOnly && <button type="button" className="fx-pillbtn" data-iv-open-edit onClick={() => setEdit(true)}><Pencil size={13} aria-hidden="true" />Edit list</button>}
      </header>
      {edit
        ? <EditList list={s.list} onDone={() => setEdit(false)} onSave={async l => { try { await s.save(l); setEdit(false); note(`Questions saved for your team${said}`) } catch (e) { note.bad(e.message || 'That didn’t save. Try again.') } }} />
        : <ol className="iv42-list">{shown.map(x => (
          <li key={x.id}><p>{x.q}</p><Answer x={x} value={answers[x.id]?.a || ''} readOnly={readOnly} onSave={a => s.answer(x, a)} /></li>
        ))}{old.map(x => <li key={x.id}><p>{x.q}</p><p className="iv42-read">{x.a}</p></li>)}</ol>}
      {readOnly && !shown.length && !old.length && <p className="iv42-hint">{owner ? `${owner}’s notes show here once they add them.` : 'No answers yet.'}</p>}
    </section>
  )
}
