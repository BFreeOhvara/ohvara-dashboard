import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Columns3, List, Plus, Search } from 'lucide-react'
import { Seg, useNote } from '../kit'
import { Select } from '../Select'
import { NoShowUndo } from '../LeadOutcome'
import { LeadDrawer } from '../screens/Leads'
import { useDeals } from '../useDeals1282'
import { AddLeadsCard } from '../Products955'
import { useReactivation } from '../data'
import { ReactivateDrawer } from '../Reactivate'
import { useProducts } from '../useProducts'
import { liveCampaigns } from '../leadsTabs1147'
import { agentStatusOf, isLiveCall, liveAt, needsResult, notInterestedLine } from '../agentView'
import { clockNow, confirmedByText } from '../leadLifecycle'
import { transfers } from '../leadsTabs1147'
import { DRAG_REFUSED } from '../leadDrag'
import { useResultDrag } from '../ResultDrag'
import { targetOf } from '../../lib/deedstoneCall'
import { agoText } from '../hotList1181'
import { usePhone } from '../m/phone'
import Calling from './Calling'
import Columns from './Columns'
import Lists from './Lists'
import { Live, RingingCard } from './Live'
import { leadGroups } from './leadCount'
import { colorOf } from './tones.js'
import { useNarrow } from './useNarrow'
import { callOf } from './callOf'
import { Dot } from './bits'
import { Asking, CallBtn, Group, Ringing, Row } from './people'
import { useWork } from './useWork'
import { Btn, Card, Page, Tabs } from './ui'
import { useToday } from './useToday'
import { soonOf, whenOf } from './today'
import { LEAD_TABS, LISTS, leadsPlace } from './where'

// P1296 — Leads: who's ringing (or who's ready to call) beside where everybody stands, then everybody in columns by that, or as a list. Under them
// live transfers, your lists and what you spend. A phone has the list. It holds what was All leads, Outreach, the Dialer, Text campaigns and Hot
// leads & live transfers.
const STAND = [['hot', 'Hot', 'red'], ['booked', 'Booked', 'blue'], ['follow', 'Follow up', 'yellow'], ['sold', 'Sold', 'green'], ['no_show', 'No show', 'gray'], ['not_interested', 'Not interested', 'orange']]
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
  const { id } = useParams(), go = useNavigate(), { search } = useLocation(), [params, setParams] = useSearchParams(), place = leadsPlace(search), phone = usePhone(), note = useNote(), deals = useDeals(), { has } = useProducts(), narrow = useNarrow(), [adding, setAdding] = useState(place.add)
  const today = useToday(), { rx, leads } = today, w = useWork(today), [q, setQ] = useState(place.find), [asked, setAsked] = useState(null)
  const { ui: drag, grab } = useResultDrag({ onDrop: (l, r) => setAsked({ lead: l, start: r }), onRefuse: () => note(DRAG_REFUSED) })
  if (asked) { const a = asked; setAsked(null); w.mark(a.lead, a.start) }
  const n = q.trim().toLowerCase(), types = [...new Map(leads.filter(l => l.productKey).map(l => [l.productKey, l.product])).entries()], type = types.some(([k]) => k === place.type) ? place.type : 'all'
  const fits = l => (type === 'all' || l.productKey === type) && (!n || `${nameOf(l)} ${l.city} ${l.phone}`.toLowerCase().includes(n)), fitsRow = r => (r.lead ? fits(r.lead) : type === 'all' && (!n || `${r.name} ${r.phone} ${r.place}`.toLowerCase().includes(n)))
  const by = useMemo(() => { const m = {}; for (const l of leads) (m[agentStatusOf(l)] ||= []).push(l); Object.values(m).forEach(x => x.sort(byTime)); return m }, [leads])
  const set = (k, v) => { const p = new URLSearchParams(params); if (!v) p.delete(k); else p.set(k, v); setParams(p, { replace: true }) }
  const busy = new Set([...today.call, ...today.result].map(r => r.id)), coming = [...(by.booked || []), ...(by.follow || [])].filter(l => !busy.has(l.id)).sort((a, b) => String(a.apptAt > a.followAt ? a.apptAt : a.followAt || a.apptAt).localeCompare(String(b.followAt || b.apptAt)))
  const hot = [...today.call.filter(r => r.kind === 'hot' || r.kind === 'ringing'), ...today.result.filter(r => agentStatusOf(r.lead) === 'live')], past = transfers(leads).filter(l => l.stage !== 'ringing').sort((a, b) => liveAt(b).localeCompare(liveAt(a)))
  const at = leadGroups(today), total = Object.values(at).reduce((x, y) => x + y, 0), count = { all: total, ...at }, ringing = today.call.find(r => r.kind === 'ringing')
  const tabs = LEAD_TABS.map(t => ({ ...t, n: count[t.key] || null, to: `/leads${t.key === 'all' ? '' : `?tab=${t.key}`}` })), undoing = leads.filter(l => l.undo && l.id !== id)

  // One line. Somebody waiting on them has the word on the button; anybody else just the phone.
  const wait = r => (r.kind === 'result' ? <Asking key={r.key} r={r} w={w} line={join(r.line, r.place)} /> : r.kind === 'hot' ? <Row key={r.key} name={r.name} tone="hot" line={r.line} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} /></Row>
    : <Row key={r.key} to={`/leads/${r.id}`} name={r.name} tone={r.kind} line={join(r.line, r.kind === 'asked' ? null : r.place)} data-kind={r.kind}>
      {r.kind === 'ringing' ? <Ringing /> : <CallBtn {...callOf(r, rx)} name={r.name} />}</Row>)
  const plain = l => {
    const st = agentStatusOf(l), x = lineOf(l), todo = st === 'sold' && !l.submitted && deals.on && !deals.deals.some(d => d.lead_id === l.id), callable = !['closed', 'not_interested', 'sold'].includes(st)
    if (needsResult(l, clockNow())) return wait({ key: l.id, id: l.id, kind: 'result', name: nameOf(l), lead: l, place: home(l), line: `${isLiveCall(l) ? 'Live transfer' : 'Your call'}, ${whenOf(isLiveCall(l) ? liveAt(l) : l.apptAt)}` })
    return <Row key={l.id} to={`/leads/${l.id}`} name={nameOf(l)} tone={colorOf(st)} line={todo ? join('Sold. The deal isn’t submitted yet', home(l)) : x.line} when={x.when} data-kind={st}>
      {todo ? <Btn onClick={() => deals.store.open({ lead: l })} data-finish-deal>Submit the deal</Btn> : callable && <CallBtn target={targetOf('lead', l)} lead={l} name={nameOf(l)} icon />}</Row>
  }
  const some = l => l.filter(fits), group = (title, rows, draw, more = {}) => rows.length > 0 && <Group key={title} title={title} n={rows.length} {...more}>{rows.map(draw)}</Group>
  const tab = place.tab, list = {
    all: [group('Call now', today.call.filter(fitsRow), wait), group('How did it go?', today.result.filter(fitsRow), wait), group('Coming up', some(coming), plain), group('No show', some(by.no_show || []), plain), group('Sold', some(by.sold || []), plain), group('Not interested', some(by.not_interested || []), plain),
      ...(n ? [group('We’re still calling these', some(by.team || []), plain), group('Closed', some(by.closed || []), plain)] : [])],
    hot: [group('Call now', hot.filter(fitsRow), wait), group('Past live transfers', some(past), plain)],
  }[tab] || [group(TITLE[tab], some(by[tab] || []), plain)]
  const shown = list.filter(Boolean), board = place.board && !narrow

  const rx2 = useReactivation(), mine = liveCampaigns((rx2.useLists().lists || [])), people = mine.reduce((x, l) => x + ((l.progress || {}).total || l.callable || 0), 0)
  const find = <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find a lead" placeholder="Find a lead" value={q} onChange={e => setQ(e.target.value)} /></label>
  const kind = types.length > 1 && <Select label="Lead type" className="nw-sel" search={false} value={type} onChange={v => set('type', v === 'all' ? null : v)} options={[{ value: 'all', label: 'All types' }, ...types.map(([k, l]) => ({ value: k, label: l }))]} />
  const view = v => { const p = new URLSearchParams(params); p.delete('tab'); p.delete('show'); if (v === 'list') p.set('view', 'list'); else p.delete('view'); setParams(p, { replace: true }) }
  const calling = <Calling key="calling" phone={phone} focus={place.call} />, first = ringing && !place.call, shut = () => { setAdding(false); if (place.add) go('/leads') }
  return (
    <Page title="Leads" n={`${total} ${total === 1 ? 'person' : 'people'}`} className="nw-leads" main={<Btn blue icon={Plus} onClick={() => setAdding(true)} data-import-btn>Add leads</Btn>}>
      <div className={`nw-grid is-lead${phone ? ' is-phone' : ''}`}>
        {first ? <RingingCard r={ringing} /> : calling}
        {!phone && <Stand at={at} total={total} />}
      </div>
      <div className="nw-bar-t">
        {find}{kind}
        {mine.length > 0 && !phone && <Link to={LISTS} className="nw-mini nw-lists-l">{mine.length} {mine.length === 1 ? 'list' : 'lists'}, {people.toLocaleString('en-US')} people</Link>}
        {!narrow && <Seg role="radiogroup" label="Show leads as" className="nw-seg" value={board ? 'board' : 'list'} onChange={view} options={[{ key: 'board', label: <Columns3 size={16} aria-label="Columns" /> }, { key: 'list', label: <List size={16} aria-label="List" /> }]} />}
      </div>
      {board ? <Columns rows={today.call.filter(r => r.kind === 'hot' && fitsRow(r))} leads={leads.filter(fits)} today={today} w={w} deals={deals} drag={drag} grab={grab} lineOf={lineOf} nameOf={nameOf} /> : <>
        <Tabs label="Leads" value={tab} items={tabs} />
        <Card className="nw-list" data-tab={tab}>{shown.length > 0 ? shown : <div className="nw-none"><b>{n ? 'Nobody by that name' : NOBODY[tab][0]}</b><p>{n ? 'Check the spelling, or look on All.' : NOBODY[tab][1]}</p></div>}</Card>
      </>}
      <div className="nw-grid is-3 is-last">
        {first && calling}
        {has('leads') && <Live leads={leads} past={past} draw={plain} named={place.live} />}
        <Lists place={place} onAdd={() => setAdding(true)} />
        <AddLeadsCard compact />
      </div>
      {undoing.length > 0 && <div className="ldg-undo">{undoing.map(l => <NoShowUndo key={l.id} lead={l} />)}</div>}
      {id && <LeadDrawer id={id} onClose={() => go(`/leads${tab === 'all' ? '' : `?tab=${tab}`}`)} />}
      <ReactivateDrawer open={adding} onClose={shut} />
      {w.ui}
    </Page>
  )
}

// Where everybody stands: one bar, and each part opens the people in it.
function Stand({ at, total }) {
  return (
    <Card title="Where they stand" className="nw-stand">
      <div className="nw-stand-b" aria-hidden="true">{STAND.filter(([k]) => at[k]).map(([k, , c]) => <i key={k} className={`nl-${c}`} style={{ flexGrow: at[k] }} />)}{!total && <i className="is-0" />}</div>
      <ul className="nw-stand-l">{STAND.map(([k, l, c]) => <li key={k}><Link to={`/leads?tab=${k}`} data-stand={k}><Dot color={c} /><span>{l}</span><b className="tp-num">{at[k]}</b></Link></li>)}</ul>
    </Card>
  )
}
