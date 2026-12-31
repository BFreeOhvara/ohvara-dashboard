import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, UNSAFE_LocationContext as Where, Link, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import { Bell, Bug, CircleHelp, CreditCard, LogOut, Menu as MenuIcon, MessageSquare, Moon, Plus, Search, Settings, Smartphone, Sun } from 'lucide-react'
import { OhvaraMark } from '../../components/ui/OhvaraMark'
import { BookCall, GetApp, Help } from '../TemplateFrame'
import { useMyStep } from '../useMyStep1245'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { useTheme } from '../../hooks/useTheme'
import { isSearchKey } from '../../lib/searchKey'
import { useSampleThreads } from '../data'
import { useAccount, useNote, initials } from '../kit'
import { wig } from '../motion'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { roleLabel, canInvite } from '../roleLabel1166'
import { useCallSheets } from '../useCallSheet1241'
import { useDeals } from '../useDeals1282'
import { ReactivateDrawer } from '../Reactivate'
import { InviteAgentDrawer } from '../InviteAgent1166'
import { AddClients } from '../AddClients891'
import { ReportBug } from '../ReportBug'
import { LiveSwitchMenu } from '../LiveToggle'
import { SpendFailedBanner } from '../SpendFailed'
import { PayHost } from '../PayWindow'
import { AgencyDueBanner } from '../Agency1131'
import { DialerUsageBanner } from '../Dialer'
import { AthenaHost } from '../Athena1224'
import Athena1235 from '../Athena1235'
import AthenaMark from '../AthenaMark'
import { openAthena35 } from '../useAthena35'
import { beside } from './beside'
import { useHoverMenu } from './useHoverMenu'
import { Menu } from './ui'
import Bells from './Bell'
import Find from './Find'
import OnCall from './OnCall'
import Side from './Side'
import { useLines } from './useLines'
import { usePage } from './move'
import { useNames } from './useNames'
import { useRings } from './useRings'
import { useToday } from './useToday'
import { lineOf, pageOf } from './where'
import { SERVICING } from './switches'

// P1298 — the new version's frame: the menu and the bar on top are one piece with one blue in it, and the page is a sheet of paper lying on it, with
// a second sheet's edge behind. Only what's on the sheet scrolls. On top, on the right: Athena, Messages, the bell, your picture and Submit a deal,
// nothing else. A phone has the logo and the same five on top, and Overview, Leads, Outreach, Clients and Menu at the bottom. Everything a button
// opens is today's own drawer.
const panelIn = s => { const q = new URLSearchParams(s); return q.get('bell') ? 'bell' : q.get('app') ? 'app' : q.get('s') === 'help' ? 'help' : null }
const DOCK = ['overview', 'leads', 'outreach', 'clients']

export default function Frame() {
  const loc = useLocation(), { pathname, search } = loc, outlet = useOutlet(), goTo = useNavigate(), phone = usePhone()
  const [theme, setTheme] = useTheme(), [panel, setPanel] = useState(null), [at, setAt] = useState(null), [helpAsk, setHelpAsk] = useState(null)
  const account = useAccount(), note = useNote(), teamTab = useTeamTab(), sheets = useCallSheets(), deals = useDeals(), { data: threads } = useSampleThreads(), today = useToday(), lines = useLines(today)
  const asks = useTrackerAsks(), bell = useRings(asks.on), names = useNames(asks.on), rings = bell.unread + asks.needs.length + names.asks.length + useMyStep().count
  const unread = threads.reduce((n, t) => n + t.unread, 0), box = useRef(null), page = usePage(pageOf(pathname), outlet, box), lit = lineOf(pathname), reaching = page.key === 'outreach'

  // ?bell=1, ?app=1 and ?s=help open their panel, then leave the address (alerts and emails use them).
  const linked = panelIn(search), byLink = linked ? loc.key : null, [rung, setRung] = useState(null)
  if (byLink && rung !== byLink) { setRung(byLink); setPanel(linked) }
  useEffect(() => {
    if (!panelIn(search)) return
    const q = new URLSearchParams(search); q.delete('bell'); q.delete('app'); q.delete('s')
    goTo(`${pathname}?${q}`, { replace: true, state: loc.state })
  }, [pathname, search, loc.state, goTo])

  const hide = useCallback(() => { setPanel(null); setHelpAsk(null) }, []), show = useCallback((which, side, el) => { setAt(beside({ currentTarget: el }, side)); setPanel(which) }, [])
  const point = useHoverMenu({ show, hide }), { keep } = point, close = useCallback(() => { keep(); hide() }, [keep, hide])
  const open = (which, side) => e => { wig.onClick(e); setAt(side ? beside(e, side) : null); if (point.on) { keep(); setPanel(which); return } setPanel(p => (p === which ? null : which)) }
  useEffect(() => {
    const onKey = e => { if (isSearchKey(e)) { e.preventDefault(); setPanel(p => (p === 'search' ? null : 'search')) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const flip = () => setTheme(theme === 'dark' ? 'light' : 'dark'), help = () => { setHelpAsk(null); setPanel('help') }, signOut = () => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))
  const acts = {
    import: () => setPanel('import'), addlead: () => setPanel('addlead'), book: () => setPanel('book'), theme: flip, app: () => setPanel('app'), bug: () => setPanel('bug'), bell: () => setPanel('bell'), live: () => { setAt(null); setPanel('live') },
    help: e => { setHelpAsk(e?.ask || null); setPanel('help') }, signout: signOut,
    ...(SERVICING ? { client: () => setPanel('client') } : null), ...(canInvite(teamTab) ? { invite: () => setPanel('invite') } : null),
    ...(sheets.on ? { sheet: () => sheets.store.open({ came: 'new' }), quick: () => sheets.store.quickly(), sheets: () => sheets.store.list() } : null),
    ...(deals.on ? { deal: () => deals.store.open(), deals: () => goTo('/clients?show=waiting') } : null),
  }
  const dark = theme === 'dark', two = initials(account.name).toUpperCase()
  const who = <header className="fx-menu-h"><span className="fx-av nw-av">{two}</span><span className="tp-grow"><b>{account.name}</b><small data-role>{roleLabel(teamTab)}</small></span></header>
  const mine = [
    { key: 'settings', icon: Settings, label: 'Settings', to: '/settings' }, { key: 'billing', icon: CreditCard, label: 'Billing', to: '/billing' }, { key: 'app', icon: Smartphone, label: 'Get the app', onClick: acts.app },
    { key: 'l1', line: true },
    { key: 'help', icon: CircleHelp, label: 'Help', onClick: help }, { key: 'theme', icon: dark ? Sun : Moon, label: dark ? 'Light mode' : 'Dark mode', onClick: flip }, { key: 'bug', icon: Bug, label: 'Report a problem', onClick: acts.bug },
    { key: 'l2', line: true },
    { key: 'signout', icon: LogOut, label: 'Sign out', danger: true, onClick: signOut },
  ]
  const more = [{ key: 'search', icon: Search, label: 'Search', sub: 'A person, a page or a question', onClick: () => setTimeout(() => setPanel('search'), 0) }, ...lines.filter(l => !DOCK.includes(l.k)).map(l => ({ key: l.k, icon: l.icon, label: l.label, to: l.to, on: lit === l.k }))]

  return (
    <div className={`tp tp-app fx nw is-${page.key === 'activity' ? 'history' : page.key}`} data-page={page.key}>
      {!phone && <Side lines={lines} lit={lit} onSearch={open('search')} searching={panel === 'search'} />}
      <div className="nw-rt">
        <header className="nw-top">
          {phone && <Link to="/" className="nw-brand" aria-label="Ohvara, to Overview"><OhvaraMark height={24} back="currentColor" front="var(--nl-mark)" className="fx-mark" /></Link>}
          <div className="nw-mine">
            <button type="button" className="nw-ib tp-wig is-athena" aria-label="Ask Athena" data-tip="Ask Athena" aria-haspopup="dialog" {...wig} onClick={e => { wig.onClick(e); openAthena35() }} data-act="athena" data-owl=""><AthenaMark size={24} /></button>
            <NavLink to="/messages" className="nw-ib tp-wig" aria-label="Messages" data-tip="Messages" {...wig}><MessageSquare size={19} aria-hidden="true" />{unread > 0 && <span className="fx-badge">{unread}</span>}</NavLink>
            <button type="button" className="nw-ib tp-wig is-bell" aria-label="Notifications" data-tip="Notifications" aria-haspopup="dialog" aria-expanded={panel === 'bell'} {...wig} onClick={open('bell')} data-act="bell"><Bell size={19} aria-hidden="true" />{rings > 0 && <span className="fx-badge">{rings}</span>}</button>
            <button type="button" className="nw-me tp-wig" aria-label={`Your menu, ${account.name}`} aria-haspopup="menu" aria-expanded={panel === 'menu'} {...point.over('menu', 'under')} onClick={open('menu', 'under')} data-act="me">{two}</button>
            {deals.on && <button type="button" className="nw-deal" onClick={acts.deal} aria-label="Submit a deal" data-submit-deal><Plus size={phone ? 21 : 17} aria-hidden="true" />{!phone && 'Submit a deal'}</button>}
          </div>
        </header>
        <div className="nw-deck">
          <div className="nw-col">
            <OnCall here={reaching} />
            <div className="nw-scroll" ref={box} onScroll={page.onScroll} data-scroller="">
              <div className="nw-notes"><SpendFailedBanner /><PayHost /><AgencyDueBanner />{!reaching && <DialerUsageBanner />}</div>
              <Where.Provider value={{ location: page.loc, navigationType: page.how }}><main className={`nw-main tp-main fx-main${page.leaving ? ' is-leaving' : ''}`} key={page.key}>{page.el}</main></Where.Provider>
            </div>
          </div>
        </div>
      </div>

      {phone && <nav className="nw-bar" aria-label="Main">
        {lines.filter(l => DOCK.includes(l.k)).map(({ k, to, icon: Icon, label, dot }) => <Link key={k} to={to} className={`nw-bt${lit === k && panel !== 'all' ? ' is-on' : ''}`} aria-current={lit === k ? 'page' : undefined} data-tab={k}><Icon size={22} aria-hidden="true" />{label}{dot && <i className="nw-dot" role="img" aria-label={dot} />}</Link>)}
        <button type="button" className={`nw-bt${panel === 'all' || (lit && !DOCK.includes(lit)) ? ' is-on' : ''}`} aria-haspopup="menu" aria-expanded={panel === 'all'} onClick={() => setPanel('all')} data-act="menu"><MenuIcon size={22} aria-hidden="true" />Menu</button>
      </nav>}

      {panel === 'search' && <Find onClose={close} theme={theme} acts={acts} />}
      <Bells open={panel === 'bell'} onClose={close} rings={bell} names={names} />
      <Menu open={panel === 'menu'} onClose={close} at={at} label="Your account" className="is-mine" head={who} rows={mine} hover={point.on} />
      <Menu open={panel === 'all'} onClose={close} label="Menu" className="is-all" rows={more} />
      <BookCall open={panel === 'book'} onClose={close} />
      <LiveSwitchMenu open={panel === 'live'} onClose={close} at={at} />
      <ReactivateDrawer open={panel === 'import' || panel === 'addlead'} one={panel === 'addlead'} onClose={close} />
      {canInvite(teamTab) && <InviteAgentDrawer open={panel === 'invite'} onClose={close} />}
      {SERVICING && <AddClients open={panel === 'client'} onClose={close} />}
      <GetApp open={panel === 'app'} onClose={close} />
      <Help open={panel === 'help'} onClose={close} onBug={() => setPanel('bug')} answers ask={helpAsk} />
      <ReportBug open={panel === 'bug'} onClose={close} role="Agent" />
      <AthenaHost /><Athena1235 acts={acts} />
    </div>
  )
}
