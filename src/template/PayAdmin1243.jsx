import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Eye } from 'lucide-react'
import { Chip, Drawer, Field, Switch, useNote } from './kit'
import { Select } from './Select'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { whenWord } from '../lib/door1237.js'
import { dayWord, deals, fitWord, listOf, standOf, whole } from '../lib/pay1243.js'
import PayPage from './Pay1243'
import './pay1243.css'

// P1243 — the Pay page, from an admin's side: who has it, how close the math comes, where each rule is from, the payments from Eterna (the
// owner's switch only), and opening somebody's page. There is no pay on this screen: opening a page asks why, and they see it.
// P1284 — payments come in by themselves through the Eterna bot. The first ones are looked at here before anybody on the team sees theirs.
const KIND = { advance: ['Paid up front', '% of the year'], reserve: ['Held in reserve', '%'], lag: ['First draft to slip', ' working day'], bank: ['Slip to bank', ' working day'], override: ['Override', '% of AP'], limit: ['Most up front on one policy', ''] }
const ruleOf = r => { const [name, unit] = KIND[r.kind] || [r.kind, '']; return `${name}: ${r.kind === 'limit' ? whole(r.val) : `${Number(r.val)}${unit}${/day$/.test(unit) && Number(r.val) !== 1 ? 's' : ''}`}` }
const STAND = { checked: ['Checked', 'green'], grid: ['Not checked yet', 'mute'], fails: ['No number', 'warn'], self: ['Pays them itself', 'mute'], none: ['No number', 'mute'] }

export function PayAdminDrawer({ open, api, onClose }) {
  const note = useNote()
  const [all, setAll] = useState(null), [err, setErr] = useState(false), [team, setTeam] = useState(null), [busy, setBusy] = useState(false), [fold, setFold] = useState(null), [sure, setSure] = useState(null)
  const [who, setWho] = useState(''), [why, setWhy] = useState(''), [look, setLook] = useState(null)
  const load = useCallback(() => api.home().then(d => { setAll(d); setErr(false) }, () => setErr(true)), [api])
  useEffect(() => { if (open) load() }, [open, load])
  const close = () => { setSure(null); setFold(null); setLook(null); setWho(''); setWhy(''); onClose() }
  const d = all?.teams?.find(t => t.team === team) || all?.teams?.find(t => t.on) || all?.teams?.[0]
  const go = async (f, said) => { setBusy(true); try { const r = await f(); if (r?.teams) setAll(r); if (said) note(said); return r } catch (e) { note.bad(e.message); load(); return null } finally { setBusy(false); setSure(null) } }
  const flip = k => setFold(f => (f === k ? null : k)), person = d?.members.find(m => m.id === who)
  if (look) return <Drawer open={open} onClose={close} onBack={() => { setLook(null); load() }} title={`${look.name}’s Pay page`} sub="They can see that you opened it, and why"><PayPage phone look={look} /></Drawer>
  return (
    <Drawer open={open} onClose={close} title="Pay page" sub="What agents’ deals should pay, and when">
      {err && !all ? <PageError part onRetry={load} /> : !d ? <LogoWait h={200} onRetry={load} /> : <div className="p43-howto" data-pay-admin={d.team}>
        <section>{all.teams.length > 1 && <Select label="Team" value={d.team} search={false} onChange={t => { setTeam(t); setSure(null); setWho('') }} options={all.teams.map(t => ({ value: t.team, label: t.name }))} />}
          <Rule title="Agents see their Pay page" sub="Each agent opens their own. Team Leaders see their overrides there too."><Switch label="Agents see their Pay page" on={d.on} onChange={v => !busy && go(() => api.set(d.team, v), v ? 'On' : 'Off')} /></Rule>
          <p>{d.set ? `${deals(d.set, 'agent has', 'agents have')} a comp level${d.auto ? `, ${d.auto} from Eterna` : ''}.` : 'Nobody has a comp level yet.'}</p></section>

        <section><h3>How close it comes</h3><p>Every carrier in Eterna’s comp grid gets a number. The same math runs on real Eterna payments, with no names. Enough of them within 95% and a carrier is checked. More than 10% off and it shows no number.</p>
          <ul className="p43-fit">{all.fit.map(f => { const k = standOf({ ...f, grid: f.rates > 0 }), [word, tone] = STAND[k]; return <li key={f.carrier} data-fit={k}><Chip tone={tone}>{word}</Chip><span><b>{f.carrier}</b><small>{fitWord(f)}{k === 'fails' ? `, it paid ${f.fails} than the grid` : ''}{f.n < f.need && k === 'grid' ? `. Checked after ${f.need}` : ''}{f.rates ? `. ${deals(f.rates, 'product', 'products')} in the grid` : ''}{f.note ? `. ${f.note}` : ''}</small></span></li> })}</ul></section>

        <section><button type="button" className="p43-fold is-head" aria-expanded={fold === 'rules'} onClick={() => flip('rules')}>Where the rules come from ({all.rules.length + all.grids.length})<ChevronDown size={16} aria-hidden="true" /></button>
          {fold === 'rules' && <ul className="p43-plain">{all.grids.map(g => <li key={g.from + g.source}><b>Comp grid, {deals(g.products, 'product', 'products')}, from {dayWord(g.from)}, {g.from.slice(0, 4)}.</b> {g.source}</li>)}
            {all.rules.map((r, i) => <li key={i}><b>{ruleOf(r)}</b>{r.carrier !== '*' || r.product ? `, ${[r.carrier !== '*' && r.carrier, r.product].filter(Boolean).join(', ')}` : ''}, from {dayWord(r.from)}, {r.from.slice(0, 4)}. {r.source}</li>)}</ul>}</section>

        <section data-pay-real={d.real ? 'on' : 'off'}><h3>Payments from Eterna</h3>
          <Rule title="Bring in agents’ payments" sub="Once a day, for everybody the bot finds in Eterna. Each agent can turn theirs off on their own page."><Switch label="Bring in agents’ payments" on={d.real} onChange={v => !busy && (all.owner ? (v ? go(() => api.real(d.team, true), 'On. They come with the next read') : setSure('real')) : note.bad('Only the owner can do that'))} /></Rule>
          {sure === 'real' && <><p>This erases every payment, balance and reserve that came in. Eterna still has them.</p><div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(() => api.real(d.team, false), 'Off, and erased')} data-pay-real-off>Yes, turn it off</button><button type="button" className="tp-btn ov-ghost" onClick={() => setSure(null)}>Keep it on</button></div></>}
          {d.real && <>
            {!d.seen && d.yes.length > 0 && <div className="p43-sure" data-pay-first-look><p><b>The first payments came in. Nobody on the team sees theirs yet.</b> {deals(d.sums.lines, 'line', 'lines')} for {deals(d.yes.length, 'agent', 'agents')}. {d.sums.people ? `For ${d.sums.ok} of ${d.sums.people}, they add up to the balance and reserve Eterna shows.` : 'Eterna’s balances aren’t in yet, so they can’t be compared.'}</p>
              {all.owner && <div className="p43-acts"><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => go(() => api.realOk(d.team), 'On. Each agent sees their own now')} data-pay-show>Show each agent theirs</button></div>}</div>}
            <p>{d.yes.length ? `In for ${listOf(d.yes)}.` : 'Nothing has come in yet. You look at the first ones before anybody else sees theirs.'}{d.off ? ` ${deals(d.off, 'agent has', 'agents have')} turned it off.` : ''}{d.last ? ` Last read ${whenWord(d.last)}.` : ''}</p>
            {d.runs.length > 0 && <ul className="p43-plain">{d.runs.map(r => <li key={r.at}>{whenWord(r.at)}: {deals(r.people, 'agent', 'agents')}, {deals(r.rows, 'line', 'lines')} read, {r.fresh} new{r.left_out ? `, ${r.left_out} left out` : ''}</li>)}</ul>}</>}</section>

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
