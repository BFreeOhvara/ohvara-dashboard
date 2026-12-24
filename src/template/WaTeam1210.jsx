import { useCallback, useEffect, useState } from 'react'
import { MessageCircle, Pencil, Check, X, Link2, UserCheck } from 'lucide-react'
import { Chip, Empty, useNote } from './kit'
import { ap } from '../lib/team1120'
import { winWhen } from '../lib/team1183.js'
import { rosterSplit, phoneMasked } from '../lib/recruit1210.js'
import './team1210.css'

const NAME_LINK = 'https://saintimperialgroup.com/name'

// P1210 (Brayden, Dec 18) — on the Team page's Agents tab, for leaders of our house team: everyone who posts deals in
// the team WhatsApp, whether or not they have an Ohvara account, and whether or not they've posted yet (a /name fill
// is enough). Name from /name (their WhatsApp name until then, flagged), number masked, AP today / this week / this
// month (Central time, the same as the Discord leaderboard), deals, last deal. The ones still missing a name come
// first with Add name right there. When one of them makes an account and verifies that cell, the row shows the
// agent (same person, not a second one); a same-name agent who isn't linked yet gets a one-tap Link.
export default function WaTeam({ api, real, phone = false, onChange }) {
  const note = useNote()
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [edit, setEdit] = useState(null)      // { key, name }
  const [busy, setBusy] = useState('')
  const has = typeof api?.waRoster === 'function'
  const load = useCallback(() => (has ? api.waRoster().then(r => { setRows(r || []); setErr(null) }, e => setErr(e.message)) : Promise.resolve()), [api, has])
  useEffect(() => { load() }, [load])
  if (!has) return null
  if (!rows) return err ? <section className="fx-tile t59-sec"><p className="tp-sub">{err}</p></section> : null

  const run = async (tag, fn, done) => {
    setBusy(tag)
    try { await fn(); note(`${done}${real ? '' : '. Sample only'}`); await Promise.all([load(), onChange?.()]) } catch (e) { note.bad(e.message || 'That didn’t work. Try again.') }
    setBusy('')
  }
  const save = r => run(`n:${r.sender_key}`, () => api.waName(r.sender_key, edit.name), `Saved. Discord shows ${edit.name.trim().split(' ')[0]} within a minute`).then(() => setEdit(null))
  const link = r => run(`l:${r.sender_key}`, () => api.waLink(r.sender_key, r.match.agent_id), `${r.name}'s WhatsApp deals now count for ${r.match.name}`)
  const { all, missing } = rosterSplit(rows)

  const nameCell = r => edit?.key === r.sender_key ? (
    <form className="t88-name-form t1210-nameform" onSubmit={e => { e.preventDefault(); save(r) }}>
      <input className="tp-input t88-name-in" autoFocus aria-label={`Real name for ${r.wa_name || 'this number'}`} placeholder="First and last name"
        value={edit.name} maxLength={60} onChange={e => setEdit({ ...edit, name: e.target.value })} />
      <button type="submit" className="fx-pillbtn" disabled={busy === `n:${r.sender_key}` || edit.name.trim().length < 2}><Check size={14} aria-hidden="true" />Save</button>
      <button type="button" className="t88-del" aria-label="Cancel" onClick={() => setEdit(null)}><X size={15} /></button>
    </form>
  ) : (
    <span className="t1210-wa-who">
      <b>{r.name}</b>
      {!r.named && <Chip tone="warn">No name yet</Chip>}
      {r.agent && <Chip tone="blue"><UserCheck size={11} aria-hidden="true" /> On Ohvara</Chip>}
      <small>{r.named && r.wa_name && r.wa_name !== r.name ? <>WhatsApp: {r.wa_name} · </> : null}<span className="tm-mono">{phoneMasked(r.ends)}</span></small>
    </span>
  )
  const acts = r => edit?.key === r.sender_key ? null : (
    <span className="t1210-wa-acts">
      {!r.agent && <button type="button" className="fx-pillbtn" onClick={() => setEdit({ key: r.sender_key, name: r.real_name || '' })}>
        <Pencil size={13} aria-hidden="true" />{r.real_name ? 'Edit name' : 'Add name'}</button>}
      {r.match && <button type="button" className="fx-pillbtn" disabled={busy === `l:${r.sender_key}`} onClick={() => link(r)} title={`Same name as ${r.match.name} on the team`}>
        <Link2 size={13} aria-hidden="true" />Link to {r.match.name.split(' ')[0]}</button>}
    </span>
  )
  const apCell = p => <><b className="tp-money">{ap(p?.ap)}</b><small className="tm-mono">{p?.deals ?? 0}</small></>

  return (
    <section className="fx-tile t59-sec t1210-wa" aria-labelledby="t1210-wa-h" data-tab="whatsapp" data-roster={all.length}>
      <header className="fx-tile-h"><span className="tp-grow"><h2 id="t1210-wa-h">WhatsApp team</h2>
        <p>Everyone posting deals in the team WhatsApp, with or without an Ohvara account. Numbers update by themselves from each post; AP is approved deals, Central time, same as Discord.</p></span>
        <Chip tone="mute"><span className="tm-mono">{all.length}</span>&nbsp;{all.length === 1 ? 'person' : 'people'}</Chip></header>

      {missing.length > 0 && (
        <div className="t1210-missing" role="note" data-missing={missing.length}>
          <b><span className="tm-mono">{missing.length}</span> still {missing.length === 1 ? 'needs' : 'need'} a name:</b>{' '}
          {missing.map((r, i) => <span key={r.sender_key}>{i ? ', ' : ''}{r.name} <span className="tm-mono">({phoneMasked(r.ends)})</span></span>)}.{' '}
          Send them <a href={NAME_LINK} target="_blank" rel="noopener noreferrer">saintimperialgroup.com/name</a>, or tap Add name.
        </div>
      )}

      {all.length === 0 ? <Empty title="Nobody yet" sub="People show here from their first deal post in the team WhatsApp, or once they add their name." />
        : phone ? (
          <ul className="t1210-wa-cards">{all.map(r => (
            <li key={r.sender_key} data-sender={r.sender_key} data-named={r.named ? '1' : '0'}>
              <div className="t1210-wa-row"><span className="t88-wa-ic" aria-hidden="true"><MessageCircle size={15} /></span>{nameCell(r)}</div>
              <dl className="t1210-wa-nums">
                <div><dt>Today</dt><dd>{apCell(r.today)}</dd></div>
                <div><dt>Week</dt><dd>{apCell(r.week)}</dd></div>
                <div><dt>Month</dt><dd>{apCell(r.month)}</dd></div>
              </dl>
              <small className="t1210-wa-last">{r.last_deal ? <>Last deal {winWhen(r.last_deal)} · <span className="tm-mono">{r.all?.deals}</span> all time</> : 'No deals posted yet'}</small>
              {acts(r)}
            </li>
          ))}</ul>
        ) : (
          <div className="tm-scroll">
            <table className="tm-stats t1210-wa-table">
              <thead><tr><th scope="col">Person</th><th scope="col">Today</th><th scope="col">This week</th><th scope="col">This month</th><th scope="col">All time</th><th scope="col">Last deal</th><th scope="col"><span className="t1210-sr">Actions</span></th></tr></thead>
              <tbody>{all.map(r => (
                <tr key={r.sender_key} data-sender={r.sender_key} data-named={r.named ? '1' : '0'}>
                  <th scope="row">{nameCell(r)}</th>
                  <td>{apCell(r.today)}</td><td>{apCell(r.week)}</td><td>{apCell(r.month)}</td><td>{apCell(r.all)}</td>
                  <td className="t1210-wa-when">{r.last_deal ? winWhen(r.last_deal) : '—'}</td>
                  <td>{acts(r)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      <p className="t88-foot"><MessageCircle size={12} aria-hidden="true" /> Each AP shows deals under it. A name added here or on /name re-labels their past deals, here and on Discord.</p>
    </section>
  )
}
