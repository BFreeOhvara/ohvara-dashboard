import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Search, Users, PhoneIncoming, FileText, LayoutGrid, ChevronRight, CornerDownLeft, Zap, Crosshair, TrendingUp, Sparkles, History, CircleHelp } from 'lucide-react'
import { useSampleClients, useSampleLeads } from './data'
import { stageChip } from './LeadOutcome'
import { clientStatus } from '../lib/clientCheck.js'
import { useClientStatusOf } from './checkSettings'
import { paths } from './paths'
import { still } from './motion'
import { rank, scoreRecord, queryWords, addRecent } from '../lib/finder.js'
import { suggestions } from './findIndex.js'
import { jumpTo } from './findJump'
import './find1171.css'

// The search palette: Ctrl/⌘K or the rail's Search. Centred over a dimmed, blurred page; results grouped with the
// typed letters marked. Keyboard first: ↑ ↓ to move, Enter to open, Esc.
// P1171: it finds everything the role can reach, not only people: Answers (a Team Leader's numbers), Actions (they
// open the drawer), Pages and their tabs, On this page (the page opens, scrolls to the card and lights it up), then
// Clients · Leads · Policies. Best group first; the best row is selected. Empty: suggestions and recent searches.
const RECORDS = [['clients', 'Clients', Users], ['leads', 'Leads', PhoneIncoming], ['policies', 'Policies', FileText]]
const KINDS = [['answer', 'Answers', TrendingUp, 3], ['action', 'Actions', Zap, 4], ['page', 'Pages', LayoutGrid, 6], ['section', 'On this page', Crosshair, 4], ['help', 'Help', CircleHelp, 4]]
const ICON = { answer: TrendingUp, action: Zap, page: LayoutGrid, section: Crosshair, help: CircleHelp }

function Mark({ text, q }) {
  if (!q) return text
  const low = text.toLowerCase()
  let i = low.indexOf(q)
  let len = q.length
  if (i < 0) {
    const w = queryWords(q).find(x => x.length > 1 && low.indexOf(x) >= 0)
    if (!w) return text
    i = low.indexOf(w)
    len = w.length
  }
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + len)}</mark>{text.slice(i + len)}</>
}

const readRecent = key => { try { const v = JSON.parse(window.localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }
const saveRecent = (key, list) => { try { window.localStorage.setItem(key, JSON.stringify(list)) } catch { /* private window */ } }

// `rows` (optional): { clients, leads, policies } already shaped as palette rows, for a shell with real data
// (the admin and Fulfillment shells). Without it the agent's clients and leads are searched.
// `index` (P1171): the role's entries (findIndex.js); `answers`: number rows; `acts`: { key: run } for the actions this
// shell opens itself (a drawer); an action with no runner goes to its address. `recentKey`: where recent searches live.
export default function Palette({ onClose: onDone, pages, rows: given = null, placeholder = 'Search clients, leads, policies, pages', index = null, answers = [], acts = {}, recentKey = 'ov-find-recent', noClients = false, extra = null }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  // P1150: it plays its way out (scrim fades, card lifts and shrinks, ~200ms) on click-outside, Esc, the esc key
  // and picking a result, then tells the shell it's gone. Reduced motion: at once. P1171: `after` runs once it's gone
  // (an action's drawer opens as search unmounts, after the shell has closed it, so the close can't shut it again).
  const [leaving, setLeaving] = useState(false)
  const timer = useRef(null)
  const then = useRef(null)
  const onClose = after => {
    if (timer.current) return
    if (typeof after === 'function') then.current = after
    if (still()) { onDone(); return }
    setLeaving(true)
    timer.current = setTimeout(onDone, 200)
  }
  useEffect(() => () => { clearTimeout(timer.current); const run = then.current; then.current = null; run?.() }, [])
  const navigate = useNavigate()
  const input = useRef(null)
  const list = useRef(null)
  const { data: book } = useSampleClients()
  const clients = useMemo(() => (noClients ? [] : book), [book, noClients])
  const statusOf = useClientStatusOf()
  const { data: leads } = useSampleLeads()
  const [recent, setRecent] = useState(() => readRecent(recentKey))

  const n = q.trim().toLowerCase()
  const entries = useMemo(() => (index || pages.map(p => ({ id: `g-${p.label}`, kind: 'page', title: p.label, to: p.to() })))
    .filter(e => !e.act || acts[e.act] || e.to), [index, pages, acts])
  const groups = useMemo(() => {
    const people = given ? { clients: [], leads: [], policies: [], ...given } : {
      clients: clients.map(c => ({ id: `c-${c.id}`, name: `${c.client_first_name} ${c.client_last_name}`, sub: `${clientStatus(statusOf(c)).label} · ${c.client_phone}`, hay: `${c.client_first_name} ${c.client_last_name} ${c.client_phone} ${c.city}`, go: () => paths.client(c.id) })),
      leads: leads.map(l => ({ id: `l-${l.id}`, name: `${l.first_name} ${l.last_name}`, sub: `${stageChip(l.stage)[1]} · ${l.city}, ${l.state}`, hay: `${l.first_name} ${l.last_name} ${l.phone} ${l.city}`, go: () => paths.lead(l.id) })),
      policies: clients.filter(c => c.policy_number).map(c => ({ id: `p-${c.id}`, name: c.policy_number, sub: `${c.carrier_name} · ${c.client_first_name} ${c.client_last_name}`, hay: `${c.policy_number} ${c.carrier_name} ${c.client_last_name}`, go: () => paths.client(c.id) })),
    }
    let out
    if (!n) {
      // Empty: a few suggestions for this role, then the last searches (picking one types it back in).
      const sug = suggestions([...answers.filter(a => a.suggest), ...entries]).map(e => ({ ...e, name: e.suggestTitle || e.title, Icon: ICON[e.kind] }))
      out = [
        { key: 'suggest', label: 'Suggestions', Icon: Sparkles, rows: sug },
        { key: 'recent', label: 'Recent searches', Icon: History, rows: recent.map(t => ({ id: `r-${t}`, name: t, sub: 'Search again', recent: t })) },
      ]
    } else {
      const found = rank([...answers, ...entries], n)
      const kinds = KINDS.map(([kind, label, Icon, max]) => {
        const rows = found.filter(e => e.kind === kind).slice(0, max).map(e => ({ ...e, name: e.title }))
        return { key: kind, label, Icon, rows, top: rows[0]?.score || 0 }
      })
      const recs = RECORDS.map(([key, label, Icon]) => {
        const rows = people[key].map(r => ({ ...r, score: scoreRecord(r, n) })).filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 5)
        return { key, label, Icon, rows, top: rows[0]?.score || 0 }
      })
      // The group with the best fit goes first; ties keep Answers · Actions · Pages · On this page · people.
      const more = extra?.(q.trim()) || [] // P1298: rows for exactly what's typed (a phone number offers to call it)
      out = [{ key: 'extra', label: 'Call', Icon: PhoneIncoming, rows: more, top: Infinity }, ...kinds, ...recs].map((g, i) => ({ ...g, i })).sort((a, b) => b.top - a.top || a.i - b.i)
    }
    return out.filter(g => g.rows.length).reduce((acc, g) => {
      const start = acc.reduce((c, x) => c + x.rows.length, 0)
      return [...acc, { ...g, rows: g.rows.map((r, i) => ({ ...r, n: start + i })) }]
    }, [])
  }, [clients, leads, n, q, given, statusOf, entries, answers, recent, extra])
  const flat = groups.flatMap(g => g.rows)

  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => { list.current?.querySelector('.is-at')?.scrollIntoView({ block: 'nearest' }) }, [at])

  const remember = () => { if (n) { const next = addRecent(recent, q); setRecent(next); saveRecent(recentKey, next) } }
  const pick = r => { onClose(); navigate(r.go()) }
  // P1171: an entry runs its action (the shell's drawer) or opens its address, then scrolls to its card if it has one.
  const choose = r => {
    if (r.recent) { setQ(r.recent); setAt(0); input.current?.focus(); return }
    remember()
    if (r.go) { pick(r); return }
    const run = r.act && acts[r.act]
    if (run) { onClose(() => run(r)); return } // P1255: a Help row says which answer to open
    onClose()
    if (r.to) navigate(r.to)
    if (r.find) jumpTo(r.find, r.to)
  }
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => (flat.length ? (i + 1) % flat.length : 0)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => (flat.length ? (i - 1 + flat.length) % flat.length : 0)) }
    else if (e.key === 'Enter' && flat[at]) { e.preventDefault(); choose(flat[at]) }
  }
  return createPortal(
    <div className={`tp fx-layer fx-pal-layer${leaving ? ' is-leaving' : ''}`} role="presentation" onKeyDown={onKey}>
      <button type="button" className="fx-scrim tp-bare" aria-label="Close search" tabIndex={-1} onClick={onClose} />
      <section className="fx-pal" role="dialog" aria-modal="true" aria-label="Search">
        <label className="fx-pal-in">
          <Search size={18} aria-hidden="true" />
          <input ref={input} value={q} onChange={e => { setQ(e.target.value); setAt(0) }} placeholder={placeholder} aria-label="Search" role="combobox" aria-expanded="true" aria-controls="fx-pal-list" aria-activedescendant={flat[at] ? `fx-r-${flat[at].id}` : undefined} autoComplete="off" />
          <button type="button" className="fx-kbd" onClick={() => onClose()}>esc</button>
        </label>
        <div className="fx-pal-list" id="fx-pal-list" role="listbox" ref={list}>
          {groups.map(g => (
            <div key={g.key} className="fx-pal-g" role="group" aria-label={g.label} data-group={g.key}>
              <h4>{g.label}</h4>
              {g.rows.map(r => {
                const mine = r.n
                const Icon = r.Icon || ICON[r.kind] || g.Icon
                return (
                  <button key={r.id} id={`fx-r-${r.id}`} type="button" role="option" aria-selected={mine === at} className={`fx-pal-r${mine === at ? ' is-at' : ''}${r.kind === 'answer' ? ' is-answer' : ''}`} data-entry={r.id} onMouseMove={() => setAt(mine)} onClick={() => choose(r)}>
                    <span className="fx-pal-ic"><Icon size={16} aria-hidden="true" /></span>
                    <span className="tp-grow"><b><Mark text={r.name} q={n} />{r.value != null && <>: <span className={r.money ? 'tp-money' : 'tp-num'} data-value>{r.value}</span></>}{r.soon && <em className="fx-pal-tag" data-soon>Coming soon</em>}</b>{r.sub && <small><Mark text={r.sub} q={n} /></small>}</span>
                    {mine === at ? <CornerDownLeft size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          ))}
          {n && flat.length === 0 && <p className="fx-pal-none">No match for “{q.trim()}”. Try a page, an action like “import leads”, or a name, phone or policy number.</p>}
        </div>
        <footer className="fx-pal-f"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></footer>
      </section>
    </div>,
    document.body,
  )
}

