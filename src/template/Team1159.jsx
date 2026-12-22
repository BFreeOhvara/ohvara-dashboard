import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Users, UserPlus, UserMinus, Settings, Send, RotateCcw, X, Mail, Smartphone, CalendarCheck2, BadgeCheck, DollarSign, Ear, Headphones, PhoneCall, Square, Crown, Radio, TrendingUp, ShieldCheck, ShieldOff } from 'lucide-react'
import { Chip, Drawer, Empty, useNote, Avatar, PillTabs } from './kit'
import { useTeamPage, useTeamTab } from './useTeamPage'
import { useMyTeam } from './useMyTeam'
import { TeamBilling } from './Agency1131'
import { LiveCalls, Invite } from './Team1120'
import { connectVoice } from '../lib/voiceDevice'
import { ago, ap, hrs, teamTotals, leaderboard, podium, PERIODS, periodWord, trendFor, sparkPoints, shownPhone, withLive, liveOf, onCallLine, teamTabsFor, teamTabFor, isOwnerView, isOwnerRow, leaderActions, leaderWord } from '../lib/team1120'
import { rememberPerson } from './avatarHue'
import { talkTime } from '../lib/dialer.js'
import { STATUS, isOn } from '../lib/agency1131.js'
import './team1120.css'
import './agency1131.css'
import './team1159.css'
import './team1169.css'
import MemberTeam from './Team1183'
import TeamJoinLink from './TeamJoinLink1184'
import TeamWins from './TeamWins1188'
import { withSellers } from '../lib/team1183.js'
import Recruiting from './Recruiting1210'
import { useRecruits } from './useRecruits1210'
import { useRecruitCalls } from './recruitCalls1211'
import WaTeam from './WaTeam1210'
import Tracker from './Tracker1223'
import { useTracker } from './useTracker1223'

// P1159 — the Team tab. P1165 (Dec 12): top nav Overview · Leads · Clients · Team · Calendar · Activity ·
// Billing; the Team Leader of our own team or the owner of an agency that's on sees this page (lib/team1120 showsTeamTab);
// P1183: every other agent on a team sees the members' view (Team1183.jsx).
// The page is tabs, not one long scroll: Agents (default: each agent's live status, today's calls and this week's
// numbers; a row opens their drawer, where Listen drops in on a live call, muted), Leaderboard, What the team pays for.
// Invite agents is one button (a drawer with pending invites inside). Team calling sits behind the gear (Team settings).
// Requests to join are answered by admins only (Admin › Agents). Team name always from the database.
// P1187: a team can have several Team Leaders. Each one gets this page and its tools (invite, sign-up link, Listen,
// stats, remove, make / remove Team Leaders, from an agent's drawer); what the team pays for stays the owner's.
const LIVE_EVERY = 4000

// P1183: an agent on a team who doesn't run it gets the members' view (Team1183.jsx); leaders/owners keep this page.
export default function TeamPage({ phone = false }) {
  const tab = useTeamTab()
  if (tab.loading) return <div className="tp-page fx-page"><p className="tp-sub">Loading…</p></div>
  if (!tab.show && tab.member) return <MemberTeam phone={phone} />
  return <LeaderTeam phone={phone} />
}

function LeaderTeam({ phone }) {
  const tab = useTeamTab()
  const { data: mine, loading: mineLoading } = useMyTeam()
  const page = useTeamPage()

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

// Each agent's live status, every few seconds while the page is open (and visible).
function useAgentsLive(api) {
  const [live, setLive] = useState([])
  const read = useCallback(() => (api.agentsLive ? api.agentsLive().then(setLive, () => {}) : Promise.resolve()), [api])
  useEffect(() => {
    let alive = true
    let t = null
    const loop = async () => {
      if (!document.hidden) await read()
      if (alive) t = setTimeout(loop, LIVE_EVERY)
    }
    loop()
    return () => { alive = false; clearTimeout(t) }
  }, [read])
  return { live, reread: read }
}

// One tick a second while `on` (the call clock).
function useNow(on) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [on])
  return now
}

// Listen in: the Team Leader's browser joins the call muted (fulfillment-voice team_call_id, mode listen). Only he hears
// it; the agent sees "<name> is listening". Sample pages never place a call (the sample store just flips a flag).
function useListen(page, reread) {
  const note = useNote()
  const [on, setOn] = useState(null)   // { callId, agentId, name, dev }
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)
  const put = useCallback(v => { ref.current = v; setOn(v) }, [])
  useEffect(() => () => { const o = ref.current; if (o?.dev) { o.dev.hangUp(); o.dev.destroy() } }, [])
  const stop = useCallback(async (quiet = false) => {
    const o = ref.current
    if (!o) return
    put(null)
    if (o.dev) { o.dev.hangUp(); o.dev.destroy() }
    try { await page.api.listenStop?.(o.callId) } catch { /* his leg leaving closes it too */ }
    reread()
    if (!quiet) note(page.real ? 'Stopped listening' : 'Stopped listening. Sample only')
  }, [page, reread, note, put])
  const start = useCallback(async a => {
    if (!a?.call?.id) return
    if (ref.current) await stop(true)
    setBusy(true)
    try {
      if (!page.real) {
        await page.api.listenStart?.(a.call.id)
        put({ callId: a.call.id, agentId: a.agent_id, name: a.name, dev: null })
        note('Listening. Sample only: no call is placed')
      } else {
        const callId = a.call.id
        const dev = await connectVoice({
          teamCallId: callId, mode: 'listen',
          onEnd: () => { if (ref.current?.callId === callId) put(null) },
          onError: () => note('The call dropped.'),
        })
        put({ callId, agentId: a.agent_id, name: a.name, dev })
        note(`Listening to ${a.name.split(' ')[0]}. Nobody hears you`)
      }
      reread()
    } catch (e) { note(e.message || 'Couldn’t join the call. Try again.') }
    setBusy(false)
  }, [page, stop, reread, note, put])
  return { on, busy, start, stop }
}

function TeamBody({ page, phone }) {
  const { data: d, api, refresh, agency } = page
  const note = useNote()
  const loc = useLocation()
  const jump = teamTabFor(new URLSearchParams(loc.search).get('tab'))
  // P1171: ?period= (search's "Team AP this week") opens on that time filter. P1169: Today · This week · This month ·
  // All time for the header, the Agents table and the leaderboard.
  const rawPeriod = new URLSearchParams(loc.search).get('period')
  const askedPeriod = PERIODS.some(([k]) => k === rawPeriod) ? rawPeriod : null
  const [period, setPeriod] = useState(askedPeriod || 'month')
  const [tabPick, setTab] = useState(jump.tab)
  const [drawer, setDrawer] = useState(jump.open || null)   // 'invite' | 'settings' | null
  const [openId, setOpenId] = useState(null)                  // the agent whose drawer is open
  const [remove, setRemove] = useState(null)                  // the agent to take off the team
  const [lead, setLead] = useState(null)                      // P1187: { a, on } make / remove as Team Leader
  const [busy, setBusy] = useState(false)
  const [invites, setInvites] = useState(null)
  const loadInvites = useCallback(() => api.invites().then(setInvites, () => setInvites([])), [api])
  useEffect(() => { loadInvites() }, [loadInvites])
  // A new ?tab= (a link from elsewhere while the page is open) lands on its tab / drawer.
  const [seen, setSeen] = useState(loc.search)
  if (seen !== loc.search) { setSeen(loc.search); setTab(jump.tab); if (jump.open) setDrawer(jump.open); if (askedPeriod) setPeriod(askedPeriod) }
  const { live, reread } = useAgentsLive(api)
  const listen = useListen(page, reread)

  const house = d.team.kind === 'house'
  const owner = isOwnerView(d)
  // P1223: the Tracker (house team's leaders only); hidden until its server calls exist on a real account.
  const tr = useTracker(api, house)
  const tabs = teamTabsFor(owner, house).filter(([k]) => k !== 'tracker' || tr.on)
  // P1210: applications from saintimperialgroup.com (house team only); loaded here so the tab's badge shows at once.
  const rec = useRecruits(api, house)
  const rcalls = useRecruitCalls(house) // P1211: booked recruitment calls on the cards
  const tab = tabs.some(([k]) => k === tabPick) ? tabPick : 'agents'
  const agents = withLive(d.agents || [], live)
  // P1169: one colour per person (the profile's saved avatar_color), the same here as everywhere else.
  agents.forEach(a => rememberPerson(a.agent_id, a.name, a.avatar_color))
  // P1188: WhatsApp sellers who aren't on Ohvara yet count in the team's AP / sales and rank on the leaderboard
  const everyone = withSellers(agents, d.senders)
  const tot = teamTotals(everyone, period)
  const board = leaderboard(everyone, period)
  const stand = podium(board)
  const top = board[0] && (board[0].ap > 0 || board[0].sales > 0) ? board[0] : null
  const spark = trendFor(d.trend, period)
  const activeNow = agents.filter(a => ['call', 'dialing', 'available'].includes(a.status)).length
  const pw = periodWord(period)
  const [tone, word] = house || !owner ? ['blue', 'Team Leader'] : ['blue', 'Owner']
  const status = !house && d.team.status !== 'active' ? STATUS[d.team.status] : null
  const open = openId ? agents.find(a => a.agent_id === openId) || null : null
  const onCall = agents.filter(a => a.status === 'call').length

  const doRemove = async () => {
    const who = remove
    setRemove(null); setBusy(true)
    try { await agency.api.remove(who.agent_id); await Promise.all([refresh(), agency.refresh()]); note(page.real ? `${who.name} is off your team` : `${who.name} is off your team. Sample only`) } catch (e) { note(e.message) }
    setBusy(false)
  }
  const doLead = async () => {
    const { a, on } = lead
    const first = a.name.split(' ')[0]
    setLead(null); setBusy(true)
    try {
      await api.leaderSet(a.agent_id, on)
      await refresh()
      note(`${on ? `${first} is a Team Leader now` : `${first} isn’t a Team Leader anymore`}${page.real ? '' : '. Sample only'}`)
    } catch (e) { note(e.message) }
    setBusy(false)
  }
  const leadFirst = lead?.a.name.split(' ')[0] || ''

  return (
    <div className={`tp-page fx-page tm-page t59 t65${phone ? ' is-phone' : ''}`}>
      {/* P1169 header: the team + Team Leader tag, the time filter, big stats (AP with its trend, sales, appointments,
          agents active now), this period's top agent. Invite agents + Team settings top right. */}
      {/* P1223: on a phone the Tracker opens straight on its counts */}
      {!(phone && tab === 'tracker') && <section className="fx-tile t59-head t69-head" aria-labelledby="t59-name" data-team-kind={d.team.kind}>
        <div className="t59-id">
          <span className="t59-ic" aria-hidden="true"><Users size={20} /></span>
          <span className="tp-grow"><h2 id="t59-name">{d.team.name}</h2>
            <small>{agents.length} {agents.length === 1 ? 'member' : 'members'}{house ? ' · our team, no team fee' : owner ? ' · your agency' : ' · agency'}</small></span>
          <Chip tone={tone}>{word}</Chip>{status && <Chip tone={status[0]}>{status[1]}</Chip>}
        </div>
        <div className="t65-acts">
          <button type="button" className="tp-primary fx-accent t65-invite" onClick={() => setDrawer('invite')} data-invite-open>
            <UserPlus size={16} aria-hidden="true" />Invite agents{invites?.length ? <b className="t65-badge tm-mono" aria-label={`${invites.length} pending`}>{invites.length}</b> : null}
          </button>
          <button type="button" className="t65-gear" onClick={() => setDrawer('settings')} aria-label="Team settings" title="Team settings" data-settings-open>
            <Settings size={18} aria-hidden="true" />
          </button>
        </div>
        {tab !== 'tracker' && <><PillTabs label="Time" className="fx-ptabs t69-when" itemClass="fx-ptab" value={period} onChange={setPeriod}
          items={PERIODS.map(([key, label]) => ({ key, label: phone && key !== 'today' ? label.replace('This ', '') : label }))} />
        <div className="t69-body">
          <dl className="t69-kpis" aria-label={`Whole team, ${pw}`} data-period={period}>
            <div className="t69-ap">
              <dt><DollarSign size={14} aria-hidden="true" />AP</dt>
              <dd className="tp-money" data-kpi="ap">{ap(tot.ap)}</dd>
              <svg className="t69-spark" viewBox="0 0 120 36" preserveAspectRatio="none" role="img" aria-label={`AP trend, ${period === 'all' ? 'last 12 months' : period === 'month' ? 'last 30 days' : 'last 7 days'}`} data-spark={spark.length}>
                <polyline points={sparkPoints(spark)} fill="none" />
              </svg>
              <small className="t69-trend"><TrendingUp size={12} aria-hidden="true" />{period === 'all' ? 'Last 12 months' : period === 'month' ? 'Last 30 days' : 'Last 7 days'}</small>
            </div>
            <div><dt><BadgeCheck size={14} aria-hidden="true" />Sales</dt><dd className="tm-mono" data-kpi="sales">{tot.sales}</dd></div>
            <div><dt><CalendarCheck2 size={14} aria-hidden="true" />Appointments</dt><dd className="tm-mono" data-kpi="appointments">{tot.appointments}</dd></div>
            <div><dt><Radio size={14} aria-hidden="true" />Active now</dt><dd className="tm-mono" data-kpi="active">{activeNow}<small> of {agents.length}</small></dd></div>
          </dl>
          <div className={`t69-top${top ? '' : ' is-empty'}`} data-top-agent={top?.agent_id || ''}>
            {top ? <>
              <span className="t69-top-av"><Avatar name={top.name} id={top.agent_id} /><Crown size={16} aria-hidden="true" className="t69-crown" /></span>
              <span className="tp-grow"><small>Top agent {pw}</small><b>{top.name}</b>
                <span className="t69-top-line"><b className="tp-money">{ap(top.ap)}</b> AP · <span className="tm-mono">{top.sales}</span> {top.sales === 1 ? 'sale' : 'sales'}</span></span>
            </> : <span className="tp-grow"><small>Top agent {pw}</small><b>Nobody yet</b><span className="t69-top-line">The first sale {pw === 'all time' ? '' : pw + ' '}takes the crown.</span></span>}
          </div>
        </div>
        {tot.noAp > 0 && <p className="t69-noap" data-no-ap={tot.noAp}><b className="tm-mono">{tot.noAp}</b> {tot.noAp === 1 ? 'sale has' : 'sales have'} no AP yet, so {tot.noAp === 1 ? 'it counts' : 'they count'} as $0. Agents add it from the lead.</p>}</>}
      </section>}

      {listen.on && (
        <div className="t65-listenbar" role="status">
          <span className="t65-pulse" aria-hidden="true" /><Headphones size={16} aria-hidden="true" />
          <span className="tp-grow">Listening to <b>{listen.on.name}</b>. Muted: only you hear it.</span>
          <button type="button" className="fx-pillbtn" onClick={() => listen.stop()}><Square size={12} aria-hidden="true" />Stop listening</button>
        </div>
      )}

      <PillTabs label="Team" className="fx-ptabs t65-tabs" itemClass="fx-ptab" value={tab} onChange={setTab}
        items={tabs.map(([key, label]) => ({ key, label: phone && key === 'pays' ? 'Pays for' : label, ...(key === 'agents' && onCall ? { count: onCall, title: `${onCall} on a call` } : null), ...(key === 'tracker' && tr.counts.off ? { count: tr.counts.off, title: `${tr.counts.off} Off Track` } : null), ...(key === 'recruit' && rec.badge ? { count: rec.badge, title: `${rec.badge} new` } : null) }))} />

      {tab === 'agents' && (
        <section className="fx-tile t59-sec t59-agents" aria-labelledby="t59-agents-h" data-tab="agents">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t59-agents-h">Agents</h2><p>Status is live. Appointments, sales and AP are {pw}; Dialer hours this week. Tap an agent for more.</p></span></header>
          {agents.length === 0 ? <Empty title="No agents yet" sub="Tap Invite agents to bring your first one on." /> : phone ? (
            <ul className="tp-list t59-cards">{agents.map(a => (
              <li key={a.agent_id}>
                <button type="button" className="fx-mrow t59-card" onClick={() => setOpenId(a.agent_id)} aria-label={`${a.name}, ${liveOf(a.status).word}. Open their numbers`} data-agent={a.agent_id}>
                  <Avatar name={a.name} id={a.agent_id} />
                  <span className="tp-grow"><b>{a.name}{a.you && <> <Chip tone="blue">You</Chip></>}{leaderWord(a, house) && <> <Chip tone="mute">{leaderWord(a, house)}</Chip></>}</b>
                    <small><span className="tm-mono">{a.calls_today}</span> calls today · <span className="tm-mono">{a[period]?.appointments ?? 0}</span> appts · <span className="tm-mono">{a[period]?.sales ?? 0}</span> sales · <span className="tp-money">{ap(a[period]?.ap)}</span> AP</small></span>
                  <LiveChip a={a} />
                </button>
              </li>
            ))}</ul>
          ) : (
            <div className="tm-scroll">
              <table className="tm-stats t59-table t65-table">
                <thead><tr><th scope="col">Agent</th><th scope="col">Status</th><th scope="col">Calls today</th><th scope="col">Appointments</th><th scope="col">Sales</th><th scope="col">AP</th><th scope="col">Dialer hours</th></tr></thead>
                <tbody>{agents.map(a => (
                  <tr key={a.agent_id} data-agent={a.agent_id} data-status={a.status} className="t65-row" onClick={() => setOpenId(a.agent_id)}>
                    <th scope="row"><button type="button" className="t59-who" onClick={e => { e.stopPropagation(); setOpenId(a.agent_id) }}><Avatar name={a.name} id={a.agent_id} /><span>{a.name}</span>{a.you && <Chip tone="blue">You</Chip>}{leaderWord(a, house) && <Chip tone="mute">{leaderWord(a, house)}</Chip>}</button></th>
                    <td><LiveChip a={a} /></td>
                    <td className="tm-mono">{a.calls_today}</td>
                    <td className="tm-mono">{a[period]?.appointments ?? 0}</td><td className="tm-mono">{a[period]?.sales ?? 0}</td>
                    <td className="tp-money">{ap(a[period]?.ap)}</td><td className="tm-mono">{hrs(a.dialer_minutes_week)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {/* P1184: the team's permanent sign-up link (Copy, QR, On / Off, Make a new link). */}
      {/* P1210: everyone in the team WhatsApp, account or not, with their AP and who still needs a name. */}
      {tab === 'agents' && house && <WaTeam api={api} real={page.real} phone={phone} onChange={refresh} />}
      {tab === 'agents' && <TeamJoinLink api={api} real={page.real} />}

      {tab === 'board' && (
        <section className="fx-tile t59-sec t59-board" aria-labelledby="t59-board-h" data-tab="board">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t59-board-h">Leaderboard</h2><p>AP {pw}. Ties go to more sales.</p></span></header>
          {board.length === 0 ? <Empty title="Nobody yet" sub="Agents show here once they join." /> : <>
            {/* P1169: the podium: 2nd left, 1st in the middle (tallest), 3rd right; 4th and below as a list */}
            <div className={`t69-podium is-${stand.stand.length}`} data-podium={stand.stand.length}>
              {stand.stand.map(a => (
                <div key={a.agent_id} className={`t69-step is-${a.rank}`} data-rank={a.rank}>
                  <span className="t69-step-av">{a.rank === 1 && <Crown size={20} aria-hidden="true" className="t69-crown" />}<Avatar name={a.name} id={a.agent_id} /></span>
                  <b className="t69-step-name">{a.name}{a.you && <> <Chip tone="blue">You</Chip></>}{a.whatsapp && <> <Chip tone="mute">WhatsApp</Chip></>}</b>
                  <b className="tp-money t69-step-ap">{ap(a.ap)}</b>
                  <small><span className="tm-mono">{a.sales}</span> {a.sales === 1 ? 'sale' : 'sales'}</small>
                  <span className="t69-block" aria-label={`Place ${a.rank}`}><b className="tm-mono">{a.rank}</b></span>
                </div>
              ))}
            </div>
            {stand.rest.length > 0 && (
              <ol className="t59-rank t69-rest" start={4}>{stand.rest.map(a => (
                <li key={a.agent_id} data-rank={a.rank}>
                  <span className="t59-n tm-mono">{a.rank}</span><Avatar name={a.name} id={a.agent_id} />
                  <span className="tp-grow"><b>{a.name}{a.whatsapp && <> <Chip tone="mute">WhatsApp</Chip></>}</b><small><span className="tm-mono">{a.sales}</span> {a.sales === 1 ? 'sale' : 'sales'}</small></span>
                  <b className="tp-money">{ap(a.ap)}</b>
                </li>
              ))}</ol>
            )}
          </>}
        </section>
      )}
      {/* P1188: WhatsApp sellers (real name once, link), the team's wins (portal + WhatsApp, counted once), linked numbers. */}
      {tab === 'board' && <TeamWins wins={d.wins || []} senders={d.senders || []} linked={d.linked || []} agents={agents} api={api} onChange={refresh} />}

      {tab === 'tracker' && <Tracker tr={tr} real={page.real} phone={phone} />}
      {tab === 'recruit' && house && <Recruiting api={api} rec={rec} real={page.real} phone={phone} calls={rcalls} />}

      {tab === 'pays' && (
        <section className="fx-tile t59-sec" aria-labelledby="t59-pays-h" data-tab="pays">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t59-pays-h">What the team pays for</h2><p>For your whole team or one agent. You see the cost before it's on.</p></span></header>
          <TeamBilling />
        </section>
      )}

      <AgentDrawer a={open} house={house} listen={listen} real={page.real} onClose={() => setOpenId(null)}
        onRemove={a => { setOpenId(null); setRemove(a) }} onLead={(a, on) => { setOpenId(null); setLead({ a, on }) }} />

      <Drawer open={drawer === 'invite'} onClose={() => setDrawer(null)} title="Invite agents" sub="By email or text">
        <div className="t65-drawer" data-invite-drawer>
          <Invite api={api} agency={!house} onSent={loadInvites} />
          <Pending invites={invites} api={api} reload={loadInvites} />
        </div>
      </Drawer>

      <Drawer open={drawer === 'settings'} onClose={() => setDrawer(null)} title="Team settings" sub={d.team.name}>
        <div className="t65-drawer" data-settings-drawer>
          <h3 className="tm-h3">Team calling</h3>
          <LiveCalls api={api} />
        </div>
      </Drawer>

      <Drawer open={!!remove} onClose={() => setRemove(null)} center title={`Remove ${remove?.name}?`} sub={house ? 'They go back to public prices' : 'They come off your bill from now'}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={doRemove} data-confirm-remove>Remove from team</button><button type="button" className="tp-btn ov-ghost" onClick={() => setRemove(null)}>Keep</button></>}>
        <p className="tp-sub">They go to public prices from their next bill, and anything {owner ? 'you pay' : 'the team pays'} for them stops{house ? ' today' : ''}. Their leads and clients stay theirs. They can join again if you invite them.</p>
      </Drawer>

      {/* P1187: make / remove a Team Leader. */}
      <Drawer open={!!lead} onClose={() => setLead(null)} center
        title={lead?.on ? `Make ${leadFirst} a Team Leader?` : `Remove ${leadFirst} as a Team Leader?`}
        sub={lead?.on ? 'Same tools as you' : 'They stay on the team'}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={doLead} data-confirm-lead={lead?.on ? 'on' : 'off'}>{lead?.on ? 'Make Team Leader' : 'Remove as leader'}</button><button type="button" className="tp-btn ov-ghost" onClick={() => setLead(null)}>Cancel</button></>}>
        <p className="tp-sub" data-lead-text>{lead?.on
          ? `${leadFirst} will be able to invite people, make other Team Leaders, see everyone’s stats and remove people. ${owner ? 'What the team pays for stays with you.' : 'What the team pays for stays with the owner.'} We’ll let ${leadFirst} know.`
          : `${leadFirst} goes back to the agent view: their own stats, the leaderboard and the team’s wins. We’ll let ${leadFirst} know.`}</p>
      </Drawer>
    </div>
  )
}

const LiveChip = ({ a }) => { const l = liveOf(a.status); return <span className={`t65-live is-${a.status}`} data-live={a.status}><Chip tone={l.tone}>{l.word}</Chip></span> }

// The agent's drawer: live status (and Listen while they're on a call), then their numbers this week and month.
function AgentDrawer({ a, house, listen, real, onClose, onRemove, onLead }) {
  const now = useNow(!!a?.call)
  const n = (v, money = false) => (money ? <b className="tp-money">{ap(v)}</b> : <b className="tm-mono">{v ?? 0}</b>)
  const mine = a?.call && listen.on?.callId === a.call.id
  const l = a ? liveOf(a.status) : null
  const can = leaderActions(a)
  const foot = can.make || can.unmake || can.remove ? (
    <div className="t87-acts" data-leader-acts>
      {can.make && <button type="button" className="tp-btn ov-ghost" onClick={() => onLead(a, true)} data-make-leader><ShieldCheck size={15} aria-hidden="true" />Make Team Leader</button>}
      {can.unmake && <button type="button" className="tp-btn ov-ghost" onClick={() => onLead(a, false)} data-unmake-leader><ShieldOff size={15} aria-hidden="true" />Remove as leader</button>}
      {can.remove && <button type="button" className="tp-btn ov-ghost" onClick={() => onRemove(a)} data-remove><UserMinus size={15} aria-hidden="true" />Remove from team</button>}
    </div>
  ) : null
  return (
    <Drawer open={!!a} onClose={onClose} title={a?.name || ''} sub={a ? `${l.word} · ${a.on ? 'Active' : 'Nothing on yet'} · last active ${a.last_active ? ago(a.last_active) : 'not yet'}` : ''}
      footer={foot}>
      {a && (
        <div className="t59-drawer" data-agent-drawer={a.agent_id}>
          {leaderWord(a, house) && <p className="t87-role" data-role={isOwnerRow(a) ? 'owner' : 'leader'}><Chip tone="blue">{leaderWord(a, house)}</Chip> {isOwnerRow(a) ? (house ? 'Runs the team.' : 'Owns the agency.') : 'Can invite, see stats, remove people and make Team Leaders.'}</p>}
          {a.call ? (
            <div className={`t65-call${mine ? ' is-on' : ''}`} data-call={a.call.id}>
              <PhoneCall size={18} aria-hidden="true" />
              <span className="tp-grow"><b data-testid="t65-oncall">{onCallLine(a.call, now)}</b>
                <small>{mine ? 'You’re listening, muted. Only you hear it.' : a.call.kind === 'dialer' ? 'Dialer call' : 'Call on their team line'}</small></span>
              {a.call.can_listen && (mine
                ? <button type="button" className="tp-btn ov-ghost" onClick={() => listen.stop()} data-listen-stop><Square size={14} aria-hidden="true" />Stop listening</button>
                : <button type="button" className="tp-primary fx-accent" disabled={listen.busy} onClick={() => listen.start(a)} data-listen><Ear size={16} aria-hidden="true" />Listen</button>)}
            </div>
          ) : (
            <p className={`t65-state is-${a.status}`}><LiveChip a={a} /> {a.status === 'dialing' ? 'The Dialer is calling their leads. Listen shows here once someone picks up.' : a.status === 'available' ? 'In the portal, not on a call.' : 'Not in the portal right now.'}</p>
          )}
          {a.call?.can_listen && !mine && <p className="tp-sub t65-hint">Listen joins muted: the lead never hears you, and {a.name.split(' ')[0]} sees that you’re listening.{real ? '' : ' Sample only: no call is placed.'}</p>}
          <table className="tm-stats t59-dtable">
            <thead><tr><th scope="col"><span className="ag-vh">Number</span></th><th scope="col">This week</th><th scope="col">This month</th></tr></thead>
            <tbody>
              <tr><th scope="row">Calls today</th><td><b className="tm-mono">{a.calls_today ?? 0}</b></td><td className="tp-sub">—</td></tr>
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
    <div className="t59-pending" data-pending>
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
