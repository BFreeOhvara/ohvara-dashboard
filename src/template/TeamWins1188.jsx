import { useState } from 'react'
import { PartyPopper, MessageCircle, Trash2, Link2 } from 'lucide-react'
import { Chip, Empty, Avatar, useNote } from './kit'
import { Select } from './Select'
import { ap } from '../lib/team1120'
import { winWhat, winWhen, winFrom } from '../lib/team1183.js'
import './team1183.css'
import './team1188.css'

// P1188 (Dec 16) — on the leader's Leaderboard tab: WhatsApp names the deal bot couldn't match to an agent (pick the
// agent once and every deal of theirs moves over), and the team's wins from the portal and the Saint Imperial WhatsApp
// (a deal in both counts once). A wrong WhatsApp win can be deleted; the bot then takes it off Discord too.
export default function TeamWins({ wins = [], unmatched = [], agents = [], api, onChange }) {
  const note = useNote()
  const [busy, setBusy] = useState('')
  const [ask, setAsk] = useState(null)   // the win id waiting for "Delete win?"
  const options = agents.map(a => ({ value: a.agent_id, label: a.name }))

  const link = async (u, agentId) => {
    const who = agents.find(a => a.agent_id === agentId)?.name || 'that agent'
    setBusy(`l:${u.sender_key}`)
    try {
      const r = await api.waLink(u.sender_key, agentId)
      note(`${u.name}'s WhatsApp deals now count for ${who}${r?.deals ? ` (${r.deals})` : ''}`)
      await onChange?.()
    } catch (e) { note(e.message || 'Couldn’t link that name. Try again.') }
    setBusy('')
  }
  const remove = async w => {
    setBusy(`d:${w.win_id}`)
    try {
      await api.winDelete(w.win_id)
      note('Win deleted. It comes off Discord within a minute.')
      setAsk(null)
      await onChange?.()
    } catch (e) { note(e.message || 'Couldn’t delete that win. Try again.') }
    setBusy('')
  }

  return <>
    {unmatched.length > 0 && (
      <section className="fx-tile t59-sec t88-unmatched" aria-labelledby="t88-un-h" data-tab="unmatched">
        <header className="fx-tile-h"><span className="tp-grow"><h2 id="t88-un-h">Unmatched WhatsApp names</h2>
          <p>Deals posted in WhatsApp by someone we couldn't match to an agent. Pick who it is once; their deals move to them.</p></span></header>
        <ul className="tp-list t88-un-list">{unmatched.map(u => (
          <li key={u.sender_key} data-sender={u.sender_key}>
            <span className="t88-wa-ic" aria-hidden="true"><MessageCircle size={15} /></span>
            <span className="tp-grow"><b>{u.name}</b>
              <small>{u.ends ? <>Number ending <span className="tm-mono">{u.ends}</span> · </> : null}<span className="tm-mono">{u.deals}</span> {u.deals === 1 ? 'deal' : 'deals'} · <span className="tp-money">{ap(u.ap)}</span> AP</small></span>
            <Select className="t88-link" label={`Who is ${u.name}?`} value="" placeholder="Link to agent" options={options}
              disabled={busy === `l:${u.sender_key}` || options.length === 0} onChange={v => v && link(u, v)} />
          </li>
        ))}</ul>
      </section>
    )}

    <section className="fx-tile t59-sec t83-wins t88-wins" aria-labelledby="t88-wins-h" data-tab="wins">
      <header className="fx-tile-h"><span className="tp-grow"><h2 id="t88-wins-h">Team wins</h2>
        <p>Last 30 days, from Ohvara and the team WhatsApp. A deal in both counts once.</p></span></header>
      {wins.length === 0 ? <Empty title="No wins yet" sub="Deals show here when they're marked Sold or posted in the team WhatsApp." /> : (
        <ul className="tp-list t83-feed">{wins.map((w, i) => {
          const from = winFrom(w)
          const canDelete = !!w.win_id && (w.sources || []).includes('whatsapp')
          return (
            <li key={w.win_id || `${w.agent_id}-${w.at}-${i}`} data-win data-sources={(w.sources || ['portal']).join(' ')} className={w.unmatched ? 'is-unmatched' : undefined}>
              {w.agent_id ? <Avatar name={w.name} id={w.agent_id} /> : <span className="t83-win-ic" aria-hidden="true"><PartyPopper size={15} /></span>}
              <span className="tp-grow"><b>{w.name}{w.unmatched && <> <Chip tone="mute">Not linked</Chip></>}</b>
                <small>{winWhat(w)}{from ? ` · ${from}` : ''}</small></span>
              <span className="t83-win-r"><b className="tp-money">{w.ap ? ap(w.ap) : 'AP not added'}</b><small>{winWhen(w.at)}</small></span>
              {canDelete && (ask === w.win_id ? (
                <span className="t88-ask">
                  <button type="button" className="fx-pillbtn is-danger" disabled={busy === `d:${w.win_id}`} onClick={() => remove(w)}>Delete win</button>
                  <button type="button" className="fx-pillbtn" onClick={() => setAsk(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="fx-iconbtn t88-del" aria-label={`Delete ${w.name}'s ${ap(w.ap)} win`} title="Delete this win" onClick={() => setAsk(w.win_id)}><Trash2 size={15} /></button>
              ))}
            </li>
          )
        })}</ul>
      )}
      <p className="t88-foot"><Link2 size={12} aria-hidden="true" /> Posted in WhatsApp? It shows here and in Discord by itself.</p>
    </section>
  </>
}
