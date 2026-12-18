import { useState } from 'react'
import { PartyPopper, MessageCircle, Trash2, Link2, Pencil, Check, X, BadgeCheck } from 'lucide-react'
import { Chip, Empty, Avatar, useNote } from './kit'
import { Select } from './Select'
import { ap } from '../lib/team1120'
import { winWhat, winWhen, winFrom } from '../lib/team1183.js'
import './team1183.css'
import './team1188.css'

const NAME_LINK = 'https://wa.me/17755999847?text=My%20name%20is%20'   // P1192: chat with the deal bot, "My name is " typed

// P1188 (Dec 16) — on the leader's Leaderboard tab:
//   * WhatsApp sellers: everyone who posted a deal in the team WhatsApp and isn't an agent here yet, tracked by number
//     from their first deal. They already count on the leaderboard and Discord. Set their real name once (their
//     WhatsApp name shows until then), or link the number to an agent by hand. When an agent on the team verifies that
//     same cell, the number moves to them by itself, with all its past deals.
//   * Linked numbers: WhatsApp numbers that are an agent (by verified cell, or by hand: can be undone).
//   * Team wins from Ohvara and the WhatsApp (a deal in both counts once). A wrong WhatsApp win can be deleted; the bot
//     then takes it off Discord too.
export default function TeamWins({ wins = [], senders = [], linked = [], agents = [], api, onChange }) {
  const note = useNote()
  const [busy, setBusy] = useState('')
  const [ask, setAsk] = useState(null)       // the win id waiting for "Delete win?"
  const [edit, setEdit] = useState(null)     // { key, name } while typing a real name
  const options = agents.map(a => ({ value: a.agent_id, label: a.name }))

  const run = async (tag, fn, done) => {
    setBusy(tag)
    try { const r = await fn(); note(done(r)); await onChange?.() } catch (e) { note(e.message || 'That didn’t work. Try again.') }
    setBusy('')
  }
  const saveName = s => run(`n:${s.sender_key}`, () => api.waName(s.sender_key, edit.name), () => { setEdit(null); return 'Name saved. Discord shows it within a minute.' })
  const link = (s, agentId) => run(`l:${s.sender_key}`, () => api.waLink(s.sender_key, agentId),
    r => `${s.name}'s WhatsApp deals now count for ${agents.find(a => a.agent_id === agentId)?.name || 'that agent'}${r?.deals ? ` (${r.deals})` : ''}`)
  const unlink = l => run(`u:${l.sender_key}`, () => api.waLink(l.sender_key, null), () => 'Unlinked. Those deals count on their own again.')
  const remove = w => run(`d:${w.win_id}`, () => api.winDelete(w.win_id), () => { setAsk(null); return 'Win deleted. It comes off Discord within a minute.' })

  return <>
    {senders.length > 0 && (
      <section className="fx-tile t59-sec t88-sellers" aria-labelledby="t88-sel-h" data-tab="sellers">
        <header className="fx-tile-h"><span className="tp-grow"><h2 id="t88-sel-h">WhatsApp sellers</h2>
          <p>Posted deals in the team WhatsApp and aren't on Ohvara yet. They already count on the leaderboard and Discord. If they sign up and verify this number, their deals move to them.</p>
          {/* P1192: agents name themselves by messaging the deal bot; the name then locks (leaders can still change it) */}
          {senders.some(s => !s.named) && <p className="t92-need">
            <b><span className="tm-mono">{senders.filter(s => !s.named).length}</span> {senders.filter(s => !s.named).length === 1 ? 'needs' : 'need'} a name.</b>{' '}
            They can tap <a href={NAME_LINK} target="_blank" rel="noopener noreferrer">this link</a> and send their first and last name to the deal bot, or set it here.</p>}</span></header>
        <ul className="tp-list t88-sel-list">{[...senders].sort((a, b) => Number(!!a.named) - Number(!!b.named)).map(s => (
          <li key={s.sender_key} data-sender={s.sender_key} data-named={s.named ? '1' : '0'}>
            <span className="t88-wa-ic" aria-hidden="true"><MessageCircle size={15} /></span>
            {edit?.key === s.sender_key ? (
              <form className="tp-grow t88-name-form" onSubmit={e => { e.preventDefault(); saveName(s) }}>
                <input className="tp-input t88-name-in" autoFocus aria-label={`Real name for ${s.wa_name || 'this number'}`} placeholder="First and last name"
                  value={edit.name} maxLength={60} onChange={e => setEdit({ ...edit, name: e.target.value })} />
                <button type="submit" className="fx-pillbtn" disabled={busy === `n:${s.sender_key}` || edit.name.trim().length < 2}><Check size={14} aria-hidden="true" />Save</button>
                <button type="button" className="t88-del" aria-label="Cancel" onClick={() => setEdit(null)}><X size={15} /></button>
              </form>
            ) : (
              <span className="tp-grow">
                <b>{s.name}{!s.named && <> <Chip tone="mute">Name not set</Chip></>}</b>
                <small>{s.named && s.wa_name ? <>WhatsApp: {s.wa_name} · </> : null}{s.ends ? <>ends <span className="tm-mono">{s.ends}</span> · </> : null}<span className="tm-mono">{s.all?.sales ?? 0}</span> {s.all?.sales === 1 ? 'deal' : 'deals'} · <span className="tp-money">{ap(s.all?.ap)}</span> AP</small>
              </span>
            )}
            {edit?.key !== s.sender_key && <>
              <button type="button" className="fx-pillbtn t88-name-btn" onClick={() => setEdit({ key: s.sender_key, name: s.named ? s.name : '' })}>
                <Pencil size={13} aria-hidden="true" />{s.named ? 'Edit name' : 'Set name'}</button>
              <Select className="t88-link" label={`Link ${s.name} to an agent`} value="" placeholder="Link to agent" options={options}
                disabled={busy === `l:${s.sender_key}` || options.length === 0} onChange={v => v && link(s, v)} />
            </>}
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
            <li key={w.win_id || `${w.agent_id}-${w.at}-${i}`} data-win data-sources={(w.sources || ['portal']).join(' ')} className={w.whatsapp ? 'is-seller' : undefined}>
              {w.agent_id ? <Avatar name={w.name} id={w.agent_id} /> : <span className="t83-win-ic" aria-hidden="true"><PartyPopper size={15} /></span>}
              <span className="tp-grow"><b>{w.name}{w.whatsapp && !w.named && <> <Chip tone="mute">Name not set</Chip></>}</b>
                <small>{winWhat(w)}{from ? ` · ${from}` : ''}</small></span>
              <span className="t83-win-r"><b className="tp-money">{w.ap ? ap(w.ap) : 'AP not added'}</b><small>{winWhen(w.at)}</small></span>
              {canDelete && (ask === w.win_id ? (
                <span className="t88-ask">
                  <button type="button" className="fx-pillbtn is-danger" disabled={busy === `d:${w.win_id}`} onClick={() => remove(w)}>Delete win</button>
                  <button type="button" className="fx-pillbtn" onClick={() => setAsk(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="t88-del" aria-label={`Delete ${w.name}'s ${ap(w.ap)} win`} title="Delete this win" onClick={() => setAsk(w.win_id)}><Trash2 size={15} /></button>
              ))}
            </li>
          )
        })}</ul>
      )}
      <p className="t88-foot"><Link2 size={12} aria-hidden="true" /> Posted in WhatsApp? It shows here and in Discord by itself.</p>
    </section>

    {linked.length > 0 && (
      <section className="fx-tile t59-sec t88-linked" aria-labelledby="t88-lk-h" data-tab="linked">
        <header className="fx-tile-h"><span className="tp-grow"><h2 id="t88-lk-h">Linked WhatsApp numbers</h2>
          <p>Deals from these numbers count for the agent.</p></span></header>
        <ul className="tp-list t88-sel-list">{linked.map(l => (
          <li key={l.sender_key} data-linked={l.how}>
            <Avatar name={l.agent_name} id={l.agent_id} />
            <span className="tp-grow"><b>{l.agent_name}</b>
              <small>{l.wa_name ? <>WhatsApp: {l.wa_name} · </> : null}{l.ends ? <>ends <span className="tm-mono">{l.ends}</span> · </> : null}{l.how === 'cell' ? 'their verified cell' : 'linked by hand'}</small></span>
            {l.how === 'cell'
              ? <Chip tone="mute"><BadgeCheck size={12} aria-hidden="true" /> Verified</Chip>
              : <button type="button" className="fx-pillbtn" disabled={busy === `u:${l.sender_key}`} onClick={() => unlink(l)}>Unlink</button>}
          </li>
        ))}</ul>
      </section>
    )}
  </>
}
