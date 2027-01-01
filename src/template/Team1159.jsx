import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Settings, Send, RotateCcw, X, Mail, Smartphone, Headphones, Square, Crown } from 'lucide-react'
import { Chip, Drawer, Empty, useNote, Avatar, PillTabs } from './kit'
import { useTeamPage, useTeamTab } from './useTeamPage'
import { useMyTeam } from './useMyTeam'
import { TeamBilling } from './Agency1131'
import { LiveCalls, Invite } from './Team1120'
import { connectVoice } from '../lib/voiceDevice'
import { ago, ap, teamTotals, leaderboard, podium, PERIODS, periodWord, shownPhone, withLive, teamTabsFor, teamTabFor, isOwnerView } from '../lib/team1120'
import { rememberPerson } from './avatarHue'
import { STATUS, isOn } from '../lib/agency1131.js'
import './team1120.css'
import './agency1131.css'
import './team1159.css'
import './team1169.css'
import './team1230.css'
import MemberTeam from './Team1183'
import TeamWins from './TeamWins1188'
import { countPeople, teamPeople } from '../lib/team1244.js'
import { withSellers } from '../lib/team1183.js'
import { isGone } from '../lib/personName.js'
import Recruiting from './Recruiting1210'
import Retention from './Retention1270'
import { useRetentionOn } from './useRetention1270'
import { useRecruits } from './useRecruits1210'
import { useRecruitCalls } from './recruitCalls1211'
import { useRoster } from './useRoster1210'
import Agents, { AddButton, AdminSheets, AgentSheets, GearRows } from './Agents1244'
import { addItems } from './addMenu1244'
import TeamStats from './TeamStats1230'
import { useTracker } from './useTracker1223'
import { useLeaderLink } from './useLeaderLink1225'
import { useKept } from '../hooks/useKept'
import { apiKey, isHiccup } from '../lib/keep.js'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'

// P1159 — the Team tab. P1165 (Dec 12): top nav Overview · Leads · Clients · Team · Calendar · Activity ·
// Billing; the Team Leader of our own team or the owner of an agency that's on sees this page (lib/team1120 showsTeamTab);
// P1183: every other agent on a team sees the members' view (Team1183.jsx).
// P1244 (Brayden, Dec 23): from the top, the team's name, its numbers (they stay put), the tabs, then what the tab shows.
// Agents is the one list of everyone (Agents1244.jsx): Getting licensed and Licensed, a row opens that person's page.
// Add is the one way to bring someone on. The gear has Team calling, the status rules and who came to training.
// Requests to join are answered by admins only (Admin › Agents). Team name always from the database.
// P1187: a team can have several Team Leaders. Each one gets this page and its tools (invite, sign-up link, Listen,
// stats, remove, make / remove Team Leaders, from an agent's drawer); what the team pays for stays the owner's.
const LIVE_EVERY = 4000

// P1183: an agent on a team who doesn't run it gets the members' view (Team1183.jsx); leaders/owners keep this page.
export default function TeamPage({ phone = false }) {
  const tab = useTeamTab()
  const { refresh } = useMyTeam()
  if (tab.loading) return <div className="tp-page fx-page"><LogoWait size="page" onRetry={refresh} /></div>
  if (!tab.show && tab.member) return <MemberTeam phone={phone} />
  return <LeaderTeam phone={phone} />
}

function LeaderTeam({ phone }) {
  const tab = useTeamTab()
  const { data: mine, loading: mineLoading, refresh: askMine } = useMyTeam()
  const page = useTeamPage()

  const again = () => { askMine(); page.refresh() }
  if (page.loading || (page.real && mineLoading)) return <div className="tp-page fx-page"><LogoWait size="page" onRetry={again} /></div>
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
  if (tab.show && !page.data && isHiccup(page.error)) return <PageError onRetry={again} />
  if (!tab.show || !page.data) {
    return <div className="tp-page fx-page"><section className="fx-tile fx-panel"><Empty title="Team Leaders only" sub={page.error || 'This page is for the person who runs a team.'} /></section></div>
  }
  return <TeamBody page={page} phone={phone} />
}

// P1285 — the same page for Brayden, on Admin › Agents › Our team (adminshell/OurTeam1285.jsx). What a leader can do he can do, saved as
// him; what is one leader's own (their link, their call hours, Athena) or the owner's bill isn't on it. extra = the parts of a person's page
// that are only his. Never a second version: what leaders get later is his by itself.
export function AdminTeam({ phone = false, extra = null }) {
  const page = useTeamPage()
  if (page.data) return <TeamBody page={page} phone={phone} admin extra={extra} />
  return <section className="fx-tile t59-sec" data-tab="none">{page.loading ? <LogoWait h={320} onRetry={page.refresh} />
    : isHiccup(page.error) ? <PageError part onRetry={page.refresh} /> : <Empty title="No team of ours yet" sub="Pick our Team Leader under Prices and team tools." />}</section>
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
    } catch (e) { note.bad(e.message || 'Couldn’t join the call. Try again.') }
    setBusy(false)
  }, [page, stop, reread, note, put])
  return { on, busy, start, stop }
}

function TeamBody({ page, phone, admin = false, extra = null }) {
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
  const [drawer, setDrawer] = useState(jump.open || null)   // 'invite' | 'settings' | 'link' | 'add' | 'xcel' | 'rules' | 'training' | null
  const [remove, setRemove] = useState(null)                  // the agent to take off the team
  const [lead, setLead] = useState(null)                      // P1187: { a, on } make / remove as Team Leader
  const [busy, setBusy] = useState(false)
  const inv = useKept(apiKey(api, 'invites'), () => api.invites())
  const invites = inv.data || (inv.error ? [] : null), loadInvites = inv.reload
  // A new ?tab= (a link from elsewhere while the page is open) lands on its tab / drawer.
  const [seen, setSeen] = useState(loc.search)
  if (seen !== loc.search) { setSeen(loc.search); setTab(jump.tab); if (jump.open) setDrawer(jump.open); if (askedPeriod) setPeriod(askedPeriod) }
  const { live, reread } = useAgentsLive(api)
  const listen = useListen(page, reread)

  const house = d.team.kind === 'house'
  const owner = isOwnerView(d)
  const tr = useTracker(api, house) // everyone's steps (house team's leaders only)
  const mine = useLeaderLink(tr.on ? tr.api : null) // P1225: my own sign-up link, and calls to cancel or keep
  const ll = admin && mine.link ? { ...mine, link: { ...mine.link, leader: false, asks: [] } } : mine
  const keeps = useRetentionOn(house) // P1270: who keeps their policies
  const tabs = teamTabsFor(owner, house, keeps.data === 'team')
  // P1210: applications from saintimperialgroup.com (house team only); loaded here so the tab's badge shows at once.
  const rec = useRecruits(api, house)
  const roster = useRoster(api, house) // P1230: the WhatsApp people sit in the same list as the agents
  const rcalls = useRecruitCalls(house) // P1211: booked recruitment calls on the cards
  const tab = tabs.some(([k]) => k === tabPick) || (tabPick === 'retention' && keeps.loading) ? tabPick : 'agents'
  const agents = withLive(d.agents || [], live)
  const here = agents.filter(a => !isGone(a)) // P1260: someone who deleted their account counts in the totals, and is listed only for sales they made
  // P1244: everyone on the team, once; the Agents tab's count is the same people the list shows as off track
  const people = teamPeople({ agents, roster: roster.rows, rows: tr.data ? tr.rows : [], leaders: tr.data?.leaders, period })
  const off = countPeople(people).off
  // P1169: one colour per person (the profile's saved avatar_color), the same here as everywhere else.
  agents.forEach(a => rememberPerson(a.agent_id, a.name, a.avatar_color))
  // P1188: WhatsApp sellers who aren't on Ohvara yet count in the team's AP / sales and rank on the leaderboard
  const everyone = withSellers(agents, d.senders)
  const tot = teamTotals(everyone, period)
  const board = leaderboard(everyone.filter(a => !isGone(a) || a[period]?.sales > 0), period)
  const stand = podium(board)
  const top = board.find(a => !isGone(a) && (a.ap > 0 || a.sales > 0)) || null
  const activeNow = agents.filter(a => ['call', 'dialing', 'available'].includes(a.status)).length
  const pw = periodWord(period)
  const status = !house && d.team.status !== 'active' ? STATUS[d.team.status] : null
  const onCall = agents.filter(a => a.status === 'call').length

  const doRemove = async () => {
    const who = remove
    setRemove(null); setBusy(true)
    try { await agency.api.remove(who.agent_id); await Promise.all([refresh(), agency.refresh()]); note(`${who.name} is off ${admin ? 'the' : 'your'} team${page.real ? '' : '. Sample only'}`) } catch (e) { note.bad(e.message) }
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
    } catch (e) { note.bad(e.message) }
    setBusy(false)
  }
  const leadFirst = lead?.a.name.split(' ')[0] || ''
  const ownerName = admin ? (d.agents || []).find(a => a.owner)?.name.split(' ')[0] : null // an admin's invite goes out from whoever owns the team

  return (
    <div className={`tp-page fx-page tm-page t59 t65${phone ? ' is-phone' : ''}`}>
      <header className="t30-top" data-team-kind={d.team.kind}>
        <h2 id="t59-name">{d.team.name}</h2>
        <p>{people.length} {people.length === 1 ? 'person' : 'people'}{house ? ' · our team, no team fee' : owner ? ' · your agency' : ' · agency'}{admin ? '' : house || !owner ? ' · you’re a Team Leader' : ' · you’re the owner'}{status && <> · <Chip tone={status[0]}>{status[1]}</Chip></>}</p>
        <div className="t65-acts">
          <button type="button" className="t65-gear" onClick={() => setDrawer('settings')} aria-label="Team settings" title="Team settings" data-settings-open>
            <Settings size={18} aria-hidden="true" />
          </button>
          <AddButton phone={phone} waiting={invites?.length || 0} onPick={setDrawer} items={addItems({ steps: tr.on && !!tr.data, invite: true, waiting: invites?.length, file: admin, xcel: !!tr.api?.xcel })} />
        </div>
      </header>

      {listen.on && (
        <div className="t65-listenbar" role="status">
          <span className="t65-pulse" aria-hidden="true" /><Headphones size={16} aria-hidden="true" />
          <span className="tp-grow">Listening to <b>{listen.on.name}</b>. Muted: only you hear it.</span>
          <button type="button" className="fx-pillbtn" onClick={() => listen.stop()}><Square size={12} aria-hidden="true" />Stop listening</button>
        </div>
      )}

      <TeamStats s={{ tot, activeNow, onCall, agents: here.length, top, period }} onPeriod={setPeriod} phone={phone} />

      <PillTabs label="Team" className="fx-ptabs t65-tabs" itemClass="fx-ptab" value={tab} onChange={setTab}
        items={tabs.map(([key, label]) => ({ key, label: phone && key === 'pays' ? 'Pays for' : label, ...(key === 'agents' && off ? { count: off, title: `${off} Off Track`, attn: true } : null), ...(key === 'recruit' && rec.badge ? { count: rec.badge, title: `${rec.badge} new`, attn: true } : null) }))} />

      {tab === 'agents' && <Agents people={people} roster={roster} tr={tr} pw={pw} house={house} api={api} ll={ll} listen={listen} real={page.real} phone={phone} onChange={refresh} admin={admin} extra={extra}
        act={{ remove: setRemove, lead: (a, on) => setLead({ a, on }) }} />}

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
      {tab === 'board' && <TeamWins wins={d.wins || []} senders={d.senders || []} linked={(d.linked || []).filter(l => !String(l.sender_key).startsWith('gone:'))} agents={here} api={api} onChange={refresh} />}

      {tab === 'retention' && <Retention phone={phone} />}

      {tab === 'recruit' && house && <Recruiting api={api} rec={rec} real={page.real} phone={phone} calls={rcalls} ll={ll} portal={tr.data?.paths ? tr.api?.portal : null} admin={admin} />}

      {tab === 'pays' && (
        <section className="fx-tile t59-sec" aria-labelledby="t59-pays-h" data-tab="pays">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t59-pays-h">What the team pays for</h2><p>For your whole team or one agent. You see the cost before it's on.</p></span></header>
          <TeamBilling />
        </section>
      )}

      <Drawer open={drawer === 'invite'} onClose={() => setDrawer(null)} title="Invite by email or text" sub="They get a link to join the team">
        <div className="t65-drawer" data-invite-drawer>
          {admin && ownerName && <p className="tp-sub" data-invite-from>It says {ownerName} invited them, the same as when {ownerName} sends one.</p>}
          <Invite api={api} agency={!house} onSent={loadInvites} />
          <Pending invites={invites} api={api} reload={loadInvites} />
        </div>
      </Drawer>

      <Drawer open={drawer === 'settings'} onClose={() => setDrawer(null)} title="Team settings" sub={d.team.name}>
        <div className="t65-drawer" data-settings-drawer>
          <h3 className="tm-h3">Team calling</h3>
          <LiveCalls api={api} />
          {tr.on && tr.data && <GearRows onPick={setDrawer} eterna={admin && !!tr.api?.door} book={admin && !!tr.api?.book} forms={admin && !!tr.api?.formsAdmin} need={tr.data.paths && tr.api?.need ? tr.data.rules || {} : null} />}
        </div>
      </Drawer>
      <AgentSheets sheet={drawer} setSheet={setDrawer} tr={tr} ll={ll} api={api} real={page.real} admin={admin} />
      {admin && <AdminSheets sheet={drawer} setSheet={setDrawer} tr={tr} real={page.real} />}

      <Drawer open={!!remove} onClose={() => setRemove(null)} center title={`Remove ${remove?.name}?`} sub={house ? 'They go back to public prices' : 'They come off your bill from now'}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={doRemove} data-confirm-remove>Remove from team</button><button type="button" className="tp-btn ov-ghost" onClick={() => setRemove(null)}>Keep</button></>}>
        <p className="tp-sub">They go to public prices from their next bill, and anything {owner ? 'you pay' : 'the team pays'} for them stops{house ? ' today' : ''}. Their leads and clients stay theirs. They can join again if you invite them.</p>
      </Drawer>

      {/* P1187: make / remove a Team Leader. */}
      <Drawer open={!!lead} onClose={() => setLead(null)} center
        title={lead?.on ? `Make ${leadFirst} a Team Leader?` : `Remove ${leadFirst} as a Team Leader?`}
        sub={lead?.on ? (admin ? 'Same tools as the other leaders' : 'Same tools as you') : 'They stay on the team'}
        footer={<><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={doLead} data-confirm-lead={lead?.on ? 'on' : 'off'}>{lead?.on ? 'Make Team Leader' : 'Remove as leader'}</button><button type="button" className="tp-btn ov-ghost" onClick={() => setLead(null)}>Cancel</button></>}>
        <p className="tp-sub" data-lead-text>{lead?.on
          ? `${leadFirst} will be able to invite people, make other Team Leaders, see everyone’s stats and remove people. ${owner ? 'What the team pays for stays with you.' : 'What the team pays for stays with the owner.'} We’ll let ${leadFirst} know.`
          : `${leadFirst} goes back to the agent view: their own stats, the leaderboard and the team’s wins. We’ll let ${leadFirst} know.`}</p>
      </Drawer>
    </div>
  )
}

// Pending invites: sent, not used yet. Resend sends a fresh one (the old link stops working); Cancel stops it now.
function Pending({ invites, api, reload }) {
  const note = useNote()
  const [busy, setBusy] = useState('')
  if (invites == null) return <LogoWait onRetry={reload} />
  const go = async (id, fn, ok) => {
    setBusy(id)
    try { await fn(); await reload(); note(ok) } catch (e) { note.bad(e.message) }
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
