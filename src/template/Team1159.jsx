import { useCallback, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Users, UserPlus, UserMinus, Trophy, Headphones, CreditCard, Inbox, Send, RotateCcw, X, Mail, Smartphone, CalendarCheck2, BadgeCheck, DollarSign } from 'lucide-react'
import { Chip, Drawer, Empty, useNote, Avatar } from './kit'
import { useTeamPage, useTeamTab } from './useTeamPage'
import { useMyTeam } from './useMyTeam'
import { TeamBilling } from './Agency1131'
import { LiveCalls, Requests, Invite, Applications } from './Team1120'
import { ago, ap, hrs, teamTotals, leaderboard, shownPhone } from '../lib/team1120'
import { talkTime } from '../lib/dialer.js'
import { STATUS, isOn } from '../lib/agency1131.js'
import './team1120.css'
import './agency1131.css'
import './team1159.css'

// P1159 — the Team tab (top nav, Overview · Leads · Clients · Calendar · Activity · Billing · Team). Only the Team
// Leader of our own team or the owner of an agency that's on sees it (lib/team1120 showsTeamTab). One page, top to
// bottom: the team and this month's totals, Agents, Leaderboard, Join requests (our team only), Invite agents, What
// the team pays for, Team calling. Billing keeps only the money lines. Team name always from the database.
const SECTIONS = { agents: 'tm-agents', board: 'tm-board', requests: 'tm-requests', invite: 'tm-invite', billing: 'tm-pays', pays: 'tm-pays', live: 'tm-live' }

export default function TeamPage({ phone = false }) {
  const tab = useTeamTab()
  const { data: mine, loading: mineLoading } = useMyTeam()
  const page = useTeamPage()
  const loc = useLocation()
  // Old links (?tab=billing, ?tab=invite...) land on their section.
  const jump = new URLSearchParams(loc.search).get('tab')
  useEffect(() => {
    if (!jump || !page.data) return
    const el = document.getElementById(SECTIONS[jump] || '')
    if (el) setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120)
  }, [jump, page.data])

  if (page.loading || (page.real && mineLoading)) return <div className="tp-page fx-page"><p className="tp-sub">Loading…</p></div>
  // An agency owner whose team is off (not paid yet, declined past grace, ended): only his team billing, to start it again.
  if (!tab.show && page.real && mine?.own_agency && !isOn(mine.own_agency.status)) {
    return (
      <div className="tp-page fx-page tm-page">
        <section className="fx-tile fx-panel" aria-label="Your team">
          <header className="fx-form-h"><h2>{mine.own_agency.name}</h2><p>Your team tools are locked while your team is off.</p></header>
          <TeamBilling />
        </section>
      </div>
    )
  }
  if (!tab.show || !page.data) {
    return <div className="tp-page fx-page"><section className="fx-tile fx-panel"><Empty title="Team Leaders only" sub={page.error || 'This page is for the person who runs a team.'} /></section></div>
  }
  return <TeamBody page={page} phone={phone} />
}

function TeamBody({ page, phone }) {
  const { data: d, api, refresh, agency } = page
  const note = useNote()
  const [open, setOpen] = useState(null)       // the agent in the read-only drawer
  const [remove, setRemove] = useState(null)   // the agent to take off the team
  const [busy, setBusy] = useState(false)
  const [invites, setInvites] = useState(null)
  const loadInvites = useCallback(() => api.invites().then(setInvites, () => setInvites([])), [api])
  useEffect(() => { loadInvites() }, [loadInvites])

  const house = d.team.kind === 'house'
  const agents = d.agents || []
  const tot = teamTotals(agents)
  const board = leaderboard(agents)
  const [tone, word] = house ? ['blue', 'Team Leader'] : ['blue', 'Owner']
  const status = !house && d.team.status !== 'active' ? STATUS[d.team.status] : null

  const doRemove = async () => {
    const who = remove
    setRemove(null); setBusy(true)
    try { await agency.api.remove(who.agent_id); await Promise.all([refresh(), agency.refresh()]); note(page.real ? `${who.name} is off your team` : `${who.name} is off your team. Sample only`) } catch (e) { note(e.message) }
    setBusy(false)
  }
  const after = () => Promise.all([refresh(), agency.refresh()])

  return (
    <div className={`tp-page fx-page tm-page t59${phone ? ' is-phone' : ''}`}>
      {/* Header: the team, who you are on it, how many, this month's totals */}
      <section className="fx-tile t59-head" aria-labelledby="t59-name" data-team-kind={d.team.kind}>
        <div className="t59-id">
          <span className="t59-ic" aria-hidden="true"><Users size={20} /></span>
          <span className="tp-grow"><h2 id="t59-name">{d.team.name}</h2>
            <small>{agents.length} {agents.length === 1 ? 'member' : 'members'}{house ? ' · our team, no team fee' : ' · your agency'}</small></span>
          <Chip tone={tone}>{word}</Chip>{status && <Chip tone={status[0]}>{status[1]}</Chip>}
        </div>
        <dl className="t59-kpis" aria-label="This month, whole team">
          <div><dt><CalendarCheck2 size={14} aria-hidden="true" />Appointments</dt><dd className="tm-mono" data-kpi="appointments">{tot.appointments}</dd></div>
          <div><dt><BadgeCheck size={14} aria-hidden="true" />Sales</dt><dd className="tm-mono" data-kpi="sales">{tot.sales}</dd></div>
          <div><dt><DollarSign size={14} aria-hidden="true" />AP</dt><dd className="tp-money" data-kpi="ap">{ap(tot.ap)}</dd></div>
        </dl>
        <p className="t59-when">This month so far</p>
      </section>

      <div className="t59-grid">
        {/* Agents */}
        <section id="tm-agents" className="fx-tile t59-sec t59-agents" aria-labelledby="t59-agents-h">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t59-agents-h">Agents</h2><p>This week. Tap an agent for their numbers.</p></span></header>
          {agents.length === 0 ? <Empty title="No agents yet" sub="Invite your first agent below." /> : phone ? (
            <ul className="tp-list t59-cards">{agents.map(a => (
              <li key={a.agent_id}>
                <button type="button" className="fx-mrow t59-card" onClick={() => setOpen(a)} aria-label={`${a.name}, open their numbers`}>
                  <Avatar name={a.name} />
                  <span className="tp-grow"><b>{a.name}{a.you && <> <Chip tone="blue">You</Chip></>}</b>
                    <small><span className="tm-mono">{a.week?.appointments ?? 0}</span> appts · <span className="tm-mono">{a.week?.sales ?? 0}</span> sales · <span className="tp-money">{ap(a.week?.ap)}</span> AP</small></span>
                  <AgentChip a={a} />
                </button>
              </li>
            ))}</ul>
          ) : (
            <div className="tm-scroll">
              <table className="tm-stats t59-table">
                <thead><tr><th scope="col">Agent</th><th scope="col">Status</th><th scope="col">Appointments</th><th scope="col">Sales</th><th scope="col">AP</th><th scope="col">Dialer</th><th scope="col">Last active</th><th scope="col"><span className="ag-vh">Actions</span></th></tr></thead>
                <tbody>{agents.map(a => (
                  <tr key={a.agent_id} data-agent={a.agent_id}>
                    <th scope="row"><button type="button" className="t59-who" onClick={() => setOpen(a)}><Avatar name={a.name} /><span>{a.name}</span>{a.you && <Chip tone="blue">You</Chip>}</button></th>
                    <td><AgentChip a={a} /></td>
                    <td className="tm-mono">{a.week?.appointments ?? 0}</td><td className="tm-mono">{a.week?.sales ?? 0}</td>
                    <td className="tp-money">{ap(a.week?.ap)}</td><td className="tm-mono">{hrs(a.dialer_minutes_week)}</td><td>{a.last_active ? ago(a.last_active) : 'Not yet'}</td>
                    <td className="tm-acts">{!a.leader && !a.you && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => setRemove(a)}><UserMinus size={14} aria-hidden="true" />Remove</button>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>

        {/* Leaderboard */}
        <section id="tm-board" className="fx-tile t59-sec t59-board" aria-labelledby="t59-board-h">
          <header className="fx-tile-h"><span className="t59-hic is-butter"><Trophy size={16} aria-hidden="true" /></span><span className="tp-grow"><h2 id="t59-board-h">Leaderboard</h2><p>AP this month</p></span></header>
          {board.length === 0 ? <Empty title="Nobody yet" sub="Agents show here once they join." /> : (
            <ol className="t59-rank">{board.map(a => (
              <li key={a.agent_id} className={a.rank <= 3 ? `is-top is-${a.rank}` : ''} data-rank={a.rank}>
                <span className="t59-n tm-mono">{a.rank}</span><Avatar name={a.name} />
                <span className="tp-grow"><b>{a.name}</b><small><span className="tm-mono">{a.month?.sales ?? 0}</span> {a.month?.sales === 1 ? 'sale' : 'sales'}</small></span>
                <b className="tp-money">{ap(a.month?.ap)}</b>
              </li>
            ))}</ol>
          )}
        </section>
      </div>

      {/* Join requests: our own team only (agencies are joined from the owner's invite) */}
      {house && (
        <section id="tm-requests" className="fx-tile t59-sec" aria-labelledby="t59-req-h">
          <header className="fx-tile-h"><span className="t59-hic is-blue"><Inbox size={16} aria-hidden="true" /></span><span className="tp-grow"><h2 id="t59-req-h">Join requests</h2><p>Agents who asked to join {d.team.name}</p></span></header>
          <Requests api={api} onDecided={after} />
          <Applications api={api} onDecided={loadInvites} />
        </section>
      )}

      {/* Invite agents + pending invites */}
      <section id="tm-invite" className="fx-tile t59-sec" aria-labelledby="t59-inv-h">
        <header className="fx-tile-h"><span className="t59-hic is-sage"><UserPlus size={16} aria-hidden="true" /></span><span className="tp-grow"><h2 id="t59-inv-h">Invite agents</h2><p>By email or text</p></span></header>
        <Invite api={api} agency={!house} onSent={loadInvites} />
        <Pending invites={invites} api={api} reload={loadInvites} />
      </section>

      {/* What the team pays for (and, for an agency, the team plan) */}
      <section id="tm-pays" className="fx-tile t59-sec" aria-labelledby="t59-pays-h">
        <header className="fx-tile-h"><span className="t59-hic is-butter"><CreditCard size={16} aria-hidden="true" /></span><span className="tp-grow"><h2 id="t59-pays-h">What the team pays for</h2><p>For your whole team or one agent. You see the cost before it's on.</p></span></header>
        <TeamBilling />
      </section>

      {/* Team calling */}
      <section id="tm-live" className="fx-tile t59-sec" aria-labelledby="t59-live-h">
        <header className="fx-tile-h"><span className="t59-hic is-blue"><Headphones size={16} aria-hidden="true" /></span><span className="tp-grow"><h2 id="t59-live-h">Team calling</h2><p>Listen, whisper or join your agents' live calls</p></span></header>
        <LiveCalls api={api} />
      </section>

      <AgentDrawer a={open} onClose={() => setOpen(null)} onRemove={a => { setOpen(null); setRemove(a) }} />
      <Drawer open={!!remove} onClose={() => setRemove(null)} center title={`Remove ${remove?.name}?`} sub={house ? 'They go back to public prices' : 'They come off your bill from now'}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={doRemove} data-confirm-remove>Remove from team</button><button type="button" className="tp-btn ov-ghost" onClick={() => setRemove(null)}>Keep</button></>}>
        <p className="tp-sub">They go to public prices from their next bill, and anything you pay for them stops{house ? ' today' : ''}. Their leads and clients stay theirs. They can join again if you invite them.</p>
      </Drawer>
    </div>
  )
}

const AgentChip = ({ a }) => (a.on ? <Chip tone="green">Active</Chip> : <Chip tone="mute">Nothing on yet</Chip>)

// The read-only drawer: one agent's numbers, this week and this month.
function AgentDrawer({ a, onClose, onRemove }) {
  const n = (v, money = false) => (money ? <b className="tp-money">{ap(v)}</b> : <b className="tm-mono">{v ?? 0}</b>)
  return (
    <Drawer open={!!a} onClose={onClose} title={a?.name || ''} sub={a ? `${a.on ? 'Active' : 'Nothing on yet'} · last active ${a.last_active ? ago(a.last_active) : 'not yet'}` : ''}
      footer={a && !a.leader && !a.you ? <button type="button" className="tp-btn ov-ghost" onClick={() => onRemove(a)}><UserMinus size={15} aria-hidden="true" />Remove from team</button> : null}>
      {a && (
        <div className="t59-drawer" data-agent-drawer={a.agent_id}>
          <table className="tm-stats t59-dtable">
            <thead><tr><th scope="col"><span className="ag-vh">Number</span></th><th scope="col">This week</th><th scope="col">This month</th></tr></thead>
            <tbody>
              <tr><th scope="row">Appointments</th><td>{n(a.week?.appointments)}</td><td>{n(a.month?.appointments)}</td></tr>
              <tr><th scope="row">Sales</th><td>{n(a.week?.sales)}</td><td>{n(a.month?.sales)}</td></tr>
              <tr><th scope="row">AP</th><td>{n(a.week?.ap, true)}</td><td>{n(a.month?.ap, true)}</td></tr>
              <tr><th scope="row">Dialer hours</th><td><b className="tm-mono">{hrs(a.dialer_minutes_week)}</b></td><td className="tp-sub">—</td></tr>
            </tbody>
          </table>
          <h3 className="tm-h3">Dialer this month</h3>
          <dl className="t59-dl">
            <div><dt>Dials</dt><dd className="tm-mono">{a.dialer_month?.dials ?? 0}</dd></div>
            <div><dt>Connects</dt><dd className="tm-mono">{a.dialer_month?.connects ?? 0}</dd></div>
            <div><dt>Talk time</dt><dd className="tm-mono">{talkTime(a.dialer_month?.talk_secs)}</dd></div>
            <div><dt>Sold</dt><dd className="tm-mono">{a.dialer_month?.sold ?? 0}</dd></div>
          </dl>
          <p className="tp-sub">Read only. Their leads, clients, billing and settings stay theirs.</p>
        </div>
      )}
    </Drawer>
  )
}

// Pending invites: sent, not used yet. Resend sends a fresh one (the old link stops working); Cancel stops it now.
function Pending({ invites, api, reload }) {
  const note = useNote()
  const [busy, setBusy] = useState('')
  if (invites == null) return <p className="tp-sub">Loading…</p>
  const go = async (id, fn, ok) => {
    setBusy(id)
    try { await fn(); await reload(); note(ok) } catch (e) { note(e.message) }
    setBusy('')
  }
  return (
    <div className="t59-pending">
      <h3 className="tm-h3">Pending invites <span className="tp-num">({invites.length})</span></h3>
      {invites.length === 0 ? <p className="tp-sub">No invites waiting.</p> : (
        <ul className="tp-list tm-list">{invites.map(i => (
          <li key={i.id} className="fx-mrow" data-invite={i.id}>
            {i.channel === 'sms' ? <Smartphone size={16} aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />}
            <span className="tp-grow"><b>{i.channel === 'sms' ? shownPhone(i.to) : i.to}</b><small>Sent {ago(i.sent_at)}</small></span>
            <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => go(i.id, () => api.invite(i.channel, i.to), i.channel === 'sms' ? 'Invite texted again' : 'Invite emailed again')}><RotateCcw size={13} aria-hidden="true" />Resend</button>
            <button type="button" className="fx-pillbtn" disabled={!!busy} onClick={() => go(i.id, () => api.inviteCancel(i.id), 'Invite cancelled')}><X size={13} aria-hidden="true" />Cancel</button>
          </li>
        ))}</ul>
      )}
      <p className="tp-sub t59-note"><Send size={13} aria-hidden="true" /> Once they sign up from the invite, they show in Agents.</p>
    </div>
  )
}
