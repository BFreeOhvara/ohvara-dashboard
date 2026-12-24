import { useMemo, useState } from 'react'
import { Search, Settings, Upload, UserPlus, Users, ChevronRight, ChevronDown, Phone, MessageSquare, Check, ExternalLink, StickyNote, History, ArrowRight, X, RotateCcw, MoreHorizontal, SlidersHorizontal } from 'lucide-react'
import { PageError } from '../components/shared/PageError'
import { LogoWait } from '../components/shared/Loader'
import { Avatar, Chip, Drawer, Empty, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { timeOptions } from './selectOptions'
import { ago, ap } from '../lib/team1120'
import { STEPS, STATUS, stepWord, stepIndex, nextStep, filterRows, countRows, checklist, pathOf, daysSince, dayDate, shortDate, carrierState, waitingCarriers, wantsResult, failedExam, closeRateLow, withRules, dailyLine, CARRIERS } from '../lib/tracker1223.js'
import TrackerImport from './TrackerImport1223'
import AddPerson from './AddPerson1223'
import { LeaderLinkButton, LeaderLinkSheet, LeaderCallAsks } from './LeaderLink1225'
import { useLeaderLink } from './useLeaderLink1225'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAthena } from './useAthena1224'
import { useTrackerAsks } from './useTrackerAsks1233'
import { PersonAsks } from './TrackerAsks1233'
import { settles } from '../lib/trackerNotes1233.js'
import { carWord } from '../lib/athena1224.js'
import AthenaAdmin from './AthenaAdmin1224'
import { VIEWS, viewSteps, splitRows, licensingOf, licensedOf } from '../lib/team1230'
import { BottomSheet } from './m/AppKit'
import { Part } from './Part1234'
import { ChapterCell, CourseSection, GroupStuck, TheirPath, XcelSheet } from './Chapters1234'
import { dayOfCourse, examLink, pathRules, printsLink, stateCode } from '../lib/path1234.js'
import './team1230.css'
import './tracker1223.css'
import './tracker1230.css'

// P1223 (Nate's idea, Dec 21) — the Agent Tracker: every agent on one page, On Track / Watch / Off Track, and the ONE
// thing holding them up. Phone first: three counts, then the people who need help. Team Leaders of our house team and
// admins only. A row opens the person: what they need next (each with its link and a one-tap Done), their step, sales,
// carriers, notes. Rules live in Settings (lib/tracker1223.js DEFAULT_RULES).

const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dayList = ahead => Array.from({ length: ahead ? 90 : 60 }, (_, i) => {
  const d = new Date(); d.setDate(d.getDate() + (ahead ? i : -i))
  return { value: ymd(d), label: i === 0 ? 'Today' : i === 1 ? (ahead ? 'Tomorrow' : 'Yesterday') : dayDate(d) }
})
const CHECK_DAYS = dayList(true).slice(0, 30).map(x => ({ ...x, label: `Check ${/^To/.test(x.label) ? x.label.toLowerCase() : x.label}` }))
const COUNTS = ['off', 'watch', 'on']
const HEADS = { new: ['Course', 'Exam', 'Cutoff'], lic: ['Carriers', 'Training', 'Deals this month', 'Close rate'] }
const FIRST = 40 // a long view opens on this many; Show all has the rest, and Find always looks at everyone
const firstOf = n => String(n || '').split(' ')[0]

export default function Tracker({ tr, real = false, phone = false, admin = false }) {
  const note = useNote()
  // P1230: two views, each with its own counts. Opens on Getting licensed unless nobody is there. Find looks in both.
  const [viewPick, setView] = useState(null)
  const [f, setF] = useState({ status: 'all', step: 'all', leader: 'all', q: '' })
  const [full, setFull] = useState(false)
  // P1224: a name in Athena's chat opens the person here (?person=); closing drops it from the address
  const loc = useLocation(); const nav = useNavigate()
  const asked = new URLSearchParams(loc.search).get('person')
  const [picked, setPicked] = useState(null)
  const openId = picked || asked
  const setOpenId = id => { setPicked(id); if (!id && asked) { const q = new URLSearchParams(loc.search); q.delete('person'); nav(`${loc.pathname}?${q}`, { replace: true, state: loc.state }) } }
  const asks = useTrackerAsks() // P1233: open questions, on the row and first on the person's page
  const athena = useAthena().data
  const unconfirmed = asks.on ? asks.marks : athena?.unconfirmed || {}
  const [filters, setFilters] = useState(false) // phone: step and leader
  const [menu, setMenu] = useState(false) // phone: add, training, settings
  const [sheet, setSheet] = useState(null) // 'settings' | 'import' | 'training' | 'add' | 'link'
  const [busy, setBusy] = useState(false)
  const ll = useLeaderLink(tr.api) // P1225: my sign-up link (Team Leaders), and who came from one
  const d = tr.data
  if (!d) return <section className="fx-tile t59-sec" data-tab="tracker">{tr.error ? <PageError part onRetry={tr.reload} /> : <LogoWait h={260} onRetry={tr.reload} />}</section>
  const rules = withRules(d.rules)
  const split = splitRows(tr.rows)
  const view = viewPick || (split.new.length || !split.lic.length ? 'new' : 'lic')
  const finding = !!f.q.trim()
  const counts = countRows(split[view])
  const hits = splitRows(filterRows(tr.rows, f))
  const groups = finding ? VIEWS.filter(([k]) => hits[k].length) : VIEWS.filter(([k]) => k === view)
  const found = groups.reduce((n, [k]) => n + hits[k].length, 0)
  const pickView = k => { setView(k); setFull(false); setF(x => ({ ...x, status: 'all', step: 'all' })) }
  const open = openId ? tr.rows.find(r => r.id === openId) || null : null
  const set = p => setF(x => ({ ...x, ...p }))
  const run = async (fn, done) => {
    setBusy(true)
    try { await fn(); await tr.reload(); if (done) note(`${done}${real ? '' : '. Sample only'}`); return true } catch (e) { note(e.message || 'That didn’t work. Try again.'); return false } finally { setBusy(false) }
  }
  const at = d.imports?.contracting?.at
  const old = at ? daysSince(at) : null
  const filtered = f.status !== 'all' || f.step !== 'all' || f.leader !== 'all' || f.q

  const clear = () => setF({ status: 'all', step: 'all', leader: 'all', q: '' })
  const picks = <>
    <Select className="t23-f" label="Step" value={f.step} onChange={step => set({ step })} search={false} options={[{ value: 'all', label: 'All steps' }, ...viewSteps(view).map(([value, label]) => ({ value, label }))]} />
    <Select className="t23-f" label="Leader" value={f.leader} onChange={leader => set({ leader })} options={[{ value: 'all', label: 'All leaders' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name })), { value: 'none', label: 'Nobody yet' }]} />
  </>
  const tools = [['add', 'Add a person', UserPlus], ['training', 'Who came to training', Users], ...(tr.api?.xcel ? [['xcel', 'Upload XCEL report', Upload]] : []), ...(admin ? [['import', 'Update from a file', Upload]] : []), ['settings', 'Tracker settings', Settings]]
  const isOld = old > rules.stale_import
  const age = <p className={`t30-age${isOld ? ' is-old' : ''}`} data-eterna-age={old ?? ''}>{at ? <>Eterna data as of {shortDate(at)}{isOld && <b className="t23-old"> · {old} days old</b>}</> : 'No Eterna data yet'}</p>

  return (
    <section className={`t23 t30t${phone ? ' is-phone' : ''}`} aria-label="Tracker" data-tab="tracker" data-view={view}>
      {!admin && <LeaderCallAsks ll={ll} real={real} onDone={tr.reload} />}
      <div className="fx-tile t30t-card">
        <div className="t30t-top">
          <div className="t30t-sw" role="tablist" aria-label="Tracker">{VIEWS.map(([k, label]) => {
            const c = countRows(split[k]); const n = split[k].length
            return <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => pickView(k)} data-view-tab={k}>
              <b>{label}</b><span>{n} {n === 1 ? 'person' : 'people'}{c.off > 0 && <> · <em>{c.off} off track</em></>}</span></button>
          })}</div>
          {!phone && <div className="t30t-tools">
            {!admin && <LeaderLinkButton ll={ll} onOpen={() => setSheet('link')} />}
            {tools.map(([k, label, Icon]) => <button key={k} type="button" className="t23-ib" onClick={() => setSheet(k)} aria-label={label} title={label}><Icon size={18} aria-hidden="true" /></button>)}
          </div>}
        </div>
        {isOld && age}
        <div className="t30t-find">
          <label className="t23-search"><Search size={16} aria-hidden="true" /><input className="tp-input" type="search" placeholder="Find anyone" aria-label="Find anyone on the Tracker" value={f.q} onChange={e => set({ q: e.target.value })} /></label>
          {phone ? !admin && <LeaderLinkButton ll={ll} onOpen={() => setSheet('link')} /> : null}
          <div className="t30t-counts" role="group" aria-label="Show">
            {COUNTS.map(k => (
              <button key={k} type="button" className={`is-${k}`} aria-pressed={f.status === k} onClick={() => set({ status: f.status === k ? 'all' : k })} data-count={k} aria-label={`${counts[k]} ${STATUS[k].word}`}>
                <i aria-hidden="true" /><b className="tm-mono">{counts[k]}</b> <span>{phone ? STATUS[k].word.replace(' Track', '') : STATUS[k].word}</span>
              </button>
            ))}
            {phone && <>
              <button type="button" className={`t30t-ic${f.step !== 'all' || f.leader !== 'all' ? ' is-set' : ''}`} aria-expanded={filters} aria-label="Filter by step or leader" onClick={() => setFilters(o => !o)}><SlidersHorizontal size={17} aria-hidden="true" /></button>
              <button type="button" className="t30t-ic" aria-haspopup="dialog" aria-label="Add a person, training and settings" onClick={() => setMenu(true)} data-tracker-more><MoreHorizontal size={19} aria-hidden="true" /></button>
            </>}
          </div>
          {!phone && picks}
        </div>
        {phone && filters && <div className="t30t-picks">{picks}</div>}

        {view === 'new' && !finding && <GroupStuck people={d.people} rules={rules} />}
        {tr.rows.length === 0 ? <Empty title="Nobody here yet" sub="People show up from Recruiting, or tap Add a person." />
          : found === 0 ? (split[view].length === 0 && !finding ? <Empty title={view === 'new' ? 'Nobody is getting licensed' : 'Nobody is licensed yet'} sub={view === 'new' ? 'New people show here from Recruiting, or tap Add a person.' : 'People move here by themselves once their NPN and fingerprints are done.'} />
            : <Empty title="Nobody matches" sub="Clear the search or filters to see everyone." />)
            : groups.map(([k, label]) => {
              const all = hits[k], rows = full || finding ? all : all.slice(0, FIRST)
              return (
                <div key={k} data-view-list={k}>
                  {finding && <h3 className="t30t-gh">{label}<span className="tm-mono">{all.length}</span></h3>}
                  {!phone && <div className={`t30t-r is-h is-${k}`} aria-hidden="true"><span>Person</span><span>Where it stands</span>{HEADS[k].map(h => <span key={h}>{h}</span>)}<i /></div>}
                  <ul className="t30-rows t23-list30">{rows.map(r => <Row key={r.id} r={r} view={k} rules={rules} phone={phone} quiet={unconfirmed[r.id]} onOpen={() => setOpenId(r.id)} />)}</ul>
                  {rows.length < all.length && <button type="button" className="t30-all" onClick={() => setFull(true)}>Show all {all.length} people</button>}
                </div>
              )
            })}
        {filtered && found > 0 && <button type="button" className="fx-pillbtn t23-clear" onClick={clear}>Show everyone</button>}
        {!isOld && age}
      </div>

      {phone && <BottomSheet open={menu} onClose={() => setMenu(false)} label="Tracker">
        <ul className="t30t-menu">{tools.map(([k, label, Icon]) => <li key={k}><button type="button" onClick={() => { setMenu(false); setSheet(k) }}><Icon size={19} aria-hidden="true" />{label}</button></li>)}</ul>
      </BottomSheet>}

      <Part name="person" of={open} failed={again => <Drawer open={!!open} onClose={() => setOpenId(null)} title={open?.name || ''}><PageError part sub="Everything else here still works." onRetry={again} /></Drawer>}>{() => <Person p={open} asks={asks} from={open ? ll.link?.sources?.[open.id] : null} d={d} rules={rules} busy={busy} api={tr.api?.path} run={run} onClose={() => setOpenId(null)} change={(c, done) => run(() => tr.api.change(open.id, c), done)} />}</Part>
      {!admin && <LeaderLinkSheet ll={ll} real={real} open={sheet === 'link'} onClose={() => setSheet(null)} onAdd={() => setSheet('add')} />}
      <Training open={sheet === 'training'} rows={tr.rows} busy={busy} onClose={() => setSheet(null)} onTick={(p, came, day) => run(() => tr.api.change(p.id, { train: day, came }))} />
      {tr.api?.xcel && <XcelSheet open={sheet === 'xcel'} people={split.new} plan={tr.api.xcel} onClose={() => setSheet(null)} />}
      <AddPerson open={sheet === 'add'} busy={busy} onClose={() => setSheet(null)} onAdd={async v => { if (await run(() => tr.api.add(v), `${firstOf(v.name)} is on the Tracker`)) setSheet(null) }} />
      <Rules key={sheet === 'settings' ? 'on' : 'off'} open={sheet === 'settings'} rules={rules} rows={tr.rows} admin={admin} real={real} busy={busy} onClose={() => setSheet(null)} paths={!!(d.paths && tr.api?.path)} onSave={async (p, w) => { if (await run(async () => { await tr.api.rules(p); if (w) await tr.api.path.rules(w) }, 'Rules saved')) setSheet(null) }} />
      {admin && <TrackerImport open={sheet === 'import'} people={d.people} leaders={d.leaders} busy={busy} onClose={() => setSheet(null)} onSave={(kind, items) => run(() => tr.api.importSave(kind, items), `${items.length} ${items.length === 1 ? 'person' : 'people'} updated`)} />}
    </section>
  )
}

// P1230: a row says who, where it stands and why, then its view's own facts: course, exam and cutoff while getting
// licensed; carriers, training left, deals and close rate once licensed.
function Row({ r, view, rules, phone, quiet, onOpen }) {
  const showNext = r.next && !r.reason.includes(r.next.text)
  const x = view === 'new' ? licensingOf(r, rules) : licensedOf(r, rules)
  const step = view === 'lic' && r.step === 'npn' ? 'NPN done' : stepWord(r.step)
  const deals = `${x.deals} ${x.deals === 1 ? 'deal' : 'deals'}`
  const facts = view === 'new'
    ? [r.course && r.step === 'studying' ? dayOfCourse(r, rules) : x.course != null && `Course ${x.course}%`, x.exam !== 'Not yet' && !r.reason.startsWith(x.exam) && (/^(Passed|Retake|Not|No)/.test(x.exam) ? x.exam.replace('Not booked', 'Exam not booked').replace('No date', 'No exam date') : `Exam ${x.exam}`), !['Done', 'Booked'].includes(x.cutoff) && <b key="c" className={x.over ? 'is-bad' : ''}>{/left|over/.test(x.cutoff) ? `${x.cutoff.replace(' over', ' past cutoff').replace(' left', ' to cutoff')}` : x.cutoff}</b>]
    : [`Carriers: ${x.carriers.toLowerCase()}`, x.training !== 'Done' && `training ${x.training}`, (r.step === 'selling' || x.deals > 0) && `${deals} this month`, x.week > 0 && <span key="w" className="tp-money">{ap(x.week)} this week</span>, x.close !== '—' && `closes ${x.close}`]
  return (
    <li>
      <button type="button" className={`t30t-r is-${view}`} onClick={onOpen} data-person={r.id} data-status={r.status} aria-label={`${r.name}, ${step}. ${STATUS[r.status].word}: ${r.reason}`}>
        <span className="t30-p"><Avatar name={r.name} id={r.agent_id || r.id} />
          <span><b>{r.name}</b><small>{step}{quiet && <em className="t23-quiet" title={quiet === true ? 'Nobody answered Athena about them' : 'Open to answer'}> · {quiet === true ? 'Unconfirmed' : quiet}</em>}</small></span></span>
        <span className={`t30t-why is-${r.status}`}><span><i aria-hidden="true" />{r.reason}</span>{showNext && <small>{r.next.text}</small>}</span>
        {phone && r.course && view === 'new' && r.step === 'studying' && <span className="c34-row"><ChapterCell p={r} /></span>}
        {phone ? <small className="t30t-facts">{facts.filter(Boolean).map((t, i) => <span key={i}>{i > 0 && ' · '}{t}</span>)}</small>
          : view === 'new' ? <>
            <span>{r.course && r.step === 'studying' ? <ChapterCell p={r} /> : x.course == null ? '—' : <span className="t30t-bar"><i aria-hidden="true"><s style={{ width: `${x.course}%` }} /></i><span className="tm-mono">{x.course}%</span></span>}</span>
            <span>{x.exam}</span><span className={x.over ? 'is-bad' : x.soon ? 'is-soon' : ''}>{x.cutoff}{r.course && r.step === 'studying' && <small>{dayOfCourse(r, rules)}</small>}</span></>
            : <><span>{x.carriers}</span><span>{x.training}</span>
              <span><span className="tm-mono">{x.deals}</span>{(x.week > 0 || r.step === 'selling') && <small><span className="tp-money">{ap(x.week)}</span> this week</small>}</span><span className="tm-mono">{x.close}</span></>}
        <ChevronRight size={16} aria-hidden="true" className="t23-go" />
      </button>
    </li>
  )
}

// P1224: who said it and when, or the Eterna file it came from
const From = ({ c }) => (c.on ? <small className="t23-from">{c.src === 'leader' ? firstOf(c.by) : 'Eterna'}, {shortDate(c.on)}{c.file ? `. Eterna’s file says ${carWord(c.file.status)}` : ''}</small> : null)
// ── One person ─────────────────────────────────────────────────────────────────────────────────────────────────────
const STATE_LINK = { exam_booked: examLink, fingerprints_booked: printsLink }
const stateLink = (p, j) => { const x = STATE_LINK[j.key](stateCode(p)); return { ...x, hint: x.hint || j.hint } }
function Person({ p, asks, from, d, rules, busy, api, run, onClose, change }) {
  const [asking, setAsking] = useState(null) // the item waiting for its date, or 'retake'
  const [note, setNote] = useState('')
  const [more, setMore] = useState(null)
  const [last, setLast] = useState(null)
  if (p && last !== p.id) { setLast(p.id); setAsking(null); setNote(''); setMore(null) }
  if (!p) return <Drawer open={false} onClose={onClose} title="" />
  const first = firstOf(p.name)
  const list = checklist(p, rules)
  const tel = String(p.phone || '').replace(/[^\d+]/g, '')
  const result = wantsResult(p)
  const to = nextStep(p.step)
  const left = list.now.length
  const waiting = waitingCarriers(p, rules)
  const done = (p.carriers || []).filter(c => carrierState(c, rules) === 'done')
  const turned = (p.carriers || []).filter(c => c.status === 'Rejected')
  const asked = asks.on ? asks.of(p.id).filter(q => !q.unsure).flatMap(settles) : [] // its button is in the question on top, not here again
  const tick = i => (i.date ? setAsking(i) : change({ done: i.key }, `${i.label.split(':')[0]}: done`))
  const foot = result && asks.of(p.id).some(q => q.topic === 'exam') ? null : result ? <>
    <span className="t23-ask">Did {first} pass?</span>
    <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => change({ result: 'passed' }, `${first} passed`)}>Passed</button>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => change({ result: 'failed' }, `${first} is back at Studying`)}>Failed</button>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => change({ result: 'no_show' }, `${first} is back at Studying`)}>Didn’t show</button>
  </> : to ? <button type="button" className={left ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} disabled={busy} onClick={() => change({ step: to }, `${first} moved to ${stepWord(to)}`)} data-move={to}>Move to {stepWord(to)}<ArrowRight size={15} aria-hidden="true" /></button> : null

  const part = (name, draw) => <Part name={name} of={p}>{draw}</Part> // one that fails says so in its own place

  return (
    <Drawer open={!!p} onClose={onClose} title={p.name} sub={`${stepWord(p.step)}${p.step_at ? ` · day ${Math.max(0, daysSince(p.step_at))}` : ''}${from ? ` · ${from}` : ''}`} footer={foot}>
      <div className="t23-p" data-tracker-person={p.id}>
        {part('questions', () => <PersonAsks t={asks} id={p.id} name={first} />)}
        <div className={`t23-now is-${p.status}`}><Chip tone={STATUS[p.status].tone}>{STATUS[p.status].word}</Chip><b>{p.reason}</b></div>
        {tel ? <div className="t23-reach">
          <a className="tp-btn ov-ghost" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a>
          <a className="tp-btn ov-ghost" href={`sms:${tel}`}><MessageSquare size={15} aria-hidden="true" />Text</a>
        </div> : null}

        {part('course', () => p.course && p.step === 'studying' && <CourseSection key={`c${p.id}`} p={p} rules={rules} />)}
        {part('what they need next', () => <section className="t23-sec" aria-labelledby="t23-needs">
          {p.said === 'passed' && <p className="c34-line" data-said-passed><Chip tone="green">Says they passed</Chip> {first} told us on their own page. The license number confirms it.</p>}
          <h3 id="t23-needs">{left ? `What ${first} needs next` : p.step === 'selling' ? `${first} has everything` : `Nothing left in ${stepWord(p.step)}`}</h3>
          {left > 0 && <ul className="t23-needs">{list.now.map(j => (STATE_LINK[j.key] && api && d.paths ? { ...j, ...stateLink(p, j) } : j)).map(i => (
            <li key={i.key} data-need={i.key}>
              <span className="tp-grow"><b>{i.label}</b>{i.hint && <small>{i.hint}</small>}
                {i.link && <a href={i.link} target="_blank" rel="noopener noreferrer">{i.linkWord}<ExternalLink size={11} aria-hidden="true" /></a>}</span>
              {(!i.auto || i.tick) && asking?.key !== i.key && !asked.includes(i.key) && !(result && ['exam_passed', 'exam_booked'].includes(i.key)) && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => tick(i)} aria-label={`${i.label}: done`}><Check size={14} aria-hidden="true" />{{ exam_booked: 'Booked', exam_passed: 'Passed' }[i.key] || 'Done'}</button>}
              {asking?.key === i.key && <DateAsk item={i} busy={busy} onCancel={() => setAsking(null)} onSave={async date => { if (await change({ done: i.key, date }, 'Saved')) setAsking(null) }} />}
            </li>
          ))}</ul>}
          {p.step === 'studying' && !failedExam(p) && <Studying p={p} busy={busy} change={change} />}
          {(list.later.length > 0 || list.done.length > 0) && <div className="t23-folds">
            {list.later.length > 0 && <Fold label={`Later (${list.later.length})`} open={more === 'later'} onToggle={() => setMore(more === 'later' ? null : 'later')} />}
            {list.done.length > 0 && <Fold label={`Done (${list.done.length})`} open={more === 'done'} onToggle={() => setMore(more === 'done' ? null : 'done')} />}
          </div>}
          {more === 'later' && <ul className="t23-small">{list.later.map(i => <li key={i.key}><span className="tp-grow">{i.label}</span><small>{stepWord(i.step)}</small></li>)}</ul>}
          {more === 'done' && <ul className="t23-small">{list.done.map(i => <li key={i.key}><Check size={13} aria-hidden="true" /><span className="tp-grow">{i.label}</span>
            <small>{i.at ? `${firstOf(i.by)}, ${shortDate(i.at)}` : ''}</small>
            {i.at && !i.auto && <button type="button" className="t23-undo" disabled={busy} onClick={() => change({ undo: i.key }, 'Put back on the list')} aria-label={`Undo ${i.label}`}><RotateCcw size={12} aria-hidden="true" /></button>}</li>)}</ul>}
        </section>)}

        {part('their own page', () => api && d.paths && !p.out && <TheirPath key={`p${p.id}`} p={p} me={d.leaders?.find(l => l.id === d.me)?.name} api={api} run={run} busy={busy} />)}
        {part('steps', () => <section className="t23-sec" aria-label="Path">
          <ol className="t23-path">{pathOf(p).map(s => <li key={s.key} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}><i aria-hidden="true" /><span>{s.label}</span></li>)}</ol>
          <p className="t23-pathword">Step {stepIndex(p.step) + 1} of {STEPS.length}{to ? ` · next is ${stepWord(to)}` : ''}</p>
        </section>)}

        {part('sales', () => (p.sales || p.stats || p.step === 'selling') && <section className="t23-sec" aria-labelledby="t23-sales"><h3 id="t23-sales">Sales</h3>
          <dl className="t23-kpis">
            <div><dt>This week</dt><dd className="tp-money">{ap(p.sales?.week?.ap)}</dd><small>{p.sales?.week?.deals || 0} deals</small></div>
            <div><dt>This month</dt><dd className="tp-money">{ap(p.sales?.month?.ap)}</dd><small>{p.sales?.month?.deals || 0} deals</small></div>
            <div className={closeRateLow(p, rules) ? 'is-low' : ''}><dt>Close rate</dt><dd className="tm-mono">{p.stats?.close != null ? `${p.stats.close}%` : '—'}</dd><small>{p.stats?.close == null ? 'No data yet' : p.stats.calls < rules.close_min_calls ? `Only ${p.stats.calls} calls so far` : `Goal ${rules.close_goal}%, ${p.stats.calls} calls`}</small></div>
            <div><dt>Still active at 3 months</dt><dd className="tm-mono">{p.stats?.m3 != null ? `${p.stats.m3}%` : '—'}</dd><small>{p.stats?.m3 != null ? 'Policies kept' : 'No data yet'}</small></div>
          </dl>
          {p.stats && d.imports?.agent360?.at && <p className="t23-src">Close rate and 3 months: Eterna, {shortDate(d.imports.agent360.at)}</p>}
        </section>)}

        {part('carriers', () => (p.carriers || []).length > 0 && <section className="t23-sec" aria-labelledby="t23-car"><h3 id="t23-car">Carriers</h3>
          <ul className="t23-cars">
            {waiting.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span><small>{c.status}{c.days != null ? `, ${c.days} ${c.days === 1 ? 'day' : 'days'}` : ''}</small><Chip tone="warn">Waiting</Chip></li>)}
            {done.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span>{c.status !== 'Completed' && <small>{c.status}, counts</small>}<Chip tone="green">Done</Chip></li>)}
            {turned.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span><Chip tone="rose">Rejected</Chip></li>)}
          </ul></section>)}

        {part('who’s handling them', () => <section className="t23-sec" aria-labelledby="t23-hand"><h3 id="t23-hand">Who’s handling {first}</h3>
          <Select label={`Who’s handling ${p.name}`} value={p.handler || ''} disabled={busy}
            onChange={id => { if (id !== (p.handler || '')) { const l = d.leaders.find(x => x.id === id); change({ handler: id || null, handler_name: l?.name || null }, l ? `${firstOf(l.name)} is handling ${first}` : `Nobody handling ${first}`) } }}
            options={[{ value: '', label: 'Nobody yet' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name }))]} />
          <Select label={`Next check on ${p.name}`} value={p.check_at || ''} disabled={busy} search={false} onChange={v => v !== (p.check_at || '') && change({ check_at: v || null }, v ? `Check on ${first} ${dayDate(v)}` : 'No check date')}
            options={[{ value: '', label: 'No check date' }, ...(p.check_at && !CHECK_DAYS.some(x => x.value === p.check_at) ? [{ value: p.check_at, label: `Check ${dayDate(p.check_at)}` }] : []), ...CHECK_DAYS]} />
          <p className="t23-conf">{p.confirmed_at ? `Last confirmed by ${firstOf(p.confirmed_by)}, ${ago(p.confirmed_at).toLowerCase()}` : 'Nobody has confirmed this yet'}
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => change({ confirm: true }, 'Confirmed')}>Still true</button></p></section>)}

        {part('notes', () => <section className="t23-sec" aria-labelledby="t23-notes"><h3 id="t23-notes">Notes</h3>
          <form className="t23-note" onSubmit={async e => { e.preventDefault(); if (note.trim() && await change({ note: note.trim() }, 'Note saved')) setNote('') }}>
            <StickyNote size={14} aria-hidden="true" /><input className="tp-input" placeholder="Add a note" aria-label={`Add a note about ${p.name}`} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
            <button type="submit" className="fx-pillbtn" disabled={!note.trim() || busy}>Save</button></form>
          {p.log?.length > 0 && <details className="t23-log"><summary><History size={12} aria-hidden="true" />History ({p.log.length})</summary>
            <ol>{p.log.map((g, i) => <li key={i}><span className="tp-grow">{g.text}</span><small>{firstOf(g.by)}, {ago(g.at).toLowerCase()}</small></li>)}</ol></details>}
        </section>)}

        <LeftTeam key={p.id} first={first} busy={busy} onLeft={async () => { if (await change({ out: 'left' }, `${first} is off the Tracker`)) onClose() }} />
      </div>
    </Drawer>
  )
}

const Fold = ({ label, open, onToggle }) => <button type="button" className="t23-fold" aria-expanded={open} onClick={onToggle}>{label}<ChevronDown size={14} aria-hidden="true" /></button>

function DateAsk({ item, busy, onSave, onCancel }) {
  const ahead = !!item.ahead
  const days = useMemo(() => dayList(ahead), [ahead])
  const [day, setDay] = useState(ahead ? '' : days[0].value)
  const [time, setTime] = useState('')
  return (
    <div className="t23-date">
      <Select label={`${item.label}, day`} placeholder="Pick a day" value={day} options={days} search={false} onChange={setDay} />
      {item.time && <Select label={`${item.label}, time`} placeholder="Time" value={time} options={timeOptions(7, 20)} search={false} onChange={setTime} />}
      <button type="button" className="tp-primary fx-accent" disabled={!day || (item.time && !time) || busy} onClick={() => onSave(item.time ? `${day}T${time}` : day)}>Save</button>
      <button type="button" className="fx-x" aria-label="Cancel" onClick={onCancel}><X size={16} aria-hidden="true" /></button>
    </div>
  )
}

// What leaders check daily while someone studies: course % and exam booked. One documented blocker holds them at Watch.
function Studying({ p, busy, change }) {
  const [pct, setPct] = useState('')
  const [why, setWhy] = useState(null)
  return (
    <div className="t23-study">
      {!p.course && <form onSubmit={async e => { e.preventDefault(); const n = Number(pct); if (pct !== '' && n >= 0 && n <= 100 && await change({ course_pct: Math.round(n) }, 'Course saved')) setPct('') }}>
        <span className="tp-grow">Course <b className="tm-mono">{p.course_pct != null ? `${p.course_pct}%` : 'not set'}</b></span>
        <input className="tp-input" inputMode="numeric" placeholder="%" aria-label="Course percent" value={pct} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        <button type="submit" className="fx-pillbtn" disabled={pct === '' || Number(pct) > 100 || busy}>Save</button>
      </form>}
      {p.blocker ? <p><span className="tp-grow">Blocker: {p.blocker.note}</span><button type="button" className="fx-pillbtn" disabled={busy} onClick={() => change({ blocker: null }, 'Blocker cleared')}>Clear</button></p>
        : why == null ? <button type="button" className="t23-fold" onClick={() => setWhy('')}>Log a real blocker</button>
          : <form onSubmit={async e => { e.preventDefault(); if (why.trim() && await change({ blocker: why.trim() }, 'Blocker saved')) setWhy(null) }}>
            <input className="tp-input tp-grow" autoFocus placeholder="No test dates, ID issue…" aria-label="What’s blocking the exam" maxLength={120} value={why} onChange={e => setWhy(e.target.value)} />
            <button type="submit" className="fx-pillbtn" disabled={!why.trim() || busy}>Save</button></form>}
    </div>
  )
}

function LeftTeam({ first, busy, onLeft }) {
  const [sure, setSure] = useState(false)
  return sure ? <div className="t23-left"><span className="tp-grow">Take {first} off the Tracker? Their history stays.</span>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={onLeft} data-left>Yes, they left</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(false)}>Keep</button></div>
    : <button type="button" className="t23-fold t23-leftbtn" onClick={() => setSure(true)}>{first} left the team</button>
}

// ── Who came to training ───────────────────────────────────────────────────────────────────────────────────────────
function Training({ open, rows, busy, onClose, onTick }) {
  const days = useMemo(() => dayList(false).filter(x => ![0, 6].includes(new Date(`${x.value}T12:00:00`).getDay())).slice(0, 10), [])
  const [day, setDay] = useState(days[0].value)
  const who = rows.filter(r => stepIndex(r.step) >= stepIndex('academy')).sort((a, b) => a.name.localeCompare(b.name))
  const n = who.filter(r => (r.training || []).includes(day)).length
  return (
    <Drawer open={open} onClose={onClose} title="Who came to training?" sub={`${n} of ${who.length} came`}>
      <div className="t23-p" data-tracker-training>
        <Select label="Day" value={day} options={days} onChange={setDay} search={false} />
        {who.length === 0 ? <Empty title="Nobody to tick yet" sub="People show here once they reach Academy." /> : <ul className="t23-train">{who.map(r => {
          const came = (r.training || []).includes(day)
          return <li key={r.id}><button type="button" role="checkbox" aria-checked={came} disabled={busy} onClick={() => onTick(r, !came, day)}><Avatar name={r.name} id={r.agent_id || r.id} /><span className="tp-grow">{r.name}</span><i aria-hidden="true">{came && <Check size={14} />}</i></button></li>
        })}</ul>}
      </div>
    </Drawer>
  )
}

// ── Settings: every rule in plain words ────────────────────────────────────────────────────────────────────────────
const NUM = [
  ['No exam booked', 'days into the course', 'exam_watch', 'exam_off'], ['A carrier is waiting', 'days without moving', 'carrier_watch', 'carrier_off'],
  ['Selling, no deal', 'days since the last one', 'deal_watch', 'deal_off'],
]
const PICK_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')
// P1234: the course and the recruit's page, when it's on for this team
const PATH_NUM = [['On one chapter', 'days on the same chapter', 'chapter_watch', 'chapter_off'], ['No check-in', 'hours: email them, then tell the leader', 'quiet_nudge', 'quiet_leader']]
const PATH_ONE = [['Behind the group', 'chapters behind', 'behind_by'], ['Low quiz score', 'under this is Watch, %', 'quiz_low'], ['Much slower than usual', 'times the usual hours on a chapter', 'slow_times']]
function Rules({ open, rules, rows, admin, real, paths, busy, onClose, onSave }) {
  const [v, setV] = useState(rules)
  const [w, setW] = useState(() => ({ course_link: '', ...pathRules(rules) }))
  const pn = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={w[k]} onChange={e => setW(x => ({ ...x, [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 3)) }))} />
  const set = p => setV(x => ({ ...x, ...p }))
  const flip = (k, x) => set({ [k]: v[k].includes(x) ? v[k].filter(y => y !== x) : [...v[k], x] })
  const n = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={v[k]} onChange={e => set({ [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 3)) })} />
  const nums = ['exam_watch', 'exam_off', 'carrier_watch', 'carrier_off', 'deal_watch', 'deal_off', 'same_step', 'close_goal', 'close_min_calls', 'states_now', 'states_later']
  const pathBad = !paths ? '' : [...PATH_NUM.flatMap(x => x.slice(2)), ...PATH_ONE.map(x => x[2])].some(k => !w[k]) ? 'Fill in every number.' : w.chapter_off <= w.chapter_watch ? 'Off Track has to be more days than Watch.' : w.quiet_leader <= w.quiet_nudge ? 'Telling the leader comes after the email.' : w.course_link && !/^https:\/\/[^\s"<>]+$/.test(w.course_link) ? 'The course link starts with https://' : ''
  const bad = pathBad ? pathBad : nums.some(k => v[k] === '') ? 'Fill in every number.' : NUM.some(([, , a, b]) => v[b] <= v[a]) ? 'Off Track has to be more days than Watch.' : !v.states.length || !v.tier1.length || !v.tier2.length ? 'Pick at least one carrier and state in each list.' : ''
  const line = dailyLine(rows)
  const picks = (k, all, label) => <div className="t23-picks" role="group" aria-label={label}>{all.map(x => <button key={x} type="button" aria-pressed={v[k].includes(x)} onClick={() => flip(k, x)}>{x}</button>)}</div>
  return (
    <Drawer open={open} onClose={onClose} title="Tracker settings" sub="Same for every Team Leader"
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!!bad || busy} onClick={() => onSave(v, paths ? Object.fromEntries(Object.entries(w).filter(([k]) => k !== 'course_days')) : null)}>Save</button>{bad && <span className="t23-ask" role="alert">{bad}</span>}</>}>
      <div className="t23-p t23-rules" data-tracker-rules>
        <section className="t23-sec"><div className="t23-rule is-head"><span className="tp-grow" /><small>Watch</small><small>Off Track</small></div>
          {NUM.map(([label, sub, a, b]) => <div key={a} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{n(a, `${label}, Watch`)}{n(b, `${label}, Off Track`)}</div>)}
          <div className="t23-rule"><span className="tp-grow"><b>Same step</b><small>days in any other step, 0 is off</small></span>{n('same_step', 'Same step, Watch')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Close rate goal</b><small>under it is Watch, %</small></span>{n('close_goal', 'Close rate goal')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Calls before it counts</b><small>fewer calls than this, no Watch</small></span>{n('close_min_calls', 'Calls before the close rate counts')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Only carriers they still need</b><small>an extra carrier waiting won’t flag them</small></span><Switch on={v.carriers_needed_only} onChange={x => set({ carriers_needed_only: x })} label="Only carriers they still need" /></div>
        </section>
        {paths && <section className="t23-sec" data-path-rules><h3>Course and their own page</h3>
          {PATH_NUM.map(([label, sub, a, b]) => <div key={a} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{pn(a, `${label}, first`)}{pn(b, `${label}, second`)}</div>)}
          {PATH_ONE.map(([label, sub, k]) => <div key={k} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{pn(k, label)}<i /></div>)}
          <Field label="Course link" hint="The “Open the course” button on their page. Blank hides it."><input className="tp-input" type="url" placeholder="https://" value={w.course_link} onChange={e => setW(x => ({ ...x, course_link: e.target.value.trim() }))} /></Field>
        </section>}
        <section className="t23-sec"><h3>Tier 1 carriers</h3>{picks('tier1', CARRIERS, 'Tier 1 carriers')}</section>
        <section className="t23-sec"><h3>Tier 2 carriers</h3>{picks('tier2', CARRIERS, 'Tier 2 carriers')}</section>
        <section className="t23-sec"><h3>“Partial” counts as done</h3>{picks('partial_counts', CARRIERS, 'Partial counts as done')}</section>
        <section className="t23-sec"><h3>Lead states ({v.states.length})</h3>{picks('states', PICK_STATES, 'Lead states')}
          <div className="t23-rule"><span className="tp-grow"><b>States to start</b>{paths && <small>Shown on their page too</small>}</span>{n('states_now', 'States to start')}</div>
          <div className="t23-rule"><span className="tp-grow"><b>States within 30 days</b></span>{n('states_later', 'States within 30 days')}</div></section>
        {admin && <section className="t23-sec"><h3>Discord</h3>
          <div className="t23-rule"><span className="tp-grow"><b>One daily line in leaders-chat</b><small>{line ? `“${line}” with a link here` : 'Nothing to say today, so nothing would post'}. Agents never get a message.</small></span>
            <Switch on={v.discord_daily} onChange={x => set({ discord_daily: x })} label="One daily line in leaders-chat" /></div></section>}
        {admin && <AthenaAdmin real={real} />}
      </div>
    </Drawer>
  )
}
