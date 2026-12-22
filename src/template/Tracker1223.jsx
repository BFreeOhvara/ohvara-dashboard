import { useMemo, useState } from 'react'
import { Search, Settings, Upload, UserPlus, Users, ChevronRight, ChevronDown, Phone, MessageSquare, Check, ExternalLink, StickyNote, History, ArrowRight, CalendarClock, X, RotateCcw } from 'lucide-react'
import { Avatar, Chip, Drawer, Empty, Switch, useNote } from './kit'
import { Select } from './Select'
import { timeOptions } from './selectOptions'
import { ago, ap } from '../lib/team1120'
import { STEPS, STATUS, stepWord, stepIndex, nextStep, filterRows, checklist, pathOf, daysSince, dayDate, shortDate, carrierState, waitingCarriers, wantsResult, failedExam, closeRateLow, withRules, dailyLine, CARRIERS } from '../lib/tracker1223.js'
import TrackerImport from './TrackerImport1223'
import AddPerson from './AddPerson1223'
import { LeaderLinkButton, LeaderLinkSheet, LeaderCallAsks } from './LeaderLink1225'
import { useLeaderLink } from './useLeaderLink1225'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAthena } from './useAthena1224'
import { carWord } from '../lib/athena1224.js'
import AthenaAdmin from './AthenaAdmin1224'
import './tracker1223.css'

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
const firstOf = n => String(n || '').split(' ')[0]

export default function Tracker({ tr, real = false, phone = false, admin = false }) {
  const note = useNote()
  const [f, setF] = useState({ status: 'all', step: 'all', leader: 'all', q: '' })
  // P1224: a name in Athena's chat opens the person here (?person=); closing drops it from the address
  const loc = useLocation(); const nav = useNavigate()
  const asked = new URLSearchParams(loc.search).get('person')
  const [picked, setPicked] = useState(null)
  const openId = picked || asked
  const setOpenId = id => { setPicked(id); if (!id && asked) { const q = new URLSearchParams(loc.search); q.delete('person'); nav(`${loc.pathname}?${q}`, { replace: true, state: loc.state }) } }
  const unconfirmed = useAthena().data?.unconfirmed || {}
  const [sheet, setSheet] = useState(null) // 'settings' | 'import' | 'training' | 'add' | 'link'
  const [busy, setBusy] = useState(false)
  const ll = useLeaderLink(tr.api) // P1225: my sign-up link (Team Leaders), and who came from one
  const d = tr.data
  if (!d) return <section className="fx-tile t59-sec" data-tab="tracker"><p className="tp-sub">{tr.error || 'Loading…'}</p></section>
  const rules = withRules(d.rules)
  const rows = filterRows(tr.rows, f)
  const open = openId ? tr.rows.find(r => r.id === openId) || null : null
  const set = p => setF(x => ({ ...x, ...p }))
  const run = async (fn, done) => {
    setBusy(true)
    try { await fn(); await tr.reload(); if (done) note(`${done}${real ? '' : '. Sample only'}`); return true } catch (e) { note(e.message || 'That didn’t work. Try again.'); return false } finally { setBusy(false) }
  }
  const at = d.imports?.contracting?.at
  const old = at ? daysSince(at) : null
  const filtered = f.status !== 'all' || f.step !== 'all' || f.leader !== 'all' || f.q

  return (
    <section className={`t23${phone ? ' is-phone' : ''}`} aria-labelledby="t23-h" data-tab="tracker">
      <header className="t23-h">
        <span className="tp-grow"><h2 id="t23-h">Tracker</h2>
          <p data-eterna-age={old ?? ''}>{at ? <>Eterna data as of {shortDate(at)}{old > rules.stale_import && <b className="t23-old"> · {old} days old</b>}</> : 'No Eterna data yet'}</p></span>
        {!phone && !admin && <LeaderLinkButton ll={ll} onOpen={() => setSheet('link')} />}
        <button type="button" className="t23-ib" onClick={() => setSheet('add')} aria-label="Add a person" title="Add a person"><UserPlus size={18} aria-hidden="true" /></button>
        <button type="button" className="t23-ib" onClick={() => setSheet('training')} aria-label="Who came to training" title="Who came to training"><Users size={18} aria-hidden="true" /></button>
        {admin && <button type="button" className="t23-ib" onClick={() => setSheet('import')} aria-label="Update from a file" title="Update from a file"><Upload size={18} aria-hidden="true" /></button>}
        <button type="button" className="t23-ib" onClick={() => setSheet('settings')} aria-label="Tracker settings" title="Tracker settings"><Settings size={18} aria-hidden="true" /></button>
      </header>
      {phone && !admin && <LeaderLinkButton ll={ll} onOpen={() => setSheet('link')} />}
      {!admin && <LeaderCallAsks ll={ll} real={real} onDone={tr.reload} />}

      <div className="t23-counts" role="group" aria-label="Show">
        {COUNTS.map(k => (
          <button key={k} type="button" className={`t23-count is-${k}`} aria-pressed={f.status === k} onClick={() => set({ status: f.status === k ? 'all' : k })} data-count={k}>
            <b className="tm-mono">{tr.counts[k]}</b><span>{STATUS[k].word}</span>
          </button>
        ))}
      </div>

      <div className="t23-filters">
        <label className="t23-search"><Search size={16} aria-hidden="true" /><input className="tp-input" type="search" placeholder="Find someone" aria-label="Find someone" value={f.q} onChange={e => set({ q: e.target.value })} /></label>
        <Select className="t23-f" label="Step" value={f.step} onChange={step => set({ step })} search={false} options={[{ value: 'all', label: 'All steps' }, ...STEPS.map(([value, label]) => ({ value, label }))]} />
        <Select className="t23-f" label="Leader" value={f.leader} onChange={leader => set({ leader })} options={[{ value: 'all', label: 'All leaders' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name })), { value: 'none', label: 'Nobody yet' }]} />
      </div>

      {tr.rows.length === 0 ? <Empty title="Nobody here yet" sub="People show up from Recruiting, or tap Add a person." />
        : rows.length === 0 ? <Empty title="Nobody matches" sub="Clear the search or filters to see everyone." />
          : <ul className="t23-list">{rows.map(r => <Row key={r.id} r={r} quiet={!!unconfirmed[r.id]} onOpen={() => setOpenId(r.id)} />)}</ul>}
      {filtered && rows.length > 0 && <button type="button" className="fx-pillbtn t23-clear" onClick={() => setF({ status: 'all', step: 'all', leader: 'all', q: '' })}>Show everyone</button>}

      <Person p={open} from={open ? ll.link?.sources?.[open.id] : null} d={d} rules={rules} busy={busy} onClose={() => setOpenId(null)} change={(c, done) => run(() => tr.api.change(open.id, c), done)} />
      {!admin && <LeaderLinkSheet ll={ll} real={real} open={sheet === 'link'} onClose={() => setSheet(null)} onAdd={() => setSheet('add')} />}
      <Training open={sheet === 'training'} rows={tr.rows} busy={busy} onClose={() => setSheet(null)} onTick={(p, came, day) => run(() => tr.api.change(p.id, { train: day, came }))} />
      <AddPerson open={sheet === 'add'} busy={busy} onClose={() => setSheet(null)} onAdd={async v => { if (await run(() => tr.api.add(v), `${firstOf(v.name)} is on the Tracker`)) setSheet(null) }} />
      <Rules key={sheet === 'settings' ? 'on' : 'off'} open={sheet === 'settings'} rules={rules} rows={tr.rows} admin={admin} real={real} busy={busy} onClose={() => setSheet(null)} onSave={async p => { if (await run(() => tr.api.rules(p), 'Rules saved')) setSheet(null) }} />
      {admin && <TrackerImport open={sheet === 'import'} people={d.people} leaders={d.leaders} busy={busy} onClose={() => setSheet(null)} onSave={(kind, items) => run(() => tr.api.importSave(kind, items), `${items.length} ${items.length === 1 ? 'person' : 'people'} updated`)} />}
    </section>
  )
}

function Row({ r, quiet, onOpen }) {
  const week = r.sales?.week?.ap || 0
  const showNext = r.next && !r.reason.includes(r.next.text)
  return (
    <li>
      <button type="button" className={`t23-row is-${r.status}`} onClick={onOpen} data-person={r.id} data-status={r.status} aria-label={`${r.name}, ${STATUS[r.status].word}: ${r.reason}`}>
        <Avatar name={r.name} id={r.agent_id || r.id} />
        <span className="t23-who"><b>{r.name}</b><small>{stepWord(r.step)}{quiet && <em className="t23-quiet" title="Nobody answered Athena about them"> · Unconfirmed</em>}</small></span>
        <span className="t23-why"><i aria-hidden="true" />{r.reason}</span>
        <span className="t23-next">{showNext && <><CalendarClock size={12} aria-hidden="true" />{r.next.text}</>}</span>
        <span className="t23-ap">{week > 0 ? <><b className="tp-money">{ap(week)}</b><small>this week</small></> : r.step === 'selling' ? <><b className="tp-money is-zero">$0</b><small>this week</small></> : null}</span>
        <ChevronRight size={16} aria-hidden="true" className="t23-go" />
      </button>
    </li>
  )
}

// P1224: who said it and when, or the Eterna file it came from
const From = ({ c }) => (c.on ? <small className="t23-from">{c.src === 'leader' ? firstOf(c.by) : 'Eterna'}, {shortDate(c.on)}{c.file ? `. Eterna’s file says ${carWord(c.file.status)}` : ''}</small> : null)
// ── One person ─────────────────────────────────────────────────────────────────────────────────────────────────────
function Person({ p, from, d, rules, busy, onClose, change }) {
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
  const tick = i => (i.date ? setAsking(i) : change({ done: i.key }, `${i.label.split(':')[0]}: done`))
  const foot = result ? <>
    <span className="t23-ask">Did {first} pass?</span>
    <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => change({ result: 'passed' }, `${first} passed`)}>Passed</button>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => change({ result: 'failed' }, `${first} is back at Studying`)}>Failed</button>
    <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => change({ result: 'no_show' }, `${first} is back at Studying`)}>Didn’t show</button>
  </> : to ? <button type="button" className={left ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} disabled={busy} onClick={() => change({ step: to }, `${first} moved to ${stepWord(to)}`)} data-move={to}>Move to {stepWord(to)}<ArrowRight size={15} aria-hidden="true" /></button> : null

  return (
    <Drawer open={!!p} onClose={onClose} title={p.name} sub={`${stepWord(p.step)}${p.step_at ? ` · day ${Math.max(0, daysSince(p.step_at))}` : ''}${from ? ` · ${from}` : ''}`} footer={foot}>
      <div className="t23-p" data-tracker-person={p.id}>
        <div className={`t23-now is-${p.status}`}><Chip tone={STATUS[p.status].tone}>{STATUS[p.status].word}</Chip><b>{p.reason}</b></div>
        {tel ? <div className="t23-reach">
          <a className="tp-btn ov-ghost" href={`tel:${tel}`}><Phone size={15} aria-hidden="true" />Call</a>
          <a className="tp-btn ov-ghost" href={`sms:${tel}`}><MessageSquare size={15} aria-hidden="true" />Text</a>
        </div> : null}

        <section className="t23-sec" aria-labelledby="t23-needs">
          <h3 id="t23-needs">{left ? `What ${first} needs next` : p.step === 'selling' ? `${first} has everything` : `Nothing left in ${stepWord(p.step)}`}</h3>
          {left > 0 && <ul className="t23-needs">{list.now.map(i => (
            <li key={i.key} data-need={i.key}>
              <span className="tp-grow"><b>{i.label}</b>{i.hint && <small>{i.hint}</small>}
                {i.link && <a href={i.link} target="_blank" rel="noopener noreferrer">{i.linkWord}<ExternalLink size={11} aria-hidden="true" /></a>}</span>
              {(!i.auto || i.tick) && asking?.key !== i.key && !(result && ['exam_passed', 'exam_booked'].includes(i.key)) && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => tick(i)} aria-label={`${i.label}: done`}><Check size={14} aria-hidden="true" />{{ exam_booked: 'Booked', exam_passed: 'Passed' }[i.key] || 'Done'}</button>}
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
        </section>

        <section className="t23-sec" aria-label="Path">
          <ol className="t23-path">{pathOf(p).map(s => <li key={s.key} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}><i aria-hidden="true" /><span>{s.label}</span></li>)}</ol>
          <p className="t23-pathword">Step {stepIndex(p.step) + 1} of {STEPS.length}{to ? ` · next is ${stepWord(to)}` : ''}</p>
        </section>

        {(p.sales || p.stats || p.step === 'selling') && <section className="t23-sec" aria-labelledby="t23-sales"><h3 id="t23-sales">Sales</h3>
          <dl className="t23-kpis">
            <div><dt>This week</dt><dd className="tp-money">{ap(p.sales?.week?.ap)}</dd><small>{p.sales?.week?.deals || 0} deals</small></div>
            <div><dt>This month</dt><dd className="tp-money">{ap(p.sales?.month?.ap)}</dd><small>{p.sales?.month?.deals || 0} deals</small></div>
            <div className={closeRateLow(p, rules) ? 'is-low' : ''}><dt>Close rate</dt><dd className="tm-mono">{p.stats?.close != null ? `${p.stats.close}%` : '—'}</dd><small>{p.stats?.close == null ? 'No data yet' : p.stats.calls < rules.close_min_calls ? `Only ${p.stats.calls} calls so far` : `Goal ${rules.close_goal}%, ${p.stats.calls} calls`}</small></div>
            <div><dt>Still active at 3 months</dt><dd className="tm-mono">{p.stats?.m3 != null ? `${p.stats.m3}%` : '—'}</dd><small>{p.stats?.m3 != null ? 'Policies kept' : 'No data yet'}</small></div>
          </dl>
          {p.stats && d.imports?.agent360?.at && <p className="t23-src">Close rate and 3 months: Eterna, {shortDate(d.imports.agent360.at)}</p>}
        </section>}

        {(p.carriers || []).length > 0 && <section className="t23-sec" aria-labelledby="t23-car"><h3 id="t23-car">Carriers</h3>
          <ul className="t23-cars">
            {waiting.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span><small>{c.status}{c.days != null ? `, ${c.days} ${c.days === 1 ? 'day' : 'days'}` : ''}</small><Chip tone="warn">Waiting</Chip></li>)}
            {done.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span>{c.status !== 'Completed' && <small>{c.status}, counts</small>}<Chip tone="green">Done</Chip></li>)}
            {turned.map(c => <li key={c.name}><span className="tp-grow">{c.name}<From c={c} /></span><Chip tone="rose">Rejected</Chip></li>)}
          </ul></section>}

        <section className="t23-sec" aria-labelledby="t23-hand"><h3 id="t23-hand">Who’s handling {first}</h3>
          <Select label={`Who’s handling ${p.name}`} value={p.handler || ''} disabled={busy}
            onChange={id => { if (id !== (p.handler || '')) { const l = d.leaders.find(x => x.id === id); change({ handler: id || null, handler_name: l?.name || null }, l ? `${firstOf(l.name)} is handling ${first}` : `Nobody handling ${first}`) } }}
            options={[{ value: '', label: 'Nobody yet' }, ...(d.leaders || []).map(l => ({ value: l.id, label: l.id === d.me ? `${l.name} (you)` : l.name }))]} />
          <Select label={`Next check on ${p.name}`} value={p.check_at || ''} disabled={busy} search={false} onChange={v => v !== (p.check_at || '') && change({ check_at: v || null }, v ? `Check on ${first} ${dayDate(v)}` : 'No check date')}
            options={[{ value: '', label: 'No check date' }, ...(p.check_at && !CHECK_DAYS.some(x => x.value === p.check_at) ? [{ value: p.check_at, label: `Check ${dayDate(p.check_at)}` }] : []), ...CHECK_DAYS]} />
          <p className="t23-conf">{p.confirmed_at ? `Last confirmed by ${firstOf(p.confirmed_by)}, ${ago(p.confirmed_at).toLowerCase()}` : 'Nobody has confirmed this yet'}
            <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => change({ confirm: true }, 'Confirmed')}>Still true</button></p></section>

        <section className="t23-sec" aria-labelledby="t23-notes"><h3 id="t23-notes">Notes</h3>
          <form className="t23-note" onSubmit={async e => { e.preventDefault(); if (note.trim() && await change({ note: note.trim() }, 'Note saved')) setNote('') }}>
            <StickyNote size={14} aria-hidden="true" /><input className="tp-input" placeholder="Add a note" aria-label={`Add a note about ${p.name}`} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
            <button type="submit" className="fx-pillbtn" disabled={!note.trim() || busy}>Save</button></form>
          {p.log?.length > 0 && <details className="t23-log"><summary><History size={12} aria-hidden="true" />History ({p.log.length})</summary>
            <ol>{p.log.map((g, i) => <li key={i}><span className="tp-grow">{g.text}</span><small>{firstOf(g.by)}, {ago(g.at).toLowerCase()}</small></li>)}</ol></details>}
        </section>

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
      <form onSubmit={async e => { e.preventDefault(); const n = Number(pct); if (pct !== '' && n >= 0 && n <= 100 && await change({ course_pct: Math.round(n) }, 'Course saved')) setPct('') }}>
        <span className="tp-grow">Course <b className="tm-mono">{p.course_pct != null ? `${p.course_pct}%` : 'not set'}</b></span>
        <input className="tp-input" inputMode="numeric" placeholder="%" aria-label="Course percent" value={pct} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        <button type="submit" className="fx-pillbtn" disabled={pct === '' || Number(pct) > 100 || busy}>Save</button>
      </form>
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
function Rules({ open, rules, rows, admin, real, busy, onClose, onSave }) {
  const [v, setV] = useState(rules)
  const set = p => setV(x => ({ ...x, ...p }))
  const flip = (k, x) => set({ [k]: v[k].includes(x) ? v[k].filter(y => y !== x) : [...v[k], x] })
  const n = (k, label) => <input className="tp-input tm-mono" inputMode="numeric" aria-label={label} value={v[k]} onChange={e => set({ [k]: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '').slice(0, 3)) })} />
  const nums = ['exam_watch', 'exam_off', 'carrier_watch', 'carrier_off', 'deal_watch', 'deal_off', 'same_step', 'close_goal', 'close_min_calls', 'states_now', 'states_later']
  const bad = nums.some(k => v[k] === '') ? 'Fill in every number.' : NUM.some(([, , a, b]) => v[b] <= v[a]) ? 'Off Track has to be more days than Watch.' : !v.states.length || !v.tier1.length || !v.tier2.length ? 'Pick at least one carrier and state in each list.' : ''
  const line = dailyLine(rows)
  const picks = (k, all, label) => <div className="t23-picks" role="group" aria-label={label}>{all.map(x => <button key={x} type="button" aria-pressed={v[k].includes(x)} onClick={() => flip(k, x)}>{x}</button>)}</div>
  return (
    <Drawer open={open} onClose={onClose} title="Tracker settings" sub="Same for every Team Leader"
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!!bad || busy} onClick={() => onSave(v)}>Save</button>{bad && <span className="t23-ask" role="alert">{bad}</span>}</>}>
      <div className="t23-p t23-rules" data-tracker-rules>
        <section className="t23-sec"><div className="t23-rule is-head"><span className="tp-grow" /><small>Watch</small><small>Off Track</small></div>
          {NUM.map(([label, sub, a, b]) => <div key={a} className="t23-rule"><span className="tp-grow"><b>{label}</b><small>{sub}</small></span>{n(a, `${label}, Watch`)}{n(b, `${label}, Off Track`)}</div>)}
          <div className="t23-rule"><span className="tp-grow"><b>Same step</b><small>days in any other step, 0 is off</small></span>{n('same_step', 'Same step, Watch')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Close rate goal</b><small>under it is Watch, %</small></span>{n('close_goal', 'Close rate goal')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Calls before it counts</b><small>fewer calls than this, no Watch</small></span>{n('close_min_calls', 'Calls before the close rate counts')}<i /></div>
          <div className="t23-rule"><span className="tp-grow"><b>Only carriers they still need</b><small>an extra carrier waiting won’t flag them</small></span><Switch on={v.carriers_needed_only} onChange={x => set({ carriers_needed_only: x })} label="Only carriers they still need" /></div>
        </section>
        <section className="t23-sec"><h3>Tier 1 carriers</h3>{picks('tier1', CARRIERS, 'Tier 1 carriers')}</section>
        <section className="t23-sec"><h3>Tier 2 carriers</h3>{picks('tier2', CARRIERS, 'Tier 2 carriers')}</section>
        <section className="t23-sec"><h3>“Partial” counts as done</h3>{picks('partial_counts', CARRIERS, 'Partial counts as done')}</section>
        <section className="t23-sec"><h3>Lead states ({v.states.length})</h3>{picks('states', PICK_STATES, 'Lead states')}
          <div className="t23-rule"><span className="tp-grow"><b>States to start</b></span>{n('states_now', 'States to start')}</div>
          <div className="t23-rule"><span className="tp-grow"><b>States within 30 days</b></span>{n('states_later', 'States within 30 days')}</div></section>
        {admin && <section className="t23-sec"><h3>Discord</h3>
          <div className="t23-rule"><span className="tp-grow"><b>One daily line in leaders-chat</b><small>{line ? `“${line}” with a link here` : 'Nothing to say today, so nothing would post'}. Agents never get a message.</small></span>
            <Switch on={v.discord_daily} onChange={x => set({ discord_daily: x })} label="One daily line in leaders-chat" /></div></section>}
        {admin && <AthenaAdmin real={real} />}
      </div>
    </Drawer>
  )
}
