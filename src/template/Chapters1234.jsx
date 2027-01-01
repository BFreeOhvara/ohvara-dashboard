import { useState } from 'react'
import { Check, ChevronDown, Copy, Download, TriangleAlert, Upload } from 'lucide-react'
import { Drawer, Chip, useNote } from './kit'
import { Select } from './Select'
import { dayDate, shortDate } from '../lib/tracker1223.js'
import { CHAPTERS, chapterBlocks, chapterRows, chaptersDone, courseFrom, dayOfCourse, eternaForm, firstName, groupStuck, minutesWord, onChapter } from '../lib/path1234.js'
import { planDay, planRules } from '../lib/plan1246.js'
import './path1234.css'

// P1234 — what Team Leaders see of the course: 12 small blocks a person, where they're stuck, each chapter's dates, and
// the recruit's own page (send, copy, replace) and info. Used by Tracker1223.jsx.
const Blocks = ({ course, stuck }) => (
  <span className="c34-blocks" aria-hidden="true">{chapterBlocks(course).map(c => <s key={c.n} className={`is-${c.state}${c.state === 'now' && stuck ? ` is-${stuck}` : ''}`} />)}</span>
)
const portalDay = (p, rules) => { const d = planDay(p), of = planRules(rules, p).days; return !d ? null : d > of ? `Day ${d}, goal was ${of}` : `Day ${d} of ${of}` } // P1246: the same day the recruit sees
const bad = p => (p.chapter && ['off', 'watch'].includes(p.status) ? p.status : null)
const spent = o => (o.days < 1 ? 'started today' : `${o.days} ${o.days === 1 ? 'day' : 'days'} on it`)

// In a Tracker row
export function ChapterCell({ p }) {
  const on = onChapter(p.course)
  return (
    <span className="c34-cell" aria-label={`${chaptersDone(p.course)} of ${CHAPTERS} chapters done`}>
      <Blocks course={p.course} stuck={bad(p)} /><small>{on ? `Chapter ${on.n}, ${spent(on)}` : 'All 12 done'}</small>
    </span>
  )
}

// One line over the list: the chapter that slows most people down.
export function GroupStuck({ people, rules }) {
  const g = groupStuck(people, rules)
  return g ? <p className="c34-group" data-group-stuck={g.chapter}><TriangleAlert size={16} aria-hidden="true" /><span><b>Chapter {g.chapter} slows down most people.</b> {g.slow} of {g.of} spent 2 days or more on it.</span></p> : null
}

// On the person's page
export function CourseSection({ p, rules }) {
  const [open, setOpen] = useState(false)
  const on = onChapter(p.course)
  const xcel = p.course.src === 'xcel'
  return (
    <section className="t23-sec c34" aria-labelledby="c34-h" data-course={p.course.src}>
      <h3 id="c34-h">{on ? `Chapter ${on.n} of ${CHAPTERS}` : 'All 12 chapters done'}<small>{courseFrom(p.name, p.course)}</small></h3>
      <div className="c34-big" aria-hidden="true">{chapterBlocks(p.course).map(c => <span key={c.n} className={`is-${c.state}${c.state === 'now' && bad(p) ? ` is-${bad(p)}` : ''}`}>{c.state === 'done' ? <Check size={13} /> : c.n}</span>)}</div>
      <p className="c34-line">{[p.portal ? portalDay(p, rules) : dayOfCourse(p, rules), on && spent(on)].filter(Boolean).join(' · ')}</p>
      <button type="button" className="t23-fold" aria-expanded={open} onClick={() => setOpen(!open)} data-chapters>Each chapter<ChevronDown size={14} aria-hidden="true" /></button>
      {open && <table className="c34-t"><thead><tr><th scope="col">Chapter</th><th scope="col">Started</th><th scope="col">Finished</th>{xcel && <><th scope="col">Time</th><th scope="col">Quiz</th></>}</tr></thead>
        <tbody>{chapterRows(p.course).filter(c => c.state !== 'next').map(c => <tr key={c.n} className={c.days >= 2 ? 'is-slow' : ''}><th scope="row">{c.n}</th><td>{c.start ? shortDate(c.start) : ''}</td><td>{c.end ? shortDate(c.end) : 'On it now'}</td>{xcel && <><td>{minutesWord(c.mins)}</td><td className={c.quiz != null && c.quiz < 70 ? 'is-low' : ''}>{c.quiz != null ? `${c.quiz}%` : ''}</td></>}</tr>)}</tbody></table>}
      {open && !xcel && <p className="c34-line">Time spent and quiz scores show once an XCEL report is added.</p>}
    </section>
  )
}

// A form the leader fills out somewhere else: what it asks for, filled from what we know, each line ready to copy.
export function CopyForm({ title, rows, first, foot, ...more }) {
  const note = useNote(), [open, setOpen] = useState(false)
  const copy = async (t, said) => { try { await navigator.clipboard.writeText(t); note(said) } catch { note.bad('Couldn’t copy. Try again.') } }
  return <><button type="button" className="t23-fold" aria-expanded={open} onClick={() => setOpen(!open)} {...more}>{title}<ChevronDown size={14} aria-hidden="true" /></button>
    {open && <><ul className="c34-copy">{rows.map(r => <li key={r.key}><span><small>{r.label}</small><b className={r.value ? '' : 'is-blank'}>{r.value || (r.from === 'leader' ? r.hint || 'You fill this in' : `${first} hasn’t added it`)}</b></span>
      {r.value && <button type="button" onClick={() => copy(r.value, `${r.label} copied`)} aria-label={`Copy ${r.label}`}><Copy size={16} aria-hidden="true" /></button>}</li>)}</ul>
      <p className="c34-line">{foot}</p></>}</>
}
// What came from their portal that a leader uses: the files, and Eterna's invite form ready to copy.
export function TheirFiles({ p, me, api, run, busy, form = true }) { // form = false: it's on the step already (P1300)
  const first = firstName(p.name)
  const openFile = f => run(async () => { window.location.assign(await api.file(f.id)) })
  const invite = form && p.info && p.agreed_at
  if (!p.files?.length && !invite) return null
  return <div className="c34" data-their-files>
    {p.files?.length > 0 && <ul className="c34-copy" data-path-files>{p.files.map(f => <li key={f.id}><span><b>{f.kind}</b><small>{f.by ? `${firstName(f.by)} added this` : 'Added'} {dayDate(f.at)}</small></span>
      <button type="button" disabled={busy} onClick={() => openFile(f)} aria-label={`Download ${first}’s ${f.kind}`}><Download size={16} aria-hidden="true" /></button></li>)}</ul>}
    {invite && <CopyForm title="Fill out the Eterna invite" rows={eternaForm(p, me)} first={first} foot={`Same order as Eterna’s form. ${first} agreed to share this ${dayDate(p.agreed_at)}.`} data-copy-info />}
  </div>
}

// Upload XCEL report: who matched, what changes, then save. The reader itself waits for a real sample file.
export function XcelSheet({ open, onClose, people, plan }) {
  const note = useNote()
  const [who, setWho] = useState('')
  const { changed, same, lost } = plan
  return (
    <Drawer open={open} onClose={onClose} title="Upload XCEL report" sub={`${changed.length + same + lost.length} people in this file`}
      footer={<><button type="button" className="tp-primary fx-accent" onClick={() => { note('Sample only'); onClose() }}>Save {changed.length} {changed.length === 1 ? 'change' : 'changes'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <div className="t23-p c34" data-xcel>
        <p className="c34-file"><Upload size={16} aria-hidden="true" />transcript-details.csv</p>
        <section className="t23-sec"><h3>What changes</h3><ul className="c34-imp">{changed.map(c => <li key={c.name}><span><b>{c.name}</b><small>{c.how}</small></span><span className="c34-from">{c.from}<i aria-hidden="true">→</i><b>{c.to}</b></span></li>)}</ul></section>
        {lost.length > 0 && <section className="t23-sec"><h3>Who is this?</h3>{lost.map(l => <div key={l.name} className="c34-lost"><span><b>{l.name}</b><small>{l.email}</small></span>
          <Select label={`Who is ${l.name}`} placeholder="Pick a person" value={who} onChange={setWho} options={[...people.map(p => ({ value: p.id, label: p.name })), { value: 'skip', label: 'Not on our team' }]} /></div>)}</section>}
        <p className="c34-line"><Chip tone="mute">{same} already right</Chip></p>
      </div>
    </Drawer>
  )
}
