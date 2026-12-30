// P1272 — the list behind "Clara Cole needs an agent": each client, where their two policies stand, and Give to an agent (with Undo). A
// centered drawer on a computer, a sheet on a phone. Data: useAlone1272.js. The cards are the agent's own old-policy cards (P1250).
import { useState } from 'react'
import { BadgeCheck, ShieldAlert, UserCheck } from 'lucide-react'
import { Drawer, useNote } from '../template/kit'
import { BottomSheet } from '../template/m/AppKit'
import { formatPhone, telOf } from '../template/phoneMask'
import { nameOf, oldOf, wordsFor } from '../lib/oldPolicy1250.js'
import { agentsFor, nextFor } from '../lib/afterDelete1272.js'
import { shortDate } from '../lib/tracker1223.js'
import { useAloneLink } from './useAlone1272'
import '../template/oldPolicy1250.css'
import './alone1272.css'

function Client({ x, agents, busy, give }) {
  const [open, setOpen] = useState(false), [find, setFind] = useState('')
  const w = wordsFor(x), Icon = w.tone === 'ok' ? BadgeCheck : ShieldAlert, next = nextFor(x), all = agentsFor(x, agents), list = agentsFor(x, agents, find)
  return (
    <li className={`o50 is-${w.tone}`} data-alone={x.client} data-alone-state={x.state}>
      <div className="o50-top"><Icon size={19} aria-hidden="true" />
        <p><small className="o50-who">{nameOf(x)}{x.test && <i className="a72-test">Test team</i>}</small>
          <b>{w.title}</b>{w.sub && <span>{w.sub}</span>}
          {oldOf(x) && <small>{oldOf(x)}{x.n > 1 && ` and ${x.n - 1} more`}</small>}
          <small>Their agent left {shortDate(x.gone)}{x.phone && <> · <a href={telOf(x.phone)}>{formatPhone(x.phone)}</a></>}</small></p>
      </div>
      {next && <p className="o50-next">{next}</p>}
      <div className="o50-acts"><button type="button" className={open ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} aria-expanded={open} disabled={busy} onClick={() => setOpen(o => !o)} data-alone-open>{open ? 'Not now' : 'Give to an agent'}</button></div>
      {open && <div className="a72-pick" role="group" aria-label={`Who gets ${nameOf(x)}?`}>
        {all.length > 8 && <input type="search" className="tp-input" value={find} onChange={e => setFind(e.target.value)} placeholder="Find an agent" aria-label="Find an agent" />}
        {list.length > 0 && <ul>{list.map(a => <li key={a.id}><button type="button" disabled={busy} onClick={() => give(x, a)} data-alone-agent={a.id}><b>{a.name}</b>{a.team && <small>{a.team}</small>}</button></li>)}</ul>}
        {!list.length && <p className="o50-quiet">{all.length ? 'Nobody by that name.' : 'No other agent has old policies turned on yet.'}</p>}
      </div>}
    </li>
  )
}

function List({ items, agents, error, reload, give: send }) {
  const note = useNote(), [busy, setBusy] = useState(false)
  const [given, setGiven] = useState([])   // they left the list, but stay in their place here, with Undo, until it's closed
  const act = async f => { setBusy(true); try { await f() } catch (e) { note.bad(/fetch|network/i.test(e.message) ? 'No internet. Nothing changed' : e.message) } finally { setBusy(false) } }
  const give = (x, a) => act(async () => { const at = items.indexOf(x); await send(x.client, a.id); setGiven(g => [...g, { x, to: a.name, at }]) })
  const undo = g => act(async () => { await send(g.x.client, null); setGiven(all => all.filter(o => o !== g)) })
  if (error) return <p className="o50-fail" role="alert"><span>The list didn’t load.</span> <button type="button" onClick={reload}>Try again</button></p>
  const rows = items.map(x => ({ x }))
  for (const g of [...given].reverse()) if (!items.some(x => x.client === g.x.client)) rows.splice(g.at, 0, g)
  if (!rows.length) return <p className="a72-none" data-alone-none>Every client has an agent. Nothing to do here.</p>
  return (
    <ul className="a72-list" data-alone-list={items.length}>
      {rows.map(r => (r.to
        ? <li key={r.x.client} className="o50 is-quiet a72-given" data-alone-given={r.x.client}><UserCheck size={19} aria-hidden="true" /><p role="status"><b>{nameOf(r.x)}</b><span>Given to {r.to}. They were told what to do.</span></p>
          <button type="button" className="tp-btn ov-ghost" disabled={busy} autoFocus onClick={() => undo(r)} data-alone-undo>Undo</button></li>
        : <Client key={r.x.client} x={r.x} agents={agents} busy={busy} give={give} />))}
    </ul>
  )
}

const TITLE = 'Clients who need an agent', SUB = 'Their agent deleted their account while they were between two policies.'
export function AloneDrawer({ alone }) {
  const [open, close] = useAloneLink(alone)
  return <Drawer open={open} center onClose={close} title={TITLE} sub={SUB}><List {...alone} /></Drawer>
}
export function AloneSheet({ alone }) {
  const [open, close] = useAloneLink(alone)
  return <BottomSheet open={open} onClose={close} label={TITLE} tall><p className="ma-sheet-t">{TITLE}</p><p className="ma-sheet-s">{SUB}</p><List {...alone} /></BottomSheet>
}
