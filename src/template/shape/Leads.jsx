import { useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Columns3, List, Search } from 'lucide-react'
import { useNote, Seg } from '../kit'
import { Select } from '../Select'
import { NoShowUndo } from '../LeadOutcome'
import { LeadDrawer } from '../screens/Leads'
import { useDeals } from '../useDeals1282'
import { AddLeadsCard } from '../Products955'
import { LANES } from '../stages'
import { agentStatusOf, isLiveCall, liveAt, needsResult, notInterestedLine } from '../agentView'
import { clockNow, confirmedByText } from '../leadLifecycle'
import { transfers } from '../leadsTabs1147'
import { DRAG_REFUSED, canDrag } from '../leadDrag'
import { useResultDrag } from '../ResultDrag'
import { targetOf } from '../../lib/deedstoneCall'
import { agoText } from '../hotList1181'
import { usePhone } from '../m/phone'
import Calling from './Calling'
import Lists from './Lists'
import { callOf } from './callOf'
import { Asking, CallBtn, Group, Row } from './people'
import { useWork } from './useWork'
import { Btn, Card, Page, Tabs } from './ui'
import { useToday } from './useToday'
import { soonOf, whenOf } from './today'
import { LEAD_TABS, leadsPlace } from './where'

// P1293 — Leads, one page to work leads: everybody on the left in the order you'd call them, calling and your lists on the right (on a phone
// calling is on top). It holds what was All leads, Outreach, the Dialer, Text campaigns and Hot leads & live transfers.
const nameOf = l => `${l.first_name} ${l.last_name}`
const home = l => [l.city, l.state].filter(Boolean).join(', ')
const join = (...x) => x.filter(Boolean).join(' · ')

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
  const { id } = useParams(), go = useNavigate(), { search } = useLocation(), [params, setParams] = useSearchParams(), place = leadsPlace(search), phone = usePhone(), note = useNote(), deals = useDeals()
  const today = useToday(), { rx, leads } = today, w = useWork(today), [q, setQ] = useState(place.find), [asked, setAsked] = useState(null)
  const { ui: drag, grab } = useResultDrag({ onDrop: (l, r) => setAsked({ lead: l, start: r }), onRefuse: () => note(DRAG_REFUSED) })
  if (asked) { const a = asked; setAsked(null); w.mark(a.lead, a.start) }
  const n = q.trim().toLowerCase(), types = [...new Map(leads.filter(l => l.productKey).map(l => [l.productKey, l.product])).entries()], type = types.some(([k]) => k === place.type) ? place.type : 'all'
  const fits = l => (type === 'all' || l.productKey === type) && (!n || `${nameOf(l)} ${l.city} ${l.phone}`.toLowerCase().includes(n)), fitsRow = r => (r.lead ? fits(r.lead) : type === 'all' && (!n || `${r.name} ${r.phone} ${r.place}`.toLowerCase().includes(n)))
  const by = useMemo(() => { const m = {}; for (const l of leads) (m[agentStatusOf(l)] ||= []).push(l); Object.values(m).forEach(x => x.sort(byTime)); return m }, [leads])
  const set = (k, v) => { const p = new URLSearchParams(params); if (!v) p.delete(k); else p.set(k, v); setParams(p, { replace: true }) }
  const busy = new Set([...today.call, ...today.result].map(r => r.id)), coming = [...(by.booked || []), ...(by.follow || [])].filter(l => !busy.has(l.id)).sort((a, b) => String(a.apptAt > a.followAt ? a.apptAt : a.followAt || a.apptAt).localeCompare(String(b.followAt || b.apptAt)))
  const hot = today.call.filter(r => r.kind === 'hot' || r.kind === 'ringing'), past = transfers(leads).filter(l => l.stage !== 'ringing').sort((a, b) => liveAt(b).localeCompare(liveAt(a)))
  const count = { all: leads.filter(l => !['team', 'closed'].includes(agentStatusOf(l))).length + today.call.filter(r => r.kind === 'hot').length, hot: hot.length, booked: (by.booked || []).length, follow: (by.follow || []).length, no_show: (by.no_show || []).length, sold: (by.sold || []).length, not_interested: (by.not_interested || []).length }
  const tabs = LEAD_TABS.map(t => ({ ...t, n: count[t.key] || null, to: `/leads${t.key === 'all' ? '' : `?tab=${t.key}`}` })), undoing = leads.filter(l => l.undo && l.id !== id)

  // One line. Somebody waiting on them has the word on the button; anybody else just the phone.
  const wait = r => (r.kind === 'result' ? <Asking key={r.key} r={r} w={w} line={join(r.line, r.place)} /> : r.kind === 'hot' ? <Row key={r.key} name={r.name} tone="warn" line={`“${r.line}”`} when={agoText(r.at)} onOpen={() => w.read(r.hot)} open={`Read ${r.name}’s text`} data-kind="hot"><CallBtn {...callOf(r, rx)} name={r.name} /></Row>
    : <Row key={r.key} to={`/leads/${r.id}`} name={r.name} tone={r.kind === 'ringing' ? 'warn' : 'blue'} line={join(r.line, r.kind === 'asked' ? null : r.place)} data-kind={r.kind}>
      {r.kind === 'ringing' ? <span className="nw-now">Ringing now</span> : <CallBtn {...callOf(r, rx)} name={r.name} />}</Row>)
  const plain = l => {
    const st = agentStatusOf(l), x = lineOf(l), todo = st === 'sold' && !l.submitted && deals.on && !deals.deals.some(d => d.lead_id === l.id), callable = !['closed', 'not_interested', 'sold'].includes(st)
    if (needsResult(l, clockNow())) return wait({ key: l.id, id: l.id, kind: 'result', name: nameOf(l), lead: l, place: home(l), line: `${isLiveCall(l) ? 'Live transfer' : 'Your call'}, ${whenOf(isLiveCall(l) ? liveAt(l) : l.apptAt)}` })
    return <Row key={l.id} to={`/leads/${l.id}`} name={nameOf(l)} tone={(LANES.find(s => s.key === st) || { tone: 'mute' }).tone} line={todo ? join('Sold. The deal isn’t submitted yet', home(l)) : x.line} when={x.when} data-kind={st}>
      {todo ? <Btn onClick={() => deals.store.open({ lead: l })} data-finish-deal>Submit the deal</Btn> : callable && <CallBtn target={targetOf('lead', l)} lead={l} name={nameOf(l)} icon />}</Row>
  }
  const some = l => l.filter(fits), group = (title, rows, draw, more = {}) => rows.length > 0 && <Group key={title} title={title} n={rows.length} {...more}>{rows.map(draw)}</Group>
  const tab = place.tab, list = {
    all: [group('Call now', today.call.filter(fitsRow), wait), group('How did it go?', today.result.filter(fitsRow), wait), group('Coming up', some(coming), plain), group('No show', some(by.no_show || []), plain), group('Sold', some(by.sold || []), plain), group('Not interested', some(by.not_interested || []), plain),
      ...(n ? [group('We’re still calling these', some(by.team || []), plain), group('Closed', some(by.closed || []), plain)] : [])],
    hot: [group('Call now', hot.filter(fitsRow), wait), group('Past live transfers', some(past), plain)],
  }[tab] || [group(TITLE[tab], some(by[tab] || []), plain)]
  const shown = list.filter(Boolean), board = place.board && !phone

  // A phone has Search at the bottom, which finds leads too, so the list starts higher. The field is there while it's looking for somebody.
  const find = <label className="fx-find nw-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Find a lead" placeholder="Find a lead" value={q} onChange={e => setQ(e.target.value)} /></label>
  const kind = types.length > 1 && <Select label="Lead type" className="nw-sel" search={false} value={type} onChange={v => set('type', v === 'all' ? null : v)} options={[{ value: 'all', label: 'All types' }, ...types.map(([k, l]) => ({ value: k, label: l }))]} />
  const tools = <>
    {find}{kind}
    <Seg role="radiogroup" label="Show leads as" className="nw-seg" value={board ? 'board' : 'list'} onChange={v => set('view', v === 'board' ? 'board' : null)} options={[{ key: 'list', label: <List size={16} aria-label="List" /> }, { key: 'board', label: <Columns3 size={16} aria-label="Columns" /> }]} />
  </>
  const calling = <Calling phone={phone} focus={place.call} leads={leads} />
  return (
    <Page title="Leads" tools={phone ? null : tools} className="nw-leads">
      {phone && calling}
      {!board && <Tabs label="Leads" value={tab} items={tabs} />}
      <div className={board ? 'nw-board-wrap' : 'nw-two'}>
        {phone && place.find && <div className="nw-phone-tools">{find}</div>}
        {board ? <Board leads={leads.filter(fits)} drag={drag} grab={grab} onMark={w.mark} /> : (
          <Card className="nw-list" data-tab={tab}>
            {phone && kind}
            {shown.length > 0 ? shown : <div className="nw-none"><b>{n ? 'Nobody by that name' : NOBODY[tab][0]}</b><p>{n ? 'Check the spelling, or look on All.' : NOBODY[tab][1]}</p></div>}
          </Card>
        )}
        {!board && <aside className="nw-side" aria-label="Calling and your lists">{!phone && calling}<Lists place={place} /><AddLeadsCard compact className="nw-in" /></aside>}
      </div>
      {board && <div className="sr-only" inert>{calling}</div>}
      {undoing.length > 0 && <div className="ldg-undo">{undoing.map(l => <NoShowUndo key={l.id} lead={l} />)}</div>}
      {id && <LeadDrawer id={id} onClose={() => go(`/leads${tab === 'all' ? '' : `?tab=${tab}`}`)} />}
      {w.ui}
    </Page>
  )
}

// The same leads as columns, for people who like to drag: a call that's over goes onto its result.
function Board({ leads, drag, grab, onMark }) {
  return (
    <div className={`nw-board lc-board${drag ? ' is-dragging' : ''}`} role="region" aria-label="Leads by result">
      {LANES.map(lane => {
        const rows = leads.filter(l => agentStatusOf(l) === lane.key || (lane.key === 'booked' && agentStatusOf(l) === 'live')).sort(byTime)
        return (
          <section key={lane.key} data-lane={lane.key} className={`fx-lane nw-lane is-${lane.tone}${drag ? (drag.lanes.includes(lane.key) ? ' is-target' : ' is-nodrop') : ''}${drag?.over === lane.key ? ' is-over' : ''}`} aria-label={`${lane.label}, ${rows.length}`}>
            <h3 className="nw-kick">{lane.label}<b>{rows.length}</b></h3>
            {rows.map(l => {
              const can = canDrag(l), x = lineOf(l), due = needsResult(l, clockNow())
              return <article key={l.id} className={`nw-tick${can ? ' ldg-can' : ''}`} onPointerDown={can ? e => grab(e, l) : undefined} onDragStart={can ? e => e.preventDefault() : undefined} data-drag={can ? 'yes' : undefined}>
                <BoardLink l={l} /><b>{nameOf(l)}</b><small>{x.when || x.line}</small>{due && <Btn onClick={() => onMark(l)}>Mark result</Btn>}</article>
            })}
            {rows.length === 0 && <p className="nw-quiet">Nobody</p>}
          </section>
        )
      })}
    </div>
  )
}
const BoardLink = ({ l }) => { const go = useNavigate(); return <button type="button" className="nw-cover tp-bare" aria-label={`Open ${nameOf(l)}`} onClick={() => go(`/leads/${l.id}?view=board`)} /> }
