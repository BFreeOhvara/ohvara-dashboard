import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, UNSAFE_LocationContext as Where, Link, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import { Bell, Bug, ChevronRight, CreditCard, HandCoins, LogOut, Menu as MenuIcon, MessageSquare, Moon, Search, Smartphone, Sun } from 'lucide-react'
import { BookCall, GetApp, Help } from '../TemplateFrame'
import { useMyStep } from '../useMyStep1245'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { useTurns } from '../useTurns1300'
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
import Side, { Bird, Me, You } from './Side'
import { useLines } from './useLines'
import { usePage } from './move'
import { useNames } from './useNames'
import { useRings } from './useRings'
import { useToday } from './useToday'
import { lineOf, nameOf, pageOf } from './where'
import { SERVICING } from './switches'

// P1299 — the new version's frame: one soft blue gradient, the menu and the bar on top right on it, and the page on a flat gray sheet (.nw-sheet) that scrolls
// inside itself. On top: where you are, and on the right Athena, Messages, the bell, light or dark, and their own picture (P1302), which opens the same menu
// as who they are at the bottom left. A phone has the logo, Athena, Messages, the bell and their picture on top (light or dark is under it), and Overview,
// Leads, Outreach, Clients and Menu at the bottom; Menu ends with Search. Submit a deal is
// where you see what you sold (Overview, Clients, a sold lead, First sale), in Search, and in Menu on a phone. Everything a button opens is today's own.
const panelIn = s => { const q = new URLSearchParams(s); return q.get('bell') ? 'bell' : q.get('app') ? 'app' : q.get('s') === 'help' ? 'help' : null }
const DOCK = ['overview', 'leads', 'outreach', 'clients']

export default function Frame() {
  const loc = useLocation(), { pathname, search } = loc, outlet = useOutlet(), goTo = useNavigate(), phone = usePhone()
  const [theme, setTheme] = useTheme(), [panel, setPanel] = useState(null), [at, setAt] = useState(null), [helpAsk, setHelpAsk] = useState(null)
  const account = useAccount(), note = useNote(), teamTab = useTeamTab(), sheets = useCallSheets(), deals = useDeals(), { data: threads } = useSampleThreads(), today = useToday(), lines = useLines(today)
  const asks = useTrackerAsks(), bell = useRings(asks.on), names = useNames(asks.on), rings = bell.unread + asks.needs.length + names.asks.length + names.uplines.length + useMyStep().count + useTurns().mine.length // P1300: what's the leader's turn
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
  const dark = theme === 'dark', two = initials(account.name).toUpperCase(), role = roleLabel(teamTab)
  const mine = [
    { key: 'billing', icon: CreditCard, label: 'Billing', to: '/billing' }, { key: 'app', icon: Smartphone, label: 'Get the app', onClick: acts.app },
    phone && { key: 'theme', icon: dark ? Sun : Moon, label: dark ? 'Light mode' : 'Dark mode', onClick: flip }, { key: 'bug', icon: Bug, label: 'Report a problem', onClick: acts.bug },
    { key: 'l1', line: true },
    { key: 'signout', icon: LogOut, label: 'Sign out', danger: true, onClick: signOut },
  ]
  // A phone's Menu: the lines that aren't at the bottom already, in the same three parts.
  const rest = lines.filter(l => !DOCK.includes(l.k)), more = [
    deals.on && { key: 'deal', icon: HandCoins, label: 'Submit a deal', onClick: acts.deal }, deals.on && { key: 'l0', line: true },
    ...rest.flatMap((l, i) => [i > 0 && l.part !== rest[i - 1].part && { key: `l-${l.k}`, line: true }, { key: l.k, icon: l.icon, label: l.label, to: l.to, onClick: l.act ? acts[l.act] : undefined }]),
  ]
  const you = { name: account.name, two, role }

  return (
    <div className={`tp tp-app fx nw is-${page.key === 'activity' ? 'history' : page.key}`} data-page={page.key}>
      {!phone && <Side lines={lines} lit={lit} onSearch={open('search')} searching={panel === 'search'} acts={{ help }} you={<You {...you} aria-expanded={panel === 'menu'} {...point.over('menu', 'above')} onClick={open('menu', 'above')} />} />}
      <div className="nw-rt">
        <header className="nw-top">
          {phone ? <Link to="/" className="nw-brand" aria-label="Ohvara, to Overview"><Bird size={24} /><b>ohvara</b></Link>
            : <nav className="nw-crumb" aria-label="Where you are"><Link to="/">Ohvara</Link><ChevronRight size={15} aria-hidden="true" /><b>{nameOf(page.loc.pathname)}</b></nav>}
          <div className="nw-mine">
            <button type="button" className="nw-ib tp-wig is-athena" aria-label="Ask Athena" data-tip="Ask Athena" aria-haspopup="dialog" {...wig} onClick={e => { wig.onClick(e); openAthena35() }} data-act="athena" data-owl=""><AthenaMark size={28} /></button>
            <NavLink to="/messages" className="nw-ib tp-wig" aria-label="Messages" data-tip="Messages" {...wig}><MessageSquare size={19} aria-hidden="true" />{unread > 0 && <span className="fx-badge">{unread}</span>}</NavLink>
            <button type="button" className="nw-ib tp-wig is-bell" aria-label="Notifications" data-tip="Notifications" aria-haspopup="dialog" aria-expanded={panel === 'bell'} {...wig} onClick={open('bell')} data-act="bell"><Bell size={19} aria-hidden="true" />{rings > 0 && <span className="fx-badge">{rings}</span>}</button>
            {!phone && <button type="button" className="nw-ib tp-wig" aria-label={dark ? 'Light mode' : 'Dark mode'} data-tip={dark ? 'Light mode' : 'Dark mode'} {...wig} onClick={e => { wig.onClick(e); flip() }} data-act="theme">{dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}</button>}
            <Me {...you} aria-expanded={panel === 'menu' || panel === 'mine'} {...(phone ? {} : point.over('mine', 'below'))} onClick={open('mine', phone ? null : 'below')} />
          </div>
        </header>
        <div className="nw-deck">
          <div className="nw-col">
            <OnCall here={reaching} />
            <div className="nw-scroll" ref={box} onScroll={page.onScroll} data-scroller="">
              <div className="nw-sheet"><div className="nw-notes"><SpendFailedBanner /><PayHost /><AgencyDueBanner />{!reaching && <DialerUsageBanner />}</div>
              <Where.Provider value={{ location: page.loc, navigationType: page.how }}><main className={`nw-main tp-main fx-main${page.leaving ? ' is-leaving' : ''}`} key={page.key}>{page.el}</main></Where.Provider></div>
            </div>
          </div>
        </div>
      </div>

      {phone && <nav className="nw-bar" aria-label="Main">
        {DOCK.map(k => lines.find(l => l.k === k)).map(({ k, to, icon: Icon, label, dot }) => <Link key={k} to={to} className={`nw-bt${lit === k && panel !== 'all' ? ' is-on' : ''}`} aria-current={lit === k ? 'page' : undefined} data-tab={k}><Icon size={22} aria-hidden="true" />{label}{dot && <i className="nw-dot" role="img" aria-label={dot} />}</Link>)}
        <button type="button" className={`nw-bt${panel === 'all' || (lit && !DOCK.includes(lit)) ? ' is-on' : ''}`} aria-haspopup="menu" aria-expanded={panel === 'all'} onClick={() => setPanel('all')} data-act="menu"><MenuIcon size={22} aria-hidden="true" />Menu</button>
      </nav>}

      {panel === 'search' && <Find onClose={close} theme={theme} acts={acts} />}
      <Bells open={panel === 'bell'} onClose={close} rings={bell} names={names} />
      <Menu open={panel === 'menu' || panel === 'mine'} onClose={close} at={phone ? null : at} label="Your account" className="is-mine" rows={mine} hover={point.on} head={phone ? <p className="nw-mwho"><i aria-hidden="true">{two}</i><span><b>{account.name}</b><small data-role>{role}</small></span></p> : null} />
      <Menu open={panel === 'all'} onClose={close} label="Menu" className="is-all" rows={more}
        foot={<div className="nw-mfoot"><button type="button" className="fx-mrow" onClick={() => setPanel('search')} data-act="search"><Search size={18} aria-hidden="true" /><span className="tp-grow"><b>Search</b></span></button></div>} />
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
