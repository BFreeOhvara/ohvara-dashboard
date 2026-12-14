import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Building2, UserPlus, CreditCard, RotateCcw, LogOut, Check, CircleAlert, Users } from 'lucide-react'
import { paths } from './paths'
import { Chip, Drawer, Field, Seg, Switch, useNote, Empty } from './kit'
import { Select } from './Select'
import { useAgency, useTeamPays } from './useAgency'
import { useMyTeam } from './useMyTeam'
import { sponsorCost } from '../lib/team1120'
import { useDataSource } from './data'
import { sampleAgency } from './agencySample'
import { useServicingOpen } from './useServicingOpen'
import { sponsorable, SERVICING_SOON } from '../lib/servicing1011.js'
import {
  priceColumns, PRODUCTS, productOf, lineText, ROSTER_LINE, billTotal, STATUS, statusLine, isOn, startErrors, START_REFUSAL,
  SIZES, money, day, coverOf, paidByWords, AGENCY_PRICES, OWNER_AGREEMENT, servicingDropNote, HOUSE_PRICES, isHouse, agencyQuoteWords,
} from '../lib/agency1131.js'
import './agency1131.css'

// P1131 — agency owners, agent side. Any agent can Start a team ($299 a month): once paid they're an Agency Owner with
// every Team Leader tool (P1120), agency prices for themselves and their agents, and a team billing page where they can
// pay for things for one agent or the whole team. Agents on an agency see what their team pays for.

// Public / Agency (and our own team, on the website) price table.
export function AgencyPrices({ prices = AGENCY_PRICES, house = false }) {
  const rows = priceColumns(prices)
  return (
    <div className="ag-scroll">
      <table className="tm-prices ag-prices">
        <thead><tr><th scope="col">Product</th><th scope="col">Public</th><th scope="col">Agency</th>{house && <th scope="col">Our team</th>}</tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.key}><th scope="row">{r.label}</th><td className="tp-money tm-pub">{r.pub}</td><td className="tp-money">{r.agency}</td>{house && <td className="tp-money">{r.house}</td>}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

// ── Start a team (Billing and Settings) ────────────────────────────────────────────────────────────────────────
// P1138: one line on Billing for agents and owners on an agency while the Servicing drop is new.
function ServicingDrop({ prices }) {
  const words = servicingDropNote(prices)
  if (!words) return null
  return <p className="ag-drop" data-row="servicing-drop"><Chip tone="green">New price</Chip><span>{words} From your next bill, nothing to do.</span></p>
}

export function StartTeamCard() {
  const { data: mine } = useMyTeam()
  const { data: a, api, refresh, real } = useAgency()
  const [open, setOpen] = useState(false)
  const note = useNote()
  const [busy, setBusy] = useState(false)
  if (!a || a.member) return null
  if (isHouse(a.team)) return null                                     // P1156: our own Team Leader: no Start a team
  if (mine?.team && mine.team.kind !== 'agency') return null          // on our own team (TeamCard says so)
  if (mine?.team && mine.team.kind === 'agency' && !mine.leader) return null   // an agent on someone's agency
  const t = a.team
  if (t && isOn(t.status)) {
    const [tone, word] = STATUS[t.status]
    return (
      <section className="tm-card ag-card" aria-labelledby="ag-own-h">
        <div className="tm-card-h"><Building2 size={18} aria-hidden="true" /><b id="ag-own-h" className="tp-grow">{t.name}</b><Chip tone={tone}>{word}</Chip></div>
        <p className="tp-sub">You{'’'}re an Agency Owner. {statusLine(t)}</p>
        <ServicingDrop prices={mine?.prices || a.prices} />
        <div className="tm-row"><Link to={`${paths.team()}?tab=billing`} className="tp-btn ov-ghost sm">Team billing</Link><Link to={`${paths.team()}?tab=invite`} className="tp-btn ov-ghost sm">Invite agents</Link></div>
      </section>
    )
  }
  const again = t && (t.status === 'ended' || t.status === 'pending')
  const locked = t && (t.status === 'paused' || t.status === 'removed')
  const retry = async () => {
    setBusy(true)
    try { await api.start({ name: t.name, npn: t.npn, size: t.size }); await refresh(); note(real ? 'Trying your card again' : 'Paid. You’re an Agency Owner. Sample only') } catch (e) { note(START_REFUSAL[e.code] || e.message) }
    setBusy(false)
  }
  return (
    <section className="tm-card ag-card" aria-labelledby="ag-start-h">
      <div className="tm-card-h"><Building2 size={18} aria-hidden="true" /><b id="ag-start-h" className="tp-grow">{t ? t.name : 'Build your own team'}</b>
        {t ? <Chip tone={STATUS[t.status][0]}>{STATUS[t.status][1]}</Chip> : <Chip tone="blue"><span className="tp-money">{money(a.prices?.plan_cents ?? AGENCY_PRICES.plan_cents)}</span>/mo</Chip>}</div>
      <p className="tp-sub">{t ? statusLine(t) : 'Run your own team on Ohvara. Invite your agents by email or text: everyone on your team, you included, gets agency prices, and you can pay for things for them, like the Dialer.'}</p>
      {!t && <AgencyPrices prices={a.prices} />}
      {!locked && (
        <div className="tm-row">
          {t?.status === 'pending'
            ? <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={retry}><RotateCcw size={15} aria-hidden="true" />Try my card again</button>
            : <button type="button" className="tp-primary fx-accent" onClick={() => setOpen(true)}><Building2 size={15} aria-hidden="true" />{again ? 'Start my team again' : 'Start a team'}</button>}
        </div>
      )}
      <StartDrawer open={open} onClose={() => setOpen(false)} prev={t} card={a.card} price={a.prices?.plan_cents ?? AGENCY_PRICES.plan_cents} />
    </section>
  )
}

// P1180: also opened from Billing's Team banner ("Start your own team").
export function StartDrawer({ open, onClose, prev, card, price }) {
  const { api, refresh, real } = useAgency()
  const note = useNote()
  const nav = useNavigate()
  const [f, setF] = useState({ name: prev?.name || '', npn: prev?.npn || '', size: prev?.size || '', agree: false })
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState('')
  const [quote, setQuote] = useState(null)   // P1157: the team fee before they pay, prorated onto the one monthly bill
  useEffect(() => { if (!open || !api.quote) return undefined; let alive = true; api.quote().then(q => { if (alive) setQuote(q) }, () => {}); return () => { alive = false } }, [open, api])
  const errs = startErrors(f)
  const set = k => e => setF(x => ({ ...x, [k]: k === 'npn' ? e.target.value.replace(/\D/g, '').slice(0, 10) : e.target.value }))
  const go = async () => {
    setTried(true); setRefusal('')
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      const r = await api.start({ name: f.name.trim(), npn: f.npn, size: f.size, agree: f.agree })
      await refresh()
      onClose()
      if (r?.status === 'active') { note(real ? 'You’re an Agency Owner. Invite your agents' : 'You’re an Agency Owner. Sample only'); nav(`${paths.team()}?tab=${real ? 'invite' : 'billing'}`) }
      else note('Paying your team fee now. Your team turns on the moment it goes through')
    } catch (e) { setRefusal(START_REFUSAL[e.code] || e.message) }
    setBusy(false)
  }
  return (
    <Drawer open={open} onClose={onClose} title="Start a team" sub={`Agency plan, ${money(price)} a month`}
      footer={<>
        <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={go}><CreditCard size={15} aria-hidden="true" />{busy ? 'Paying…' : `${card ? 'Confirm' : 'Pay'} ${quote ? money(quote.today_cents, quote.today_cents % 100 !== 0) : money(price)} and start`}</button>
        <button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button>
      </>}>
      <div className="ag-form">
        <Field label="Team name" hint={tried && errs.name}><input className="tp-input" value={f.name} maxLength={60} onChange={set('name')} aria-invalid={tried && !!errs.name} /></Field>
        <Field label="Your NPN" hint={tried && errs.npn ? errs.npn : 'Your National Producer Number'}><input className="tp-input tp-num" inputMode="numeric" value={f.npn} onChange={set('npn')} aria-invalid={tried && !!errs.npn} /></Field>
        <div className="tp-field"><span>About how many agents?</span><Seg label="About how many agents" value={f.size} onChange={k => setF(x => ({ ...x, size: k }))} options={SIZES} />{tried && errs.size && <small>{errs.size}</small>}</div>
        <p className="tp-sub">{quote && <b className="tp-money ag-quote" data-testid="agency-quote">{agencyQuoteWords(quote)} </b>}{card ? `It goes on your ${card}, on the same monthly bill as anything else you have. ` : 'You pay right here, and your card is saved for the monthly bill. '}No approval step: your team is on as soon as it{'’'}s paid. Cancel any time; it stays on to the end of the month you paid.</p>
        <label className="tp-check ag-agree"><input type="checkbox" checked={f.agree} onChange={e => setF(x => ({ ...x, agree: e.target.checked }))} aria-invalid={tried && !!errs.agree} /><span>{OWNER_AGREEMENT}</span></label>
        {tried && errs.agree && <small className="ag-agree-err">{errs.agree}</small>}
        {refusal && <p className="ag-refusal" role="alert"><CircleAlert size={15} aria-hidden="true" />{refusal}</p>}
      </div>
    </Drawer>
  )
}

// ── The owner's team billing (Team page, Billing tab) ──────────────────────────────────────────────────────────
export function TeamBilling() {
  const { data: a, api, refresh, real } = useAgency()
  const note = useNote()
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)   // { kind: 'cancel' } | { kind: 'remove', who }
  const [ask, setAsk] = useState(null)           // P1159: { product, agent } — the cost before paying for something
  const svcOpen = useServicingOpen()             // P1011: no paying for Servicing while it's Coming soon
  if (!a) return <p className="tp-sub">Loading…</p>
  const t = a.team
  if (!t) return <Empty title="No team yet" sub="Start a team from Billing to get agency prices and pay for things for your agents." />
  const run = async (key, fn, ok) => {
    setBusy(key)
    try { await fn(); await refresh(); note(real ? ok : `${ok}. Sample only`) } catch (e) { note(e.message) }
    setBusy('')
  }
  const [tone, word] = STATUS[t.status] || STATUS.ended
  const on = isOn(t.status)
  // P1156: our own team (Saint Imperial): the same page with no team fee, no team month, our team prices.
  const house = isHouse(t)
  const prices = a.prices || (house ? HOUSE_PRICES : AGENCY_PRICES)
  const offWhen = house ? 'today' : day(t.period_end)
  const bill = a.bill || { lines: [], monthly_cents: 0 }
  const tot = billTotal(bill)
  const teamLine = p => bill.lines.find(l => l.product === p && l.scope === 'team')
  const agentLines = bill.lines.filter(l => l.scope === 'agent')
  const agents = (a.roster || []).filter(r => !r.owner)
  return (
    <div className="ag-bill">
      {house ? (
        <section className="ag-status is-active" aria-label="Your team" data-team="house">
          <div className="tm-card-h"><Users size={18} aria-hidden="true" /><b className="tp-grow">{t.name}</b><Chip tone="blue">Team Leader</Chip></div>
          <p className="tp-sub">Our team, no team fee. What you pay for your agents goes on your card at our team prices.</p>
        </section>
      ) : <section className={`ag-status is-${t.status}`} aria-label="Agency plan" role={t.status === 'past_due' ? 'alert' : undefined}>
        <div className="tm-card-h"><Building2 size={18} aria-hidden="true" /><b className="tp-grow">{t.name}</b><Chip tone={tone}>{word}</Chip></div>
        <p className="tp-sub">{statusLine(t)}</p>
        <div className="tm-row">
          {t.status === 'past_due' && <>
            <button type="button" className="tp-primary fx-accent" disabled={!!busy} onClick={() => run('retry', api.retry, 'Trying your card again')}><RotateCcw size={15} aria-hidden="true" />Try my card again</button>
            <Link to={paths.billing()} className="tp-btn ov-ghost"><CreditCard size={15} aria-hidden="true" />Update card</Link>
          </>}
          {t.status === 'canceling' && <button type="button" className="tp-primary fx-accent" disabled={!!busy} onClick={() => run('keep', api.keep, 'Your team stays on')}><Check size={15} aria-hidden="true" />Keep my team</button>}
          {!on && t.status !== 'paused' && t.status !== 'removed' && <Link to={paths.billing()} className="tp-primary fx-accent">Start my team again</Link>}
        </div>
      </section>}

      {on && <>
        <section className={`ag-sum${house ? ' is-house' : ''}`} aria-label="Your monthly bill">
          {!house && <div><small>Agency plan</small><b className="tp-money">{money(tot.plan)}</b></div>}
          <div><small>Team items, a month</small><b className="tp-money">{money(tot.items)}</b></div>
          <div><small>About a month in all</small><b className="tp-money">{money(house ? tot.items : tot.total)}</b><em>{house ? 'Billed with each agent’s month' : t.status === 'canceling' ? `Ends ${day(t.period_end)}` : `Next bill ${day(t.period_end)}`}</em></div>
        </section>
        {!house && <p className="ag-roster-line"><Users size={15} aria-hidden="true" />{ROSTER_LINE}</p>}

        <h3 className="tm-h3">Pay for your whole team</h3>
        <p className="tp-sub">{house
          ? 'Billed to your card at our team prices, with each agent’s own month (as they happen for appointments and spend). Agents who join later are covered from the day they join. Turning one off ends it today; your agents are told.'
          : <>Billed to your card at agency prices, with each agent{'’'}s own month (as they happen for appointments and spend). Agents who join later are covered from the day they join. Turning one off ends it at the end of your month; your agents are told.</>}</p>
        <ul className="ag-items">
          {PRODUCTS.map(p => {
            const l = teamLine(p.key)
            const ending = l?.status === 'ending'
            const price = p.price(prices)
            // P1011: Servicing is Coming soon: nothing to turn on (one already on can still be turned off).
            const soon = p.key === 'servicing' && !svcOpen && !l
            return (
              <li key={p.key} data-product={p.key} className={l ? 'is-on' : ''}>
                <span className="tp-grow"><b>{p.team}</b>
                  <small>{l ? lineText(l) : `${price != null ? `${money(price)} ` : ''}${p.unit}${p.needs ? `, for agents who have ${p.needs === 'leads' ? 'Fresh leads' : 'Servicing'}` : ''}`}</small>
                  {ending && <small className="ag-ending">Ends {day(l.ends_on)}</small>}</span>
                {soon ? <span data-soon="servicing"><Chip tone="mute">{SERVICING_SOON}</Chip></span>
                  : <Switch on={!!l && !ending} label={`Pay for ${p.team} for the whole team`} onChange={v => (v ? setAsk({ product: p.key, agent: null }) : run(p.key, () => api.pay(p.key, null, false), `${p.team} ends ${offWhen}`))} />}
              </li>
            )
          })}
        </ul>

        {agentLines.length > 0 && <>
          <h3 className="tm-h3">For one agent</h3>
          <ul className="ag-items">
            {agentLines.map(l => (
              <li key={l.id} className="is-on"><span className="tp-grow"><b>{productOf(l.product)?.label} · {l.agent}</b><small>{lineText(l)}</small>{l.status === 'ending' && <small className="ag-ending">Ends {day(l.ends_on)}</small>}</span>
                {l.status !== 'ending' && <button type="button" className="tp-btn ov-ghost sm" disabled={!!busy} onClick={() => run(l.id, () => api.pay(l.product, l.agent_id, false), `Ends ${offWhen}`)}>Stop paying</button>}
              </li>
            ))}
          </ul>
        </>}

        {/* P1159: taking an agent off the team lives in the Team tab's Agents list; this table is paying for one agent. */}
        <h3 className="tm-h3">Pay for one agent <span className="tp-num">({agents.length})</span></h3>
        <div className="tm-scroll">
          <table className="tm-stats ag-roster">
            <thead><tr><th scope="col">Agent</th><th scope="col">Has</th><th scope="col">You pay for</th><th scope="col"><span className="ag-vh">Actions</span></th></tr></thead>
            <tbody>{(a.roster || []).map(r => (
              <tr key={r.agent_id}>
                <th scope="row">{r.owner ? 'You' : r.name}<small className="ag-joined">{r.owner ? (house ? 'Team Leader' : 'Owner') : `Joined ${day(r.joined_at)}`}</small></th>
                <td>{['leads', 'servicing', 'dialer'].filter(k => r.has?.[k]).map(k => <Chip key={k} tone="mute">{k === 'leads' ? 'Fresh leads' : k === 'servicing' ? 'Servicing' : 'Dialer'}</Chip>)}</td>
                <td>{r.owner ? <small className="tp-sub">Your own card</small> : (r.covered?.length ? r.covered.map(k => <Chip key={k} tone={coverOf(bill, k, r.agent_id) === 'team' ? 'blue' : 'green'}>{productOf(k)?.label}</Chip>) : <small className="tp-sub">Nothing</small>)}</td>
                <td className="tm-acts">{!r.owner && <PayFor agent={r} bill={bill} busy={!!busy} svcOpen={svcOpen} onPay={k => setAsk({ product: k, agent: r })} />}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {agents.length === 0 && <p className="tm-hint"><UserPlus size={15} aria-hidden="true" />No agents yet. Invite your first one above.</p>}
      </>}

      {a.charges?.length > 0 && <>
        <h3 className="tm-h3">Team charges</h3>
        <ul className="ag-charges">
          {a.charges.slice(0, 12).map(c => (
            <li key={c.id}><span className="tp-grow"><b>{c.kind === 'agency_month' ? 'Agency plan' : c.agent ? `${c.agent}` : 'Team'}</b><small>{c.note}</small></span>
              <b className="tp-money">{money(c.cents, true)}</b><Chip tone={c.status === 'paid' ? 'green' : c.status === 'failed' ? 'rose' : 'mute'}>{c.status === 'paid' ? 'Paid' : c.status === 'failed' ? 'Declined' : 'Waiting'}</Chip></li>
          ))}
        </ul>
      </>}

      {on && !house && t.status !== 'canceling' && (
        <div className="ag-end"><button type="button" className="tp-btn ov-ghost" onClick={() => setConfirm({ kind: 'cancel' })}><LogOut size={15} aria-hidden="true" />Cancel my team</button></div>
      )}

      {/* P1159: what it costs, before it's on */}
      <PayConfirm ask={ask} prices={prices} roster={a.roster} card={a.card} house={house} busy={!!busy} onClose={() => setAsk(null)}
        onYes={() => {
          const k = ask; setAsk(null)
          const p = productOf(k.product)
          return run(k.agent ? `pay-${k.agent.agent_id}` : k.product, () => api.pay(k.product, k.agent?.agent_id || null, true, { title: k.agent ? `${p?.label} for ${k.agent.name}` : `${p?.team} for your team` }),
            k.agent ? `You pay ${p?.label} for ${k.agent.name}` : `You pay ${p?.team} for your team`)
        }} />

      <Drawer open={!!confirm} onClose={() => setConfirm(null)} center
        title={confirm?.kind === 'cancel' ? 'Cancel your team?' : `Remove ${confirm?.who?.name}?`}
        sub={confirm?.kind === 'cancel' ? `It stays on to ${day(t.period_end)}` : 'They come off your bill from now'}
        footer={<>
          <button type="button" className="tp-primary fx-accent" disabled={!!busy} onClick={async () => {
            const c = confirm; setConfirm(null)
            if (c.kind === 'cancel') await run('cancel', api.cancel, `Your team ends ${day(t.period_end)}`)
            else await run('remove', () => api.remove(c.who.agent_id), `${c.who.name} is off your team`)
          }}>{confirm?.kind === 'cancel' ? 'Cancel my team' : 'Remove'}</button>
          <button type="button" className="tp-btn ov-ghost" onClick={() => setConfirm(null)}>Keep</button>
        </>}>
        <p className="tp-sub">{confirm?.kind === 'cancel'
          ? 'Your agents are told now. From then they pay public prices at their next bill, everything you pay for them stops, and your team tools lock. Your roster stays, so you can start again later.'
          : 'They go to public prices from their next bill and anything you pay for them stops (a Dialer you paid for runs to the end of their month). They can join again if you invite them.'}</p>
      </Drawer>
    </div>
  )
}

function PayFor({ agent, bill, busy, svcOpen = true, onPay }) {
  const open = sponsorable(PRODUCTS, svcOpen).filter(p => !coverOf(bill, p.key, agent.agent_id) && (!p.needs || agent.has?.[p.needs]))
  if (!open.length) return null
  return <Select className="ag-payfor" label={`Pay for something for ${agent.name}`} value="" disabled={busy} placeholder="Pay for…"
    options={open.map(p => ({ value: p.key, label: p.label }))} onChange={v => v && onPay(v)} />
}

// P1159: the cost before an owner turns on paying for something (whole team or one agent). Mirrors bill_lines (320).
function PayConfirm({ ask, prices, roster, card, house, busy, onClose, onYes }) {
  const p = ask ? productOf(ask.product) : null
  const c = ask ? sponsorCost(ask.product, prices, roster, ask.agent?.agent_id || null) : null
  const who = ask?.agent ? ask.agent.name : 'your whole team'
  const per = c?.per ? ` ${c.per}` : ''
  return (
    <Drawer open={!!ask} onClose={onClose} center title={p ? `Pay for ${ask.agent ? p.label : p.team} for ${who}?` : ''}
      sub={house ? 'At our team prices' : 'At agency prices'}
      footer={<>
        <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={onYes} data-confirm-pay>{c?.total != null ? `Yes, pay ${money(c.total)}${per}` : 'Yes, pay for it'}</button>
        <button type="button" className="tp-btn ov-ghost" onClick={onClose}>Not now</button>
      </>}>
      {c && (
        <div className="ag-cost" data-cost={ask.product}>
          {c.unit != null
            ? <p className="tp-sub"><b className="tp-money">{money(c.unit)}</b>{per} per agent{ask.agent ? '' : <> × <b className="tp-num">{c.count}</b> {c.count === 1 ? 'agent' : 'agents'} on your team now = <b className="tp-money">{money(c.total)}</b>{per}</>}.</p>
            : <p className="tp-sub">{ask.agent ? `${ask.agent.name}'s` : 'Your agents\u2019'} Fresh leads daily spend, as it happens, plus 10%.</p>}
          {!ask.agent && p?.needs && <p className="tp-sub">Only for agents who have {p.needs === 'leads' ? 'Fresh leads' : 'Servicing'}.</p>}
          {!ask.agent && <p className="tp-sub">Agents who join later are covered from the day they join, at the same price each.</p>}
          <p className="tp-sub">{card ? `It goes on your ${card}.` : 'Your card is saved right here, in a secure window. Nothing is charged today.'} {ask.product === 'dialer' ? 'Billed each week with each agent\u2019s plan.' : 'Billed with each agent\u2019s month.'} You can turn it off any time.</p>
        </div>
      )}
    </Drawer>
  )
}

// ── P1159: Billing › Team for a Team Leader / agency owner: the money lines only (team tools live in the Team tab) ──
export function TeamMoneyLines() {
  const { data: a } = useAgency()
  const t = a?.team
  if (!t) return null
  const house = isHouse(t)
  const bill = a.bill || { lines: [], monthly_cents: 0 }
  const weekly = (bill.lines || []).filter(l => l.weekly && l.status !== 'ended').reduce((n, l) => n + Number(l.monthly_cents || 0), 0)
  const monthly = Number(bill.monthly_cents || 0)
  const [tone, word] = STATUS[t.status] || STATUS.ended
  return (
    <div className="b48-teamm" data-team-money={house ? 'house' : 'agency'}>
      <ul className="b48-teammoney" aria-label="What your team costs you">
        {/* P1169: our team pays no fee, so it's one plain line; an agency owner sees what the fee is and what it buys. */}
        {house
          ? <li data-line="team-fee"><span className="tp-grow"><b>No team fee</b><small>You lead {t.name}. Our team never pays one</small></span></li>
          : <li data-line="team-fee"><span className="tp-grow"><b>Agency fee</b><small>Gives everyone on your team agency prices · {t.status === 'canceling' ? `ends ${day(t.period_end)}` : `next bill ${day(t.period_end)}`}</small></span>
            {t.status !== 'active' && <Chip tone={tone}>{word}</Chip>}
            <b className="tp-money">{`${money(t.plan_cents ?? a.prices?.plan_cents ?? AGENCY_PRICES.plan_cents)}/mo`}</b></li>}
        <li data-line="team-items"><span className="tp-grow"><b>What you pay for your agents</b><small>{monthly || weekly ? `At ${house ? 'our team' : 'agency'} prices, with each agent\u2019s own bill` : 'Nothing right now'}</small></span>
          <b className="tp-money">{monthly || !weekly ? `${money(monthly)}/mo` : ''}{weekly ? `${monthly ? ' + ' : ''}${money(weekly)}/wk` : ''}</b></li>
      </ul>
      <div className="tm-row"><Link to={paths.team()} className="tp-btn ov-ghost sm"><Users size={14} aria-hidden="true" />Open Team</Link></div>
    </div>
  )
}

// ── An agent on an agency: what their team pays for, and leaving ───────────────────────────────────────────────
export function TeamPaysCard() {
  const pays = useTeamPays()
  const { data: mine, refresh } = useMyTeam()
  const { data: agency, api, real } = useAgency()
  const note = useNote()
  const [leaving, setLeaving] = useState(false)
  if (!pays?.team) return null
  const words = paidByWords(pays)
  return (
    <section className="tm-card ag-card" aria-labelledby="ag-pays-h">
      <div className="tm-card-h"><Users size={18} aria-hidden="true" /><b id="ag-pays-h" className="tp-grow">Paid by {pays.team}</b>{pays.team_ends ? <Chip tone="mute">Ends {day(pays.team_ends)}</Chip> : <Chip tone="green">{pays.kind === 'house' ? 'Our team prices' : 'Agency prices'}</Chip>}</div>
      <p className="tp-sub">{words || 'Your team doesn’t pay for anything for you right now. You get agency prices on everything you buy.'} You{'’'}re not charged for what your team pays.</p>
      {pays.kind !== 'house' && <ServicingDrop prices={mine?.prices || agency?.prices} />}
      {pays.items?.some(i => i.ends_on) && <ul className="ag-pays">{pays.items.filter(i => i.ends_on).map(i => <li key={i.product}>{productOf(i.product)?.label}: your team stops paying {day(i.ends_on)}. Keep it on your card, or turn it off before then.</li>)}</ul>}
      {mine?.team?.kind === 'agency' || !real
        ? <div className="tm-row"><button type="button" className="tp-btn ov-ghost sm" onClick={() => setLeaving(true)}><LogOut size={14} aria-hidden="true" />Leave the team</button></div> : null}
      <Drawer open={leaving} onClose={() => setLeaving(false)} center title={`Leave ${pays.team}?`} sub="Public prices from your next bill"
        footer={<><button type="button" className="tp-primary fx-accent" onClick={async () => {
          setLeaving(false)
          try { await api.leave(); await refresh(); note(real ? 'You left the team' : 'You left the team. Sample only') } catch (e) { note(e.message) }
        }}>Leave the team</button><button type="button" className="tp-btn ov-ghost" onClick={() => setLeaving(false)}>Stay</button></>}>
        <p className="tp-sub">Anything your team pays for you stops (a team-paid Dialer runs to the end of your month, then you can keep it on your own card). Your leads and clients stay yours.</p>
      </Drawer>
    </section>
  )
}

// P1155: no agency finder. An agent joins someone else's agency only from that owner's invite (Join.jsx).

// The shell banner for an owner whose card was declined (every page, like the declined-night banner).
export function AgencyDueBanner({ phone = false }) {
  const src = useDataSource()
  const { data: mine } = useMyTeam()
  // Sample: the preview's ?agency=past_due shows it; real: the owner's own agency.
  const own = src === 'real' ? mine?.own_agency
    : typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('agency') === 'past_due' ? sampleAgency('past_due').team : null
  if (!own || own.status !== 'past_due') return null
  return (
    <div className={`sf-note${phone ? ' is-phone' : ''}`} role="alert" data-notice="agency">
      <CircleAlert size={18} className="sf-ic" aria-hidden="true" />
      <span className="sf-t"><b>Your team{'’'}s card was declined</b><small>Update it by {day(own.grace_until)} to keep {own.name} on. Your agents were given a heads-up.</small></span>
      <span className="sf-acts"><Link to={`${paths.team()}?tab=billing`} className="tp-primary fx-accent sm">Fix it</Link></span>
    </div>
  )
}
