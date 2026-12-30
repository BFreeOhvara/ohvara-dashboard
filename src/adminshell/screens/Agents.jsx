import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronDown, Search, MapPin, MessageSquare, PhoneIncoming, BookUser, Radio, ShieldOff, ShieldCheck, Send, X, Mail, Smartphone } from 'lucide-react'
import { useAdmAgents, useAdmIdleSignups, useAdmLeads, useAdmInvites, useAdmActions, useAdmCosts, useAdmSettings, useAdmSource, PLANS, chargeFor } from '../data'
import { Avatar, Chip, Drawer, Empty, PillTabs, Seg, Switch, useNote } from '../../template/kit'
import { AgentTeams, TeamOnWhatsApp } from './Teams1120'
import OurTeam from '../OurTeam1285'
import Account from '../Account1285'
import { AdminAgencies } from './Agencies1131'
import { useAdmTeams } from '../teams1145'
import { splitAgents, ownerPays, SPLIT_TABS, splitTabOf, MAIN_NAME, withIdle, IDLE_WORD } from '../split1145'
import { lineText, STATUS } from '../../lib/agency1131'
import { RecordDrawer, Block } from '../../template/Record'
import { usd } from '../../template/motion'
import { tierOf, PAID_MIN_DAILY, feeWords } from '../../template/spendPlan'
import { hourText } from '../../lib/priceBook'
import { Dropdown, DField } from '../kit'
import { ap } from '../paths'
import { BILL_WORD, STAGE_WORD, stageTone } from '../words'
import { CampaignBlock } from './Campaign879'
import { productChips, chipsText, endingLines, hasLeads, planLineOf } from '../products955'
import { useSignins, signinLine } from '../signins1172'
import '../p955.css'
import '../signins1172.css'
import '../split1145.css'

// P849 — Agents: every agent, their plan and weekly lead budget, whether they take live transfers, this week's results
// and billing. A row opens the agent in a drawer at its own address (/admin/agents/:id) with every admin control the
// Users page has today (transfers, Servicing, access, role) plus plan, budget and comp. Sample only.
const money = usd()
const cents = usd(true)
// P955: an agent's products as small chips (Leads · Servicing · Reactivation); a product ending at the next bill date
// says so on its chip's title and, in the pop-up, in words ("Servicing ends Dec 9").
function ProductChips({ a }) {
  const list = productChips(a)
  return (
    <span className="adm-prod" role="list" aria-label={`Products: ${chipsText(a)}`} data-testid="adm-products">
      {list.map(c => <span key={c.key} role="listitem" className={c.ends ? 'is-ending' : undefined} title={c.ends ? `${c.label} ends ${c.ends}` : undefined}><Chip tone={c.tone}>{c.label}</Chip></span>)}
    </span>
  )
}
function ProductsBlock({ a }) {
  const ending = endingLines(a)
  const line = planLineOf(a, PLANS)
  return (
    <Block title="Products" sub={a.real ? 'What they bought. They add or remove products in their Billing.' : 'Sample. They add or remove products in their Billing.'}>
      <ProductChips a={a} />
      {ending.map(t => <p key={t} className="adm-prod-end" data-testid="adm-product-ending">{t}</p>)}
      {!line.leads && <p className="tp-sub adm-prod-sub">{line.label}{line.sub ? ` · ${line.sub}` : ''}. No lead spend, no campaign, no Setup ticket.</p>}
    </Block>
  )
}

const SORTS = [{ value: 'sold', label: 'Most sold' }, { value: 'in', label: 'Most leads' }, { value: 'name', label: 'Name' }, { value: 'spend', label: 'Biggest budget' }]

function Funnel({ w }) {
  return (
    <ul className="adm-mf" aria-label={`${w.in} in, ${w.booked} booked, ${w.transferred} live calls, ${w.sold} sold`}>
      {[['In', w.in], ['Booked', w.booked], ['Live', w.transferred], ['Sold', w.sold]].map(([k, n]) => <li key={k}><b className="tp-num">{n}</b><small>{k}</small></li>)}
    </ul>
  )
}

// P858: this agent's ad cost per lead / booked / sale (their one Meta campaign's real spend ÷ their real outcomes).
function AgentCosts({ id }) {
  const { data: costs } = useAdmCosts()
  const c = costs?.byAgent?.[id]
  if (!costs) return <p className="adm-note">Cost per lead, booked and sale show once ad spend comes in.</p>
  if (!c) return <p className="adm-note">No ad spend mapped to this agent this week.</p>
  const f = v => (v == null ? '–' : usd(true)(v))
  return <dl className="fx-facts">{[['Ad spend', money(c.spend)], ['Per lead', f(c.perLead)], ['Per booked', f(c.perBooked)], ['Per sale', f(c.perSale)]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="tp-money">{v}</dd></div>)}</dl>
}

// P906 — plan and budget, on the final pricing (P909): the plan (P1116: one for any spend), daily spend + the booking desk, days paid
// ahead, the card on file and its last charge, Pause, the setup fee, the founding lock and the next charge. An admin can
// change the daily spend (up to the max, or raise the max for this one agent), pause lead spend, and comp the account.
// P914: no pilot, every agent pays from day one. Sample until the billing backend is wired.
// P921: a scheduled move down shows with its date (it starts with the next bill); the last move up shows what it
// charged (P990: the full price difference between the plans, charged at once; billing day unchanged).
function PlanBudget({ a }) {
  const { data: st } = useAdmSettings()
  const { setAgentSpend, setAgentPaused, setComped, setMaxDaily } = useAdmActions()
  const note = useNote()
  const [draft, setDraft] = useState(String(a.spend))
  const b = a.billing
  const base = st.billing.maxDaily
  const raised = st.billing.maxOverride?.[a.id]
  const max = raised ?? base
  const plan = PLANS[a.plan] || PLANS[tierOf(a.spend).key]
  const ch = chargeFor(a)
  const want = Number(String(draft).replace(/[^0-9]/g, ''))
  const bad = !want || want < PAID_MIN_DAILY || want > max
  const nextBand = tierOf(want || 0)
  const saveSpend = () => {
    if (!setAgentSpend) { note('Changing spend here is wired with the billing backend'); return }
    setAgentSpend(a.id, want)
    note(`${a.name}: ${money(want)} a day${nextBand.key !== a.plan ? `. Outside ${plan.label}: the agent switches plan in Billing (moving up is charged the difference)` : ''}`)
  }
  const flipMax = () => {
    if (!setMaxDaily) { note('Raising the max is wired with the billing backend'); return }
    if (raised) { setMaxDaily(a.id, null); note(`${a.name}: back to the ${money(base)} max`) } else { setMaxDaily(a.id, 750); note(`${a.name} can spend up to ${money(750)} a day`) }
  }
  const last = b.last
  return (
    <Block title="Plan and budget" sub={a.real ? undefined : 'Sample'}>
      <div className="adm-plan-top">
        <b className="fx-hero-big">{a.comped ? 'Comped' : plan.label}</b>
        <span className="tp-sub">{a.comped ? 'No plan charge' : `${money(plan.price)} a month · ${plan.sub}`}</span>
        {a.paused && <Chip tone="warn">Leads paused</Chip>}
      </div>
      {ch ? (
        <div className="adm-plan-charge" aria-label="Tonight's charge">
          <div><small>Daily spend</small><b className="tp-money">{cents(ch.spend)}</b></div>
          <div><small>Credit</small><b className="tp-money">{ch.credit ? `−${cents(ch.credit)}` : cents(0)}</b></div>
          <div><small>+{feeWords}</small><b className="tp-money">{cents(ch.fee)}</b></div>
          <div className="is-total"><small>Tonight, {hourText(st.billing.chargeHour)}</small><b className="tp-money">{cents(ch.total)}</b></div>
        </div>
      ) : <p className="tp-sub">{a.paused ? `Nothing charged while paused${a.paused.until ? ` (to ${a.paused.until})` : ''}.` : 'No lead charge: the account is comped.'}</p>}
      <dl className="fx-facts">{[
        ['Paid ahead', b.paidAhead ? `${b.paidAhead} day${b.paidAhead === 1 ? '' : 's'} of leads` : 'None'],
        ['Card on file', b.card || 'None yet'],
        ['Last charge', last ? <span className={last.result === 'declined' ? 'adm-declined' : undefined}>{last.result === 'declined' ? `Declined${last.why ? `: ${last.why.toLowerCase()}` : ''}` : 'Approved'} · {last.when}</span> : '–'],
        ['Next charge', b.next],
        ['Setup fee', b.setup ? `${money(b.setup.amount)} paid ${b.setup.paid}` : a.comped ? 'Comped' : 'Not paid'],
        ['Plan change', a.planNext ? <span data-pending="down">Moves down to {PLANS[a.planNext.key].label} on {a.planNext.on}</span>
          : a.lastUpgrade ? `Moved up to ${PLANS[a.lastUpgrade.to].label} ${a.lastUpgrade.on}, ${cents(a.lastUpgrade.amount)} for ${a.lastUpgrade.days} days` : 'None scheduled'],
      ].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {b.failed && <p className="adm-warn">{b.failed.what} {money(b.failed.amount)} failed {b.failed.when}: {b.failed.why}. Tomorrow's ads don't run until it goes through; it retries at {hourText(st.billing.retryHour)}.</p>}
      <DField label="Daily lead spend" hint={`${money(PAID_MIN_DAILY)} to ${money(max)} a day${raised ? ' (raised for this agent)' : ''}. Moving up a plan is charged the price difference today (billing day stays); moving down starts with the next bill.`}>
        <div className="adm-spend">
          <input className="tp-money" inputMode="numeric" aria-label="Daily lead spend in dollars" value={draft} onChange={e => setDraft(e.target.value.replace(/[^0-9]/g, ''))} />
          <button type="button" className="tp-primary fx-accent" disabled={bad || want === a.spend} onClick={saveSpend}>Save</button>
          <button type="button" className="fx-pillbtn" onClick={flipMax}>{raised ? `Back to the ${money(base)} max` : `Raise the max for ${a.name.split(' ')[0]}`}</button>
        </div>
      </DField>
      {want > max && <p className="adm-warn-t" role="alert">Over the {money(max)} max. Raise the max for this agent first.</p>}
      {want > 0 && want < PAID_MIN_DAILY && <p className="adm-warn-t" role="alert">The least is {money(PAID_MIN_DAILY)} a day.</p>}
      <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>Pause lead spend</b><p className="tp-sub">{a.paused ? `Paused since ${a.paused.since}${a.paused.until ? `, resumes ${a.paused.until}` : ''}. Nothing is charged; membership and servicing keep going.` : 'Stops tonight’s charge and tomorrow’s ads. Membership and servicing keep going.'}</p></div>
        <Switch on={!!a.paused} label="Pause lead spend" onChange={v => { if (!setAgentPaused) { note('Pausing here is wired with the billing backend'); return } setAgentPaused(a.id, v); note(v ? `${a.name}: lead spend paused` : `${a.name}: lead spend back on tonight`) }} /></div>
      <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>Comped</b><p className="tp-sub">Comped agents use the portal without a plan charge.</p></div><Switch on={a.comped} label="Comped" onChange={v => { setComped(a.id, v); note(v ? 'Account comped' : 'Comp ended') }} /></div>
    </Block>
  )
}

const agentLinks = a => <>
  <Link to={`${ap('messages')}?to=${a.id}`} className="tp-primary fx-accent"><MessageSquare size={16} />Message</Link>
  <Link to={`${ap('leads')}?agent=${a.id}`} className="tp-btn ov-ghost"><PhoneIncoming size={15} />Their leads</Link>
  <Link to={`${ap('clients')}?agent=${a.id}`} className="tp-btn ov-ghost"><BookUser size={15} />Their clients</Link>
</>
function AgentDrawer({ id, onClose }) {
  const { data: listed } = useAdmAgents()
  const { data: idle = [] } = useAdmIdleSignups()
  const agents = [...listed, ...idle] // P999: a "Signed up, not paying" row opens here too
  const a = agents.find(x => x.id === id)
  if (!a) return <RecordDrawer label="Not found" kicker="Agents" onClose={onClose} hero={<h2>No agent here</h2>}><p className="fx-calm">This agent is not on the list any more.</p></RecordDrawer>
  const [billWord, billTone] = BILL_WORD[a.billing.status]
  const tone = a.billing.status === 'past_due' ? 'warn' : a.active ? 'green' : 'blue'
  const withLeads = hasLeads(a)
  return (
    <RecordDrawer label={a.name} kicker={`Agent · joined ${a.joined}`} tone={tone} onClose={onClose}
      hero={<>
        <div className="fx-hero-top"><span className="fx-when"><Radio size={13} aria-hidden="true" />{!withLeads ? 'No Leads' : a.active ? (a.onDuty ? 'On duty for live transfers' : 'Takes transfers, off duty now') : 'Appointments only'}</span><Chip tone={billTone}>{billWord}</Chip>{a.paused && <Chip tone="warn">Leads paused</Chip>}</div>
        <h2>{a.name}</h2>
        <p><MapPin size={13} aria-hidden="true" />{a.city}, {a.state} · licensed in {a.states.join(', ')}</p>
        <div className="fx-hero-bot"><b className="fx-hero-big tp-num">{a.phone}</b><Avatar name={a.name} tone={tone} /></div>
      </>}
      actions={agentLinks(a)}>
      <AgentBlocks a={a} />
    </RecordDrawer>
  )
}

// Everything he can see and change on an agent's account: in their drawer here, and under "Plan, access and leads" on their page in Our team (P1285).
function AgentBlocks({ a }) {
  const { data: listed } = useAdmAgents()
  const signins = useSignins(listed.map(x => x.id)) // P1172
  const { data: leads } = useAdmLeads()
  const { setAgentActive, setServicing, setAccess, setRole } = useAdmActions()
  const note = useNote()
  const navigate = useNavigate()
  const [ask, setAsk] = useState(null)
  const mine = leads.filter(l => l.agent_id === a.id).slice(-6).reverse()
  const withLeads = hasLeads(a)
  return (
    <>
      {withLeads && <Block title="Live transfers" sub="On means live calls can ring this agent while they are on duty.">
        <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>{a.active ? 'Active for transfers' : 'Booking only'}</b><p className="tp-sub">{a.onDuty ? 'On duty right now' : 'Not on duty right now'}</p></div>
          <Switch on={a.active} label="Active for transfers" onChange={v => { setAgentActive(a.id, v); note(v ? `${a.name} takes live transfers` : `${a.name} is booking only`) }} /></div>
      </Block>}
      <ProductsBlock a={a} />
      {withLeads && <PlanBudget key={`pb-${a.id}-${a.spend}`} a={a} />}
      {/* P934: no Lead split block: Meta form ads only, the split is a constant in code (splitStore). */}
      {withLeads && <CampaignBlock agent={a} />}
      <Block title="This week"><Funnel w={a.week} /><AgentCosts id={a.id} /></Block>
      <Block title="Access">
        <SigninsBlock si={signinLine(signins[a.id])} />
        <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>Servicing</b><p className="tp-sub">{a.servicing ? 'Leads and Servicing' : 'Leads only'}</p></div><Switch on={a.servicing} label="Servicing" onChange={v => { setServicing(a.id, v); note(v ? 'Servicing on' : 'Servicing off: leads only') }} /></div>
        <DField label="Role"><Dropdown label="Role" value="agent" options={[{ value: 'agent', label: 'Agent' }, { value: 'fulfillment', label: 'Fulfillment' }]} onChange={v => v !== 'agent' && setAsk('role')} /></DField>
        <div className="fx-form-row">
          {a.access
            ? <button type="button" className="tp-btn ov-ghost tp-danger" onClick={() => setAsk('off')}><ShieldOff size={15} />Turn access off</button>
            : <button type="button" className="tp-btn ov-ghost" onClick={() => { setAccess(a.id, true); note(`${a.name} can sign in again`) }}><ShieldCheck size={15} />Turn access back on</button>}
        </div>
      </Block>
      <Block title="Latest leads" aside={<Link to={`${ap('leads')}?agent=${a.id}`} className="tp-link">All</Link>}>
        <ul className="tp-list">{mine.map(l => (
          <li key={l.id}><Link to={ap('leads', l.id)} className="fx-mrow"><Avatar name={l.name} tone={stageTone(l.stage)} /><span className="tp-grow"><b>{l.name}</b><small>{[l.came, l.product].filter(Boolean).join(' · ')}</small></span><Chip tone={stageTone(l.stage)}>{STAGE_WORD[l.stage]}</Chip></Link></li>
        ))}{mine.length === 0 && <li className="tp-sub">No leads this week.</li>}</ul>
      </Block>

      <Drawer open={ask === 'off'} center onClose={() => setAsk(null)} title="Turn access off?" sub={a.name}
        footer={<><button type="button" className="tp-primary fx-accent" onClick={() => { setAccess(a.id, false); note(`${a.name} can't sign in now`); setAsk(null) }}>Turn it off</button><button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(null)}>Keep access</button></>}>
        <p className="tp-mid">They are signed out and can't sign in. Their {a.clients} clients and their leads stay as they are. You can turn it back on any time.</p>
      </Drawer>
      <Drawer open={ask === 'role'} center onClose={() => setAsk(null)} title="Make them Fulfillment?" sub={a.name}
        footer={<><button type="button" className="tp-primary fx-accent" onClick={() => { setRole(a.id, 'fulfillment'); note(`${a.name} is Fulfillment now`); setAsk(null); navigate(ap('team', a.id)) }}>Change the role</button><button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(null)}>Keep as agent</button></>}>
        <p className="tp-mid">{a.clients ? `${a.name} has ${a.clients} open clients. They stay on the books but need a new agent.` : 'They have no open clients.'} Their leads stop.</p>
      </Drawer>
    </>
  )
}
const accountOf = who => <Account key={who.id} who={who} actions={agentLinks} more={a => <AgentBlocks a={a} />} />

// P1172: devices this week + forced sign-outs; several forced sign-outs in a week = possible sharing.
function SigninsLine({ si }) {
  return <small className={`adm-signins${si.flag ? ' is-flag' : ''}`} data-signins>{si.flag && <b className="adm-signins-flag">Possible sharing</b>}{si.text}</small>
}
function SigninsBlock({ si }) {
  return (
    <div className="fx-form-row" data-signins-block>
      <div className="tp-grow"><b>Sign-ins</b><p className="tp-sub">{si ? si.text.replace(/^Sign-ins: /, '') : 'No sign-ins recorded this week.'}</p>
        {si?.flag && <p className="adm-signins-why">Another device pushed this account off {si.forced} times this week. They may be sharing it: worth a call.</p>}</div>
      {si?.flag && <Chip tone="warn">Possible sharing</Chip>}
    </div>
  )
}

// P1145: one agent's row (the old All list's row, unchanged). lead: 'Team Leader' or 'Owner' as a chip on the name.
function AgentRow({ a, i, lead, to, onOpen, onActive, si }) {
  const [word, tone] = BILL_WORD[a.billing.status]
  const line = planLineOf(a, PLANS)
  return (
    // P945: the whole row opens the agent (hover highlights it); the switch and links inside still do their own job.
    <div className={`adm-tr is-click${lead ? ' is-lead' : ''}`} style={{ '--i': i }} onClick={e => { if (!e.target.closest('a, button, input, label, [role="switch"]')) onOpen(a.id) }}>
      <Link to={to(a.id)} className="adm-who"><Avatar name={a.name} /><span className="tp-grow"><b>{a.name}{lead && <> <Chip tone="blue">{lead}</Chip></>}{a.idle && <> <Chip tone="mute">{IDLE_WORD}</Chip></>}</b><small>{a.idle ? `Signed up ${a.joined || 'recently'}${a.city ? ` · ${a.city}${a.state ? `, ${a.state}` : ''}` : ''}` : <>{a.city}, {a.state} · {a.paused ? `leads paused${a.paused.until ? ` until ${a.paused.until}` : ''}` : a.access ? `on ${a.lastOn}` : 'access off'}</>}</small>{si && <SigninsLine si={si} />}{!a.idle && <ProductChips a={a} />}</span></Link>
      {/* P1156: an agent who hasn't bought anything shows that plainly (no plan, no billing) */}
      {a.idle
        ? <span className="adm-cell"><b>Nothing on yet</b><small>No product bought</small></span>
        : line.leads
        ? <span className="adm-cell"><b>{a.comped ? 'Comped' : line.label}</b><small>{money(a.spend)} a day + {feeWords}{a.paused ? ' · paused' : ''}{a.planNext ? ` · ${PLANS[a.planNext.key].label} from ${a.planNext.on.replace(/^\w+, /, '')}` : ''}</small></span>
        : <span className="adm-cell"><b>{a.comped ? 'Comped' : line.label}</b><small>{line.sub}</small></span>}
      {/* P1006: signed-up-not-paying agents aren't in the live list, so they get no live-transfer switch (it crashed) */}
      {line.leads && !a.idle
        ? <span className="adm-cell adm-sw"><Switch on={a.active} label={`${a.name} takes live transfers`} onChange={v => onActive(a, v)} /><small>{a.active ? (a.onDuty ? 'On duty' : 'Off duty') : 'Booking only'}</small></span>
        : <span className="adm-cell"><small>No Leads</small></span>}
      <span className="adm-cell"><Funnel w={a.week} /></span>
      {a.idle ? <span className="adm-cell"><Chip tone="mute">No billing yet</Chip></span> : <span className="adm-cell"><Chip tone={tone}>{word}</Chip><small>{a.billing.next}</small>{a.bills && <small className="adm-bills" data-bills>Weekly <span className="tp-money">{money((a.bills.weekly_cents || 0) / 100)}</span> · Monthly <span className="tp-money">{money((a.bills.monthly_cents || 0) / 100)}</span></small>}</span>}
    </div>
  )
}

const TH = <div className="adm-tr adm-th" aria-hidden="true"><span>Agent</span><span>Plan and budget</span><span>Transfers</span><span>This week</span><span>Billing</span></div>
const nAgents = n => `${n} ${n === 1 ? 'agent' : 'agents'}`

// One block of agents: a team (its leader first) or the solo list. Hidden when a filter or search leaves nothing in it.
function Group({ title, sub, chip, leader, leadWord, list, keep, sort, filtering, i, row, open = true, onToggle, children }) {
  const lead = leader && keep(leader) ? leader : null
  const rows = list.filter(keep).sort(sort)
  if (filtering && !lead && !rows.length) return null
  const head = (
    <span className="tp-grow"><h2>{title}{chip}</h2>{sub && <p>{sub}</p>}</span>
  )
  return (
    <section className="fx-tile adm-table adm-group" style={{ '--i': i }} aria-label={title || 'Solo agents'} data-fold={i === 0 ? '' : undefined}>
      {onToggle
        ? <button type="button" className="fx-tile-h adm-group-h is-toggle" aria-expanded={open} onClick={onToggle}>{head}<ChevronDown size={18} className="adm-group-chev" aria-hidden="true" /></button>
        : title && <header className="fx-tile-h adm-group-h">{head}</header>}
      {open && <>
        {children}
        {(lead || rows.length > 0) && TH}
        {lead && row(lead, 0, leadWord)}
        {rows.map((a, k) => row(a, k + 1))}
        {!lead && !rows.length && <Empty title="No agents yet" sub={filtering ? 'No agent here matches that.' : 'Nobody on it yet.'} />}
      </>}
    </section>
  )
}

function AgentsList({ tab, tabs, split }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { search } = useLocation()
  const { data: invites } = useAdmInvites()
  const { data: teams, ready, error } = useAdmTeams()
  const real = useAdmSource() === 'real'
  const { data: everyone } = useAdmAgents()
  const signins = useSignins(everyone.map(a => a.id)) // P1172
  const { setAgentActive, resendInvite, cancelInvite } = useAdmActions()
  const note = useNote()
  const [q, setQ] = useState('')
  const [shown, setShow] = useState('all')
  const [sort, setSort] = useState('sold')
  const [openAg, setOpenAg] = useState({})
  // Everyone this tab shows (leaders included), for the filter counts.
  const inTab = tab === 'ours'
    ? [split.ours.main, ...split.ours.subs].filter(Boolean).flatMap(g => [g.leader, ...g.agents].filter(Boolean))
    : tab === 'agencies' ? split.agencies.flatMap(g => [g.leader, ...g.agents].filter(Boolean)) : split.solo
  // P1156: agents with nothing on yet are in every tab now (Solo until they're on a team); their filter shows when any.
  const nIdle = inTab.filter(a => a.idle).length
  const show = shown === 'idle' && !nIdle ? 'all' : shown
  const n = q.trim().toLowerCase()
  const keep = a => ((show === 'idle' && a.idle) || show === 'all' || (show === 'duty' && a.active) || (show === 'booking' && hasLeads(a) && !a.active) || (show === 'due' && a.billing.status === 'past_due') || (show === 'paused' && a.paused))
    && (!n || `${a.name} ${a.email} ${a.phone} ${a.city}`.toLowerCase().includes(n))
  const order = (x, y) => (sort === 'name' ? x.name.localeCompare(y.name) : sort === 'spend' ? y.spend - x.spend : (y.week[sort] - x.week[sort]) || x.name.localeCompare(y.name))
  const filtering = !!n || show !== 'all'
  const out = invites.filter(i => i.role === 'agent')
  // P1285: somebody on our team opens on their one page (the leaders' list); everyone else in the drawer here. The sample's two lists aren't the same people.
  const main = split.ours.main, onOurs = new Set(real && main ? [main.leader, ...main.agents].filter(Boolean).map(a => a.id) : [])
  const to = aid => (onOurs.has(aid) ? `${ap('agents')}?person=${aid}` : `${ap('agents', aid)}${search}`)
  const openAgent = aid => navigate(to(aid))
  const onActive = (a, v) => { setAgentActive(a.id, v); note(v ? `${a.name} takes live transfers` : `${a.name} is booking only`) }
  const row = (a, i, lead) => <AgentRow key={a.id} a={a} i={i} lead={lead} to={to} onOpen={openAgent} onActive={onActive} si={signinLine(signins[a.id])} />
  const g = { keep, sort: order, filtering, row }

  let body
  if (tab === 'ours') {
    const { subs } = split.ours
    body = <>
      {main && <Group {...g} i={0} title={main.team.name || MAIN_NAME} sub={`${main.leader ? `Team Leader ${main.leader.name} · ` : ''}${nAgents(main.count)}${subs.length ? ` · ${subs.length} ${subs.length === 1 ? 'sub-team' : 'sub-teams'} below` : ''}`} leader={main.leader} leadWord="Team Leader" list={main.agents} />}
      {subs.length > 0 && <h3 className="adm-group-sec">Sub-teams inside {main?.team.name || MAIN_NAME}</h3>}
      {subs.map((s, k) => <Group key={s.team.id} {...g} i={k + 1} title={s.team.name} sub={`Sub-team · led by ${s.leader?.name || 'its leader'} · ${nAgents(s.count)}`} leader={s.leader} leadWord="Leader" list={s.agents} />)}
    </>
  } else if (tab === 'agencies') {
    body = !split.agencies.length
      ? <section className="fx-tile adm-group"><Empty title="No agencies yet" sub="An agent starts one from Billing (Build your own team) and pays $299 a month." /></section>
      : split.agencies.map((a, k) => {
        const pays = ownerPays(a.team, teams.planCents, lineText)
        const [tone, word] = STATUS[a.team.status] || STATUS.active
        const isOpen = filtering || !!openAg[a.team.id]
        return (
          <Group key={a.team.id} {...g} i={k} title={a.team.name} chip={a.team.status !== 'active' ? <> <Chip tone={tone}>{word}</Chip></> : null}
            sub={`Owner ${a.leader?.name || 'unknown'} · ${nAgents(a.count)} · pays ${money(pays.plan / 100)} a month${pays.none ? '; each agent pays for themself' : ''}`}
            leader={a.leader} leadWord="Owner" list={a.agents} open={isOpen} onToggle={filtering ? null : () => setOpenAg(o => ({ ...o, [a.team.id]: !o[a.team.id] }))}>
            {!pays.none && <ul className="adm-pays" aria-label={`What ${a.leader?.name || 'the owner'} pays for`}>{pays.lines.map(t => <li key={t}>{t}</li>)}</ul>}
          </Group>
        )
      })
  } else {
    body = <Group {...g} i={0} title="" list={split.solo} />
  }

  return (
    <div className="tp-page fx-page adm-agents-page">
      {tabs}
      {/* P1285: on Our team, what the Team Leaders see comes first, then what only he has: plans, budgets and billing. */}
      {tab === 'ours' && <><OurTeam account={accountOf} /><h2 className="adm-group-sec adm-own-h">Plans, budgets and billing</h2></>}
      <div className="fx-tools">
        <label className="fx-find"><Search size={16} aria-hidden="true" /><input aria-label="Find an agent" placeholder="Find by name, email, phone or city" value={q} onChange={e => setQ(e.target.value)} /></label>
        <Seg label="Show" value={show} onChange={setShow} options={[
          { key: 'all', label: 'All', count: inTab.length }, { key: 'duty', label: 'Take transfers', count: inTab.filter(a => a.active).length },
          { key: 'booking', label: 'Booking only', count: inTab.filter(a => hasLeads(a) && !a.active).length }, { key: 'due', label: 'Past due', count: inTab.filter(a => a.billing.status === 'past_due').length },
          { key: 'paused', label: 'Leads paused', count: inTab.filter(a => a.paused).length },
          // P999: people who signed up and did nothing. P1156: shown in the lists with a tag; this filter picks them out.
          ...(nIdle ? [{ key: 'idle', label: IDLE_WORD, count: nIdle }] : []),
        ]} />
        <span className="tp-grow" />
        <Dropdown className="adm-dd-sm" label="Sort" value={sort} options={SORTS} onChange={setSort} />
      </div>

      {body}
      {filtering && inTab.filter(keep).length === 0 && (tab !== 'ours' || split.ours.main || split.ours.subs.length) && (tab !== 'agencies' || split.agencies.length) && <section className="fx-tile adm-group"><Empty title="No agent" sub="No agent matches that." /></section>}

      {tab !== 'solo' && (
        <details className="fx-tile adm-tools-d">
          <summary>{tab === 'ours' ? 'Prices and team tools' : 'Agency prices and tools'}</summary>
          <div className="fx-form">{tab === 'ours' ? <AgentTeams /> : <AdminAgencies />}</div>
        </details>
      )}
      {tab === 'ours' && <TeamOnWhatsApp />}

      {out.length > 0 && (
        <section className="fx-tile adm-invites" style={{ '--i': 1 }} aria-label="Invites out">
          <header className="fx-tile-h"><span className="tp-grow"><h2>Invites out</h2><p>Not signed up yet</p></span></header>
          <ul className="tp-list">{out.map(v => (
            <li key={v.id} className="fx-mrow">{v.via === 'text' ? <Smartphone size={17} aria-hidden="true" /> : <Mail size={17} aria-hidden="true" />}
              <span className="tp-grow"><b>{v.name}</b><small>{v.to} · sent {v.sent}</small></span>
              <button type="button" className="fx-pillbtn" onClick={() => { resendInvite(v.id); note(`Invite sent again to ${v.name} (sample)`) }}><Send size={13} />Resend</button>
              <button type="button" className="fx-x" aria-label={`Cancel ${v.name}'s invite`} onClick={() => { cancelInvite(v.id); note('Invite cancelled') }}><X size={15} /></button>
            </li>
          ))}</ul>
        </section>
      )}

      {id && (onOurs.has(id) ? <Navigate to={to(id)} replace /> : (!real || ready || error) && <AgentDrawer id={id} onClose={() => navigate(`${ap('agents')}${search}`)} />)}
    </div>
  )
}

// P1145 (Brayden, Dec 9): the business as it's split — Our team (Saint Imperial and its sub-teams) · Agencies (other
// people's teams) · Solo agents (on no team). Replaces P1129/P1131's Agents · Teams · Agencies; the team and agency
// tools (leaders, prices, pause/remove) sit under each tab's "Prices and tools". Each tab shows its head count.
// P1285: Our team is the Team Leaders' own Team page (OurTeam1285.jsx), so Steps, Recruiting and Retention are in there.
export default function Agents() {
  const [sp, setSp] = useSearchParams()
  const tab = splitTabOf(sp.get('tab'))
  const { data: agents } = useAdmAgents()
  const { data: idle = [] } = useAdmIdleSignups()
  const { data: teams, ready } = useAdmTeams()   // no counts before the teams are in: everybody would be a solo agent for a moment
  const split = splitAgents(withIdle(agents, idle), teams.teams, teams.members)
  const counts = { ours: split.counts.ours, agencies: split.counts.agencies, solo: split.counts.solo }
  const tabs = <PillTabs label="Agents" className="fx-ptabs adm-pagetabs" itemClass="fx-ptab" value={tab} onChange={t => setSp(t === 'ours' ? {} : { tab: t }, { replace: true })} items={SPLIT_TABS.map(([key, label]) => ({ key, label, count: ready ? counts[key] : null }))} />
  return <AgentsList tab={tab} tabs={tabs} split={split} />
}
