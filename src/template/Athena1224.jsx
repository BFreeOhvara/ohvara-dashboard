import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowUp, Check, CalendarClock, ChevronRight, ListTodo, MessageSquare, RotateCcw, Settings, Copy } from 'lucide-react'
import { Drawer, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { timeOptions } from './selectOptions'

import { dayDate } from '../lib/tracker1223.js'
import { addDays, firstOf, localParts, saidWords, whenWord, withPrefs } from '../lib/athena1224.js'
import { leadName } from '../lib/athenaWho1224.js'
import { paths } from './paths'
import AthenaMark from './AthenaMark'
import AthenaCalls from './AthenaCalls1228'
import { CALLS_SHOWN } from '../lib/athenaCall1228.js'
import { useAthena, useAthenaUi, useRun, openAthena, closeAthena } from './useAthena1224'
import './athena1224.css'

// P1224 (Brayden, Dec 21) — Athena, the team's AI. A button on every page for Team Leaders; it opens this sheet. She asks
// (one check-in a day, answers are taps), they tell her things in plain words, and the Tracker changes with an Undo. The
// rules and the wording are in lib/athena1224.js; what she may do is in lib/athenaTools1224.js and checked on the server.

export function AthenaButton({ className = 'fx-ib tp-wig', wig = {}, size = 18 }) {
  const a = useAthena()
  if (!a.on) return null
  return (
    <button type="button" className={`${className} at-btn`} aria-label={`${a.name}${a.waiting ? `, ${a.waiting} waiting for you` : ''}`} {...wig} onClick={e => { wig.onClick?.(e); openAthena() }} data-athena-open>
      <AthenaMark size={size + 3} />{a.waiting > 0 && <span className="fx-badge">{a.waiting}</span>}
    </button>
  )
}
// The phone app: at the end of the tab bar's row (P1230), never over a list.
export function AthenaFab() {
  const a = useAthena()
  if (!a.on) return null
  return (
    <button type="button" className="at-fab" aria-label={`${a.name}${a.waiting ? `, ${a.waiting} waiting for you` : ''}`} onClick={() => openAthena()} data-athena-open>
      <AthenaMark size={28} />{a.waiting > 0 && <span className="ma-badge">{a.waiting}</span>}
    </button>
  )
}

export function AthenaHost() {
  const a = useAthena()
  const ui = useAthenaUi()
  const loc = useLocation()
  // a notification lands here: ?athena=1 opens her on the page it came to
  useEffect(() => { if (a.on && new URLSearchParams(loc.search).get('athena')) openAthena() }, [a.on, loc.search])
  if (!a.on) return null
  return <Sheet key={a.real ? 'real' : 'sample'} a={a} ui={ui} />
}

const VIEW = { chat: null, todos: 'To-dos', settings: 'Settings' }
function Sheet({ a, ui }) {
  const note = useNote()
  const nav = useNavigate()
  const [view, setView] = useState('chat')
  const [busy, run] = useRun(a, note)
  const d = a.data
  const [text, setText] = useState('')
  const [sent, setSent] = useState(null)
  const close = useCallback(() => { closeAthena(); setView('chat') }, [])
  const openPerson = useCallback(id => { closeAthena(); nav(`${paths.team()}?tab=tracker&person=${id}`) }, [nav])
  const send = async t => {
    const v = (t ?? text).trim()
    if (!v || busy) return
    setText(''); setSent(v)
    const ok = await run('say', () => a.api.say(v))
    setSent(null)
    if (!ok) setText(v)
  }
  const todos = (d.todos || []).filter(t => !t.done).length
  const title = VIEW[view] || a.name
  return (
    <Drawer open={ui.open} onClose={close} title={title} sub={view === 'chat' ? `AI for ${d.team}’s leaders` : null} onBack={view === 'chat' ? null : () => setView('chat')}
      footer={view === 'chat' ? <Composer text={text} setText={setText} busy={busy === 'say'} send={send} name={a.name} fresh={!d.messages.some(m => m.role === 'you')} /> : null}>
      <div className="at" data-athena={view}>
        <div className="at-tools">
          <button type="button" className={`fx-pillbtn${view === 'todos' ? ' is-on' : ''}`} aria-pressed={view === 'todos'} onClick={() => setView(view === 'todos' ? 'chat' : 'todos')}><ListTodo size={15} aria-hidden="true" />To-dos{todos > 0 && <b className="tm-mono">{todos}</b>}</button>
          <button type="button" className={`fx-pillbtn${view === 'settings' ? ' is-on' : ''}`} aria-pressed={view === 'settings'} onClick={() => setView(view === 'settings' ? 'chat' : 'settings')}><Settings size={15} aria-hidden="true" />Settings</button>
        </div>
        {view === 'chat' && <Chat a={a} d={d} sent={sent} busy={busy} run={run} openPerson={openPerson} send={send} />}
        {view === 'todos' && <Todos d={d} busy={busy} run={run} api={a.api} openPerson={openPerson} />}
        {view === 'settings' && <Prefs a={a} d={d} busy={busy} run={run} />}
      </div>
    </Drawer>
  )
}

const CHIPS = [['Who needs help?', 'Who needs help?', true], ['What does ___ need?', 'What does ', false], ['Add a recruit', 'Add a recruit: ', false]]
function Composer({ text, setText, busy, send, name, fresh }) {
  const box = useRef(null)
  useLayoutEffect(() => { const e = box.current; if (!e) return; e.style.height = 'auto'; e.style.height = `${Math.min(e.scrollHeight, 132)}px` }, [text])
  const chip = ([, v, now]) => { if (now) send(v); else { setText(v); const e = box.current; requestAnimationFrame(() => { e?.focus(); e?.setSelectionRange(v.length, v.length) }) } }
  return (
    <div className="at-foot">
      {(fresh || !text) && <div className="at-chips" role="group" aria-label="Try">{CHIPS.map(c => <button key={c[0]} type="button" className="fx-pillbtn" disabled={busy} onClick={() => chip(c)}>{c[0]}</button>)}</div>}
      <form className="at-form" onSubmit={e => { e.preventDefault(); send() }}>
        <textarea ref={box} rows={1} className="tp-input" value={text} maxLength={2000} placeholder={`Tell ${name} or ask`} aria-label={`Message ${name}`} enterKeyHint="send"
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
        <button type="submit" className="at-send" aria-label="Send" disabled={busy || !text.trim()}><ArrowUp size={20} aria-hidden="true" /></button>
      </form>
    </div>
  )
}

function Chat({ a, d, sent, busy, run, openPerson, send }) {
  const end = useRef(null)
  const count = d.messages.length + (sent ? 1 : 0)
  const seen = useRef(0)
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: seen.current ? 'smooth' : 'auto' }); seen.current = count }, [count, sent])
  const lines = useMemo(() => linker(d.people, openPerson), [d.people, openPerson])
  if (!d.messages.length && !sent) return (
    <div className="at-empty"><span className="at-mark is-big"><AthenaMark size={34} /></span><b>Tell me what happened, or ask.</b>
      <p>“Marcus passed today, fingerprints Thursday.” I’ll update the Tracker and show you what changed.</p></div>
  )
  const dayAt = m => (m ? localParts(new Date(m.at)).day : null)
  return (
    <ol className="at-log" aria-live="polite">
      {d.messages.map((m, n) => {
        const head = dayAt(m) !== dayAt(d.messages[n - 1]) ? dayAt(m) : null
        return (
          <li key={m.id} className={`at-m is-${m.role === 'you' ? 'you' : 'her'}`} data-role={m.role}>
            {head && <span className="at-day">{head === localParts().day ? 'Today' : dayDate(head)}</span>}
            {m.role !== 'you' && <span className="at-mark"><AthenaMark size={18} /></span>}
            <div className="at-body">
              {m.text && <p className="at-text">{m.role === 'you' ? m.text : lines(m.text)}</p>}
              {(m.cards || []).map((c, i) => <Card key={i} c={c} d={d} last={m.id === d.messages[d.messages.length - 1].id} api={a.api} busy={busy} run={run} openPerson={openPerson} send={send} />)}
            </div>
          </li>
        )
      })}
      {sent && !d.messages.some((m, i) => m.role === 'you' && m.text === sent && i >= d.messages.length - 1) && <li className="at-m is-you"><div className="at-body"><p className="at-text">{sent}</p></div></li>}
      {busy === 'say' && <li className="at-m is-her" role="status" aria-label={`${a.name} is thinking`}><span className="at-mark"><AthenaMark size={18} /></span><span className="at-dots" aria-hidden="true"><i /><i /><i /></span></li>}
      <li ref={end} className="at-end" aria-hidden="true" />
    </ol>
  )
}

// Names of people on the team become taps to their page.
function linker(people, openPerson) {
  const by = new Map(people.map(p => [p.name, p]))
  const names = [...by.keys()].filter(n => n.length > 2 && people.filter(p => p.name === n).length === 1).sort((x, y) => y.length - x.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!names.length) return t => t
  const re = new RegExp(`(${names.join('|')})`, 'g')
  return t => t.split(re).map((s, i) => (by.has(s) ? <button key={i} type="button" className="at-name" onClick={() => openPerson(by.get(s).id)}>{s}</button> : s))
}

function Card({ c, d, last, api, busy, run, openPerson, send }) {
  // P1233: questions live in the bell now. The ones she asked before stay readable here, with what was said.
  if (c.type === 'ask' && d.cfg.tracker_notes) { const q = d.asks[c.ask_id]; return q ? <div className="at-ask is-shut" data-ask={q.id} data-status={q.status}><p className="at-q">{q.text}</p><span className="at-state">{['open', 'unconfirmed'].includes(q.status) ? 'In your notifications' : q.said ? saidWords(q) : 'Already up to date'}</span></div> : null }
  if (c.type === 'ask') return d.asks[c.ask_id] ? <Ask q={d.asks[c.ask_id]} d={d} api={api} busy={busy} run={run} openPerson={openPerson} /> : null
  if (c.type === 'pick') return <div className="at-ans">{c.options.map(o => <button key={o.id} type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => send(o.name)}>{o.name}</button>)}</div>
  const st = d.actions[c.action_id]
  if (c.type === 'done') return (
    <div className={`at-card is-done${st === 'undone' ? ' is-undone' : ''}`} data-card="done">
      <Check size={16} aria-hidden="true" />
      <span className="tp-grow"><button type="button" className="at-name" onClick={() => openPerson(c.person_id)}>{c.name}</button>{c.words.map(w => <small key={w}>{w}</small>)}</span>
      {st === 'undone' ? <span className="at-state">Undone</span> : st === 'done' ? <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => run('undo', () => api.undo(c.action_id), 'Put back how it was')} data-undo><RotateCcw size={14} aria-hidden="true" />Undo</button> : null}
    </div>
  )
  if (c.type === 'confirm') return (
    <div className="at-card is-confirm" data-card="confirm">
      <b>{c.title}</b>
      {c.after != null ? <dl><div><dt>Before</dt><dd>{c.before}</dd></div><div><dt>After</dt><dd>{c.after}</dd></div></dl> : c.lines.map(l => <small key={l}>{l}</small>)}
      {st === 'waiting' ? <span className="at-ans">
        <button type="button" className={c.tone === 'rose' ? 'tp-btn tp-danger' : 'fx-pillbtn is-on'} disabled={!!busy} onClick={() => run('confirm', () => api.confirm(c.action_id, true))} data-yes>{c.yes || 'Yes'}</button>
        <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => run('confirm', () => api.confirm(c.action_id, false))}>No, leave it</button>
      </span> : <span className="at-state">{st === 'no' ? 'Left as it was' : st === 'undone' ? 'Undone' : 'Done'}{st === 'done' && <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => run('undo', () => api.undo(c.action_id), 'Put back how it was')} data-undo><RotateCcw size={14} aria-hidden="true" />Undo</button>}</span>}
    </div>
  )
  // two leaders, two answers: both are shown and the one who came second picks
  if (c.type === 'clash') {
    const q = d.asks[c.ask_id]; const go = (picks, x) => run(`ask:${c.ask_id}`, () => api.answer(c.ask_id, picks, x))
    if (!q || !last || q.said !== c.was) return null
    return (
      <div className="at-ask" data-card="clash">
        <div className="at-ans">
          <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => go(c.picks, { keep: true })} data-keep>{c.by === 'You' ? 'Before' : c.by}: {c.theirs}</button>
          <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => go(c.picks, { instead: c.was, text: c.text })} data-mine>{c.by === 'You' ? 'Now' : 'Me'}: {c.mine}</button>
        </div>
      </div>
    )
  }
  if (c.type === 'draft') return <DraftCard c={c} phone={d.people.find(p => p.id === c.person_id)?.phone} />
  if (c.type === 'todo') return (
    <div className="at-card"><CalendarClock size={16} aria-hidden="true" /><span className="tp-grow"><b>{c.text}</b><small>{[c.due && whenWord(c.due), c.who !== 'you' && `for ${c.who}`, c.remind && 'reminder on'].filter(Boolean).join(' · ') || 'On your to-dos'}</small></span></div>
  )
  return null
}

export function DraftCard({ c, phone }) {
  const note = useNote()
  const [t, setT] = useState(c.text)
  const tel = String(phone || '').replace(/[^\d+]/g, '')
  const copy = () => navigator.clipboard?.writeText(t).then(() => note('Copied'), () => note('Copy didn’t work. Select the text instead.'))
  return (
    <div className="at-card is-draft" data-card="draft">
      <small>To {c.name}. Goes from your own phone when you press send there.</small>
      <textarea className="tp-input" rows={4} value={t} onChange={e => setT(e.target.value)} aria-label={`Message to ${c.name}`} />
      <span className="at-ans">
        {tel ? <a className="fx-pillbtn is-on" href={`sms:${tel}?&body=${encodeURIComponent(t)}`}><MessageSquare size={14} aria-hidden="true" />Open in Messages</a> : <small>No phone number on file</small>}
        <button type="button" className="fx-pillbtn" onClick={copy}><Copy size={14} aria-hidden="true" />Copy</button>
      </span>
    </div>
  )
}

// One question. A tap answers it; an answer with a day opens the day picker; several ticks are saved together.
const pickDays = ahead => { const t = localParts().day; return Array.from({ length: ahead ? 90 : 45 }, (_, i) => { const v = addDays(t, ahead ? i : -i); return { value: v, label: i === 0 ? 'Today' : i === 1 ? (ahead ? 'Tomorrow' : 'Yesterday') : dayDate(v) } }) }
// few (P1233, the bell): the first two answers and "Something else" for the rest.
export function Ask({ q, d, api, busy, run, openPerson, few = false }) {
  const [more, setMore] = useState(false)
  const [edit, setEdit] = useState(null) // the answer being changed
  const [on, setOn] = useState({}) // multi: { id: date | true }
  const [ask, setAsk] = useState(null) // the answer waiting for a day or a line
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const [words, setWords] = useState('')
  const wait = !!busy
  const go = (picks, x) => run(`ask:${q.id}`, () => api.answer(q.id, picks, edit != null ? { ...x, instead: edit } : x)).then(ok => { if (ok) { setEdit(null); setOn({}); setAsk(null) } })
  const nm = q.call || (q.name || '').split(' ')[0]; const last = q.person_id && nm && q.text.includes(nm)
  const head = <p className="at-q">{last ? <>{q.text.split(nm)[0]}<button type="button" className="at-name" onClick={() => openPerson(q.person_id)}>{nm}</button>{q.text.split(nm).slice(1).join(nm)}</> : q.text}</p>
  const open = ['open', 'unconfirmed'].includes(q.status)
  // who is on it, so everyone can see whose question it probably is
  const p = q.person_id && d.people.find(x => x.id === q.person_id); const on_ = p && d.leaders.find(l => l.id === p.handler)
  const lead = n => leadName(n, d.leaders, d.people); const who = p && (q.call || firstOf(p.name))
  const hand = p && d.leaders.length > 1 && <small className="at-hand">{!on_ ? `Nobody is handling ${who} yet` : on_.id === d.me ? `You’re handling ${who}` : `${lead(on_.name)} is handling ${who}`}</small>
  if ((!open || q.unsure) && edit == null) {
    const by = q.said && q.by_id && q.by_id !== d.me ? `${lead(q.by)}: ` : ''
    const line = open ? 'You’re not sure. The other leaders can still answer' : q.said ? `${by}${saidWords(q)}` : 'Already up to date'
    return (
      <div className="at-ask is-shut" data-ask={q.id} data-status={open ? 'unsure' : q.status}>{head}
        <span className="at-state">{line}{q.next ? ` · I’ll ask again ${dayDate(q.next)}` : ''}
          {q.status !== 'closed' && <button type="button" className="at-name at-change" disabled={wait} onClick={() => setEdit(q.said || '')} data-change>{open ? 'Answer' : 'Change'}</button>}</span>
      </div>
    )
  }
  const tap = a => {
    if (a.date || a.words) { setAsk(ask?.id === a.id ? null : a); setDay(''); setTime(''); setWords(''); return }
    if (q.multi && !a.again && a.id !== 'nobody') { setOn(o => { const n = { ...o }; if (n[a.id]) delete n[a.id]; else n[a.id] = true; return n }); return }
    go([{ id: a.id }])
  }
  const save = () => {
    const date = time ? `${day}T${time}` : day
    if (q.multi) { setOn(o => ({ ...o, [ask.id]: date })); setAsk(null); return }
    go([{ id: ask.id, ...(ask.date ? { date } : {}) }], ask.words ? { text: words } : {})
  }
  const picked = Object.keys(on)
  const short = few && !more && !q.rows && !q.multi && edit == null && q.answers.length > 3
  const pick = (id, is) => setOn(o => { const n = { ...o }; if (n[id] === is) delete n[id]; else n[id] = is; return n })
  return (
    <div className="at-ask" data-ask={q.id} data-status="open">
      <div>{head}{hand}</div>
      {q.rows && <ul className="at-rows">{q.rows.map(r => (
        <li key={r.id} role="group" aria-label={r.label}><span><b>{r.label}</b>{r.note && <small>{r.note}</small>}</span>
          <div className="at-seg">{q.choices.map(c => <button key={c.id} type="button" className={`fx-pillbtn${on[r.id] === c.id ? ' is-on' : ''}`} aria-pressed={on[r.id] === c.id} disabled={wait} onClick={() => pick(r.id, c.id)} data-pick={`${r.id}:${c.id}`}>{c.label}</button>)}</div></li>))}</ul>}
      {(q.answers.length > 0 || edit != null) && <div className="at-ans">
        {(short ? q.answers.slice(0, 2) : q.answers).filter(() => !q.rows || !picked.length).map(a => <button key={a.id} type="button" className={`${a.tone === 'rose' ? 'tp-btn tp-danger' : 'fx-pillbtn'}${on[a.id] || ask?.id === a.id ? ' is-on' : ''}`} aria-pressed={q.multi && !a.again && a.id !== 'nobody' ? !!on[a.id] : undefined} disabled={wait} onClick={() => tap(a)} data-answer={a.id}>
          {on[a.id] && <Check size={14} aria-hidden="true" />}{a.label}{typeof on[a.id] === 'string' ? `, ${dayDate(on[a.id])}` : ''}</button>)}
        {short && <button type="button" className="fx-pillbtn" disabled={wait} onClick={() => setMore(true)} data-more>Something else</button>}
        {edit != null && <button type="button" className="at-name at-change" disabled={wait} onClick={() => { setEdit(null); setOn({}); setAsk(null) }}>Never mind</button>}
      </div>}
      {ask && (
        <form className="at-more" onSubmit={e => { e.preventDefault(); save() }}>
          {ask.date ? <>
            <Select label={ask.ahead ? 'What day?' : 'Which day?'} value={day} placeholder="Pick a day" onChange={setDay} search={false} options={pickDays(ask.ahead)} />
            {ask.time && <Select label="What time?" value={time} placeholder="Time, if you know it" onChange={setTime} search={false} options={timeOptions(7, 20, 30)} />}
          </> : <input className="tp-input" value={words} onChange={e => setWords(e.target.value)} placeholder={ask.words} aria-label={ask.words} maxLength={ask.as === 'blocker' ? 120 : 300} />}
          <button type="submit" className="fx-pillbtn is-on" disabled={wait || (ask.date ? !day : !words.trim())}>Save</button>
        </form>
      )}
      {q.multi && picked.length > 0 && !ask && <button type="button" className="fx-pillbtn is-on at-save" disabled={wait} onClick={() => go(picked.map(id => ({ id, ...(q.rows ? { is: on[id] } : typeof on[id] === 'string' ? { date: on[id] } : {}) })))} data-save>Save {picked.length}</button>}
    </div>
  )
}

function Todos({ d, busy, run, api, openPerson }) {
  const open = d.todos.filter(t => !t.done); const done = d.todos.filter(t => t.done).slice(-10).reverse()
  if (!d.todos.length) return <div className="at-empty"><b>Nothing to do yet</b><p>Say “Remind me to call Owen tomorrow” and it lands here.</p></div>
  const row = t => {
    const p = d.people.find(x => x.id === t.person_id); const mine = t.who === d.me
    return (
      <li key={t.id} className={t.done ? 'is-done' : ''}>
        <button type="button" role="checkbox" aria-checked={t.done} aria-label={`${t.text}: done`} className="at-tick" disabled={!!busy} onClick={() => run('todo', () => api.todoDone(t.id, !t.done))}>{t.done && <Check size={16} aria-hidden="true" />}</button>
        <span className="tp-grow"><b>{t.text}</b><small>{[t.due && whenWord(t.due), !mine && `for ${d.leaders.find(l => l.id === t.who)?.name || 'another leader'}`].filter(Boolean).join(' · ')}</small></span>
        {p && <button type="button" className="at-name" onClick={() => openPerson(p.id)}>{p.name}<ChevronRight size={13} aria-hidden="true" /></button>}
      </li>
    )
  }
  return <><ul className="at-todos">{open.map(row)}</ul>{!open.length && <p className="tp-sub">All done.</p>}{done.length > 0 && <><h3 className="at-h">Done</h3><ul className="at-todos">{done.map(row)}</ul></>}</>
}

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: h, label: `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` }))
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function Prefs({ a, d, busy, run }) {
  const p = withPrefs(d.prefs)
  const set = patch => run('prefs', () => a.api.prefs(patch))
  const quiet = h => (p.quiet_from > p.quiet_to ? h >= p.quiet_from || h < p.quiet_to : h >= p.quiet_from && h < p.quiet_to)
  return (
    <div className="at-prefs">
      <div className="at-row"><span className="tp-grow"><b>Daily check-in</b><small>One {d.cfg.tracker_notes ? 'notification' : 'message'} with up to {d.cfg.max} questions, most urgent first.</small></span><Switch on={p.on} onChange={on => set({ on })} label="Daily check-in" /></div>
      <Field label="Check in at"><Select label="Check in at" value={p.hour} onChange={hour => set({ hour })} search={false} options={HOURS.filter(h => !quiet(h.value))} /></Field>
      <div className="at-days" role="group" aria-label="Days">{WEEK.map((w, i) => <button key={w} type="button" className={`fx-pillbtn${p.days.includes(i) ? ' is-on' : ''}`} aria-pressed={p.days.includes(i)} disabled={!!busy} onClick={() => set({ days: p.days.includes(i) ? p.days.filter(x => x !== i) : [...p.days, i].sort() })}>{w}</button>)}</div>
      <div className="at-two">
        <Field label="No pings from"><Select label="No pings from" value={p.quiet_from} onChange={quiet_from => set({ quiet_from })} search={false} options={HOURS} /></Field>
        <Field label="until"><Select label="No pings until" value={p.quiet_to} onChange={quiet_to => set({ quiet_to })} search={false} options={HOURS} /></Field>
      </div>
      <p className="tp-sub">Exam results can ping on their own the same day. Everything else waits for the check-in.</p>
      {CALLS_SHOWN && <AthenaCalls a={a} prefs={p} />}
      <h3 className="at-h">What {a.name} can’t do</h3>
      <p className="tp-sub">Text, call or post for you. See commissions, balances or client details. Remove someone or change a rule without your tap.</p>
    </div>
  )
}
