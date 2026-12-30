import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowUp, Check, ChevronLeft, ChevronRight, Copy, Keyboard, Lightbulb, ListTodo, Mic, Plus, RotateCcw, Settings, ThumbsDown, Trash2, X } from 'lucide-react'
import AthenaMark from './AthenaMark'
import { Switch, useNote } from './kit'
import { useSampleClients, useSampleLeads } from './data'
import { useAgentIndex } from './useAgentFind'
import { usePhone } from './m/phone'
import { useTheme } from '../hooks/useTheme'
import { usePortalAgain } from '../hooks/athenaReal1235'
import { closeAthena35, openAthena35, useAthena35, useAthena35Ui, useTalk35 } from './useAthena35'
import { pageNow, wayTo } from '../lib/athenaPage1235'
import { whenWord } from '../lib/athena1224.js'
import { sourceWhen } from '../lib/source1229.js'
import Ideas from './TeamIdeas1238'
import { notForAthena } from '../lib/callSheetGuard1241.js'
import { useCallSheets } from './useCallSheet1241'
import { useDeals } from './useDeals1282'
import { usePayOn } from './usePay1243'
import './athena1235.css'
import './handbook1229.css'

// P1235 (Brayden, Dec 23: layout B, no question card) — Athena for every agent. One owl on every page; it opens this panel
// beside the page (over it on a phone). She answers from their own numbers, does small things at once with Undo, and shows a
// card first for anything that reaches someone else. What she may do is decided on the server.

export function Owl35({ className = '', size = 22, wig = {} }) {
  const a = useAthena35(); const ui = useAthena35Ui()
  if (!a.on) return null
  return <button type="button" className={className} aria-label="Athena" aria-haspopup="dialog" aria-expanded={ui.open} {...wig} onClick={e => { wig.onClick?.(e); openAthena35() }} data-owl><AthenaMark size={size} /></button>
}

// acts: what this shell opens itself (Import leads, Help). go: how it moves to a page.
export default function Athena1235({ acts, go }) {
  const a = useAthena35(); const ui = useAthena35Ui(); const loc = useLocation()
  const scene = a.api?.scene
  // a reminder or a link lands here: ?athena=1 opens her on the page it came to
  const asked = a.on && new URLSearchParams(loc.search).has('athena'); const picture = a.on && scene?.open
  useEffect(() => { if (asked || picture) openAthena35() }, [asked, picture])
  if (!a.on || !ui.open) return null
  return createPortal(<Panel a={a} acts={acts} go={go} />, document.body)
}

const FOCUS = 'button:not([disabled]), textarea, input, a[href]'
function Panel({ a, acts: given, go }) {
  const note = useNote(); const nav = useNavigate(); const loc = useLocation(); const phone = usePhone(); const portalAgain = usePortalAgain()
  const [theme, setTheme] = useTheme(); const index = useAgentIndex({ theme, phone })
  const { data: leads } = useSampleLeads(); const { data: clients } = useSampleClients()
  const { api, data: d, reload } = a; const scene = api.scene
  const [view, setView] = useState(scene?.view || 'chat')
  const [text, setText] = useState(''); const [sent, setSent] = useState(null); const [busy, setBusy] = useState(null); const [hint, setHint] = useState(null)
  const root = useRef(null); const box = useRef(null); const log = useRef(null)
  const sheets = useCallSheets(); const { on: sheetsOn, open: sheetOpen, store: sheetStore } = sheets
  const { on: dealsOn, store: dealStore, team: dealTeam } = useDeals() // P1282: she fills the deal in, they submit it
  const acts = useMemo(() => ({ ...given, ...(sheetsOn ? { openSheet: id => sheetStore.open({ id }) } : null), ...(dealsOn ? { deal: () => dealStore.open(), deals: () => dealStore.showList(true), openDeal: fill => dealStore.open({ fill }) } : null) }), [given, sheetsOn, sheetStore, dealsOn, dealStore])
  const payOn = usePayOn()
  const page = useMemo(() => ({ ...pageNow(loc.pathname, loc.search), ...(payOn ? { pay: true } : {}), ...(dealsOn ? { deals: true, ...(dealTeam === false ? { alone: true } : {}) } : {}), ...(sheetsOn ? { sheets: true, ...(sheetOpen ? { sheet: sheetOpen } : {}) } : {}) }), [loc.pathname, loc.search, payOn, dealsOn, dealTeam, sheetsOn, sheetOpen])
  const sees = page.key === 'lead' ? leads?.find(l => l.id === page.id) : page.key === 'client' ? clients?.find(c => c.id === page.id) : null
  const seesName = sees ? [sees.first_name || sees.client_first_name, sees.last_name || sees.client_last_name].filter(Boolean).join(' ') : ''
  const talk = useTalk35(a, { page, note, onEnd: reload })

  const { start, stop } = talk
  useEffect(() => { if (talk.on && !d.voice_on) stop() }, [talk.on, d.voice_on, stop])   // switched off while talking: the call ends
  const close = useCallback(() => { stop(); closeAthena35() }, [stop])
  const open = useCallback(key => {
    const w = wayTo(key, index, acts); if (phone) close()
    if (w.act) w.act(); else (go || nav)(w.to)
  }, [index, acts, phone, close, go, nav])

  const again = useCallback(() => { portalAgain(); if (sheetsOn) sheetStore.reread() }, [portalAgain, sheetsOn, sheetStore])
  // One thing at a time: the answer comes back as a message, so the chat is simply read again.
  const run = async (k, fn, changed = true) => {
    if (busy) return false
    setBusy(k)
    try { const r = await fn(); await reload(); if (changed) again(); if (r?.theme) setTheme(r.theme); if (r?.open) open(r.open); return true } catch (e) { await reload(); note.bad(e.message || 'That didn’t work. Try again.'); return false } finally { setBusy(null); setSent(null) }
  }
  const say = async (t, pick) => {
    const v = (t ?? text).trim(); if (!v || busy) return
    const stop = notForAthena(v, page); if (stop) { note(stop); return }   // P1241: never sent, never kept; their words stay in the box
    if (t == null) setText(''); setHint(null); setSent(v)
    if (!await run('say', () => api.say(v, page, pick)) && t == null) setText(v)
  }

  // P1229: an answer from the agency lands while she's open or closed: read the chat when she opens, and now and then while one is on its way.
  const quiet = useRef(true); useEffect(() => { quiet.current = !busy }, [busy])
  useEffect(() => { reload() }, [reload])
  useEffect(() => { if (!d.asking || !a.real || talk.on) return undefined; const i = setInterval(() => { if (quiet.current && !document.hidden) reload() }, 12000); return () => clearInterval(i) }, [d.asking, a.real, talk.on, reload])

  // While talking, a page she opens or a theme she sets comes in as a card: done once, only if it is new.
  const seen = useRef(null)
  useEffect(() => {
    if (!talk.on || !talk.since) { seen.current = null; return }
    seen.current ||= new Set()
    for (const m of d.messages) if (m.at > talk.since && !seen.current.has(m.id)) {
      seen.current.add(m.id); let changed = false
      for (const c of m.cards) { if (c.type === 'open') { const w = wayTo(c.to, index, acts); if (w.act) w.act(); else (go || nav)(w.to) } if (c.type === 'theme') setTheme(c.theme); if (c.type === 'done') changed = true }
      if (changed) again()
    }
  }, [d.messages, talk.on, talk.since, index, acts, go, nav, setTheme, again])

  // Esc closes; on a phone, where she covers the page, Tab stays inside and the page behind can't scroll.
  useEffect(() => {
    const was = document.activeElement; if (!phone) box.current?.focus()
    return () => { if (was?.isConnected) was.focus?.() }
  }, [phone])
  useEffect(() => {
    const el = root.current
    const key = e => {
      if (e.key === 'Escape' && !e.defaultPrevented && (phone || el?.contains(document.activeElement))) { e.preventDefault(); close() }
      if (e.key !== 'Tab' || !phone) return
      const f = [...el.querySelectorAll(FOCUS)]; if (!f.length) return
      const i = f.indexOf(document.activeElement)
      if (e.shiftKey ? i <= 0 : i === f.length - 1 || i < 0) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0).focus() }
    }
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key)
  }, [phone, close])
  useEffect(() => {   // the phone's keyboard: the typing box rides on top of it
    const vv = window.visualViewport; if (!phone || !vv) return undefined
    const fit = () => root.current?.style.setProperty('--a35-kb', `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`)
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit()
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit) }
  }, [phone])
  const last = d.messages.at(-1)?.id
  useLayoutEffect(() => { if (view === 'chat' && log.current) log.current.scrollTop = log.current.scrollHeight }, [last, sent, view, talk.on])
  useLayoutEffect(() => { const t = box.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 132)}px` } }, [text, view, talk.on])
  useEffect(() => { if (scene?.talk) start() }, [scene, start])

  const title = { todos: 'To-dos', settings: 'Settings', ideas: 'Your team’s ideas' }[view] || 'Athena'
  const card = { d, busy, phone, open, note, say, run, api, change: c => { run(c.action_id, () => (c.team ? api.teamTap : api.tap)(c.action_id, false), false); setHint('What should change?'); box.current?.focus() } }
  const since = talk.on ? d.messages.filter(m => m.at > talk.since && m.cards.length) : []
  return (
    <div className="tp a35-layer" onClick={e => { if (e.target === e.currentTarget) close() }}>
      <section className={`tp-sheet ov-card a35${talk.on ? ' is-talk' : ''}`} role="dialog" aria-modal={phone || undefined} aria-label="Athena" ref={root} data-athena35={view}>
        <header>
          {view !== 'chat' && <button type="button" aria-label="Back to the chat" onClick={() => setView('chat')}><ChevronLeft size={22} /></button>}
          <div className="tp-grow"><h2>{title}</h2>{view === 'chat' && <small>{seesName ? `Looking at ${seesName}` : 'Your assistant'}</small>}</div>
          {view === 'chat' && !talk.on && <>{d.ideas && <button type="button" aria-label="Your team’s ideas" onClick={() => setView('ideas')}><Lightbulb size={20} /></button>}<button type="button" aria-label="To-dos" onClick={() => setView('todos')}><ListTodo size={20} /></button><button type="button" aria-label="Settings" onClick={() => setView('settings')}><Settings size={20} /></button></>}
          <button type="button" className="is-x" aria-label="Close" onClick={close}><X size={18} /></button>
        </header>
        {view === 'todos' && <Todos d={d} api={api} run={run} busy={busy} />}
        {view === 'ideas' && d.ideas && <Ideas d={d} api={api} run={run} busy={busy} />}
        {view === 'settings' && <Prefs d={d} api={api} run={run} />}
        {view === 'chat' && talk.on && <>
          <div className="a35-talk"><span className="a35-owl" data-state={talk.state}><i /><i /><AthenaMark size={64} /></span><b aria-live="polite">{{ wait: 'Connecting', hear: 'Listening', say: 'Talking' }[talk.state]}</b>
            {talk.lines.map((l, i) => <p key={i} className={l.you ? 'is-you' : ''}>{l.text}</p>)}
            {since.length > 0 && <div className="a35-seen">{since.slice(-2).flatMap(m => m.cards.map((c, i) => <Card key={`${m.id}${i}`} c={c} x={card} />))}</div>}</div>
          <footer className="is-talk"><button type="button" className="a35-side" onClick={stop}><Keyboard size={18} aria-hidden="true" />Type</button><button type="button" className="a35-stop" onClick={stop}><X size={20} aria-hidden="true" />Stop</button></footer>
        </>}
        {view === 'chat' && !talk.on && <>
          <ol className="a35-log" ref={log} aria-live="polite" tabIndex={-1}>
            {!d.messages.length && !sent && <Hers><p>Hi. Ask me about your leads, clients{d.thumbs ? ', day or Eterna' : ' or day'}, or tell me what to do.</p></Hers>}
            {d.messages.map((m, i) => (m.role === 'you'
              ? <li key={m.id} className="is-you"><p>{m.text}</p></li>
              : <Hers key={m.id}>{m.text && <p>{m.text}</p>}{m.cards.map((c, j) => <Card key={j} c={c} x={card} last={i === d.messages.length - 1} />)}{d.thumbs && m.text && i > 0 && <Thumb on={d.thumbs.includes(m.id)} busy={!!busy} onTap={on => run(m.id, () => api.thumb(m.id, on), false)} />}</Hers>))}
            {sent && d.messages.at(-1)?.text !== sent && <li className="is-you"><p>{sent}</p></li>}
            {busy === 'say' && <Hers><span className="a35-dots" role="status" aria-label="Athena is working on it"><i /><i /><i /></span></Hers>}
            {d.capped && <li className="a35-cap"><p>I’ve hit your limit for this month, so I’m back on the 1st. Everything in Ohvara still works as normal.</p></li>}
          </ol>
          <footer>
            <textarea ref={box} className="a35-box" rows={1} maxLength={2000} value={text} disabled={d.capped} placeholder={hint || 'Tell Athena or ask'} aria-label="Message Athena" onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say() } }} />
            {d.voice_on && !d.capped && <button type="button" className="a35-mic" aria-label="Talk to Athena" onClick={start}><Mic size={20} /></button>}
            <button type="button" className="a35-send" aria-label="Send" disabled={!text.trim() || !!busy || d.capped} onClick={() => say()}><ArrowUp size={20} /></button>
          </footer>
        </>}
      </section>
    </div>
  )
}
// P1229: this answer was no good. The question goes on the list of what she should know.
const Thumb = ({ on, busy, onTap }) => <button type="button" className="a35-thumb" aria-pressed={on} aria-label={on ? 'Take back “Not helpful”' : 'Not helpful'} disabled={busy} onClick={() => onTap(!on)} data-thumb><ThumbsDown size={14} aria-hidden="true" />{on && 'Not helpful. Thanks'}</button>
const Hers = ({ children }) => <li><span className="a35-face"><AthenaMark size={18} /></span><div>{children}</div></li>

const STATE = { done: 'Done', no: 'Left as it was', undone: 'Undone', stale: 'Out of date', failed: 'Didn’t go through', running: 'Working on it' }
function Card({ c, x, last }) {
  const { d, busy, open, say, run, api, note, change, phone } = x
  const st = d.actions[c.action_id]; const undo = () => run(c.action_id, () => (c.team ? api.teamUndo : api.undo)(c.action_id))
  const undoBtn = <button type="button" disabled={!!busy} onClick={undo} data-undo><RotateCcw size={14} aria-hidden="true" />Undo</button>
  // P1229: the page the answer rests on and that page's own date, under every answer about their agency
  if (c.type === 'book') return c.from?.length ? <ul className="a35-from" aria-label="Where this is from" data-from>{c.from.map(f => <li key={f.page}>{f.link ? <a href={f.link} target="_blank" rel="noreferrer">{f.page}</a> : f.page}{sourceWhen(f) && `, ${sourceWhen(f)}`}</li>)}</ul> : null
  if (c.type === 'theme') return <p className="a35-done"><Check size={16} aria-hidden="true" /><span>{c.theme === 'dark' ? 'Dark mode' : 'Light mode'}</span></p>
  if (c.type === 'done') return (
    <p className={`a35-done${st?.status === 'undone' ? ' is-undone' : ''}`} data-card="done"><Check size={16} aria-hidden="true" />
      <span>{c.ref ? <button type="button" className="a35-who" onClick={() => open(c.ref)}>{c.who}</button> : <b>{c.who || c.name}</b>}: {c.what || (c.words || []).join(', ')}</span>
      {st?.status === 'undone' ? <em>Undone</em> : st?.undo ? undoBtn : null}</p>
  )
  if (c.type === 'which' || c.type === 'pick') {
    const rows = c.rows || c.options.map(o => ({ ref: null, name: o.name }))
    return <ul className="a35-list" data-card="which">{rows.map(r => <li key={r.ref || r.name}><button type="button" disabled={!last || !!busy} onClick={() => say(r.name, r.ref)}><span><b>{r.name}</b>{r.sub && <small>{r.sub}</small>}</span><ChevronRight size={17} aria-hidden="true" /></button></li>)}</ul>
  }
  if (c.type === 'go') return <ul className="a35-list" data-card="go">{c.links.map(l => <li key={l.to}><button type="button" onClick={() => open(l.to)}><span><b>Open {l.label}</b></span><ChevronRight size={17} aria-hidden="true" /></button></li>)}</ul>
  if (c.type === 'draft') return <Local c={{ ...c, title: `Text ${c.name}`, words: c.text, rows: [], yes: 'Copy' }} note={note} phone={phone} />
  if (c.type === 'show' && c.local) return <Local c={c} note={note} phone={phone} />
  if (c.type !== 'show' && c.type !== 'confirm') return null
  const rows = c.rows || (c.after != null ? [['Before', c.before], ['After', c.after]] : [])
  return (
    <section className={`a35-show${st?.status === 'waiting' ? '' : ' is-shut'}`} aria-label={c.title} data-card="show" data-status={st?.status}>
      <h3>{c.title}</h3>
      {c.words && <blockquote>{c.words}</blockquote>}
      {(c.lines || []).map(l => <p key={l}>{l}</p>)}
      {rows.length > 0 && <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {st?.status === 'waiting'
        ? <div className="a35-go"><button type="button" className="is-yes" disabled={!!busy} onClick={() => run(c.action_id, () => (c.team ? api.teamTap : api.tap)(c.action_id, true))} data-yes>{busy === c.action_id ? 'One moment' : c.yes || 'Yes'}</button><button type="button" disabled={!!busy} onClick={() => change(c)} data-no>Change</button></div>
        : <p className="a35-state">{STATE[st?.status] || 'Out of date'}{st?.undo && undoBtn}</p>}
    </section>
  )
}
// A text or email: it opens in their own Messages or Mail, ready to send. She never sends it.
function Local({ c, note, phone }) {
  const mail = c.local === 'mail'; const to = mail ? c.to : String(c.to || '').replace(/[^\d+]/g, '')
  const href = mail ? `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(c.subject || '')}&body=${encodeURIComponent(c.words)}` : `sms:${to}?&body=${encodeURIComponent(c.words)}`
  const copy = () => navigator.clipboard?.writeText(c.words).then(() => note('Copied'), () => note.bad('Copy didn’t work. Select the text instead.'))
  return (
    <section className="a35-show" aria-label={c.title} data-card="local">
      <h3>{c.title}</h3><blockquote>{c.words}</blockquote>
      {c.rows.length > 0 && <dl>{c.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <div className="a35-go">{to && <a className={`is-yes${phone || mail ? '' : ' is-wide'}`} href={href}>{c.yes}</a>}<button type="button" onClick={copy}><Copy size={16} aria-hidden="true" />Copy</button></div>
    </section>
  )
}

function Todos({ d, api, run, busy }) {
  const [t, setT] = useState(''); const add = async e => { e.preventDefault(); const v = t.trim(); if (v && await run('todo', () => api.todoAdd(v), false)) setT('') }
  return (
    <div className="a35-page">
      <form onSubmit={add} className="a35-add"><input value={t} maxLength={300} onChange={e => setT(e.target.value)} placeholder="Add a to-do" aria-label="Add a to-do" /><button type="submit" aria-label="Add" disabled={!t.trim() || !!busy}><Plus size={20} /></button></form>
      {!d.todos.length && <p className="a35-none">Nothing here yet. Say “remind me to call Mark Friday at 3” and she adds it.</p>}
      <ul className="a35-todos">{d.todos.map(x => (
        <li key={x.id} className={x.done ? 'is-done' : ''}>
          <button type="button" role="checkbox" aria-checked={!!x.done} aria-label={x.text} disabled={!!busy} onClick={() => run(x.id, () => api.todoDone(x.id, !x.done), false)}><i>{x.done && <Check size={15} aria-hidden="true" />}</i></button>
          <span><b>{x.text}</b>{(x.due || x.remind) && <small>{[x.due && whenWord(x.due), x.remind && 'reminder on'].filter(Boolean).join(' · ')}</small>}</span>
          <button type="button" aria-label={`Delete ${x.text}`} disabled={!!busy} onClick={() => run(x.id, () => api.todoDrop(x.id), false)}><Trash2 size={17} /></button>
        </li>))}</ul>
    </div>
  )
}
function Prefs({ d, api, run }) {
  return (
    <div className="a35-page">
      {d.voice_ok && <div className="a35-row"><span><b>Talk to Athena</b><small>Tap the microphone and talk back and forth until you stop. Typing always works.</small></span><Switch on={d.voice_on} label="Talk to Athena" onChange={on => run('voice', () => api.voiceSet(on), false)} /></div>}
      <div className="a35-row"><span><b>What she sees</b><small>Only what you can already open in Ohvara: your leads, clients, calendar, calls, texts and bills.</small></span></div>
      <div className="a35-row"><span><b>What she does</b><small>Notes, to-dos and reminders right away, with Undo. Anything that reaches someone else waits for your tap. Never payments, deleting or opt-outs.</small></span></div>
      <div className="a35-row"><span><b>What she did</b><small>All of it is in your Activity.</small></span></div>
    </div>
  )
}
