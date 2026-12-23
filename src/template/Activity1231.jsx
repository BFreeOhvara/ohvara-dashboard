import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Inbox, CalendarCheck, CalendarClock, PhoneMissed, ClipboardCheck, BadgeCheck, Phone, Ban, StickyNote, Upload, Headphones, PhoneIncoming, Voicemail,
  Send, MessageSquareReply, Megaphone, Flame, Users, ShieldCheck, TriangleAlert, FileCheck, Layers, CreditCard, TrendingUp, UserPlus, UserMinus, Crown,
  Trophy, Link2, Footprints, ChevronDown, ChevronLeft, ChevronRight, Undo2, AudioLines,
} from 'lucide-react'
import { GROUPS, groupMeta, groupOf, kindMeta } from '../lib/activity1231.js'
import { clockNow, dayLabel, timeLabel } from './leadLifecycle'
import { Empty, useNote } from './kit'
import { CountUp } from './motion'
import { FilterPills } from './FilterPills'
import { Select } from './Select'
import AthenaMark from './AthenaMark'
import { useActivity } from './useActivity1231'
import { paths } from './paths'
import './p893.css'
import './activity1231.css'

// P1231 — the Activity list, one for every role: an agent sees their own, a Team Leader their team, an admin everyone.
// Desktop: the day box and the filter box (P893's look). Phone: the same rows by day, filters on top (FitTabs rule).
// One line each: who, what, whose, when. Busy things fold into one row that opens. It loads as you scroll.
const ICON = {
  inbox: Inbox, booked: CalendarCheck, moved: CalendarClock, missed: PhoneMissed, outcome: ClipboardCheck, sold: BadgeCheck, phone: Phone, block: Ban, note: StickyNote,
  upload: Upload, listen: Headphones, live: PhoneIncoming, voicemail: Voicemail, send: Send, reply: MessageSquareReply, campaign: Megaphone, hot: Flame, client: Users,
  servicing: ShieldCheck, risk: TriangleAlert, form: FileCheck, plan: Layers, paid: CreditCard, spend: TrendingUp, join: UserPlus, leave: UserMinus, crown: Crown,
  deal: Trophy, link: Link2, step: Footprints, dialer: AudioLines, athena: AthenaMark,
}
const GROUP_ICON = { leads: Inbox, calls: Phone, texts: MessageSquareReply, clients: Users, billing: CreditCard, team: Trophy, recruiting: Footprints, athena: AthenaMark }
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const today = () => clockNow().slice(0, 10)
const near = d => (d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : null)
const short = n => { const [a, b] = String(n || '').split(' '); return b ? `${a} ${b[0]}.` : a || '' }

function hrefOf(to) {
  if (!to) return null
  if (to.lead) return paths.lead(to.lead)
  if (to.client) return paths.client(to.client)
  if (to.dialer) return paths.dialer()
  if (to.team) return `${paths.team()}?tab=${to.team}`
  return null
}

function Face({ r, size = 15 }) {
  const g = groupMeta(groupOf(r))
  const Icon = ICON[kindMeta(r.kind)[1]] || Inbox
  return <span className={`a31-ic fx-feed-ic is-${g.tone}`} aria-hidden="true"><Icon size={size} /></span>
}

// Whose it is, for a leader or an admin (not when the row is about them anyway). Athena's rows say her name AND who she did it for.
const whose = (r, team) => {
  if (r.kind === 'athena') return `Athena for ${!team || r.by === 'me' && r.byName === 'You' ? 'you' : short(r.byName)}`
  return team && r.byName && r.byName !== r.who ? (r.byName === 'You' ? 'You' : short(r.byName)) : ''
}

function Item({ r, team, onUndo, phone = false, i = 0, sub = false }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const to = hrefOf(r.to)
  const by = sub ? '' : whose(r, team)
  const face = (
    <>
      <Face r={r} size={sub ? 13 : 15} />
      <span className="a31-t"><b>{r.who}</b><span>{phone && by && by !== 'You' ? <em>{by} · </em> : null}{r.what}</span></span>
      {!phone && by && <span className="a31-by">{by}</span>}
    </>
  )
  const undo = async () => { setBusy(true); try { await onUndo(r) } finally { setBusy(false) } }
  return (
    <li className={`a31-li${sub ? ' is-sub' : ''}`} style={{ '--i': Math.min(i, 12) }} data-kind={r.kind} data-group={groupOf(r)}>
      <div className="a31-row">
        {r.rows ? <button type="button" className="a31-r" aria-expanded={open} onClick={() => setOpen(o => !o)} data-roll={r.rows.length}>{face}</button>
          : to ? <Link to={to} className="a31-r">{face}</Link> : <div className="a31-r">{face}</div>}
        {r.undone ? <small className="a31-undone">Undone</small>
          : r.undo ? <button type="button" className="a31-undo" disabled={busy} onClick={undo}><Undo2 size={13} aria-hidden="true" />Undo</button> : null}
        <time>{timeLabel(r.at)}</time>
        <span className="a31-end" aria-hidden="true">{r.rows ? <ChevronDown size={16} className={open ? 'is-open' : ''} /> : to && !phone ? <ChevronRight size={16} /> : null}</span>
      </div>
      {r.rows && open && <ul className="a31-more">{r.rows.map(x => <Item key={x.id} r={x} team={false} phone={phone} sub />)}</ul>}
    </li>
  )
}

// Reaching the end of the list asks for the next page.
function End({ on, more }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!on || !ref.current) return undefined
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more() }, { rootMargin: '400px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [on, more])
  return on ? <p ref={ref} className="a31-load" role="status">Loading more…</p> : <p className="a31-load">That’s everything.</p>
}

const groupsFor = (scope, counts, people) => GROUPS.filter(g => g.who === 'all' || (g.who === 'leader' && scope !== 'agent') || (g.who === 'has' && (people || counts[g.key])))

export function ActivityView({ scope = 'agent', phone = false }) {
  const note = useNote()
  const team = scope !== 'agent'
  const [group, setGroup] = useState(null)
  const [who, setWho] = useState('all')
  const [from, setFrom] = useState(today)
  const [at, setAt] = useState(from) // the day at the top of the box, as it scrolls
  const a = useActivity({ scope, who: who === 'all' ? null : who, group, from })
  const day = phone ? today() : at
  const counts = a.countsOn(day)
  const groups = groupsFor(scope, counts, team)
  const total = Object.values(counts).reduce((t, n) => t + n, 0)
  const most = Math.max(1, ...groups.map(g => counts[g.key] || 0))
  const body = useRef(null)
  const top = () => { if (body.current) body.current.scrollTop = 0 }
  const go = d => { setFrom(d); setAt(d); top() }
  const pick = k => { setGroup(k); setAt(from); top() }
  const undo = async r => { try { await a.undo(r.undo); note('Undone. It’s back how it was.') } catch (e) { note(e.message) } }
  const onScroll = e => {
    const y = e.currentTarget.scrollTop + 8
    let d = null
    for (const el of e.currentTarget.querySelectorAll('[data-day]')) { if (el.offsetTop <= y) d = el.dataset.day; else break }
    if (d && d !== at) setAt(d)
  }
  const Who = team && (
    <Select className="a31-who" label="Whose activity" value={who} onChange={v => { setWho(v); setAt(from); top() }} search={a.people.length > 6}
      options={[{ value: 'all', label: 'Everyone' }, ...(scope === 'leader' ? [{ value: 'me', label: 'Just me' }] : []), ...a.people.map(p => ({ value: p.id, label: p.name }))]} />
  )
  const blank = <Empty title={group ? `No ${groupMeta(group).label.toLowerCase()} yet` : 'Nothing yet'} sub={group ? 'Tap All to see everything.' : 'What happens shows here as it happens.'} />

  if (phone) {
    return (
      <div className="a31-phone" data-activity={scope}>
        {Who}
        <FilterPills label="Show" className="a31-pills" value={group || 'all'} onChange={k => pick(k === 'all' ? null : k)}
          items={[{ key: 'all', label: 'All' }, ...groups.map(g => ({ key: g.key, label: g.label, tone: g.tone === 'athena' ? 'mute' : g.tone }))]} />
        {a.days.map(d => (
          <section key={d.day} className="ma-notes">
            <p className="ma-cap is-out">{near(d.day) || dayLabel(`${d.day}T12:00`)}</p>
            <ul className="ma-glass a31-list">{d.rows.map((r, i) => <Item key={r.id} r={r} team={team} phone onUndo={undo} i={i} />)}</ul>
          </section>
        ))}
        {a.days.length ? <End on={a.hasMore} more={a.more} /> : blank}
      </div>
    )
  }
  return (
    <div className="tp-page fx-page">
      <div className="fx-grid fx-actgrid" data-fold data-fold-fit="420" data-activity={scope}>
        <section className="fx-tile fx-s8 fx-act-day" style={{ '--i': 0 }} aria-label="Activity">
          <header>
            <button type="button" className="fx-act-nav" aria-label="Day before" disabled={at <= a.first} onClick={() => go(addDays(at, -1))}><ChevronLeft size={16} /></button>
            <span className="tp-grow"><h2 aria-live="polite">{dayLabel(`${at}T12:00`)}</h2><small>{near(at) || 'Scroll for earlier days'}</small></span>
            <button type="button" className="fx-act-today" disabled={at === today()} onClick={() => go(today())}>Today</button>
            <button type="button" className="fx-act-nav" aria-label="Day after" disabled={at >= today()} onClick={() => go(addDays(at, 1))}><ChevronRight size={16} /></button>
          </header>
          <div className="fx-act-body a31-body" ref={body} onScroll={onScroll} key={`${from}|${group}|${who}`}>
            {a.days.map((d, n) => (
              <section key={d.day} data-day={d.day}>
                {n > 0 && <h3 className="a31-day">{near(d.day) || dayLabel(`${d.day}T12:00`)}</h3>}
                <ul className="a31-list">{d.rows.map((r, i) => <Item key={r.id} r={r} team={team} onUndo={undo} i={n ? 0 : i + 1} />)}</ul>
              </section>
            ))}
            {a.days.length ? <End on={a.hasMore} more={a.more} /> : blank}
          </div>
        </section>
        <aside className="fx-tile fx-s4 fx-kinds" style={{ '--i': 1 }} aria-label="Filters">
          {Who}
          <button type="button" className={`a31-all${group ? '' : ' is-on'}`} aria-pressed={!group} onClick={() => pick(null)}>
            <b className="tp-num fx-huge2"><CountUp value={total} /></b><span>{near(at) ? near(at).toLowerCase() : `on ${dayLabel(`${at}T12:00`)}`}</span><em>{group ? 'Show all' : 'Showing all'}</em>
          </button>
          <ul className="fx-kind-l">
            {groups.map(({ key, label, tone }, i) => {
              const Icon = GROUP_ICON[key]
              const c = counts[key] || 0
              return (
                <li key={key}><button type="button" className={`fx-kind${group === key ? ' is-on' : ''}`} aria-pressed={group === key} onClick={() => pick(group === key ? null : key)} data-filter={key}>
                  <span className={`a31-ic fx-feed-ic is-${tone}`}><Icon size={15} /></span><b className="tp-grow">{label}</b><span className="tp-num">{c}</span>
                  <span className={`fx-meter is-${tone === 'athena' ? 'mute' : tone}`} aria-hidden="true"><i style={{ '--w': c / most, '--d': i }} /></span>
                </button></li>
              )
            })}
          </ul>
        </aside>
      </div>
    </div>
  )
}
