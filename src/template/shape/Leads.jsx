import { useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarCheck, ChartLine, ClipboardCheck, FileUp, Phone, PhoneIncoming, Plus, Search, UserPlus } from 'lucide-react'
import { useNote } from '../kit'
import { Select } from '../Select'
import { NoShowUndo } from '../LeadOutcome'
import { LeadDrawer } from '../screens/Leads'
import { BookCall } from '../TemplateFrame'
import { useDeals } from '../useDeals1282'
import { AddLeadsCard } from '../Products955'
import { useSampleBilling, useSampleLeads } from '../data'
import { ReactivateDrawer } from '../Reactivate'
import { useProducts } from '../useProducts'
import { agentStatusOf, isLiveCall, liveAt, needsResult, notInterestedLine } from '../agentView'
import { clockNow, confirmedByText } from '../leadLifecycle'
import { transfers } from '../leadsTabs1147'
import { dailyTotal } from '../spendPlan'
import { usd } from '../motion'
import { DRAG_REFUSED } from '../leadDrag'
import { useResultDrag } from '../ResultDrag'
import { targetOf } from '../../lib/deedstoneCall'
import { agoText, transfersToday } from '../hotList1181'
import { beside } from './beside'
import Columns from './Columns'
import { LiveSwitch, PastLive } from './Live'
import LeadsGo from './LeadsGo'
import Spend from './Spend'
import { leadGroups } from './leadCount'
import { colorOf } from './tones.js'
import { useNarrow } from './useNarrow'
import { callOf } from './callOf'
import { Asking, CallBtn, Group, Ringing, Row } from './people'
import { useWork } from './useWork'
import { Btn, Card, Menu, Page, Stat, Tabs } from './ui'
import { useToday } from './useToday'
import { soonOf, whenOf } from './today'
import { LEAD_TABS, STANDS, leadsPlace, outreachFrom } from './where'

// P1298 — Leads. P1302: four numbers on top (who to call now, which calls to mark, what's coming up, live transfers), each with its one way on, then everybody:
// in columns by where they stand, who's hot, or as one list. Live transfers is a switch on top. How they go has the charts and the fresh leads. Their own
// lists, calls and texts are on Outreach.
const nameOf = l => `${l.first_name} ${l.last_name}`
const home = l => [l.city, l.state].filter(Boolean).join(', ')
const join = (...x) => x.filter(Boolean).join(', ')

// What a lead's line says when nobody is waiting on them: where it stands, and when.
function lineOf(l) {
  const st = agentStatusOf(l)
  if (st === 'booked') return { line: join(confirmedByText(l) ? 'Booked, they confirmed' : 'Booked', home(l)), when: soonOf(l.apptAt) }
  if (st === 'follow') return { line: join('Follow-up call', home(l)), when: soonOf(l.followAt) }
  if (st === 'no_show') return { line: join(l.appt ? `Didn’t pick up ${l.appt}` : 'Didn’t pick up', 'We sent a link to pick a new time') }
  if (st === 'sold') return { line: join(l.sale?.ap ? `$${Number(l.sale.ap).toLocaleString('en-US')} AP` : null, home(l)) }
  if (st === 'not_interested') return { line: join(notInterestedLine(l), home(l)) }
  if (st === 'live') return { line: join('Live transfer', home(l)), when: soonOf(liveAt(l)) }
  return { line: join(st === 'closed' ? 'Closed' : 'We’re calling them for you', home(l)) }
}
const byTime = (a, b) => String(a.apptAt || a.followAt || '').localeCompare(String(b.apptAt || b.followAt || ''))
const TITLE = { booked: 'Booked', follow: 'Follow up', no_show: 'No show', sold: 'Sold', not_interested: 'Not interested' }
const NOBODY = { hot: ['Nobody’s hot right now', 'When somebody texts back wanting to talk, or a call comes in live, they’re here first.'], booked: ['Nobody’s booked', 'Booked calls show here and on your calendar.'], follow: ['No follow-ups', 'Mark a call “Follow up” and it shows here on its day.'], no_show: ['No no-shows', 'Somebody who misses a booked call shows here.'], sold: ['No sales yet', 'Mark a call “Sold” and it shows here.'], not_interested: ['Nobody said no', 'People who said no show here.'], all: ['No leads yet', 'Add people you already have, and they show here.'] }

export default function Leads() {
  const { search } = useLocation(), { id } = useParams(), { data: leads, loading } = useSampleLeads(), old = !id && outreachFrom(search)
  if (id && !loading && !leads.some(l => l.id === id)) return <Navigate to={`/leads${search}`} replace /> // somebody who isn't theirs, or they have no leads
  return old ? <Navigate to={old} replace /> : <Everybody id={id} place={leadsPlace(search)} />
}
function Everybody({ id, place }) {
  const go = useNavigate(), { search } = useLocation(), [params, setParams] = useSearchParams(), note = useNote(), deals = useDeals(), { has } = useProducts(), narrow = useNarrow(), { data: billing } = useSampleBilling(), money = usd()
  const [adding, setAdding] = useState(place.add ? 'list' : null), [menu, setMenu] = useState(null), [deep, setDeep] = useState(place.spend ? 'spend' : place.go ? 'go' : null), [book, setBook] = useState(null)
  const today = useToday(), { rx, leads } = today, w = useWork(today), [q, setQ] = useState(place.find), [asked, setAsked] = useState(null)
  const { ui: drag, grab } = useResultDrag({ onDrop: (l, r) => setAsked({ lead: l, start: r }), onRefuse: () => note(DRAG_REFUSED) })
  if (asked) { const a = asked; setAsked(null); w.mark(a.lead, a.start) }
  const n = q.trim().toLowerCase(), types = [...new Map(leads.filter(l => l.productKey).map(l => [l.productKey, l.product])).entries()], type = types.some(([k]) => k === place.type) ? place.type : 'all'
  const fits = l => (type === 'all' || l.productKey === type) && (!n || `${nameOf(l)} ${l.city} ${l.phone}`.toLowerCase().includes(n)), fitsRow = r => (r.lead ? fits(r.lead) : type === 'all' && (!n || `${r.name} ${r.phone} ${r.place}`.toLowerCase().includes(n)))
  const by = useMemo(() => { const m = {}; for (const l of leads) (m[agentStatusOf(l)] ||= []).push(l); Object.values(m).forEach(x => x.sort(byTime)); return m }, [leads])
  const set = (k, v) => { const p = new URLSearchParams(params); if (!v) p.delete(k); else p.set(k, v); for (const x of ['view', 'live', 'spend', 'add', 'react']) p.delete(x); setParams(p, { replace: true }) }
  const busy = new Set([...today.call, ...today.result].map(r => r.id)), coming = [...(by.booked || []), ...(by.follow || [])].filter(l => !busy.has(l.id)).sort((a, b) => String(a.apptAt > a.followAt ? a.apptAt : a.followAt || a.apptAt).localeCompare(String(b.followAt || b.apptAt)))
  const hot = [...today.call.filter(r => ['hot', 'asked', 'ringing'].includes(r.kind)), ...today.result.filter(r => agentStatusOf(r.lead) === 'live')], past = transfers(leads).filter(l => l.stage !== 'ringing').sort((a, b) => liveAt(b).localeCompare(liveAt(a)))
  const at = leadGroups(today), total = Object.values(at).reduce((x, y) => x + y, 0), ringing = today.call.find(r => r.kind === 'ringing'), next = today.call.find(r => r.kind !== 'ringing')
  const { tab: tab0, stand } = place, tab = narrow && tab0 === 'list' ? 'all' : tab0, board = tab === 'all' && !narrow, undoing = leads.filter(l => l.undo && l.id !== id)
  const where = k => (k === 'all' ? '/leads' : `/leads?tab=${k}`), tabs = LEAD_TABS.filter(t => !narrow || t.key !== 'list').map(t => ({ ...t, n: { all: total, hot: hot.length }[t.key] || null, to: where(t.key) }))

  // One line. Somebody waiting on them has the word on the button; anybody else just the phone.
  const wait = r => (r.kind === 'result' ? <Asking key={r.key} r={r} w={w} line={join(r.line, r.place)} /> : r.kind === 'hot' ? <Row key={r.key} name={r.name} tone="hot" line={r.line} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} /></Row>
    : <Row key={r.key} to={`/leads/${r.id}${search}`} name={r.name} tone={r.kind} line={join(r.line, r.kind === 'asked' ? null : r.place)} data-kind={r.kind}>
      {r.kind === 'ringing' ? <Ringing /> : <CallBtn {...callOf(r, rx)} name={r.name} />}</Row>)
  const plain = l => {
    const st = agentStatusOf(l), x = lineOf(l), todo = st === 'sold' && !l.submitted && deals.on && !deals.deals.some(d => d.lead_id === l.id), callable = !['closed', 'not_interested', 'sold'].includes(st)
    if (needsResult(l, clockNow())) return wait({ key: l.id, id: l.id, kind: 'result', name: nameOf(l), lead: l, place: home(l), line: `${isLiveCall(l) ? 'Live transfer' : 'Your call'}, ${whenOf(isLiveCall(l) ? liveAt(l) : l.apptAt)}` })
    return <Row key={l.id} to={`/leads/${l.id}${search}`} name={nameOf(l)} tone={colorOf(st)} line={todo ? join('Sold. The deal isn’t submitted yet', home(l)) : x.line} when={x.when} data-kind={st}>
      {todo ? <Btn onClick={() => deals.store.open({ lead: l })} data-finish-deal>Submit the deal</Btn> : callable && <CallBtn target={targetOf('lead', l)} lead={l} name={nameOf(l)} icon />}</Row>
  }
  const some = l => l.filter(fits), group = (title, rows, draw) => rows.length > 0 && <Group key={title} title={title} n={rows.length}>{rows.map(draw)}</Group>
  const shown = (tab === 'hot' ? [group('Call now', hot.filter(r => r.kind !== 'result' && fitsRow(r)), wait), group('How did it go?', hot.filter(r => r.kind === 'result' && fitsRow(r)), wait)]
    : stand !== 'all' ? [group(TITLE[stand], some(by[stand] || []), plain)]
    : [group('Call now', today.call.filter(fitsRow), wait), group('How did it go?', today.result.filter(fitsRow), wait), group('Coming up', some(coming), plain), group('No show', some(by.no_show || []), plain), group('Sold', some(by.sold || []), plain), group('Not interested', some(by.not_interested || []), plain),
      ...(n ? [group('We’re still calling these', some(by.team || []), plain), group('Closed', some(by.closed || []), plain)] : [])]).filter(Boolean)
  const over = today.result[0], came = transfersToday(leads)
  const empty = !total && !today.call.length && !today.result.length // nobody at all yet: what to do about it instead of five empty columns
  const none = NOBODY[tab === 'hot' ? 'hot' : stand], shut = () => { setAdding(null); if (place.add) go('/leads') }, down = () => { setDeep(null); if (place.spend || place.go) go('/leads') }

  return (
    <Page title="Leads" n={`${total} ${total === 1 ? 'person' : 'people'}`} view={`${tab}|${stand}|${type}`} className="nw-leads" tools={<>{has('leads') && <LiveSwitch named={place.live} />}{total > 0 && <Btn icon={ChartLine} aria-haspopup="dialog" onClick={() => setDeep('go')} data-leads-go>How they go</Btn>}</>}
      main={<Btn blue icon={Plus} aria-haspopup="menu" aria-expanded={!!menu} onClick={e => setMenu({ at: beside(e, 'under') })} data-import-btn>Add leads</Btn>}>
      {!empty && <div className={`nw-stats nw-lead-n${has('leads') ? ' is-4' : ''}`} role="group" aria-label="Your leads in numbers" data-pieces="">
        {ringing ? <Stat one icon={Phone} title="Call now" small={`${ringing.name} is ringing. Answer on your phone`} fig={today.call.length} go="See who it is" to={`/leads/${ringing.id}`} data-ringing={ringing.id} />
          : <Stat one icon={Phone} title="Call now" small={next ? `${next.name} first. ${next.kind === 'hot' ? `“${next.line}”` : next.line}` : 'Nobody is waiting on you'} fig={today.call.length} foot={next && <CallBtn {...callOf(next, rx)} name={next.name} label={`Call ${next.name.split(' ')[0]}`} />} data-next={next?.id} />}
        <Stat icon={ClipboardCheck} title="How did it go?" small={over ? `${over.name}, ${over.line.split(', ').slice(1).join(', ') || over.line}` : 'Every call is marked'} fig={today.result.length} go={over ? 'Mark the result' : null} onGo={over ? () => w.mark(over.lead) : null} act="result" />
        <Stat icon={CalendarCheck} title="Coming up" small={coming[0] ? `${nameOf(coming[0])}, ${lineOf(coming[0]).when}` : 'Nothing is booked'} fig={coming.length} go="See your calendar" to="/calendar" />
        {has('leads') && <Stat icon={PhoneIncoming} title="Live transfers" small={came.total ? `${came.answered} of ${came.total} answered today` : 'None today yet'} fig={came.total} go="See who called" onGo={() => setDeep('live')} act="live" />}
      </div>}
      {empty ? <Card className="nw-none" data-no-leads=""><b>Nobody here yet</b><p>Add somebody who asked about coverage, or bring in a list you already have. Everybody stays here, from the first call until it’s sold.</p><span className="nw-none-a"><Btn icon={UserPlus} onClick={() => setAdding('one')}>One person</Btn><Btn icon={FileUp} onClick={() => setAdding('list')}>A list</Btn></span></Card> : <>
      <div className="nw-bar-t">
        <Tabs label="Leads" value={tab} items={tabs} />
        <span className="nw-bar-r">
          <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find a lead" placeholder="Find a lead" value={q} onChange={e => setQ(e.target.value)} /></label>
          {!board && tab !== 'hot' && <Select label="Where they stand" className="nw-sel" search={false} value={stand} onChange={v => set('tab', v === 'all' ? (narrow ? null : 'list') : v)} options={STANDS.map(([k, l]) => ({ value: k, label: at[k] ? `${l}, ${at[k]}` : l }))} />}
          {types.length > 1 && <Select label="Lead type" className="nw-sel" search={false} value={type} onChange={v => set('type', v === 'all' ? null : v)} options={[{ value: 'all', label: 'All types' }, ...types.map(([k, l]) => ({ value: k, label: l }))]} />}
        </span>
      </div>
      {board ? <Columns rows={today.call.filter(r => r.kind === 'hot' && fitsRow(r))} leads={leads.filter(fits)} today={today} w={w} deals={deals} drag={drag} grab={grab} lineOf={lineOf} nameOf={nameOf} />
        : <Card className="nw-list" data-tab={tab === 'list' ? stand : tab}>{shown.length > 0 ? shown : <div className="nw-none"><b>{n ? 'Nobody by that name' : none[0]}</b><p>{n ? 'Check the spelling, or look on Everyone.' : none[1]}</p></div>}</Card>}
      </>}
      <AddLeadsCard compact />
      {undoing.length > 0 && <div className="ldg-undo">{undoing.map(l => <NoShowUndo key={l.id} lead={l} />)}</div>}
      {id && <LeadDrawer id={id} onBook={() => setBook(id)} onClose={() => (window.history.state?.idx > 0 ? go(-1) : go(`/leads${search}`))} />}
      <Menu open={!!menu} onClose={() => setMenu(null)} at={menu?.at} label="Add leads" className="is-add" rows={[{ key: 'one', icon: UserPlus, label: 'One person', sub: 'Type in who it is', onClick: () => setAdding('one') }, { key: 'list', icon: FileUp, label: 'A list', sub: 'A file, or copied from a sheet', onClick: () => setAdding('list') }]} />
      <ReactivateDrawer open={!!adding} one={adding === 'one'} onClose={shut} />
      {book && <BookCall open to={book} onClose={() => setBook(null)} />}
      {deep === 'live' && <PastLive leads={leads} past={past} draw={plain} onClose={down} />}
      <LeadsGo open={deep === 'go'} onClose={down} spend={has('leads') ? { words: `Fresh leads, ${money(dailyTotal(billing.spend))} a day`, open: () => setDeep('spend') } : null} />
      {deep === 'spend' && has('leads') && <Spend onClose={down} />}
      {w.ui}
    </Page>
  )
}
