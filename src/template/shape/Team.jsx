import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BadgeCheck, CalendarClock, CircleDollarSign, GraduationCap, Headphones, ListChecks, MessageCircleQuestion, Settings, Square, UserPlus } from 'lucide-react'
import { TeamBilling } from '../Agency1131'
import { addItems } from '../addMenu1244'
import { AgentSheets } from '../Agents1244'
import { emptyWord } from '../../lib/need1300.js'
import { Drawer, useNote } from '../kit'
import { RecruitHoursDrawer } from '../RecruitCall1211'
import { useRecruitCalls } from '../recruitCalls1211'
import Retention from '../Retention1270'
import { Invite, LiveCalls } from '../Team1120'
import { useLeaderLink } from '../useLeaderLink1225'
import { useRetentionOn } from '../useRetention1270'
import { useTeamPage, useTeamTab } from '../useTeamPage'
import { usePhone } from '../m/phone'
import { LogoWait } from '../../components/shared/Loader'
import { PageError } from '../../components/shared/PageError'
import { teamTotals } from '../../lib/team1120'
import { hasSubs, quietLists, readEterna } from '../../lib/eterna1289.js'
import { withRules } from '../../lib/tracker1223.js'
import { useKept } from '../../hooks/useKept'
import { apiKey } from '../../lib/keep.js'
import Agents from './Agents'
import { Pending } from './Pending'
import { totalsOf, usePeriod } from './place'
import { MyTeam, Ranks } from './Ranks'
import Recruits from './Recruits'
import Submitted from './Submitted'
import { useApps, waitingOn } from './useApps'
import { TEAM_TABS, teamPlace } from './where'
import { beside } from './beside'
import { Btn, Menu, Page, Tabs } from './ui'
import { boardOf, useTeamNow } from './useTeamNow'
import '../team1159.css'
import '../team1169.css'

// P1298 — Team: Agents, Recruiting and Leaderboard as tabs for the person who runs one. Settings nobody changes daily are under the gear. An agent
// sees the leaderboard and who's on the team, without tabs (Ranks.jsx).
export default function Team() {
  const tab = useTeamTab(), page = useTeamPage()
  if (tab.loading || (tab.show && page.loading)) return <Page title="Team"><LogoWait size="page" onRetry={page.refresh} /></Page>
  if (!tab.show) return <MyTeam />
  return page.data ? <Lead page={page} /> : <Page title="Team"><PageError part onRetry={page.refresh} /></Page>
}

function Lead({ page }) {
  const { search } = useLocation(), at = teamPlace(search), go = useNavigate(), phone = usePhone(), note = useNote(), [period, setPeriod] = usePeriod(), t = useTeamNow(page, at.tab === 'board' ? period : 'month')
  const { d, api, tr, house, owner } = t, ll = useLeaderLink(tr.on ? tr.api : null), calls = useRecruitCalls(house), keeps = useRetentionOn(house), inv = useKept(apiKey(api, 'invites'), () => api.invites()), invites = inv.data || []
  const [open, setOpen] = useState(at.open), [seen, setSeen] = useState(search), [menu, setMenu] = useState(null), [ask, setAsk] = useState(null), [busy, setBusy] = useState(false), listen = useListen(api, t.reread), shut = () => setOpen(null)
  if (seen !== search) { setSeen(search); if (at.open) setOpen(at.open) }
  const apps = useApps(t.rec, calls), waits = waitingOn(apps) + (ll.link?.asks?.length || 0)
  const add = addItems({ steps: tr.on && !!tr.data, invite: true, waiting: invites.length, xcel: !!tr.api?.xcel }).map(([key, label, sub, icon]) => ({ key, icon, label, sub, onClick: () => setOpen(key) }))
  const gear = [
    { key: 'settings', icon: Headphones, label: 'Team calling', sub: 'Who can call from here, and their numbers', onClick: () => setOpen('settings') },
    house && calls?.data?.leader && { key: 'hours', icon: CalendarClock, label: 'Your recruiting hours', sub: 'When people can book a call with you', onClick: () => setOpen('hours') },
    tr.data?.paths && tr.api?.need && { key: 'need', icon: MessageCircleQuestion, label: 'What new people need', sub: `${emptyWord(tr.data.rules || {})} · links, training times, states`, onClick: () => setOpen('need') },
    tr.on && tr.data && { key: 'training', icon: GraduationCap, label: 'Who came to training', sub: 'Tick them off, day by day', onClick: () => setOpen('training') },
    tr.on && tr.data && { key: 'rules', icon: ListChecks, label: 'When somebody is off track', sub: 'The rules behind the list', onClick: () => setOpen('rules') },
    keeps.data === 'team' && { key: 'keeps', icon: BadgeCheck, label: 'Who keeps their policies', sub: 'What stays on the books, and what doesn’t', to: '/team?tab=retention' },
    owner && { key: 'pays', icon: CircleDollarSign, label: 'What the team pays for', sub: 'For everybody, or one agent', to: '/team?tab=pays' },
  ].filter(Boolean)
  if (at.page) return <Page title={at.page === 'pays' ? 'What the team pays for' : 'Who keeps their policies'} back={{ to: '/team', label: 'Team' }} className={`nw-team is-${at.page}`}>{at.page === 'pays' ? <section className="fx-tile nw-card" data-tab="pays"><TeamBilling /></section> : <Retention phone={phone} />}</Page>

  const came = quietLists(t.tr.data ? readEterna(t.tr.data.eterna, withRules(t.tr.data.rules)) : null), quiet = came.near.length + came.more.length // who came in from Eterna counts too, so the title is Getting started and Selling together
  const everyone = boardOf(t.everyone, period), tot = teamTotals(t.everyone, period)
  // Off the team, or in charge of part of it: the same two questions today's page asks.
  const doAsk = async () => {
    const { kind, a, on } = ask, first = a.name.split(' ')[0]; setBusy(true)
    try {
      if (kind === 'remove') { await page.agency.api.remove(a.agent_id); await page.agency.refresh() } else await api.leaderSet(a.agent_id, on)
      await page.refresh(); note(`${kind === 'remove' ? `${a.name} is off your team` : on ? `${first} is a Team Leader now` : `${first} isn’t a Team Leader anymore`}. Sample only`); setAsk(null)
    } catch (e) { note.bad(e.message) }
    setBusy(false)
  }
  const q = ask && { name: ask.a.name, first: ask.a.name.split(' ')[0] }
  return (
    <Page title="Team" n={`${t.people.length + quiet} people`} view={`${at.tab}|${search.replace(/[?&]person=[^&]*/, '')}`} className={`nw-team is-${at.tab}`}
      tools={<Btn className="is-icon" aria-label="Team settings" aria-haspopup="menu" aria-expanded={menu?.key === 'gear'} onClick={e => setMenu({ key: 'gear', at: beside(e, 'below') })} data-team-gear><Settings size={18} aria-hidden="true" /></Btn>}
      main={<Btn blue icon={UserPlus} aria-haspopup="menu" aria-expanded={menu?.key === 'add'} onClick={e => setMenu({ key: 'add', at: beside(e, 'below') })} data-team-add>Add somebody</Btn>}>
      {listen.on && <div className="nw-listen" role="status"><span className="nw-live is-call"><i aria-hidden="true" /></span><span className="tp-grow">Listening to <b>{listen.on.name}</b>. Only you hear it.</span><Btn icon={Square} onClick={() => listen.stop()}>Stop listening</Btn></div>}

      <div className="nw-bar-t"><Tabs label="Team" value={at.tab} items={TEAM_TABS.map(x => ({ ...x, to: x.key === 'agents' ? '/team' : `/team?tab=${x.key === 'recruit' ? 'recruiting' : 'leaderboard'}`, n: x.key === 'recruit' && waits ? waits : null }))} /></div>
      {at.tab === 'agents' && <Agents t={t} page={page} ll={ll.link ? { ...ll, link: { ...ll.link, asks: [] } } : ll} listen={listen} act={{ remove: a => setAsk({ kind: 'remove', a }), lead: (a, on) => setAsk({ kind: 'lead', a, on }) }} />}
      {at.tab === 'recruit' && <Recruits t={t} apps={apps} ll={ll} calls={calls} portal={tr.data?.paths ? tr.api?.portal : null} app={at.app} />}
      {at.tab === 'board' && <Ranks rows={everyone} period={period} onPeriod={setPeriod} totals={totalsOf(everyone, [['Sales', String(tot.sales)], ['Appointments', String(tot.appointments)]])} wins={d.wins || []} agents={t.here} api={api} onChange={page.refresh} onOpen={a => go(`/team?person=${encodeURIComponent(a.agent_id || a.id)}`)} deep={hasSubs(t.tr.data ? readEterna(t.tr.data.eterna, withRules(t.tr.data.rules)) : null) ? [{ key: 'subs', label: 'What they submitted', title: 'What they submitted', el: <div className="nw-bare"><Submitted t={t} /></div> }] : []} />}

      <Menu open={menu?.key === 'gear'} at={menu?.at} onClose={() => setMenu(null)} label="Team settings" rows={gear} />
      <Menu open={menu?.key === 'add'} at={menu?.at} onClose={() => setMenu(null)} label="Add somebody" rows={add} />
      <Drawer open={open === 'invite'} onClose={shut} title="Invite by email or text" sub="They get a link to join the team"><div className="nw-stack"><Invite api={api} agency={!house} onSent={inv.reload} /><Pending invites={invites} api={api} reload={inv.reload} /></div></Drawer>
      <Drawer open={open === 'settings'} onClose={shut} title="Team calling" sub={d.team.name}><LiveCalls api={api} /></Drawer>
      <AgentSheets sheet={open} setSheet={setOpen} tr={tr} ll={ll} api={api} real={false} />
      {calls?.data?.leader && <RecruitHoursDrawer open={open === 'hours'} onClose={shut} rc={calls} />}
      <Drawer open={!!ask} center onClose={() => setAsk(null)} title={!ask ? '' : ask.kind === 'remove' ? `Take ${q.name} off the team?` : ask.on ? `Make ${q.first} a Team Leader?` : `Take the Team Leader role from ${q.first}?`}
        footer={ask && <><button type="button" className="tp-primary fx-accent" disabled={busy} onClick={doAsk} data-confirm={ask.kind}>{ask.kind === 'remove' ? 'Take them off' : ask.on ? 'Make Team Leader' : 'Take it away'}</button><button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(null)}>Keep it as it is</button></>}>
        {ask && <p className="tp-sub">{ask.kind === 'remove' ? `${q.first} pays public prices from the next bill, and what ${owner ? 'you pay' : 'the team pays'} for them stops. Their leads and clients stay theirs, and you can invite them again.`
          : ask.on ? `${q.first} can invite people, see everybody’s numbers, make other Team Leaders and take people off. What the team pays for stays with ${owner ? 'you' : 'the owner'}.` : `${q.first} stays on the team and sees their own numbers and the leaderboard.`}</p>}
      </Drawer>
    </Page>
  )
}

// Listen in on a call. In the sample no call is placed (today's page does the real one the same way).
function useListen(api, reread) {
  const note = useNote(), [on, setOn] = useState(null)
  return {
    on, busy: false,
    start: async a => { if (!a?.call?.id) return; if (on) await api.listenStop?.(on.callId); await api.listenStart?.(a.call.id); setOn({ callId: a.call.id, agentId: a.agent_id, name: a.name }); reread(); note('Listening. Sample only: no call is placed') },
    stop: async () => { const o = on; setOn(null); if (o) await api.listenStop?.(o.callId); reread(); note('Stopped listening. Sample only') },
  }
}
