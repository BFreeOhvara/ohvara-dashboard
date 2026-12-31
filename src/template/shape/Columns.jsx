import { useLocation, useNavigate } from 'react-router-dom'
import { agentStatusOf, isLiveCall, needsResult } from '../agentView'
import { agoText } from '../hotList1181'
import { canDrag } from '../leadDrag'
import { clockNow } from '../leadLifecycle'
import { targetOf } from '../../lib/deedstoneCall'
import { Dot } from './bits'
import { callOf } from './callOf'
import { CallBtn, Ringing } from './people'
import { Btn } from './ui'

// P1296 — everybody on Leads in five columns, each person a quiet card; the dot at the top of the column says where they stand. A call that's over can be dragged onto its
// result. Closed holds the two that are over: no shows and people who said no, each with its own place to drop.
const COLS = [['hot', 'Hot', 'red'], ['booked', 'Booked', 'blue'], ['follow', 'Follow up', 'yellow'], ['sold', 'Sold', 'green']]
export default function Columns({ rows, leads, today, w, deals, drag, grab, lineOf, nameOf }) {
  const go = useNavigate(), { search } = useLocation(), { rx } = today, wait = new Map([...today.call, ...today.result].filter(r => r.lead).map(r => [r.id, r]))
  const by = k => leads.filter(l => agentStatusOf(l) === k).sort((a, b) => (wait.has(b.id) - wait.has(a.id)) || String(a.apptAt || a.followAt || '').localeCompare(String(b.apptAt || b.followAt || '')))
  const texts = rows.map(r => (
    <article key={r.key} className="nw-pc" data-kind="hot"><button type="button" className="nw-cover tp-bare" aria-label={`Read ${r.name}’s text`} onClick={() => w.read(r.hot)} />
      <Who name={r.name} /><p>{r.line}</p><footer><span className="nw-mini">{agoText(r.at)}</span><CallBtn {...callOf(r, rx)} name={r.name} /></footer></article>))
  const card = l => {
    const can = canDrag(l), x = lineOf(l), r = wait.get(l.id), due = needsResult(l, clockNow()), st = agentStatusOf(l), todo = st === 'sold' && !l.submitted && deals.on && !deals.deals.some(d => d.lead_id === l.id), name = nameOf(l)
    return (
      <article key={l.id} className={`nw-pc${can ? ' ldg-can' : ''}`} onPointerDown={can ? e => grab(e, l) : undefined} onDragStart={can ? e => e.preventDefault() : undefined} data-drag={can ? 'yes' : undefined} data-kind={due ? 'result' : r?.kind || st}>
        <button type="button" className="nw-cover tp-bare" aria-label={`Open ${name}`} onClick={() => go(`/leads/${l.id}${search}`)} />
        <Who name={name} /><p>{r?.kind === 'asked' ? r.line : todo ? 'The deal isn’t submitted yet' : due && isLiveCall(l) ? 'Live transfer. How did it go?' : x.line}</p>
        <footer>
          <span className="nw-mini">{due ? r?.line?.split(', ').slice(1).join(', ') : x.when}</span>
          {l.stage === 'ringing' ? <Ringing /> : due ? <Btn onClick={() => w.mark(l)} data-mark>Mark result</Btn> : todo ? <Btn onClick={() => deals.store.open({ lead: l })} data-finish-deal>Submit it</Btn>
            : ['booked', 'follow', 'no_show', 'live'].includes(st) && <CallBtn target={targetOf('lead', l)} lead={l} name={name} icon={!r} />}
        </footer>
      </article>
    )
  }
  const lane = k => (drag ? (drag.lanes.includes(k) ? ' is-target' : ' is-nodrop') : '') + (drag?.over === k ? ' is-over' : '')
  const Head = ({ l, n, c }) => <h3 className="nw-lane-h"><Dot color={c} />{l}<b>{n}</b></h3>, none = <p className="nw-quiet nw-lane-0">Nobody</p>, gone = by('no_show'), no = by('not_interested')
  return (
    <div className={`nw-board lc-board${drag ? ' is-dragging' : ''}`} role="region" aria-label="Leads by where they stand">
      {COLS.map(([k, l, c]) => { const list = k === 'hot' ? by('live') : by(k), n = list.length + (k === 'hot' ? rows.length : 0); return <section key={k} data-lane={k} className={`nw-lane${lane(k)}`} aria-label={`${l}, ${n}`}><Head l={l} n={n} c={c} />{k === 'hot' && texts}{list.map(card)}{!n && none}</section> })}
      <section className="nw-lane is-closed" aria-label={`Closed, ${gone.length + no.length}`}><h3 className="nw-lane-h"><Dot color="gray" />Closed<b>{gone.length + no.length}</b></h3>
        {[['no_show', 'No show', gone], ['not_interested', 'Not interested', no]].map(([k, l, list]) => (drag || list.length > 0) && <div key={k} data-lane={k} className={`nw-lane-in${lane(k)}`} role="group" aria-label={`${l}, ${list.length}`}>{drag && !list.length && <p className="nw-quiet nw-lane-0">{l}</p>}{list.map(card)}</div>)}
        {!gone.length && !no.length && !drag && none}
      </section>
    </div>
  )
}
const Who = ({ name }) => <header><b>{name}</b></header>
