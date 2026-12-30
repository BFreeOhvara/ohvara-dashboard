import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import {
  Home, Users, Headset, PhoneIncoming, BookUser, Landmark, Settings, Search, Bell, Sun, Moon, MessageSquare, ChevronRight, LogOut,
  Ellipsis, CircleHelp, Mail, Keyboard, UserPlus, Shuffle, Bug, History, TriangleAlert, Wallet, CalendarDays, CalendarOff,
  ShieldCheck, CircleDollarSign, CheckCircle2, Radio, Copy, Plus, Rocket, BadgeCheck, Hourglass,
  Scale, Smartphone, Megaphone, ShieldPlus, ImagePlus, UserCog,
} from 'lucide-react'
import { AddClientDrawer } from './AddClient1129'
import { useTheme } from '../hooks/useTheme'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import { inviteToError, useIsOwner, ROLE_WORD, roleOptions } from './owner'
import { Drawer, Field, Seg, PillTabs, useAccount, useNote, initials } from '../template/kit'
import ViewToggle from '../template/ViewToggle'
import { ReportBug } from '../template/ReportBug'
import { GetApp } from '../template/TemplateFrame'
import { avatarHue } from '../template/avatarHue'
import { wig, still, CountUp, RollTitle, usePageSwap, usd, useExit, useKeep } from '../template/motion'
import { armEntrance } from './entrance'
import { visibilityGate } from './entrance'
import AdminFind from './AdminFind'
import { OhvaraMark } from '../components/ui/OhvaraMark'
import { isSearchKey } from '../lib/searchKey'
import { SUPPORT_EMAIL } from '../components/auth/authUtils'
import {
  useAdmDay, useAdmAgents, useAdmVas, useAdmLeads, useAdmClients, useAdmSettings, useAdmMoney, useAdmActions,
  useAdmInvites, useAdmPeriod, useAdmSetup, useAdmSource,
} from './data'
import MoreBelow from '../template/MoreBelow'
import { ap, ADM_TABS, ADM_LABELS, admPageOf, admTitleOf } from './paths'
import { useMyPayOn } from './useMyPay1284'
import { STAGE_WORD } from './words'
import '../template/glass.css'
import '../template/flow.css'
import '../template/palette.css'
import './admin.css'
import './p906.css'
import './p913.css'
import '../template/shell914.css'
import './p914.css'
import './p934.css'
import { useMessagesToggle } from '../template/msgToggle'
import { UnmatchedAlert, RouteLeadDrawer } from './screens/Unmatched913'
import { DeskBell } from '../components/notifications/DeskBell'
import { TheyTellUs } from '../components/shared/TheyTellUs'
import { useBell } from '../hooks/useBell'
import '@fontsource/urbanist/500.css'
import '@fontsource/urbanist/600.css'
import '@fontsource/urbanist/700.css'

// P849 — the Admin frame, built from the agent and VA shells (TemplateFrame, FulFrame): glass pill tabs up top, the
// floating rail of actions, the rolling title with three headline numbers, a live clock with its time zone, the photo
// backdrop, light and dark. Same pieces (template kit, motion, Palette, flow.css), imported and never edited; admin
// content. Sample info only (./data), at /preview/admin and the real admin URLs. P867: there is no partner view; every
// admin is a full admin (decision Q12).
const ICONS = { overview: Home, agents: Users, setup: Rocket, team: Headset, leads: PhoneIncoming, clients: BookUser, billing: Landmark }
const money = usd()

// P1023: the bell is notifications only (Brayden's list for admins). P913's unmatched-lead alert stays on top (it's a
// lead waiting for an agent, not a notification type).
function BellDrawer({ open, onClose, onRoute }) {
  return <DeskBell role="admin" open={open} onClose={onClose} extra={<UnmatchedAlert onOpen={onRoute} />} emptyLine="New agents ready, failed payments, VA strikes and bug reports show here." />
}

// Add someone: an agent or a Fulfillment person, by email, by text, or a link to copy. No admin from here (as today).
// P1129: the + menu opens it for one role (Invite an agent / a VA / an admin), titled for that role and with no role
// switch, so the label says exactly what it does. Settings › People opens it with the role switch (Add someone).
const ROLE_TITLE = { agent: 'Invite an agent', fulfillment: 'Invite a VA', admin: 'Invite an admin' }
const ROLE_SUB = {
  agent: 'They get a link to set a password and make their account.',
  fulfillment: 'They get a link to set a password and land on the Fulfillment side.',
  admin: 'They get a link to set a password and land on the admin side, with every page and permission you have.',
}

export function AddSomeone({ open, onClose, role: fixed = null }) {
  const { invite } = useAdmActions()
  const { data: settings } = useAdmSettings()
  const note = useNote()
  const owner = useIsOwner()
  const [role, setRole] = useState('fulfillment') // P1004: Agent, Fulfillment, or Admin (owner only)
  const [via, setVia] = useState('email')
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const real = useAdmSource() === 'real'
  const keep = useKeep(open)
  if (!keep) return null
  const textOff = !settings.switches.invite_sms_live
  const toErr = inviteToError(via, to)
  const ready = name.trim().length > 1 && (via === 'link' || (to.trim().length > 4 && !toErr))
  const want = fixed || role
  const r = want === 'admin' && !owner ? 'fulfillment' : want
  const send = () => {
    invite({ name: name.trim(), role: r, via, to: via === 'link' ? 'Link copied' : to.trim() })
    // Real: the link path copies and says so itself (admRealData); email and text say they're on the way.
    if (real) { if (via !== 'link') note(`Sending ${name.trim()}'s ${ROLE_WORD[r].toLowerCase()} invite…`) } else note((via === 'link' ? `Invite link for ${name.trim()} copied (sample)` : `Invite sent to ${name.trim()} (sample: nothing was sent)`))
    setName(''); setTo(''); onClose()
  }
  return (
    <Drawer open={open} center onClose={onClose} title={fixed ? ROLE_TITLE[r] : 'Add someone'} sub={ROLE_SUB[r]}
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!ready} onClick={send}>{via === 'link' ? <Copy size={16} /> : <UserPlus size={16} />}{via === 'link' ? 'Copy the link' : 'Send invite'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      {!fixed && <div className="tp-field"><span>Role</span>
        <Seg label="Role" role="radiogroup" value={r} onChange={setRole} options={roleOptions(owner)} />
      </div>}
      <Field label="Full name"><input value={name} onChange={e => setName(e.target.value)} placeholder="First and last name" /></Field>
      <div className="tp-field"><span>Send it by</span>
        <Seg label="Send by" role="radiogroup" value={via} onChange={setVia} options={[{ key: 'email', label: 'Email' }, { key: 'text', label: 'Text', title: textOff ? 'Invite by text is off in Settings' : undefined }, { key: 'link', label: 'Copy a link' }]} />
        {via === 'text' && textOff && <small>Invite by text is off in Settings, so this would go as a link to copy.</small>}
      </div>
      {via !== 'link' && <Field label={via === 'email' ? 'Email' : 'Mobile number'}><input type={via === 'email' ? 'email' : 'tel'} value={to} onChange={e => setTo(e.target.value)} placeholder={via === 'email' ? 'name@example.com' : '(555) 555-0100'} /></Field>}
      {via !== 'link' && toErr && <small role="alert" style={{ color: 'var(--sh-coral)' }}>{toErr}</small>}
      {r === 'agent' && <TheyTellUs real={real} />}
      <p className="tp-sub">{r === 'admin' ? 'An admin can do everything you can, except invite another admin. The link works once and lasts 7 days.' : r === 'agent' ? 'Most agents sign up and pay on their own; an invited agent shows on Setup once they’ve paid.' : 'The link works once and lasts 7 days.'}</p>
    </Drawer>
  )
}

// P1129 (Brayden: "a + button like the agent one"): quick adds, each label saying exactly what it does. Beside the
// rail on a desktop, a bottom sheet on a phone (the agent side's CreateMenu look, flow.css fx-cmenu).
function CreateMenu({ open, onClose, at, pick }) {
  const owner = useIsOwner()
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  const [shown, leaving] = useExit(open, 200)
  if (!shown) return null
  const row = (k, Icon, label, sub) => <button type="button" role="menuitem" className="fx-mrow" onClick={() => pick(k)}><Icon size={17} aria-hidden="true" /><span className="tp-grow"><b>{label}</b><small>{sub}</small></span></button>
  return (
    <div className={`tp fx-layer fx-menu-layer${leaving ? ' is-leaving' : ''}`} role="presentation">
      <button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close menu" tabIndex={-1} onClick={onClose} />
      <section className="fx-menu fx-cmenu" role="menu" aria-label="Add" style={at || undefined}>
        <p className="fx-cmenu-h">Add</p>
        {row('invite-agent', UserPlus, 'Invite an agent', 'A link to set a password and sign up')}
        {row('invite-va', Headset, 'Invite a VA', 'A login for the Fulfillment side')}
        {owner && row('invite-admin', UserCog, 'Invite an admin', 'Every page and permission you have')}
        <i className="fx-mline" />
        {row('client', ShieldPlus, 'Add a client', 'A policy an agent already has, for servicing')}
        {row('creative', ImagePlus, 'Upload a creative', 'A new ad image and its text, for the library')}
      </section>
    </div>
  )
}

function Help({ open, onClose, onBug }) {
  const keep = useKeep(open)
  if (!keep) return null
  return (
    <Drawer open={open} center onClose={onClose} title="Help and support" sub="Where things live on the admin side.">
      <ul className="tp-list">
        {/* P876: Report a bug, the same pop-up in all three portals (ReportBug) */}
        <li><button type="button" className="fx-mrow" onClick={() => { onClose(); onBug() }}><Bug size={17} aria-hidden="true" /><span className="tp-grow"><b>Report a bug</b><small>Something broken in the admin side</small></span><ChevronRight size={15} aria-hidden="true" /></button></li>
        <li><Link to={ap('bugs')} className="fx-mrow" onClick={onClose}><Bug size={17} aria-hidden="true" /><span className="tp-grow"><b>Bug reports</b><small>What agents, VAs and admins sent from Help and support</small></span><ChevronRight size={15} aria-hidden="true" /></Link></li>
        <li><Link to={`${ap('settings')}?tab=audit`} className="fx-mrow" onClick={onClose}><History size={17} aria-hidden="true" /><span className="tp-grow"><b>Audit log</b><small>Every admin action, newest first</small></span><ChevronRight size={15} aria-hidden="true" /></Link></li>
        <li><a href={`mailto:${SUPPORT_EMAIL}`} className="fx-mrow"><Mail size={17} aria-hidden="true" /><span className="tp-grow"><b>Support mailbox</b><small>{SUPPORT_EMAIL}</small></span><ChevronRight size={15} aria-hidden="true" /></a></li>
        <li className="fx-mrow"><Keyboard size={17} aria-hidden="true" /><span className="tp-grow"><b>Search anything</b><small>Press Ctrl K (Cmd K on a Mac)</small></span></li>
      </ul>
    </Drawer>
  )
}

// The avatar menu: theme, account pages, sign out (P919: no way back to the old admin pages).
function AccountMenu({ open, onClose, theme, setTheme, onApp }) {
  const account = useAccount()
  const note = useNote()
  const owner = useIsOwner(), pay = useMyPayOn()
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  const [shown, leaving] = useExit(open, 200)
  if (!shown) return null
  const name = account.name
  // P1166 (Brayden, Dec 12): every role's menu in one order: name + role · Dark mode · (Billing = Revenue) · Get the phone
  // app · Help · Settings · Sign out. Admin's own rows (the phone/desktop view, Messages) sit above Get the phone app;
  // Settings is always right above Sign out.
  const links = [['billing', 'Revenue', Landmark], ...(pay ? [['pay', 'Pay', CircleDollarSign]] : []), ['messages', 'Messages', MessageSquare]] // Pay: the owner's own (P1284)
  const go = ([k, label, Icon]) => <Link key={k} to={ap(k)} className="fx-mrow" data-row={label} onClick={onClose}><Icon size={17} aria-hidden="true" /><b className="tp-grow">{label}</b><ChevronRight size={15} aria-hidden="true" /></Link>
  return (
    <div className={`tp fx-layer fx-menu-layer${leaving ? ' is-leaving' : ''}`} role="presentation">
      <button type="button" className="fx-scrim is-clear tp-bare" aria-label="Close menu" tabIndex={-1} onClick={onClose} />
      <section className="fx-menu" role="dialog" aria-label="Your account">
        <header className="fx-menu-h"><span className={`fx-av av-${avatarHue(name)}`}>{initials(name).toUpperCase()}</span><span className="tp-grow"><b>{name}</b><small data-role>{owner ? 'Admin · owner' : 'Admin'}</small></span></header>
        <button type="button" className="fx-mrow" data-row="theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}<b className="tp-grow">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</b></button>
        <ViewToggle />
        <i className="fx-mline" />
        {links.map(go)}
        {/* P1001: Get the phone app, as the agent and VA menus have it */}
        <button type="button" className="fx-mrow" data-row="app" onClick={() => { onClose(); onApp() }}><Smartphone size={17} aria-hidden="true" /><b className="tp-grow">Get the phone app</b></button>
        {go(['settings', 'Settings', Settings])}
        <i className="fx-mline" />
        <button type="button" className="fx-mrow is-danger" data-row="signout" onClick={() => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))}><LogOut size={17} aria-hidden="true" /><b className="tp-grow">Sign out</b></button>
      </section>
    </div>
  )
}

// Three headline numbers beside the title: what an admin checks first on that page.
function useHeadStats(page) {
  const { data: day } = useAdmDay()
  const { data: agents } = useAdmAgents()
  const { data: vas } = useAdmVas()
  const { data: clients } = useAdmClients()
  const { data: m } = useAdmMoney()
  const { data: invites } = useAdmInvites()
  const { data: wk } = useAdmPeriod('week')
  const { data: pipe } = useAdmSetup()
  const { data: settings } = useAdmSettings()
  const S = (icon, n, label, extra = {}) => ({ icon, n, label, ...extra })
  const route = day.unassigned.length
  const att = clients.filter(c => c.stage === 'needs_attention').length
  return {
    overview: [S(ShieldCheck, day.payingAgents, 'paying agents', { chip: [`${day.onDuty.length} on duty`, 'up'] }), S(Headset, day.onShift.length, 'VAs on shift today'), S(CircleDollarSign, m.total, 'revenue this week', { fmt: money, chip: [`${money(m.lastWeek)} last week`, 'blue'] })],
    agents: [S(Users, agents.length, 'agents', { chip: invites.some(i => i.role === 'agent') ? [`${invites.filter(i => i.role === 'agent').length} invites out`.replace(/^1 invites/, '1 invite'), 'blue'] : null }), S(Radio, agents.filter(a => a.active).length, 'taking transfers'), S(TriangleAlert, agents.filter(a => a.billing.status === 'past_due').length, 'past due', { chip: agents.some(a => a.billing.status === 'past_due') ? ['See who', 'warn'] : null })],
    setup: [S(Rocket, pipe.filter(c => c.stage !== 'live').length, 'getting set up'), S(Hourglass, pipe.filter(c => c.stage === 'checks').length, 'on launch checks', { chip: pipe.some(c => c.paused) ? [`${pipe.filter(c => c.paused).length} paused`, 'warn'] : null }), S(BadgeCheck, pipe.filter(c => c.stage === 'live').length, 'live this week')],
    team: [S(Headset, day.onShift.length, 'on shift today'), S(CalendarOff, settings.daysOffPerMonth ?? 3, 'days off a month each'), S(Wallet, vas.reduce((t, v) => t + v.week.verified + v.week.checking, 0), 'VA pay this week', { fmt: money })],
    leads: [S(PhoneIncoming, day.week.in, 'leads this week'), S(Shuffle, route, 'not matched', { chip: route ? ['Pick an agent', 'warn'] : null }), S(CheckCircle2, day.week.sold, 'sold this week')],
    clients: [S(BookUser, clients.length, 'clients'), S(TriangleAlert, att, 'need attention', { chip: att ? ['See who', 'warn'] : null }), S(CalendarDays, clients.reduce((n, c) => n + c.steps.length, 0), 'servicing steps open')],
    billing: [S(CircleDollarSign, wk.inTotal, 'brought in this week', { fmt: money }), S(Wallet, wk.profit, 'profit this week', { fmt: money }), S(TriangleAlert, m.failed.length, 'failed payments', { chip: m.failed.length ? ['Follow up', 'warn'] : null })],
    settings: [S(Users, agents.length + vas.length, 'people with a login'), S(Bug, day.openBugs, 'open bug reports')],
  }[page] || []
}

export default function AdminFrame() {
  const { pathname, search } = useLocation()
  const outlet = useOutlet()
  const source = useAdmSource()
  const isTest = useIsTestAccount() // P929: no sample line on test accounts
  const [theme, setTheme] = useTheme()
  const [panel, setPanel] = useState(null)
  const account = useAccount()
  const active = admPageOf(pathname)
  const page = usePageSwap(active || 'overview', outlet)
  const layout = page.key
  const title = admTitleOf(layout)
  const stats = useHeadStats(layout)
  const { data: day } = useAdmDay()
  const bell = useBell('admin').unread
  const { data: agents } = useAdmAgents()
  const { data: vas } = useAdmVas()
  const { data: leads } = useAdmLeads()
  const { data: clients } = useAdmClients()
  const close = useCallback(() => setPanel(null), [])
  const navigate = useNavigate()
  // The + menu opens beside the rail button on a desktop (a bottom sheet on a phone), as on the agent side.
  const [menuAt, setMenuAt] = useState(null)
  const openCreate = e => {
    wig.onClick(e)
    const r = e.currentTarget.getBoundingClientRect()
    setMenuAt(window.innerWidth >= 1000 ? { left: `${Math.round(r.right + 14)}px`, top: `${Math.round(Math.max(12, Math.min(r.top - 8, window.innerHeight - 380)))}px` } : null)
    setPanel(p => (p === 'create' ? null : 'create'))
  }
  const pickCreate = k => {
    if (k === 'creative') { setPanel(null); navigate(`${ap('ads')}?tab=creatives&add=1`); return }
    setPanel(k)
  }
  const open = which => e => { wig.onClick(e); setPanel(which) }
  // P914: the avatar toggles its menu (a second click closes it, with the menu's close animation), as on the agent side
  const toggleMenu = e => { wig.onClick(e); setPanel(p => (p === 'menu' ? null : 'menu')) }
  const menuOn = panel === 'menu'
  // P914: the top-right Messages icon shows selected while Messages is open; a second click goes back to Overview
  // with the same page swap as a nav tab.
  const msg = useMessagesToggle(active === 'messages', ap('overview'))
  const flipTheme = e => { wig.onClick(e); setTheme(theme === 'dark' ? 'light' : 'dark') }
  const tabs = ADM_TABS
  const calTo = `${ap('team')}?tab=calendar`
  const calOn = active === 'team' && /[?&]tab=calendar/.test(search)
  const tabCount = { leads: day.unassigned.length, billing: day.failed.length }

  const rows = useMemo(() => ({
    clients: [
      ...clients.map(c => ({ id: `c-${c.id}`, name: c.name, sub: `${c.agent}'s client · ${c.carrier}`, hay: `${c.name} ${c.phone} ${c.agent} ${c.policy} ${c.carrier}`, go: () => ap('clients', c.id) })),
      ...agents.map(a => ({ id: `a-${a.id}`, name: a.name, sub: `Agent · ${a.city}, ${a.state}`, hay: `${a.name} ${a.email} ${a.phone} agent`, go: () => ap('agents', a.id) })),
      ...vas.map(v => ({ id: `v-${v.id}`, name: v.name, sub: 'Fulfillment', hay: `${v.name} ${v.email} ${v.phone} fulfillment va`, go: () => ap('team', v.id) })),
    ],
    leads: leads.map(l => ({ id: `l-${l.id}`, name: l.name, sub: `${l.agent_id ? STAGE_WORD[l.stage] : 'Not matched'} · ${l.agent || 'no agent'}`, hay: `${l.name} ${l.phone} ${l.city} ${l.agent || ''}`, go: () => ap('leads', l.id) })),
  }), [clients, agents, vas, leads])
  // P1171: what search's action rows run here (the + menu's adds and the rail's drawers), once search has closed.
  const findActs = {
    'invite-agent': () => setPanel('invite-agent'),
    'invite-va': () => setPanel('invite-va'),
    'invite-admin': () => setPanel('invite-admin'),
    client: () => setPanel('client'),
    theme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    app: () => setPanel('app'),
    help: () => setPanel('help'),
    bug: () => setPanel('bug'),
    bell: () => setPanel('bell'),
    ...(account.signOut ? { signout: () => account.signOut() } : null),
  }

  const appRef = useRef(null)
  useLayoutEffect(() => {
    const el = appRef.current
    if (!el) return undefined
    let stop = () => {}
    // P859: motion starts on the first painted frame, then gets SETTLE_MS to really run; if it has not, the page
    // shows at rest (.is-settled). Under reduced motion it shows at once. The body never waits on an animation.
    const raf = requestAnimationFrame(() => { el.classList.add('is-anim'); stop = armEntrance(el, { still: still() }) })
    const onVis = visibilityGate(el) // P917: back from another tab, the motion comes back
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); stop(); document.removeEventListener('visibilitychange', onVis) }
  }, [layout])

  useEffect(() => () => document.documentElement.classList.remove('adm-settled'), [])

  useEffect(() => {
    const onKey = e => { if (isSearchKey(e)) { e.preventDefault(); setPanel(p => (p === 'search' ? null : 'search')) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const tops = (
    <>
      <NavLink to={ap('messages')} className={`fx-ib tp-wig${msg.closing ? ' is-closing' : ''}`} aria-label={active === 'messages' ? 'Close Messages' : 'Messages'} {...wig} onClick={e => { wig.onClick?.(e); msg.onClick(e) }}><MessageSquare size={18} />{day.unread > 0 && <span className="fx-badge">{day.unread}</span>}</NavLink>
      <button type="button" className="fx-ib tp-wig is-bell" aria-label="Notifications" {...wig} onClick={open('bell')}><Bell size={18} />{bell > 0 && <span className="fx-badge">{Math.min(9, bell)}</span>}</button>
    </>
  )
  const me = account.name

  return (
    <div className={`tp tp-app fx adm is-${layout}`} ref={appRef}>
      <div className="tp-sky" aria-hidden="true"><i /><i /><i /></div>

      <header className={`tp-phone-top fx-ptop${menuOn ? ' is-menu' : ''}`}>
        <Link to={ap('overview')} className="fx-brand" aria-label="Ohvara home"><OhvaraMark height={28} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /></Link>
        <span className="tp-grow" />
        {tops}
        <button type="button" className={`fx-me tp-wig av-${avatarHue(me)}`} aria-label="Menu" aria-haspopup="dialog" aria-expanded={menuOn} {...wig} onClick={toggleMenu}>{initials(me).toUpperCase()}</button>
      </header>

      <Link to={ap('overview')} className="fx-brand fx-brand-page" aria-label="Ohvara home"><OhvaraMark height={30} back="var(--ov-mark-back)" front="var(--ov-mark-front)" className="fx-mark" /><b>ohvara</b></Link>
      <header className={`tp-top fx-top${menuOn ? ' is-menu' : ''}`}>
        <span className="fx-top-gap" aria-hidden="true" />
        <PillTabs as="nav" label="Pages" className="tp-tabs fx-tabs adm-tabs" itemClass="tp-tab fx-tab" value={tabs.some(([k]) => k === active) ? active : null} persistKey="adm-tabs"
          items={tabs.map(([k, label]) => ({ key: k, to: ap(k), label, extra: tabCount[k] > 0 ? <span className="fx-tb is-circle" aria-label={`${tabCount[k]} waiting`}>{tabCount[k]}</span> : null }))} />
        <div className="fx-tr">
          {tops}
          <button type="button" className={`tp-me fx-me tp-wig av-${avatarHue(me)}`} aria-label={`Your account, ${me}`} aria-haspopup="dialog" aria-expanded={menuOn} {...wig} onClick={toggleMenu}>{initials(me).toUpperCase()}</button>
        </div>
      </header>

      <aside className="tp-rail fx-rail" aria-label="Actions">
        <button type="button" className="tp-ri fx-ri tp-wig" aria-label="Search (Ctrl K)" data-tip="Search  Ctrl K" {...wig} onClick={open('search')}><Search size={20} /></button>
        <i className="fx-hair" />
        {/* P1129: a real + (Invite an agent / a VA / an admin, Add a client, Upload a creative) instead of the old VA-only button. */}
        <button type="button" className="fx-ri fx-rplus tp-wig" aria-label="Add" aria-haspopup="menu" aria-expanded={panel === 'create'} data-tip="Add" {...wig} onClick={openCreate}><Plus size={20} /></button>
        {/* P934: no Route a lead here; a real unmatched lead is routed from its notification (RouteLeadDrawer). */}
        {/* P964: the calendar shortcut: the same calendar the To-dos Calendar button opens. */}
        <Link to={calTo} className={`fx-ri tp-wig${calOn ? ' active' : ''}`} aria-label="Calendar" data-tip="Calendar" {...wig}><CalendarDays size={18} /></Link>
        <i className="fx-hair" />
        <NavLink to={ap('messages')} className="fx-ri tp-wig" aria-label="Messages" data-tip="Messages" {...wig}><MessageSquare size={18} />{day.unread > 0 && <span className="fx-badge">{day.unread}</span>}</NavLink>
        <i className="fx-hair" />
        {/* P1129 (Brayden: too many buttons): Ads holds Creatives (a tab), Agents holds Agent teams, Fulfillment holds the
            Kinward numbers (Phone lines); Bug reports opens from Help and the bell; Get the phone app is in the avatar menu. */}
        <NavLink to={ap('ads')} className="fx-ri tp-wig" aria-label="Ads" data-tip="Ads and creatives" {...wig}><Megaphone size={18} /></NavLink>
        <NavLink to={ap('activity')} className="fx-ri tp-wig" aria-label="Activity" data-tip="Activity" {...wig}><History size={18} /></NavLink>
        <NavLink to={ap('compliance')} className="fx-ri tp-wig" aria-label="Compliance" data-tip="Compliance" {...wig}><Scale size={18} /></NavLink>
        <i className="fx-hair" />
        <button type="button" className="fx-ri tp-wig" aria-label="Help and support" aria-expanded={panel === 'help'} data-tip="Help and support" {...wig} onClick={open('help')}><CircleHelp size={18} /></button>
        <NavLink to={ap('settings')} className="fx-ri tp-wig" aria-label="Settings" data-tip="Settings" {...wig}><Settings size={18} /></NavLink>
        <button type="button" className="fx-ri tp-wig" aria-label="Switch theme" data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'} {...wig} onClick={flipTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
      </aside>

      <div className="tp-col fx-col">
        <div className={`tp-head fx-head${page.leaving ? ' is-leaving' : ''}${layout === 'messages' ? ' is-quiet' : ''}`} key={`h-${page.key}`}>
          <RollTitle lines={title} />
          {stats.length > 0 && layout !== 'messages' && (
            <ul className="fx-kpis" aria-label={`${title} at a glance`}>
              {stats.map(s => (
                <li key={s.label}>
                  <span className="fx-kpi-ic"><s.icon size={17} aria-hidden="true" /></span>
                  <span className="fx-kpi-t">
                    <b className={s.fmt ? 'tp-money' : 'tp-num'}><CountUp value={s.n} format={s.fmt} /></b>
                    <span>{s.label}{s.chip && <i className={`fx-delta is-${s.chip[1]}`}>{s.chip[0]}</i>}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {/* P964: the live clock moved down to the Overview's Live status line (screens/Overview.jsx) */}
        </div>

        <main className={`tp-main fx-main adm-main${page.leaving ? ' is-leaving' : ''}`} key={page.key}>
          {page.el}
          {!isTest && source === 'sample' && <p className="tp-foot">Sample info. Changes reset when you reload.</p>}
        </main>
      </div>

      <nav className="tp-bar fx-bar" aria-label="Pages">
        {['overview', 'leads'].map(k => { const I = ICONS[k]; return <Link key={k} to={ap(k)} className={`fx-btab${active === k ? ' is-on' : ''}`}><I size={20} aria-hidden="true" />{ADM_LABELS[k]}</Link> })}
        <button type="button" className="fx-btab is-plus" aria-label="Add" aria-haspopup="menu" aria-expanded={panel === 'create'} onClick={openCreate}><span className="fx-bplus"><Plus size={22} aria-hidden="true" /></span>Add</button>
        <Link to={ap('team')} className={`fx-btab${active === 'team' ? ' is-on' : ''}`}><Headset size={20} aria-hidden="true" />Team</Link>
        <button type="button" className="fx-btab" aria-label="More" aria-expanded={menuOn} onClick={toggleMenu}><Ellipsis size={20} aria-hidden="true" />More</button>
      </nav>

      {/* P1171: pages and tabs, actions, the week's numbers, then people */}
      {panel === 'search' && <AdminFind onClose={close} acts={findActs} rows={rows} theme={theme} />}
      <BellDrawer open={panel === 'bell'} onClose={close} onRoute={() => setPanel('route')} />
      <CreateMenu open={panel === 'create'} onClose={close} at={menuAt} pick={pickCreate} />
      <AddSomeone open={panel === 'invite-agent'} role="agent" onClose={close} />
      <AddSomeone open={panel === 'invite-va'} role="fulfillment" onClose={close} />
      <AddSomeone open={panel === 'invite-admin'} role="admin" onClose={close} />
      <AddClientDrawer open={panel === 'client'} onClose={close} />
      <RouteLeadDrawer open={panel === 'route'} onClose={close} />
      <Help open={panel === 'help'} onClose={close} onBug={() => setPanel('bug')} />
      <ReportBug open={panel === 'bug'} onClose={close} role="Admin" />
      <AccountMenu open={panel === 'menu'} onClose={close} theme={theme} setTheme={setTheme} onApp={() => setPanel('app')} />
      <GetApp open={panel === 'app'} onClose={close} />
      <MoreBelow page={layout} />
    </div>
  )
}
