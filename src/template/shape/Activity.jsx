import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { AudioLines, BadgeCheck, Ban, CalendarCheck, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, CreditCard, Crown, FileCheck, Flame, Footprints, Headphones, Inbox, Layers, Link2, Megaphone, MessageSquareReply, Phone, PhoneIncoming, PhoneMissed, Send, ShieldCheck, StickyNote, TrendingUp, TriangleAlert, Trophy, Undo2, Upload, UserMinus, UserPlus, Users, Voicemail } from 'lucide-react'
import { GROUPS, groupOf, kindInfo } from '../../lib/activity1231.js'
import { LogoWait } from '../../components/shared/Loader'
import { PillTabs, useNote } from '../kit'
import { Select } from '../Select'
import AthenaMark from '../AthenaMark'
import { timeLabel } from '../leadLifecycle'
import { useActivity, useActivityClock } from '../useActivity1231'
import { useTeamTab } from '../useTeamPage'
import { day } from './book.js'
import { Btn, Card, Page } from './ui'

// P1296 — Activity: one day at a time, everything that happened on it, and the same day by what it's about. The list, folding and Undo are P1231's
// (useActivity1231); only the page is new. The bell stays short because everything is here. A Team Leader sees their team's.
const ICON = { inbox: Inbox, booked: CalendarCheck, moved: CalendarClock, missed: PhoneMissed, outcome: ClipboardCheck, sold: BadgeCheck, phone: Phone, block: Ban, note: StickyNote, upload: Upload, listen: Headphones, live: PhoneIncoming, voicemail: Voicemail, send: Send, reply: MessageSquareReply, campaign: Megaphone, hot: Flame, client: Users, servicing: ShieldCheck, risk: TriangleAlert, form: FileCheck, plan: Layers, paid: CreditCard, spend: TrendingUp, join: UserPlus, leave: UserMinus, crown: Crown, deal: Trophy, link: Link2, step: Footprints, dialer: AudioLines, athena: AthenaMark }
const COLOR = { booked: 'blue', moved: 'blue', lead_in: 'blue', transfer: 'blue', sold: 'green', deal: 'green', paid: 'green', refund: 'green', hot: 'red', lapsed: 'red', pay_failed: 'red', call_in: 'yellow', voicemail: 'yellow', callback: 'yellow', text_reply: 'yellow', text_in: 'yellow', request: 'yellow' }
const colorOf = r => COLOR[r.kind] || (groupOf(r) === 'recruiting' ? 'purple' : 'gray')
const PAGE = { dialer: '/leads?tab=outreach&show=calls', outreach: '/leads?tab=outreach&show=all', calendar: '/calendar', clients: '/clients', billing: '/billing' }
const hrefOf = to => (!to ? null : to.lead ? `/leads/${to.lead}` : to.client ? `/clients/${to.client}` : to.dialer ? PAGE.dialer : to.team ? `/team?tab=${to.team}` : PAGE[to.page] || null)
const plus = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const short = n => { const [a, b] = String(n || '').split(' '); return b ? `${a} ${b[0]}.` : a || '' }
const PARTS = [['Evening', 17], ['Afternoon', 12], ['Morning', 0]]

export default function Activity() {
  const [params] = useSearchParams()
  return params.get('view') === 'results' ? <Navigate to="/billing#results" replace /> : <Days />
}
function Days() {
  const team = useTeamTab().show, scope = team ? 'leader' : 'agent', clock = useActivityClock(scope), { today } = clock, [params, setParams] = useSearchParams(), note = useNote(), [who, setWho] = useState('all')
  const asked = params.get('day'), at = /^\d{4}-\d\d-\d\d$/.test(asked || '') && asked < today ? asked : today, group = GROUPS.some(g => g.key === params.get('show')) ? params.get('show') : null
  const a = useActivity({ clock, scope, who: who === 'all' ? null : who, group, from: at, day: at }), counts = a.countsOn(at), rows = a.days.find(d => d.day === at)?.rows || [], more = a.hasMore && a.days.at(-1)?.day === at && !a.failed, { more: next } = a
  useEffect(() => { if (more) next() }, [more, next, rows.length])   // the whole day, however busy it was
  const set = (k, v) => setParams(p => { const q = new URLSearchParams(p); if (v) q.set(k, v); else q.delete(k); return q }, { replace: true }), go = d => set('day', d >= today ? null : d)
  const groups = GROUPS.filter(g => g.who === 'all' || (g.who === 'leader' && team) || (g.who === 'has' && (a.athena || counts[g.key]))), total = Object.values(counts).reduce((t, n) => t + n, 0), word = at === today ? 'Today' : at === plus(today, -1) ? 'Yesterday' : day(at)
  const undo = async r => { try { await a.undo(r.undo); note('Undone. It’s back how it was.') } catch (e) { note.bad(e.message) } }
  return (
    <Page title="Activity" n={word} tabbed={false} className="nw-act"
      tools={<>
        {team && <Select className="nw-sel" label="Whose activity" value={who} onChange={setWho} search={a.people.length > 6} options={[{ value: 'all', label: 'Everyone' }, { value: 'me', label: 'Just me' }, ...a.people.map(p => ({ value: p.id, label: p.name }))]} />}
        <span className="nw-days-nav"><Btn className="is-icon" aria-label="The day before" disabled={at <= a.first} onClick={() => go(plus(at, -1))}><ChevronLeft size={18} aria-hidden="true" /></Btn><Btn disabled={at === today} onClick={() => go(today)}>Today</Btn><Btn className="is-icon" aria-label="The day after" disabled={at >= today} onClick={() => go(plus(at, 1))}><ChevronRight size={18} aria-hidden="true" /></Btn></span>
      </>}>
      <PillTabs label="What to show" className="nw-tabs nw-act-tabs" itemClass="nw-tabi" value={group || 'all'} onChange={k => set('show', k === 'all' ? null : k)} items={[{ key: 'all', label: 'Everything', count: total }, ...groups.map(g => ({ key: g.key, label: g.label, count: counts[g.key] || 0 }))]} />
      <Card aria-label={`What happened, ${word}`} data-activity-day={at}>
        {a.loading ? <LogoWait h={260} onRetry={a.retry} /> : a.error ? <div className="nw-none"><b>Activity didn’t load</b><p>Check your internet and try again.</p><Btn onClick={a.retry}>Try again</Btn></div>
          : rows.length ? PARTS.map(([title, h], i) => { const l = rows.filter(r => { const x = Number(r.at.slice(11, 13)); return x >= h && (!i || x < PARTS[i - 1][1]) }); return l.length > 0 && <section key={title} className="nw-group" aria-label={title}><h3 className="nw-kick">{title}</h3><ul className="nw-rows">{l.map(r => <Item key={r.id} r={r} team={team} ai={a.ai} onUndo={undo} onOpen={a.open} />)}</ul></section> })
            : <div className="nw-none"><b>{group ? `No ${groups.find(g => g.key === group)?.label.toLowerCase() || ''} ${at === today ? 'yet today' : 'that day'}` : at === today ? 'Nothing yet today' : 'Nothing that day'}</b><p>{at > a.first ? 'The arrows on top go to another day.' : 'What happens shows here as it happens.'}</p></div>}
      </Card>
    </Page>
  )
}

function Item({ r, team, ai, onUndo, onOpen, sub = false }) {
  const [open, setOpen] = useState(false), [got, setGot] = useState(null), [busy, setBusy] = useState(false), folds = !!(r.rows || r.count), rows = r.rows || got, to = folds ? null : hrefOf(r.to), Icon = ICON[kindInfo(r.kind)[1]] || Inbox
  const by = sub ? '' : r.kind === 'athena' ? `${ai || 'Athena'} for ${!team || (r.by === 'me' && r.byName === 'You') ? 'you' : short(r.byName)}` : team && r.byName && r.byName !== r.who ? (r.byName === 'You' ? 'You' : short(r.byName)) : ''
  const flip = async () => { setOpen(o => !o); if (!open && !rows) { try { setGot(await onOpen(r.id)) } catch { setOpen(false) } } }
  return (
    <li className={`nw-ev${sub ? ' is-sub' : ''}`} data-kind={r.kind}>
      <div className="nw-row">
        {folds ? <button type="button" className="nw-cover tp-bare" aria-expanded={open} aria-label={`${r.who} ${r.what}. Show each one`} onClick={flip} /> : to && <Link to={to} className="nw-cover" aria-label={`${r.who}, ${r.what}`} />}
        <span className={`tp-av nl-${colorOf(r)}`} aria-hidden="true"><Icon size={sub ? 14 : 16} /></span>
        <span className="nw-row-t"><b>{r.who}{folds && <ChevronDown size={16} aria-hidden="true" className={open ? 'is-open' : ''} />}</b><small>{r.what}</small></span>
        {r.undone ? <span className="nw-mini">undone</span> : r.undo && <Btn icon={Undo2} disabled={busy} onClick={async () => { setBusy(true); try { await onUndo(r) } finally { setBusy(false) } }}>Undo</Btn>}
        <span className="nw-num">{timeLabel(r.at)}{by && <small>{by}</small>}</span>
      </div>
      {open && (rows ? <ul className="nw-ev-more">{rows.map(x => <Item key={x.id} r={x} team={false} sub />)}</ul> : <LogoWait h={60} />)}
    </li>
  )
}
