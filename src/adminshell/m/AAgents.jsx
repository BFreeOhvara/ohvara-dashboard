import { useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ChevronRight, MessageCircle, AlertTriangle, CreditCard, Search, X, Mail, Smartphone, Send } from 'lucide-react'
import { useAdmAgents, useAdmIdleSignups, useAdmClients, useAdmLeads, useAdmAudit, useAdmDay, useAdmSource, useAdmInvites, useAdmActions, PLANS, chargeFor } from '../data'
import { chipsText, planLineOf, planPriceOf, hasLeads } from '../products955'
import { useAdmReactivation } from '../reactivation952'
import { useNote } from '../../template/kit'
import { useApp, SubPage, Ini, CallButton, rise } from '../../template/m/AppKit'
import { useNoAutoKeyboard } from '../../template/m/useKeyboard'
import { money, flagOf, statusLine, dailySpend, agentGroups, buysOf, buysLeads } from './admModel'
import { useMessageTo } from './useAdm'
import PillBar from '../../template/m/PillBar'
import { useAdmTeams } from '../teams1145'
import { splitAgents, splitTabOf, ownerPays, SPLIT_TABS, MAIN_NAME, withIdle, IDLE_WORD } from '../split1145'
import OurTeam from '../OurTeam1285'
import Account from '../Account1285'
import { ap } from '../paths'
import { lineText } from '../../lib/agency1131'
import FitTabs from '../../template/m/FitTabs'
import { LogoWait } from '../../components/shared/Loader'

// P986 — Agents: "7 agents · $X a day in lead spend", the list grouped Need you (orange cards) and Doing fine. An agent
// opens from the right: who they are and what they buy, a flag banner if anything's wrong, their numbers, billing (view
// only: plan and price changes are done on the desktop), access (read only), recent activity, Message and Call.
// P1002: Find an agent (name, email, phone or city), the desktop's filter pills (All · Take transfers · Booking only ·
// Past due · Leads paused · Signed up, not paying, each with its count) and Invites out (Resend, Cancel).
// P1285: Our team starts with the Team Leaders' own Team page (OurTeam1285.jsx); somebody on it opens on their one page there.
const onOurs = (split, id) => !!split.ours.main && [split.ours.main.leader, ...split.ours.main.agents].some(a => a?.id === id)
export default function AAgents() {
  const app = useApp()
  const nav = useNavigate()
  const note = useNote()
  const msg = useMessageTo()
  const real = useAdmSource() === 'real'
  const { data: agents } = useAdmAgents()
  const { data: day } = useAdmDay()
  const { data: invites } = useAdmInvites()
  const { data: idle = [] } = useAdmIdleSignups()
  const { resendInvite, cancelInvite } = useAdmActions()
  const { data: teams, ready } = useAdmTeams()
  // P1156: every agent, paid or not (Solo until they're on a team); the ones with nothing on carry a tag.
  const split = splitAgents(withIdle(agents, idle), teams.teams, teams.members)
  // P1145: Our team · Agencies · Solo agents, as on the desktop. The pills and search work inside the tab.
  const [tab, setTab] = useState('ours')
  // P1237: a bell row links to one tab, as on the computer (Steps, Recruiting and one person are all on Our team)
  const sp = new URLSearchParams(useLocation().search), asked = sp.get('tab') || (sp.get('person') ? 'ours' : null)
  const [was, setWas] = useState(null)
  if (was !== asked) { setWas(asked); if (asked) setTab(splitTabOf(asked)) }
  const openAgent = a => (real && onOurs(split, a.id) ? nav(`${ap('agents')}?person=${a.id}`) : app.openSub('agent', { t: a.id }))
  const accountOf = who => <Account key={who.id} who={who} actions={a => <>
    <button type="button" className="tp-btn ov-ghost" onClick={() => msg(a, 'Agent')}><MessageCircle size={16} aria-hidden="true" />Message</button>
    <CallButton phone={a.phone} className="tp-btn ov-ghost" label="Call" />
  </>} />
  const [picked, setFilter] = useState(null) // P1015: null = nothing chosen = every agent (no All pill)
  const [q, setQ] = useState('')
  const input = useRef(null)
  useNoAutoKeyboard(input)
  const n = q.trim().toLowerCase()
  const keep = a => (!filter || (filter === 'idle' && a.idle) || (filter === 'duty' && a.active) || (filter === 'booking' && hasLeads(a) && !a.active) || (filter === 'due' && a.billing.status === 'past_due') || (filter === 'paused' && a.paused))
  const match = a => keep(a) && (!n || `${a.name} ${a.email} ${a.phone} ${a.city}`.toLowerCase().includes(n))
  const teamGroup = (g, leadWord, sub) => ({ key: g.team.id, label: g.team.name, sub, leadId: g.leader?.id, leadWord,
    items: [g.leader, ...[...g.agents].sort((x, y) => x.name.localeCompare(y.name))].filter(Boolean).filter(match) })
  const nAg = k => `${k} ${k === 1 ? 'agent' : 'agents'}`
  const inTab = tab === 'ours' ? [split.ours.main, ...split.ours.subs].filter(Boolean).flatMap(g => [g.leader, ...g.agents].filter(Boolean))
    : tab === 'agencies' ? split.agencies.flatMap(g => [g.leader, ...g.agents].filter(Boolean)) : split.solo
  const nIdle = inTab.filter(a => a.idle).length
  const filter = picked === 'idle' && !nIdle ? null : picked
  const soloOn = split.solo.filter(match)
  const groups = (tab === 'ours'
      ? [split.ours.main && teamGroup(split.ours.main, 'Team Leader', `${split.ours.main.leader ? `Team Leader ${split.ours.main.leader.name} · ` : ''}${nAg(split.ours.main.count)}`),
        ...split.ours.subs.map(g => teamGroup(g, 'Leader', `Sub-team inside ${split.ours.main?.team.name || MAIN_NAME} · ${nAg(g.count)}`))].filter(Boolean)
      : tab === 'agencies'
        ? split.agencies.map(g => {
          const pays = ownerPays(g.team, teams.planCents, lineText)
          return teamGroup(g, 'Owner', `Owner ${g.leader?.name || 'unknown'} · ${nAg(g.count)} · pays ${money(pays.plan / 100)} a month${pays.none ? '' : ` + ${pays.lines.join(', ')}`}`)
        })
        : [...agentGroups(soloOn.filter(a => !a.idle), 'all', day.todayIso), { key: 'idle', label: IDLE_WORD, items: soloOn.filter(a => a.idle) }].filter(g => g.items.length))
    .filter(g => g.items.length || (!n && !filter))
  // P1015: short labels, no All (nothing chosen = all; tap the chosen pill again to clear it), counts small beside each.
  const pills = [
    { key: 'duty', label: 'Transfers', count: inTab.filter(a => a.active).length, title: 'Take transfers' },
    { key: 'booking', label: 'Booking', count: inTab.filter(a => hasLeads(a) && !a.active).length, title: 'Booking only' },
    { key: 'due', label: 'Past due', count: inTab.filter(a => a.billing.status === 'past_due').length },
    { key: 'paused', label: 'Paused', count: inTab.filter(a => a.paused).length, title: 'Leads paused' },
    ...(nIdle ? [{ key: 'idle', label: 'Nothing on', count: nIdle, title: IDLE_WORD }] : []),
  ]
  const out = invites.filter(i => i.role === 'agent')
  return (
    <div className="ma-tabpage">
      <div className="ma-top ma-rise"><span className="ma-grow"><h1>Agents</h1><small>{agents.length} agents · <span className="tp-money">{money(dailySpend(agents))}</span> a day in lead spend</small></span></div>
      <FitTabs className="ma-seg am-seg ma-rise" label="Agents" style={rise(0)} value={tab} onChange={setTab}
        items={SPLIT_TABS.map(([key, label]) => ({ key, label, count: ready ? split.counts[key] : null, className: 'is-sky' }))} />
      {tab === 'ours' && <><div className="tp am-ours"><OurTeam phone account={accountOf} /></div><div className="ma-h2 am-own"><h2>Plans and billing</h2></div></>}
      <label className="va-find ma-rise" style={rise(0)}><Search size={18} aria-hidden="true" /><input ref={input} type="search" inputMode="search" enterKeyHint="search" placeholder="Find by name, email, phone or city" aria-label="Find an agent" value={q} onChange={e => setQ(e.target.value)} />{q && <button type="button" className="ma-ib" aria-label="Clear" onClick={() => setQ('')}><X size={18} aria-hidden="true" /></button>}</label>
      <PillBar options={pills} value={filter} onChange={setFilter} label="Show agents" style={rise(0)} />
      {groups.map((g, gi) => (
        <div key={g.key} className="ma-rise" style={rise(gi + 1)}>
          <div className="ma-h2"><h2>{g.label}</h2><span>{g.items.length}</span></div>
          {g.sub && <p className="am-split-sub">{g.sub}</p>}
          {!g.items.length && <p className="ma-empty is-glass">Nobody on it yet.</p>}
          {g.key === 'need'
            ? g.items.map(a => {
              const f = flagOf(a)
              return (
                <button key={a.id} type="button" className="ma-row am-needrow is-apricot ma-press" onClick={() => openAgent(a)}>
                  <Ini person name={a.name} size={44} />
                  <span className="ma-grow"><b>{a.name}</b><small>{planLineOf(a, PLANS).label}{buysLeads(a) ? <> · <span className="tp-money">{money(a.spend)}</span> a day</> : ''}</small><small className="am-flagline">{f.title}</small></span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              )
            })
            : g.items.length > 0 && (
              <div className="ma-glass ma-list">
                {g.items.map(a => (
                  <button key={a.id} type="button" className="ma-row" onClick={() => openAgent(a)}>
                    <Ini person name={a.name} size={44} />
                    <span className="ma-grow"><b>{a.name}{g.leadId === a.id && <em className="am-lead">{g.leadWord}</em>}</b>{a.idle ? <small className="am-nothing">{IDLE_WORD}</small> : <small>{planLineOf(a, PLANS).label}{buysLeads(a) ? <> · <span className="tp-money">{money(a.spend)}</span> a day</> : ''}</small>}<small>{a.idle ? `Signed up ${a.joined || 'recently'}` : statusLine(a)}</small></span>
                    <ChevronRight size={18} className="ma-chev" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
        </div>
      ))}
      {!groups.length && <p className="ma-empty is-glass ma-rise">{n ? 'No agent matches that.' : filter ? 'No agent in this view.' : tab === 'ours' ? 'Set our Team Leader on the computer, under Prices and team tools.' : tab === 'agencies' ? 'No agencies yet.' : 'No solo agents.'}</p>}
      {out.length > 0 && (
        <section className="ma-rise" aria-label="Invites out">
          <div className="ma-h2"><h2>Invites out</h2><span>Not signed up yet</span></div>
          <div className="ma-glass ma-list">
            {out.map(v => (
              <div key={v.id} className="ma-row am-reqrow">
                <span className="ma-sym is-sky">{v.via === 'text' ? <Smartphone size={16} aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />}</span>
                <span className="ma-grow"><b>{v.name}</b><small>{v.to} · sent {v.sent}</small></span>
                <button type="button" className="ma-nb ma-press am-nb" onClick={() => { resendInvite(v.id); note(`Invite sent again to ${v.name} (sample)`) }}><Send size={15} aria-hidden="true" />Resend</button>
                <button type="button" className="ma-ib am-x" aria-label={`Cancel ${v.name}'s invite`} onClick={() => { cancelInvite(v.id); note('Invite cancelled') }}><X size={18} aria-hidden="true" /></button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

// P1285: somebody on our team has one page, on Our team. Everyone else (agencies, solo agents, and the sample's own agents) has this one.
export function AAgent({ id }) {
  const real = useAdmSource() === 'real'
  const { data: agents } = useAdmAgents()
  const { data: idle = [] } = useAdmIdleSignups()
  const { data: teams, ready, error } = useAdmTeams()
  if (real && !ready && !error) return <SubPage title="Agent"><LogoWait h={260} /></SubPage>
  if (real && onOurs(splitAgents(withIdle(agents, idle), teams.teams, teams.members), id)) return <Navigate to={`${ap('agents')}?person=${id}`} replace />
  return <AgentPage id={id} />
}
function AgentPage({ id }) {
  const { data: listed } = useAdmAgents()
  const { data: idle = [] } = useAdmIdleSignups()
  const agents = [...listed, ...idle] // P999: a "Signed up, not paying" row opens here too
  const { data: clients } = useAdmClients()
  const { data: leads } = useAdmLeads()
  const { data: audit } = useAdmAudit()
  const src = useAdmSource()
  const react = useAdmReactivation(src)
  const msg = useMessageTo()
  const a = agents.find(x => x.id === id)
  if (!a) return <SubPage title="Agent"><p className="ma-empty">This agent isn’t here any more.</p></SubPage>
  const f = flagOf(a)
  const mine = clients.filter(c => c.agent_id === a.id)
  const kept = mine.filter(c => c.stage !== 'closed').length
  const keptPct = mine.length ? `${Math.round((kept / mine.length) * 100)}%` : '–'
  const buys = buysOf(a)
  const leadsBuyer = buys.includes('Leads')
  const reactOnly = !leadsBuyer && !buys.includes('Servicing') && buys.includes('Reactivation')
  const uploaded = (react.lists || []).filter(l => l.agent === a.name).reduce((t, l) => t + (l.uploaded || 0), 0)
  const tiles = leadsBuyer
    ? [['Booked this week', (a.week.booked || 0) + (a.week.transferred || 0)], ['Sold', a.week.sold || 0], ['Policies kept', keptPct], ['Lead spend a day', money(a.spend), true]]
    : reactOnly
      ? [['Leads uploaded', uploaded.toLocaleString('en-US')], ['Lists', (react.lists || []).filter(l => l.agent === a.name).length]]
      : [['Clients protected', mine.filter(c => c.stage === 'protected').length], ['Clients', mine.length], ['Policies kept', keptPct], ['Being worked', mine.filter(c => c.stage === 'working' || c.stage === 'needs_attention').length]]
  const plan = planLineOf(a, PLANS)
  const charge = chargeFor(a)
  const acts = [
    ...audit.filter(r => String(r.target || '').includes(a.name)).map(r => ({ id: r.id, title: r.what, when: r.at })),
    ...leads.filter(l => l.agent_id === a.id).slice(-3).reverse().map(l => ({ id: l.id, title: `New ${l.kind === 'live' ? 'live transfer' : 'lead'}: ${l.name}`, when: l.came })),
  ].slice(0, 5)
  const foot = (
    <div className="ma-two am-foot2">
      <button type="button" className="ma-btn is-soft is-tall ma-press" onClick={() => msg(a, 'Agent')}><MessageCircle size={18} aria-hidden="true" />Message</button>
      <CallButton phone={a.phone} className="ma-btn is-solid is-tall" label="Call" />
    </div>
  )
  return (
    <SubPage title={a.name} line={`${plan.label} · since ${a.joined}`} foot={foot} big>
      <p className="am-buys ma-rise">{a.city}{a.state ? `, ${a.state}` : ''} · Buys {chipsText(a) || buys.join(' · ')}</p>
      {f && (
        <div className={`ma-need is-${f.tone} am-flag ma-rise`} role="status">
          <div className="ma-need-top"><span className="ma-need-ic" aria-hidden="true">{f.kind === 'failed' || f.kind === 'past_due' ? <CreditCard size={19} /> : <AlertTriangle size={19} />}</span><span className="ma-grow"><b>{f.title}</b><small>{f.text}</small></span></div>
        </div>
      )}
      <div className="am-stats ma-rise" style={rise(1)}>
        {tiles.map(([k, v, m]) => <div key={k}><b className={m ? 'tp-money' : ''}>{v}</b><small>{k}</small></div>)}
      </div>
      <p className="ma-cap is-out">Billing</p>
      <div className="ma-glass ma-list ma-rise" style={rise(2)}>
        <div className="ma-row"><span className="ma-grow"><b>Plan</b><small>{plan.label}</small></span><span className="ma-val tp-money">{money(planPriceOf(a, PLANS))}/mo</span></div>
        <div className="ma-row"><span className="ma-grow"><b>Next bill</b><small>{a.billing.next || 'Not set'}</small></span>{charge && <span className="ma-val tp-money">{money(charge.total)}</span>}</div>
        <div className="ma-row"><span className="ma-grow"><b>Card</b><small>{a.billing.card || a.billing.method || 'None on file'}</small></span></div>
        {leadsBuyer && <div className="ma-row"><span className="ma-grow"><b>Lead spend</b><small>{a.paused ? 'Paused' : 'Charged each night, 4 days ahead'}</small></span><span className="ma-val tp-money">{money(a.spend)}/day</span></div>}
      </div>
      <p className="ma-note">Plan and price changes are done on the desktop.</p>
      <p className="ma-cap is-out">Access</p>
      <div className="ma-glass ma-list ma-rise" style={rise(2)}>
        {leadsBuyer && <div className="ma-row"><span className="ma-grow"><b>{a.active ? 'Active for transfers' : 'Booking only'}</b><small>Live calls can ring them while they are on duty · {a.onDuty ? 'on duty right now' : 'not on duty right now'}</small></span></div>}
        <div className="ma-row"><span className="ma-grow"><b>Servicing</b><small>{a.servicing ? 'Leads and Servicing' : 'Leads only'}</small></span></div>
        <div className="ma-row"><span className="ma-grow"><b>Role</b></span><span className="ma-val">Agent</span></div>
        <div className="ma-row"><span className="ma-grow"><b>Sign-in</b><small>{a.access === false ? 'Turned off: they can’t sign in' : 'They can sign in'}</small></span></div>
      </div>
      <p className="ma-note">Live transfers, Servicing, role and sign-in access are changed on the desktop.</p>
      <p className="ma-cap is-out">Recent activity</p>
      <div className="ma-glass ma-list ma-rise" style={rise(3)}>
        {acts.map(x => <div key={x.id} className="ma-row"><span className="ma-grow"><b>{x.title}</b><small>{x.when}</small></span></div>)}
        {!acts.length && <p className="ma-empty">Nothing yet.</p>}
      </div>
    </SubPage>
  )
}
