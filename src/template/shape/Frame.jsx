import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import {
  BadgeCheck, Bell, Bug, CalendarPlus, CircleDollarSign, CircleHelp, CreditCard, FilePenLine, Files, Home, LogOut, MessageSquare, Moon, NotebookPen, Phone, Plus, Search, Settings, ShieldCheck, ShieldPlus, Smartphone, Sun, Upload, UserPlus, Users,
} from 'lucide-react'
import { BookCall, GetApp, Help } from '../TemplateFrame'
import { useMyStep } from '../useMyStep1245'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { useTheme } from '../../hooks/useTheme'
import { isSearchKey } from '../../lib/searchKey'
import { armEntrance, visibilityGate } from '../../adminshell/entrance'
import { OhvaraMark } from '../../components/ui/OhvaraMark'
import { useSampleThreads } from '../data'
import { useAccount, useNote, initials } from '../kit'
import { avatarHue } from '../avatarHue'
import { wig, still, usePageSwap } from '../motion'
import { usePhone } from '../m/phone'
import { useTeamTab } from '../useTeamPage'
import { usePayOn } from '../usePay1243'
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
import { openAthena35 } from '../useAthena35'
import AthenaMark from '../AthenaMark'
import { beside } from './beside'
import { useHoverMenu } from './useHoverMenu'
import { Menu } from './ui'
import Bells from './Bell'
import Find from './Find'
import { useInAgency } from './useAgency'
import { useNames } from './useNames'
import { useRings } from './useRings'
import { useToday } from './useToday'
import { CALL, TABS, leadsPlace, pageOf, tabOf } from './where'
import { SERVICING } from './switches'

// P1293 — the new version's frame. A computer: your pages on top, what you use all day on the left (Search, +, Call, Athena), and yours on the
// right (messages, the bell, your picture). A phone: your pages in one row on top and those same four at the bottom, so nothing is in two
// places. What was on the rail or was its own tab is under your picture (Billing, Settings, Help, the phone app, light or dark) or in the
// bell (Activity). Everything a button opens here is today's own drawer.
const panelIn = s => { const q = new URLSearchParams(s); return q.get('bell') ? 'bell' : q.get('app') ? 'app' : q.get('s') === 'help' ? 'help' : null }

export default function Frame() {
  const loc = useLocation(), { pathname, search } = loc, outlet = useOutlet(), goTo = useNavigate(), phone = usePhone()
  const [theme, setTheme] = useTheme(), [panel, setPanel] = useState(null), [at, setAt] = useState(null), [helpAsk, setHelpAsk] = useState(null)
  const account = useAccount(), note = useNote(), teamTab = useTeamTab(), leader = teamTab.show, payOn = usePayOn(), sheets = useCallSheets(), deals = useDeals()
  const { data: threads } = useSampleThreads(), today = useToday()
  const asks = useTrackerAsks(), bell = useRings(asks.on), names = useNames(asks.on), rings = bell.unread + asks.needs.length + names.asks.length + useMyStep().count, inside = useInAgency()
  const unread = threads.reduce((n, t) => n + t.unread, 0), page = usePageSwap(pageOf(pathname), outlet), lit = tabOf(pathname, leader)
  const tabs = TABS.filter(t => (!t.leader || leader) && (t.key !== 'pay' || payOn))
  const calling = pageOf(pathname) === 'leads' && leadsPlace(search).call

  // ?bell=1, ?app=1 and ?s=help open their panel, then leave the address (alerts and emails use them).
  const linked = panelIn(search), byLink = linked ? loc.key : null, [rung, setRung] = useState(null)
  if (byLink && rung !== byLink) { setRung(byLink); setPanel(linked) }
  useEffect(() => {
    if (!panelIn(search)) return
    const q = new URLSearchParams(search); q.delete('bell'); q.delete('app'); q.delete('s')
    goTo(`${pathname}?${q}`, { replace: true, state: loc.state })
  }, [pathname, search, loc.state, goTo])

  const hide = useCallback(() => { setPanel(null); setHelpAsk(null) }, []), show = useCallback((which, side, el) => { setAt(beside({ currentTarget: el }, side, side === 'right' ? 420 : 0)); setPanel(which) }, [])
  const point = useHoverMenu({ show, hide }), { keep } = point, close = useCallback(() => { keep(); hide() }, [keep, hide])
  const open = (which, side) => e => { wig.onClick(e); setAt(side ? beside(e, side, side === 'right' ? 420 : 0) : null); if (point.on) { keep(); setPanel(which); return } setPanel(p => (p === which ? null : which)) }
  useEffect(() => {
    const onKey = e => { if (isSearchKey(e)) { e.preventDefault(); setPanel(p => (p === 'search' ? null : 'search')) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The page's entrance, the same one as today: only once it's really painting, never with reduced motion.
  const appRef = useRef(null)
  useLayoutEffect(() => {
    const el = appRef.current; if (!el) return undefined
    let stop = () => {}
    const raf = requestAnimationFrame(() => { el.classList.add('is-anim'); stop = armEntrance(el, { still: still(), rootClass: 'fx-settled' }) })
    const onVis = visibilityGate(el)
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); stop(); document.removeEventListener('visibilitychange', onVis) }
  }, [page.key])
  useEffect(() => { window.scrollTo(0, 0) }, [page.key])

  const flip = () => setTheme(theme === 'dark' ? 'light' : 'dark'), help = () => { setHelpAsk(null); setPanel('help') }, signOut = () => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))
  const acts = {
    import: () => setPanel('import'), addlead: () => setPanel('addlead'), book: () => setPanel('book'), theme: flip, app: () => setPanel('app'), bug: () => setPanel('bug'), bell: () => setPanel('bell'), live: () => { setAt(null); setPanel('live') },
    help: e => { setHelpAsk(e?.ask || null); setPanel('help') }, signout: signOut,
    ...(SERVICING ? { client: () => setPanel('client') } : null), ...(canInvite(teamTab) ? { invite: () => setPanel('invite') } : null),
    ...(sheets.on ? { sheet: () => sheets.store.open({ came: 'new' }), quick: () => sheets.store.quickly(), sheets: () => sheets.store.list() } : null),
    ...(deals.on ? { deal: () => deals.store.open(), deals: () => goTo('/clients?show=waiting') } : null),
  }
  // The + is everything you make, in the order people make it.
  const adds = [
    deals.on && { key: 'deal', icon: CircleDollarSign, label: 'Submit a deal', sub: 'A sale you closed', onClick: acts.deal },
    { key: 'addlead', icon: UserPlus, label: 'Add a lead', sub: 'One person, by hand', onClick: acts.addlead },
    { key: 'import', icon: Upload, label: 'Import leads', sub: 'A list from a file or a sheet', onClick: acts.import },
    { key: 'book', icon: CalendarPlus, label: 'Book a call', sub: 'On your calendar', onClick: acts.book },
    sheets.on && { key: 'l1', line: true },
    sheets.on && { key: 'sheet', icon: FilePenLine, label: 'New call sheet', sub: 'Fill it in while you’re on the phone', onClick: acts.sheet },
    sheets.on && { key: 'quick', icon: NotebookPen, label: 'Quick log', sub: 'A call that went nowhere', onClick: acts.quick },
    sheets.on && { key: 'sheets', icon: Files, label: 'Your call sheets', sub: 'Everyone you’ve talked to', onClick: acts.sheets },
    (canInvite(teamTab) || SERVICING) && { key: 'l2', line: true },
    canInvite(teamTab) && { key: 'invite', icon: Users, label: 'Invite an agent', sub: 'To join your team', onClick: acts.invite },
    SERVICING && { key: 'client', icon: ShieldPlus, label: 'Add a client', sub: 'A policy you already have, for servicing', onClick: acts.client },
  ]
  const mine = [
    inside && { key: 'carriers', icon: BadgeCheck, label: 'Your carriers', to: '/carriers' },
    { key: 'Billing', icon: CreditCard, label: 'Billing', to: '/billing' }, { key: 'Settings', icon: Settings, label: 'Settings', to: '/settings' }, { key: 'Help', icon: CircleHelp, label: 'Help', onClick: help },
    { key: 'app', icon: Smartphone, label: 'Get the phone app', onClick: acts.app }, { key: 'theme', icon: theme === 'dark' ? Sun : Moon, label: theme === 'dark' ? 'Light mode' : 'Dark mode', onClick: flip },
    { key: 'l1', line: true }, { key: 'signup', icon: ShieldCheck, label: 'Sign-up preview', to: '/signup' }, { key: 'welcome', icon: Home, label: 'Welcome preview', to: '/welcome' }, { key: 'bug', icon: Bug, label: 'Report a problem', onClick: acts.bug },
    { key: 'l2', line: true }, { key: 'signout', icon: LogOut, label: 'Sign out', danger: true, onClick: signOut },
  ]
  const face = `av-${avatarHue(account.name, account.id)}`, two = initials(account.name).toUpperCase()
  const who = <header className="fx-menu-h"><span className={`fx-av ${face}`}>{two}</span><span className="tp-grow"><b>{account.name}</b><small data-role>{roleLabel(teamTab)}</small></span></header>

  const right = (
    <div className="nw-mine">
      <NavLink to="/messages" className="nw-ib tp-wig" aria-label="Messages" data-tip="Messages" {...wig}><MessageSquare size={18} aria-hidden="true" />{unread > 0 && <span className="fx-badge">{unread}</span>}</NavLink>
      <button type="button" className="nw-ib tp-wig is-bell" aria-label="Notifications" data-tip="Notifications" aria-haspopup="dialog" aria-expanded={panel === 'bell'} {...wig} onClick={open('bell')}><Bell size={18} aria-hidden="true" />{rings > 0 && <span className="fx-badge">{rings}</span>}</button>
      <button type="button" className={`nw-me tp-wig ${face}`} aria-label={`Your menu, ${account.name}`} aria-haspopup="menu" aria-expanded={panel === 'menu'} {...point.over('menu', 'under')} onClick={open('menu', 'under')}>{two}</button>
    </div>
  )
  const four = useMemo(() => [['search', 'Search', Search], ['create', 'Add', Plus], ['call', 'Call', Phone], ['athena', 'Athena', null]], [])
  const act = (key, side) => (key === 'search' ? open('search') : key === 'create' ? open('create', side) : e => { wig.onClick(e); openAthena35() })
  const tip = { search: 'Search  Ctrl K', create: 'Add', call: 'Call', athena: 'Athena' }
  const cell = (cls, side, size) => ([key, label, Icon]) => {
    const inner = <>{Icon ? <Icon size={size} aria-hidden="true" /> : <AthenaMark size={size + 1} />}<span>{label}</span></>
    if (key === 'call') return <Link key={key} to={CALL} className={`${cls} tp-wig${calling ? ' is-on' : ''}`} aria-label={label} data-tip={tip[key]} data-act={key} {...wig}>{inner}</Link>
    return <button key={key} type="button" className={`${cls} tp-wig`} aria-label={label} data-tip={tip[key]} data-act={key} aria-haspopup={key === 'create' ? 'menu' : 'dialog'} aria-expanded={panel === key} {...(key === 'create' ? point.over('create', 'right') : wig)} onClick={act(key, side)} {...(key === 'athena' ? { 'data-owl': '' } : null)}>{inner}</button>
  }

  return (
    <div className={`tp tp-app fx nw is-${page.key}`} ref={appRef} data-page={page.key}>
      <div className="tp-sky" aria-hidden="true"><i /><i /><i /></div>
      <header className="nw-top">
        <Link to="/" className="nw-brand" aria-label="Ohvara, to Overview"><OhvaraMark height={phone ? 26 : 28} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /><b>ohvara</b></Link>
        <nav className="nw-nav" aria-label="Pages" style={{ '--n': tabs.length }}>
          {tabs.map(t => <Link key={t.key} to={t.to} className={lit === t.key ? 'is-on' : ''} aria-current={lit === t.key ? 'page' : undefined} data-tab={t.key}>{t.label}{t.key === 'leads' && today.waiting > 0 && <i className="nw-dot" aria-label={`${today.waiting} waiting on you`} />}</Link>)}
        </nav>
        {right}
      </header>

      {!phone && <aside className="nw-rail" aria-label="All day">{four.map(cell('nw-ri', 'right', 19))}</aside>}

      <div className="nw-col">
        <SpendFailedBanner /><PayHost /><AgencyDueBanner />{pageOf(pathname) !== 'leads' && <DialerUsageBanner />}
        <main className={`nw-main tp-main fx-main${page.leaving ? ' is-leaving' : ''}`} key={page.key}>{page.el}</main>
      </div>

      {phone && <nav className="nw-bar" aria-label="All day">{four.map(cell('nw-bt', null, 21))}</nav>}

      {panel === 'search' && <Find onClose={close} theme={theme} acts={acts} />}
      <Bells open={panel === 'bell'} onClose={close} rings={bell} names={names} />
      <Menu open={panel === 'create'} onClose={close} at={at} label="Add" className="is-add" rows={adds} hover={point.on} />
      <Menu open={panel === 'menu'} onClose={close} at={at} label="Your account" className="is-mine" head={who} rows={mine} hover={point.on} />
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
