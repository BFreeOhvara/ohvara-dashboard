import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Link2, Pencil, Search, Check, X } from 'lucide-react'
import { Avatar, Drawer, Empty, useNote } from './kit'
import { ap, leaderWord, liveOf } from '../lib/team1120'
import { winWhen } from '../lib/team1183.js'
import { findPeople, peopleOf, personWords, waNumber } from '../lib/team1230'
import TeamJoinLink from './TeamJoinLink1184'
import './team1210.css'

const NAME_LINK = 'https://saintimperialgroup.com/name'
const FIRST = 40 // a long team opens on this many; "Show all" has the rest, and Find always looks at everyone

// The team WhatsApp's people (P1210), house team only.
export function useRoster(api, on) {
  const has = on && typeof api?.waRoster === 'function'
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const load = useCallback(() => (has ? api.waRoster().then(r => { setRows(r || []); setErr(null) }, e => setErr(e.message)) : Promise.resolve()), [api, has])
  useEffect(() => { load() }, [load])
  return { rows, err, load, on: has }
}

const Now = ({ a }) => (a ? <span className={`t30-now is-${a.status}`} data-live={a.status}><i aria-hidden="true" />{liveOf(a.status).word}</span> : <span className="t30-now is-none" title="No portal account">—</span>)

// P1230: one list for the Agents tab. It was two (the Agents table and the WhatsApp team); the numbers are the same, each
// person is there once, and what a row doesn't show is one tap away.
export default function TeamPeople({ agents, roster, period, pw, house, phone, api, real, onAgent, onChange }) {
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const [missing, setMissing] = useState(false)
  const [waId, setWaId] = useState(null)
  const [link, setLink] = useState(false)
  const people = peopleOf(agents, roster.rows, period)
  const nameless = people.filter(p => p.needsName)
  const only = missing && nameless.length > 0
  const found = findPeople(only ? nameless : people, q)
  const rows = all || q || only ? found : found.slice(0, FIRST)
  const accounts = people.filter(p => p.account).length
  const wa = waId ? people.find(p => p.id === waId) : null
  return (
    <section className="fx-tile t30-list t59-agents" aria-label="People" data-tab="agents" data-people={people.length} data-roster={roster.rows?.length ?? ''}>
      <div className="t30-lh">
        <label className="t30-find"><Search size={16} aria-hidden="true" /><input type="search" className="tp-input" placeholder="Find someone" aria-label="Find someone on the team" value={q} onChange={e => setQ(e.target.value)} />
          {q && <button type="button" aria-label="Clear" onClick={() => setQ('')}><X size={15} aria-hidden="true" /></button>}</label>
        <button type="button" className="fx-pillbtn t30-link" onClick={() => setLink(true)} data-join-open><Link2 size={15} aria-hidden="true" />Sign-up link</button>
      </div>
      {nameless.length > 0 && (
        <p className="t30-need" data-missing={nameless.length}><span><b className="tm-mono">{nameless.length}</b> still {nameless.length === 1 ? 'needs' : 'need'} a name. Send them <a href={NAME_LINK} target="_blank" rel="noopener noreferrer">saintimperialgroup.com/name</a>, or add it here.</span>
          <button type="button" aria-pressed={only} onClick={() => setMissing(m => !m)}>{only ? 'Show everyone' : 'Show them'}</button></p>
      )}
      {roster.err && <p className="tp-sub">The WhatsApp people didn’t load: {roster.err}</p>}
      {people.length === 0 ? <Empty title="No agents yet" sub="Tap Invite agents to bring your first one on." />
        : found.length === 0 ? <Empty title="Nobody by that name" sub={`No one on the team matches “${q}”.`} /> : <>
          {!phone && <div className="t30-r is-h" aria-hidden="true"><span>Person</span><span>Now</span><span>Appointments</span><span>Sales</span><span>AP</span><i /></div>}
          <ul className="t30-rows" aria-label={`${people.length} people, numbers ${pw}`}>{rows.map(p => {
            const lead = p.agent ? leaderWord(p.agent, house) : null
            const word = p.agent ? liveOf(p.agent.status).word : 'No portal account'
            return (
              <li key={p.id}>
                <button type="button" className="t30-r" onClick={() => (p.agent ? onAgent(p.agent.agent_id) : setWaId(p.id))} data-person={p.id}
                  {...(p.agent ? { 'data-agent': p.agent.agent_id, 'data-status': p.agent.status } : { 'data-sender': p.wa.sender_key, 'data-named': p.needsName ? '0' : '1' })}
                  aria-label={`${p.name}, ${word}. ${ap(p.ap)} AP, ${p.sales} ${p.sales === 1 ? 'sale' : 'sales'}${p.appts == null ? '' : `, ${p.appts} appointments`} ${pw}. Open their numbers`}>
                  <span className="t30-p"><Avatar name={p.name} id={p.agent?.agent_id || p.id} />
                    <span><b>{p.name}</b>{p.needsName && <em>Needs a name</em>}
                      {phone ? <small>{[p.agent?.you && 'You', lead, `${p.sales} ${p.sales === 1 ? 'sale' : 'sales'}`, p.appts ? `${p.appts} ${p.appts === 1 ? 'appt' : 'appts'}` : null, p.account ? (p.agent.status === 'offline' ? 'Offline' : null) : 'WhatsApp only'].filter(Boolean).join(' · ')}{p.agent && p.agent.status !== 'offline' && <> · <Now a={p.agent} /></>}</small>
                        : <small>{personWords(p, lead)}</small>}</span></span>
                  {!phone && <><Now a={p.agent} /><span className="tm-mono">{p.appts ?? '—'}</span><span className="tm-mono">{p.sales}</span></>}
                  <span className="t30-ap tp-money">{ap(p.ap)}</span><ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            )
          })}</ul>
          {rows.length < found.length && <button type="button" className="t30-all" onClick={() => setAll(true)}>Show all {found.length} people</button>}
        </>}
      {people.length > 0 && <p className="t30-foot">{people.length} {people.length === 1 ? 'person' : 'people'}, {accounts} with a portal account. Status is live; numbers are {pw}.</p>}

      <WaPerson p={wa} api={api} real={real} onClose={() => setWaId(null)} reload={() => Promise.all([roster.load(), onChange?.()])} />
      <Drawer open={link} onClose={() => setLink(false)} center title="Sign-up link" sub="Anyone who joins from it is on your team">
        <TeamJoinLink api={api} real={real} />
      </Drawer>
    </section>
  )
}

// Someone's WhatsApp deals: today, week, month and all time, with the last one. In the agent's drawer when it's linked.
export function WaNumbers({ r }) {
  return (
    <div className="t30-wa" data-wa-numbers={r.sender_key}>
      <table className="tm-stats t59-dtable">
        <thead><tr><th scope="col"><span className="ag-vh">When</span></th><th scope="col">AP</th><th scope="col">Deals</th></tr></thead>
        <tbody>{[['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']].map(([k, w]) => (
          <tr key={k}><th scope="row">{w}</th><td><b className="tp-money">{ap(r[k]?.ap)}</b></td><td><b className="tm-mono">{r[k]?.deals ?? 0}</b></td></tr>
        ))}</tbody>
      </table>
      <p className="tp-sub">{r.last_deal ? `Last deal ${winWhen(r.last_deal)}. ` : 'No deals posted yet. '}{r.wa_name && r.wa_name !== r.name ? `WhatsApp name: ${r.wa_name}. ` : ''}<span className="tm-mono">{waNumber(r)}</span></p>
      <p className="tp-sub">These update by themselves from each post in the team WhatsApp. AP is approved deals, Central time, same as Discord.</p>
    </div>
  )
}

function WaPerson({ p, api, real, onClose, reload }) {
  const note = useNote()
  const r = p?.wa
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const run = async (fn, done) => {
    setBusy(true)
    try { await fn(); note(`${done}${real ? '' : '. Sample only'}`); await reload(); setEdit(null) } catch (e) { note(e.message || 'That didn’t work. Try again.') }
    setBusy(false)
  }
  const shut = () => { setEdit(null); onClose() }
  return (
    <Drawer open={!!p} onClose={shut} title={p?.name || ''} sub="WhatsApp, no portal account">
      {r && (
        <div className="t59-drawer" data-wa-drawer={r.sender_key}>
          {edit != null ? (
            <form className="t30-name" onSubmit={e => { e.preventDefault(); run(() => api.waName(r.sender_key, edit), `Saved. Discord shows ${edit.trim().split(' ')[0]} within a minute`) }}>
              <input className="tp-input t88-name-in" autoFocus aria-label={`Real name for ${r.wa_name || 'this number'}`} placeholder="First and last name" value={edit} maxLength={60} onChange={e => setEdit(e.target.value)} />
              <button type="submit" className="tp-primary fx-accent" disabled={busy || edit.trim().length < 2}><Check size={15} aria-hidden="true" />Save</button>
              <button type="button" className="tp-btn ov-ghost" onClick={() => setEdit(null)}>Cancel</button>
            </form>
          ) : (
            <div className="t30-acts">
              <button type="button" className={r.named ? 'tp-btn ov-ghost' : 'tp-primary fx-accent'} onClick={() => setEdit(r.real_name || '')} data-wa-name><Pencil size={15} aria-hidden="true" />{r.real_name ? 'Edit name' : 'Add name'}</button>
              {r.match && <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => run(() => api.waLink(r.sender_key, r.match.agent_id), `${r.name}'s WhatsApp deals now count for ${r.match.name}`).then(shut)} data-wa-link><Link2 size={15} aria-hidden="true" />Link to {r.match.name}</button>}
            </div>
          )}
          {r.match && <p className="tp-sub">{r.match.name} on the team has the same name. Linking counts these deals for that account.</p>}
          <WaNumbers r={r} />
          <p className="tp-sub">A name added here or on saintimperialgroup.com/name re-labels their past deals, here and on Discord.</p>
        </div>
      )}
    </Drawer>
  )
}
