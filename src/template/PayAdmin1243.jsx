import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Copy, Eye, KeyRound } from 'lucide-react'
import { Chip, Drawer, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { whenWord } from '../lib/door1237.js'
import { dayWord, deals, fitWord, whole } from '../lib/pay1243.js'
import { payText } from '../lib/payText1243.js'
import { shortDate } from '../lib/tracker1223.js'
import PayPage from './Pay1243'
import './pay1243.css'

// P1243 — the Pay page, from an admin's side: who has it, how close the math comes, where each rule is from, Eterna's real numbers (the
// owner's switch and key only), and opening somebody's page. There is no pay on this screen: opening a page asks why, and they see it.
const KIND = { advance: ['Paid up front', '% of the year'], reserve: ['Held in reserve', '%'], lag: ['First draft to slip', ' working day'], bank: ['Slip to bank', ' working day'], override: ['Override', '% of AP'] }
const plain = n => String(Number(n)), unit = r => `${KIND[r.kind][1]}${/day$/.test(KIND[r.kind][1]) && Number(r.val) !== 1 ? 's' : ''}`

export function PayAdminDrawer({ open, api, onClose }) {
  const note = useNote()
  const [all, setAll] = useState(null), [err, setErr] = useState(false), [team, setTeam] = useState(null), [busy, setBusy] = useState(false), [key, setKey] = useState(null), [fold, setFold] = useState(null), [sure, setSure] = useState(null)
  const [who, setWho] = useState(''), [why, setWhy] = useState(''), [look, setLook] = useState(null)
  const load = useCallback(() => api.home().then(d => { setAll(d); setErr(false) }, () => setErr(true)), [api])
  useEffect(() => { if (open) load() }, [open, load])
  const close = () => { setKey(null); setSure(null); setFold(null); setLook(null); setWho(''); setWhy(''); onClose() }
  const d = all?.teams?.find(t => t.team === team) || all?.teams?.find(t => t.on) || all?.teams?.[0]
  const go = async (f, said) => { setBusy(true); try { const r = await f(); if (r?.teams) setAll(r); if (said) note(said); return r } catch (e) { note.bad(e.message); load(); return null } finally { setBusy(false); setSure(null) } }
  const copy = (t, said) => navigator.clipboard?.writeText(t).then(() => note(said), () => note.bad('Copy didn’t work. Select the text instead.'))
  const flip = k => setFold(f => (f === k ? null : k)), person = d?.members.find(m => m.id === who)
  if (look) return <Drawer open={open} onClose={close} onBack={() => { setLook(null); load() }} title={`${look.name}’s Pay page`} sub="They can see that you opened it, and why"><PayPage phone look={look} /></Drawer>
  return (
    <Drawer open={open} onClose={close} title="Pay page" sub="What agents’ deals should pay, and when">
      {err && !all ? <PageError part onRetry={load} /> : !d ? <LogoWait h={200} onRetry={load} /> : <div className="p43-howto" data-pay-admin={d.team}>
        <section>{all.teams.length > 1 && <Select label="Team" value={d.team} search={false} onChange={t => { setTeam(t); setKey(null); setWho('') }} options={all.teams.map(t => ({ value: t.team, label: t.name }))} />}
          <Rule title="Agents see their Pay page" sub="Each one sees only their own. Leaders see their own overrides, never a teammate’s pay or comp level."><Switch label="Agents see their Pay page" on={d.on} onChange={v => !busy && go(() => api.set(d.team, v), v ? 'On' : 'Off')} /></Rule>
          <p>{d.set ? `${deals(d.set, 'agent has', 'agents have')} put in a comp level.` : 'Nobody has put in a comp level yet.'}</p></section>

        <section><h3>How close it comes</h3><p>The same math, run on real Eterna payments with no names. A carrier shows a number only with enough of them and 95% or better.</p>
          <ul className="p43-fit">{all.fit.map(f => <li key={f.carrier} data-fit={f.ok ? 'yes' : 'no'}><Chip tone={f.ok ? 'green' : 'mute'}>{f.ok ? 'Shown' : 'Not shown'}</Chip><span><b>{f.carrier}</b><small>{fitWord(f)}{f.ok && f.most ? `, up to ${whole(f.most)} AP` : ''}{f.n < f.need ? `. Needs ${f.need}` : ''}{f.rates ? `. ${deals(f.rates, 'product', 'products')} in the grid` : ''}{f.note ? `. ${f.note}` : ''}</small></span></li>)}</ul></section>

        <section><button type="button" className="p43-fold is-head" aria-expanded={fold === 'rules'} onClick={() => flip('rules')}>Where the rules come from ({all.rules.length + all.grids.length})<ChevronDown size={16} aria-hidden="true" /></button>
          {fold === 'rules' && <ul className="p43-plain">{all.grids.map(g => <li key={g.from + g.source}><b>Comp grid, {deals(g.products, 'product', 'products')}, from {dayWord(g.from)}, {g.from.slice(0, 4)}.</b> {g.source}</li>)}
            {all.rules.map((r, i) => <li key={i}><b>{KIND[r.kind][0]}: {plain(r.val)}{unit(r)}</b>{r.carrier !== '*' || r.product ? `, ${[r.carrier !== '*' && r.carrier, r.product].filter(Boolean).join(', ')}` : ''}, from {dayWord(r.from)}, {r.from.slice(0, 4)}. {r.source}</li>)}</ul>}</section>

        <section data-pay-real={d.real ? 'on' : 'off'}><h3>Eterna’s real numbers</h3>
          <Rule title="Let agents bring in their real pay" sub="Each agent has to say yes on their own page first. A bot reads only their slips, balance and reserve, twice a day."><Switch label="Let agents bring in their real pay" on={d.real} onChange={v => !busy && (all.owner ? (v ? go(() => api.real(d.team, true), 'On. Make the key next') : setSure('real')) : note.bad('Only the owner can do that'))} /></Rule>
          {sure === 'real' && <><p>This erases every slip and balance that came in, takes back everyone’s yes and stops the key.</p><div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(() => api.real(d.team, false), 'Off, and erased')} data-pay-real-off>Yes, turn it off</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(null)}>Keep it on</button></div></>}
          {d.stopped && <p role="alert"><strong>{d.stopped}</strong></p>}
          {d.real && <>
            <p>{d.yes.length ? `Said yes: ${d.yes.join(', ')}.` : 'Nobody has said yes yet.'} {d.last ? `Last one came ${whenWord(d.last)}.` : 'Nothing has come in.'}</p>
            {key ? <div className="p43-secret" data-pay-key><code className="tm-mono">{key}</code><small>You see this once. In Grok, save it as a secret named OHVARA_PAY_KEY. Never paste it in a chat.</small><button type="button" className="tp-primary fx-accent" onClick={() => copy(key, 'Key copied')}><Copy size={15} aria-hidden="true" />Copy</button></div>
              : <p>{d.key ? `The key ends in ${d.key.ends}, made ${shortDate(d.key.at)}.` : 'No key yet, so nothing can come in.'}</p>}
            {all.owner && <div className="p43-acts">{sure === 'key' ? <><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(null)}>Keep this one</button><button type="button" className="tp-primary fx-accent" disabled={busy} data-pay-newkey-yes onClick={async () => { const r = await go(() => api.keyNew(d.team)); if (r?.key) { setKey(r.key); load() } }}>Yes, the old one stops now</button></> : <button type="button" className="tp-btn ov-ghost" disabled={busy} data-pay-newkey onClick={async () => { if (d.key) { setSure('key'); return } const r = await go(() => api.keyNew(d.team)); if (r?.key) { setKey(r.key); load() } }}><KeyRound size={15} aria-hidden="true" />{d.key ? 'Make a new key' : 'Make a key'}</button>}
              <button type="button" className="tp-btn ov-ghost" onClick={() => copy(payText(), 'Instructions copied. Paste them in Grok')} data-pay-text><Copy size={15} aria-hidden="true" />Copy the bot’s instructions</button></div>}
            {d.runs.length > 0 && <ul className="p43-plain">{d.runs.map(r => <li key={r.at}>{whenWord(r.at)}: {deals(r.rows, 'line', 'lines')} read, {r.fresh} new{r.left_out ? `, ${r.left_out} left out` : ''}</li>)}</ul>}</>}</section>

        <section data-pay-open><h3>Open somebody’s page</h3><p>Only to help them. It’s written in the audit log, and they see your name and why.</p>
          <div className="p43-form"><Field label="Who"><Select label="Who" value={who} onChange={setWho} placeholder="Pick an agent" options={d.members.map(m => ({ value: m.id, label: m.name }))} /></Field>
            <Field label="Why"><input className="tp-input" value={why} maxLength={200} onChange={e => setWhy(e.target.value)} placeholder="They asked about a number" aria-label="Why" /></Field>
            <button type="button" className="tp-primary fx-accent" disabled={busy || !person || why.trim().length < 4 || !d.on} onClick={() => setLook({ id: person.id, name: person.name, why: why.trim(), load: api.look })}><Eye size={15} aria-hidden="true" />Open it</button></div></section>
      </div>}
    </Drawer>
  )
}
// P1285: one person's Pay page from their own page on Our team. It stays shut the same way: say why first, then they see your name and why.
export function PersonPay({ id, name, api }) {
  const [why, setWhy] = useState(null), [look, setLook] = useState(null), first = name.split(' ')[0]
  return (
    <section className="t23-sec" aria-labelledby="p43-theirs" data-person-pay={id}><h3 id="p43-theirs">Pay</h3>
      {why == null ? <button type="button" className="tp-btn ov-ghost p43-look" onClick={() => setWhy('')} data-person-pay-ask><Eye size={15} aria-hidden="true" />Open {first}’s Pay page</button>
        : <form className="p43-form p43-ask" onSubmit={e => { e.preventDefault(); if (why.trim().length >= 4) setLook({ id, name, why: why.trim(), load: api.look }) }}>
          <p>Say why first. {first} sees your name and your reason.</p>
          <input className="tp-input" autoFocus value={why} maxLength={200} onChange={e => setWhy(e.target.value)} placeholder="They asked about a number" aria-label={`Why you’re opening ${first}’s Pay page`} />
          <button type="submit" className="tp-primary fx-accent" disabled={why.trim().length < 4}><Eye size={15} aria-hidden="true" />Open it</button>
        </form>}
      <Drawer open={!!look} onClose={() => { setLook(null); setWhy(null) }} title={`${name}’s Pay page`} sub="They can see that you opened it, and why">{look && <PayPage phone look={look} />}</Drawer>
    </section>
  )
}
const Rule = ({ title, sub, children }) => <div className="p43-rule"><span><b>{title}</b><small>{sub}</small></span>{children}</div>
