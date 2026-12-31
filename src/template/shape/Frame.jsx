import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import { Bell, Bug, CalendarPlus, ChevronLeft, ChevronRight, CircleDollarSign, CircleHelp, FilePenLine, Files, FolderHeart, LayoutGrid, LogOut, Menu as MenuIcon, MessageSquare, Moon, NotebookPen, Phone, ShieldPlus, Sun, Upload, UserPlus, Users, UsersRound, X } from 'lucide-react'
import { BookCall, GetApp, Help } from '../TemplateFrame'
import { useMyStep } from '../useMyStep1245'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { useTheme } from '../../hooks/useTheme'
import { isSearchKey } from '../../lib/searchKey'
import { armEntrance, visibilityGate } from '../../adminshell/entrance'
import { useDialerSide, useSampleSettings, useSampleThreads } from '../data'
import { DEFAULT_TIMEZONE } from '../../lib/timezones.js'
import { clockParts, useTick } from '../clockTime'
import { useAccount, useNote, initials } from '../kit'
import { avatarHue } from '../avatarHue'
import { wig, still, usePageSwap } from '../motion'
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
import { beside } from './beside'
import { useHoverMenu } from './useHoverMenu'
import { Menu } from './ui'
import Bells from './Bell'
import Find from './Find'
import Side, { FindRow, Lines } from './Side'
import { askToCall } from './callNow'
import { useNames } from './useNames'
import { useRings } from './useRings'
import { useToday } from './useToday'
import { CALL, leadsPlace, lineOf, nameOf, pageOf } from './where'
import { SERVICING } from './switches'

// P1296 — the new version's frame. A computer: every page by its name on the left (Side.jsx), one bar on top (back and forward, where you are,
// the time, Help, Messages, the bell, light or dark, your picture and Start calling), and the page on one panel. A phone: the page's name, Messages
// and the bell on top; Overview, Leads, Call, Clients and Menu at the bottom. Nothing is in two of those places. Everything a button opens is
// today's own drawer.
let picked = null   // folded or not, once somebody says so. Forgotten on a reload
const small = () => window.matchMedia('(max-width: 1279.98px)').matches
const panelIn = s => { const q = new URLSearchParams(s); return q.get('bell') ? 'bell' : q.get('app') ? 'app' : q.get('s') === 'help' ? 'help' : null }

export default function Frame() {
  const loc = useLocation(), { pathname, search } = loc, outlet = useOutlet(), goTo = useNavigate(), phone = usePhone()
  const [theme, setTheme] = useTheme(), [panel, setPanel] = useState(null), [at, setAt] = useState(null), [helpAsk, setHelpAsk] = useState(null)
  const account = useAccount(), note = useNote(), teamTab = useTeamTab(), leader = teamTab.show, sheets = useCallSheets(), deals = useDeals()
  const { data: threads } = useSampleThreads(), today = useToday()
  const asks = useTrackerAsks(), bell = useRings(asks.on), names = useNames(asks.on), rings = bell.unread + asks.needs.length + names.asks.length + useMyStep().count
  const unread = threads.reduce((n, t) => n + t.unread, 0), page = usePageSwap(pageOf(pathname), outlet), lit = lineOf(pathname, search, leader), here = nameOf(pathname, search, leader)
  const [narrow, setNarrow] = useState(small), [, again] = useState(0), folded = picked ?? narrow, fold = () => { picked = !folded; again(n => n + 1) }
  useEffect(() => { const m = window.matchMedia('(max-width: 1279.98px)'), on = () => setNarrow(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on) }, [])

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
    { key: 'bug', icon: Bug, label: 'Report a problem', onClick: acts.bug }, { key: 'signout', icon: LogOut, label: 'Sign out', danger: true, onClick: signOut },
  ]
  const face = `av-${avatarHue(account.name, account.id)}`, two = initials(account.name).toUpperCase()
  const who = <header className="fx-menu-h"><span className={`fx-av ${face}`}>{two}</span><span className="tp-grow"><b>{account.name}</b><small data-role>{roleLabel(teamTab)}</small></span></header>

  const dark = theme === 'dark', Lamp = dark ? Sun : Moon, lamp = dark ? 'Light mode' : 'Dark mode', back = backFrom(pathname, search, leader)
  const messages = <NavLink to="/messages" className="nw-ib tp-wig" aria-label="Messages" data-tip="Messages" {...wig}><MessageSquare size={18} aria-hidden="true" />{unread > 0 && <span className="fx-badge">{unread}</span>}</NavLink>
  const ringer = <button type="button" className="nw-ib tp-wig is-bell" aria-label="Notifications" data-tip="Notifications" aria-haspopup="dialog" aria-expanded={panel === 'bell'} {...wig} onClick={open('bell')}><Bell size={18} aria-hidden="true" />{rings > 0 && <span className="fx-badge">{rings}</span>}</button>
  const bar = ([k, to, label, Icon]) => <Link key={k} to={to} className={`nw-bt${lit === k && panel !== 'all' ? ' is-on' : ''}`} aria-current={lit === k ? 'page' : undefined} data-tab={k}><Icon size={22} aria-hidden="true" />{label}{k === 'leads' && today.waiting > 0 && <i className="nw-dot" role="img" aria-label={`${today.waiting} waiting on you`} />}</Link>

  return (
    <div className={`tp tp-app fx nw is-${page.key}${!phone && folded ? ' is-folded' : ''}`} ref={appRef} data-page={page.key}>
      {!phone && <Side folded={folded} onFold={fold} lit={lit} today={today} acts={acts} find={<FindRow onSearch={open('search')} onAdd={open('create', 'right')} over={point.over('create', 'right')} open={panel} />} />}
      <div className="nw-rt">
        <header className="nw-top">
          {phone ? <>
            {back && <Link to={back} className="nw-back-m" aria-label="Back"><ChevronLeft size={22} aria-hidden="true" /></Link>}
            <span className="nw-top-t" aria-hidden="true">{here}</span>
            <div className="nw-mine">{messages}{ringer}</div>
          </> : <>
            <BackForward />
            <nav className="nw-crumb" aria-label="Where you are"><Link to="/">Ohvara</Link><ChevronRight size={14} aria-hidden="true" /><b aria-current="page">{here}</b></nav>
            <div className="nw-mine">
              <TheTime />
              <button type="button" className="nw-ib tp-wig" aria-label="Help" data-tip="Help" aria-haspopup="dialog" aria-expanded={panel === 'help'} {...wig} onClick={help} data-act="help"><CircleHelp size={18} aria-hidden="true" /></button>
              {messages}{ringer}
              <button type="button" className="nw-ib tp-wig" aria-label={lamp} data-tip={lamp} {...wig} onClick={flip} data-act="theme"><Lamp size={18} aria-hidden="true" /></button>
              <button type="button" className={`nw-me tp-wig ${face}`} aria-label={`Your menu, ${account.name}`} aria-haspopup="menu" aria-expanded={panel === 'menu'} {...point.over('menu', 'under')} onClick={open('menu', 'under')}>{two}</button>
              <StartCalling className="nw-call" />
            </div>
          </>}
        </header>
        <div className="nw-col">
          <SpendFailedBanner /><PayHost /><AgencyDueBanner />{pageOf(pathname) !== 'leads' && <DialerUsageBanner />}
          <main className={`nw-main tp-main fx-main${page.leaving ? ' is-leaving' : ''}`} key={page.key}>{page.el}</main>
        </div>
      </div>

      {phone && <nav className="nw-bar" aria-label="Main">
        {[['overview', '/', 'Overview', LayoutGrid], ['leads', '/leads', 'Leads', UsersRound]].map(bar)}
        <StartCalling className="nw-bt nw-call" round />
        {[['clients', '/clients', 'Clients', FolderHeart]].map(bar)}
        <button type="button" className={`nw-bt${panel === 'all' || !['overview', 'leads', 'clients'].includes(lit) ? ' is-on' : ''}`} aria-haspopup="dialog" aria-expanded={panel === 'all'} onClick={() => setPanel('all')} data-act="menu"><MenuIcon size={22} aria-hidden="true" />Menu</button>
      </nav>}
      {phone && panel === 'all' && createPortal(
        <div className="tp tp-app-over fx nw" role="dialog" aria-modal="true" aria-label="Menu"><div className="nw-sheet" ref={focusFirst}>
          <header className="nw-sheet-h"><span className={`nw-me ${face}`} aria-hidden="true">{two}</span><span><b>{account.name}</b><small>{roleLabel(teamTab)}</small></span><button type="button" className="nw-ib" aria-label="Close menu" onClick={close}><X size={22} aria-hidden="true" /></button></header>
          <FindRow onSearch={() => setPanel('search')} onAdd={() => setPanel('create')} open={panel} />
          {/* what's made most, one tap less than behind + */}
          <div className="nw-sheet-two">{[deals.on && ['deal', CircleDollarSign, 'Submit a deal'], ['book', CalendarPlus, 'Book a call']].filter(Boolean).map(([k, Icon, label]) => <button key={k} type="button" className="tp-btn ov-ghost" onClick={() => { close(); acts[k]() }} data-make={k}><Icon size={18} aria-hidden="true" />{label}</button>)}</div>
          <Lines lit={lit} today={today} acts={acts} onPick={close} />
          <nav className="nw-low" aria-label="More">
            {[['help', CircleHelp, 'Help', help], ['theme', Lamp, lamp, flip], ['bug', Bug, 'Report a problem', acts.bug], ['signout', LogOut, 'Sign out', signOut]].map(([k, Icon, label, go]) => <button key={k} type="button" className="nw-n" data-act={k} onClick={() => { close(); go() }}><Icon size={20} aria-hidden="true" /><span>{label}</span></button>)}
          </nav>
        </div></div>, document.body)}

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

// On a phone a page that belongs to another one has the way back on top.
function backFrom(path, search, leader) {
  if (/^\/clients\/./.test(path)) return '/clients'
  const q = new URLSearchParams(search)
  if (pageOf(path) === 'team' && leader && (q.get('person') || ['retention', 'pays'].includes(q.get('tab')))) return '/team'
  return null
}
const focusFirst = el => el?.querySelector('button.nw-ib')?.focus({ preventScroll: true })

function BackForward() {
  const go = useNavigate(), { key } = useLocation(), i = window.history.state?.idx ?? 0, far = useRef(i)
  const [ends, setEnds] = useState([i > 0, false])
  useLayoutEffect(() => { const now = window.history.state?.idx ?? 0; far.current = Math.max(far.current, now); setEnds([now > 0, now < far.current]) }, [key])
  return <>
    <button type="button" className="nw-sq" aria-label="Back" data-tip="Back" disabled={!ends[0]} onClick={() => go(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
    <button type="button" className="nw-sq" aria-label="Forward" data-tip="Forward" disabled={!ends[1]} onClick={() => go(1)}><ChevronRight size={18} aria-hidden="true" /></button>
  </>
}
function TheTime() {
  const { data: s } = useSampleSettings(), c = clockParts(useTick(5000), s?.timeZone || DEFAULT_TIMEZONE)
  return <time className="nw-time" title={c.zone}>{c.hm} {c.ampm}</time>
}
// The one blue button. While a call is on it says so and goes to it.
function StartCalling({ className, round = false }) {
  const { data: d } = useDialerSide().useDialer(), { pathname, search } = useLocation(), on = !!d?.session, here = pageOf(pathname) === 'leads' && leadsPlace(search).call
  return <Link to={CALL} replace={here} className={`${className}${on ? ' is-live' : ''}`} aria-label={on ? 'Go to your call' : 'Start calling'} onClick={() => { if (!on) askToCall() }} data-act="call" data-start-calling><Phone size={round ? 26 : 17} aria-hidden="true" />{!round && (on ? 'On a call' : 'Start calling')}</Link>
}
