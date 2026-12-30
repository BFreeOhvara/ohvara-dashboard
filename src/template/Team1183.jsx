import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Users, Crown, DollarSign, Trophy, PhoneCall, PartyPopper } from 'lucide-react'
import { Chip, Empty, Avatar, PillTabs } from './kit'
import { useTeamMemberPage } from './useTeamPage'
import { rememberPerson } from './avatarHue'
import { isHiccup } from '../lib/keep.js'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { ap, podium, PERIODS, periodWord, leaderWord } from '../lib/team1120'
import { isGone } from '../lib/personName.js'
import { memberBoard, memberTotal, youLine, nextUp, winWhat, winWhen, winFrom, withSellers, memberRoster } from '../lib/team1183.js'
import { MyEternaCalls } from './Eterna1237'
import { MyRetention } from './Retention1270'
import './tracker1223.css'
import './team1159.css'
import './team1169.css'
import './team1183.css'

// P1183 (Dec 15) — the Team tab for an agent on a team who doesn't run it: read-only and motivating. The team, the time
// filter, the team's AP, your rank ("You're #4 this week"), the podium leaderboard (AP only), the team's wins (agent,
// carrier, product, AP, when; never the client) and who's on the team with a live "on a call" dot. Every leader tool
// stays on the leader's page (Team1159.jsx); nothing here reads another agent's numbers beyond AP.
export default function MemberTeam({ phone = false }) {
  const page = useTeamMemberPage()
  const loc = useLocation()
  const raw = new URLSearchParams(loc.search).get('period')
  // P1282: this week, or this month while nobody has a sale this week (it says so). A tab they tap, or a link, wins.
  const [asked, setPeriod] = useState(PERIODS.some(([k]) => k === raw) ? raw : null)
  const quiet = !!page.data && ![...(page.data.agents || []), ...(page.data.senders || [])].some(a => Number(a.week?.ap) > 0)
  const period = asked || (quiet ? 'month' : 'week')

  if (page.loading) return <div className="tp-page fx-page"><LogoWait size="page" onRetry={page.refresh} /></div>
  if (!page.data && isHiccup(page.error)) return <PageError onRetry={page.refresh} />
  if (!page.data) {
    const off = /off right now/i.test(page.error || '')
    return (
      <div className="tp-page fx-page"><section className="fx-tile fx-panel">
        <Empty title={off ? 'Your team is paused' : 'Couldn’t load your team'} sub={off ? 'Your team page comes back when your team is on again.' : (page.error || 'Try again in a minute.')} />
      </section></div>
    )
  }
  const d = page.data
  const agents = d.agents || []
  const here = agents.filter(a => !isGone(a)) // P1260: someone who deleted their account counts in the totals, and is listed only for sales they made
  agents.forEach(a => rememberPerson(a.agent_id, a.name, a.avatar_color))
  // P1188: WhatsApp sellers who aren't on Ohvara yet rank on the same board (and count in the team's AP)
  const everyone = withSellers(agents, d.senders)
  const board = memberBoard(everyone.filter(a => !isGone(a) || a[period]?.ap > 0), period)
  const stand = podium(board)
  const me = board.find(a => a.you)
  const total = memberTotal(everyone, period)
  const pw = periodWord(period)
  const roster = memberRoster(here)
  const onCall = agents.filter(a => a.on_call).length
  const wins = d.wins || []
  const house = d.team.kind === 'house'

  return (
    <div className={`tp-page fx-page tm-page t59 t83${phone ? ' is-phone' : ''}`} data-team-view="member">
      <section className="fx-tile t59-head t69-head t83-head" aria-labelledby="t83-name" data-team-kind={d.team.kind}>
        <div className="t59-id">
          <span className="t59-ic" aria-hidden="true"><Users size={20} /></span>
          <span className="tp-grow"><h2 id="t83-name">{d.team.name}</h2>
            <small>{here.length} {here.length === 1 ? 'member' : 'members'}{house ? ' · our team' : ' · your agency'}</small></span>
          <Chip tone="mute">Agent</Chip>
        </div>
        <PillTabs label="Time" className="fx-ptabs t69-when" itemClass="fx-ptab" value={period} onChange={setPeriod}
          items={PERIODS.map(([key, label]) => ({ key, label: phone && key !== 'today' ? label.replace('This ', '') : label }))} />
        <dl className="t69-kpis t83-kpis" aria-label={`Your team, ${pw}`} data-period={period}>
          <div className="t69-ap">
            <dt><DollarSign size={14} aria-hidden="true" />Team AP</dt>
            <dd className="tp-money" data-kpi="ap">{ap(total)}</dd>
          </div>
          <div className="t83-you" data-kpi="rank" data-rank={me?.rank || ''}>
            <dt><Trophy size={14} aria-hidden="true" />Your rank</dt>
            <dd className="tm-mono">{me ? `#${me.rank}` : '–'}<small> of {board.length}</small></dd>
            <span className="t83-you-line" data-testid="t83-you">{youLine(board, period)}{me ? <> · <b className="tp-money">{ap(me.ap)}</b> AP</> : null}</span>
            {me && <small className="t83-next">{nextUp(board)}</small>}
          </div>
          <div data-kpi="oncall"><dt><PhoneCall size={14} aria-hidden="true" />On a call now</dt><dd className="tm-mono">{onCall}<small> of {here.length}</small></dd></div>
        </dl>
      </section>

      <MyEternaCalls load={page.myCalls} />
      <MyRetention />
      <div className="t83-grid">
        <section className="fx-tile t59-sec t59-board" aria-labelledby="t83-board-h" data-tab="board">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t83-board-h">Leaderboard</h2><p>AP {pw}.{!asked && quiet ? ' Nobody has a sale this week yet.' : ''}</p></span></header>
          {board.length === 0 ? <Empty title="Nobody yet" sub="Agents show here once they join." /> : <>
            <div className={`t69-podium is-${stand.stand.length}`} data-podium={stand.stand.length}>
              {stand.stand.map(a => (
                <div key={a.agent_id} className={`t69-step is-${a.rank}${a.you ? ' is-you' : ''}`} data-rank={a.rank} data-you={a.you ? '1' : undefined}>
                  <span className="t69-step-av">{a.rank === 1 && <Crown size={20} aria-hidden="true" className="t69-crown" />}<Avatar name={a.name} id={a.agent_id} /></span>
                  <b className="t69-step-name">{a.name}{a.you && <> <Chip tone="blue">You</Chip></>}{a.whatsapp && <> <Chip tone="mute">WhatsApp</Chip></>}</b>
                  <b className="tp-money t69-step-ap">{ap(a.ap)}</b>
                  <span className="t69-block" aria-label={`Place ${a.rank}`}><b className="tm-mono">{a.rank}</b></span>
                </div>
              ))}
            </div>
            {stand.rest.length > 0 && (
              <ol className="t59-rank t69-rest" start={4}>{stand.rest.map(a => (
                <li key={a.agent_id} data-rank={a.rank} className={a.you ? 'is-you' : undefined} data-you={a.you ? '1' : undefined}>
                  <span className="t59-n tm-mono">{a.rank}</span><Avatar name={a.name} id={a.agent_id} />
                  <span className="tp-grow"><b>{a.name}{a.you && <> <Chip tone="blue">You</Chip></>}{a.whatsapp && <> <Chip tone="mute">WhatsApp</Chip></>}</b></span>
                  <b className="tp-money">{ap(a.ap)}</b>
                </li>
              ))}</ol>
            )}
          </>}
        </section>

        <section className="fx-tile t59-sec t83-wins" aria-labelledby="t83-wins-h" data-tab="wins">
          <header className="fx-tile-h"><span className="tp-grow"><h2 id="t83-wins-h">Team wins</h2><p>Sales on your team, last 30 days.</p></span></header>
          {wins.length === 0 ? <Empty title="No wins yet" sub="The team's sales show here the moment they're submitted, marked Sold or posted in the team WhatsApp." /> : (
            <ul className="tp-list t83-feed">{wins.map((w, i) => (
              <li key={`${w.agent_id}-${w.at}-${i}`} className={w.agent_id === me?.agent_id ? 'is-you' : undefined} data-win>
                <span className="t83-win-ic" aria-hidden="true"><PartyPopper size={15} /></span>
                <span className="tp-grow"><b>{w.name}{w.agent_id === me?.agent_id ? ' (you)' : ''}</b><small>{winWhat(w)}{winFrom(w) ? ` · ${winFrom(w)}` : ''}</small></span>
                <span className="t83-win-r"><b className="tp-money">{w.ap ? ap(w.ap) : 'AP not added'}</b><small>{winWhen(w.at)}</small></span>
              </li>
            ))}</ul>
          )}
        </section>
      </div>

      <section className="fx-tile t59-sec t83-roster" aria-labelledby="t83-roster-h" data-tab="agents">
        <header className="fx-tile-h"><span className="tp-grow"><h2 id="t83-roster-h">Your team</h2><p>{onCall ? `${onCall} on a call right now.` : 'Nobody on a call right now.'}</p></span></header>
        <ul className="t83-people">{roster.map(a => (
          <li key={a.agent_id} data-agent={a.agent_id} data-on-call={a.on_call ? '1' : '0'} className={a.you ? 'is-you' : undefined}>
            <span className="t83-av"><Avatar name={a.name} id={a.agent_id} />{a.on_call && <span className="t83-dot" role="img" aria-label="On a call" title="On a call" />}</span>
            <span className="tp-grow"><b>{a.name}{a.you ? ' (you)' : ''}</b><small>{a.on_call ? 'On a call' : ' '}</small></span>
            <Chip tone={a.leader ? 'blue' : 'mute'}>{leaderWord(a, house) || 'Agent'}</Chip>
          </li>
        ))}</ul>
      </section>
    </div>
  )
}
