import { Link } from 'react-router-dom'
import { Calendar, ContactRound, CreditCard, FolderHeart, GraduationCap, History, LayoutGrid, PanelLeftClose, PanelLeftOpen, PhoneOutgoing, Plus, Radio, Search, Settings, ShieldCheck, Smartphone, Trophy, UserPlus, UsersRound, Wallet } from 'lucide-react'
import { OhvaraMark } from '../../components/ui/OhvaraMark'
import { useLiveSwitch } from '../liveSwitch'
import { useCallSheets } from '../useCallSheet1241'
import { useLeaderLink } from '../useLeaderLink1225'
import { usePayOn } from '../usePay1243'
import { useProducts } from '../useProducts'
import { useRecruitCalls } from '../recruitCalls1211'
import { useTeamPage, useTeamTab } from '../useTeamPage'
import { openAthena35 } from '../useAthena35'
import AthenaMark from '../AthenaMark'
import { useInAgency } from './useAgency'
import { useApps, waitingOn } from './useApps'
import { useBook } from './useBook'
import { useTeamNow } from './useTeamNow'
import { leadCount } from './leadCount'
import { LIVE, TRAINING } from './where'

// P1296 — the left menu: every page by its name. Your own work on top, then Team, then Tools, and at the bottom what's looked at now and then.
// Nothing here is on the bar too, and a line with nothing behind it for this person isn't here. On a phone the same lines are behind Menu.
function N({ to, onClick, icon: Icon, label, on, count = null, good = false, dot = null, k, onPick, ...rest }) {
  const inner = <>{Icon === AthenaMark ? <AthenaMark size={18} /> : <Icon size={18} aria-hidden="true" />}<span>{label}</span>{dot && <i className="nw-dot" aria-label={dot} role="img" />}{count != null && count !== 0 && <i className={`nw-c${good ? ' is-good' : ''}`}>{count}</i>}</>
  const p = { className: `nw-n${on ? ' is-on' : ''}`, 'data-tab': k, 'data-tip': label, ...rest }
  return to ? <Link to={to} aria-current={on ? 'page' : undefined} onClick={onPick} {...p}>{inner}</Link> : <button type="button" onClick={e => { onPick?.(); onClick(e) }} {...p}>{inner}</button>
}

export function Lines({ lit, today, acts, onPick }) {
  const team = useTeamTab(), pay = usePayOn(), book = useBook(), sheets = useCallSheets(), inside = useInAgency(), { has } = useProducts(), sw = useLiveSwitch(), l = k => ({ k, on: lit === k, onPick })
  return <>
    <nav aria-label="Pages">
      <N {...l('overview')} to="/" icon={LayoutGrid} label="Overview" />
      <N {...l('leads')} to="/leads" icon={UsersRound} label="Leads" count={leadCount(today)} dot={today.waiting > 0 ? `${today.waiting} waiting on you` : null} />
      <N {...l('clients')} to="/clients" icon={FolderHeart} label="Clients" count={book.rows.length - book.closed.length} />
      <N {...l('calendar')} to="/calendar" icon={Calendar} label="Calendar" />
      {pay && <N {...l('pay')} to="/pay" icon={Wallet} label="Pay" />}
    </nav>
    {team.visible && <nav aria-label="Team"><p className="nw-lab" aria-hidden="true">Team</p>
      {team.show && <TeamLines l={l} />}
      <N {...l('board')} to={team.show ? '/team?tab=board' : '/team'} icon={Trophy} label="Leaderboard" />
    </nav>}
    <nav aria-label="Tools"><p className="nw-lab" aria-hidden="true">Tools</p>
      <N {...l('activity')} to="/activity" icon={History} label="Activity" />
      {sheets.on && <N {...l('calls')} to="/calls" icon={PhoneOutgoing} label="Call log" />}
      {has('leads') && <N {...l('live')} to={LIVE} icon={Radio} label="Live transfers" count={sw.on ? 'on' : 'off'} good={sw.on} />}
      {inside && <N {...l('carriers')} to="/carriers" icon={ShieldCheck} label="Carriers" />}
      {inside && <N {...l('training')} to={TRAINING} icon={GraduationCap} label="Training" />}
      <N k="athena" onPick={onPick} onClick={() => openAthena35()} icon={AthenaMark} label="Ask Athena" aria-haspopup="dialog" data-act="athena" data-owl="" />
    </nav>
    <nav className="nw-low" aria-label="Your account">
      <N k="app" onPick={onPick} onClick={acts.app} icon={Smartphone} label="Get the app" aria-haspopup="dialog" />
      <N {...l('billing')} to="/billing" icon={CreditCard} label="Billing" />
      <N {...l('settings')} to="/settings" icon={Settings} label="Settings" />
    </nav>
  </>
}
// The same two numbers the pages themselves say: how many are on the team, and how many people who applied wait for you.
function TeamLines({ l }) { const page = useTeamPage(); return page.data ? <Counted page={page} l={l} /> : <TwoLines l={l} house /> }
function Counted({ page, l }) {
  const t = useTeamNow(page), calls = useRecruitCalls(t.house), ll = useLeaderLink(t.tr.on ? t.tr.api : null)
  return <TwoLines l={l} house={t.house} people={t.people.length} waits={waitingOn(useApps(t.rec, calls)) + (ll.link?.asks?.length || 0)} />
}
const TwoLines = ({ l, house, people = null, waits = 0 }) => <>
  <N {...l('agents')} to="/team" icon={ContactRound} label="Agents" count={people} />
  {house && <N {...l('recruit')} to="/team?tab=recruit" icon={UserPlus} label="Recruiting" count={waits} />}
</>

export const FindRow = ({ onSearch, onAdd, over = null, open = null }) => (
  <div className="nw-find-row">
    <button type="button" className="nw-se" aria-label="Search" data-tip="Search  Ctrl K" aria-haspopup="dialog" aria-expanded={open === 'search'} onClick={onSearch} data-act="search"><Search size={16} aria-hidden="true" /><span>Search</span><kbd>Ctrl K</kbd></button>
    <button type="button" className="nw-plus" aria-label="Add" data-tip="Add" aria-haspopup="menu" aria-expanded={open === 'create'} {...over} onClick={onAdd} data-act="create"><Plus size={18} aria-hidden="true" /></button>
  </div>
)
export default function Side({ folded, onFold, lit, today, acts, find }) {
  const Icon = folded ? PanelLeftOpen : PanelLeftClose, say = folded ? 'Show the names' : 'Only the icons'
  return (
    <aside className="nw-rail" aria-label="Menu" data-folded={folded ? 'yes' : 'no'}>
      <div className="nw-brandrow">
        <Link to="/" className="nw-brand" aria-label="Ohvara, to Overview"><OhvaraMark height={26} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /><b>ohvara</b></Link>
        <button type="button" className="nw-fold-b" aria-label={say} data-tip={say} aria-expanded={!folded} onClick={onFold} data-fold><Icon size={17} aria-hidden="true" /></button>
      </div>
      {find}
      <Lines lit={lit} today={today} acts={acts} />
    </aside>
  )
}
