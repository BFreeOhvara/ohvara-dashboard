import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CreditCard, History, Settings, MessageSquare, Smartphone, CircleHelp, LogOut, ChevronRight, Sun, Moon, Trash2, ShieldCheck, Home, Globe, FileUp } from 'lucide-react'
import { useTheme } from '../../hooks/useTheme'
import { useSampleBilling, useSampleSettings, useSampleActivity, useSampleActions, useSampleThreads } from '../data'
import { useAccount, useNote, initials } from '../kit'
import { avatarHue } from '../avatarHue'
import { SpendSliders } from '../PlanBuilder'
import { LiveSwitchPanel } from '../LiveToggle'
import ViewToggle from '../ViewToggle'
import { dailyTotal, openSlotsPerWeek, spendOk, planOf, bandOf } from '../spendPlan'
import { usd } from '../motion'
import { paths, isTemplateAddress } from '../paths'
import { GetApp, Help } from '../TemplateFrame'
import { ReportBug } from '../ReportBug'
import { Sheet } from './Sheet'
import { mp } from './mpaths'
import { isNativeApp } from '../../lib/native'
import { NATIVE_BILLING_TEXT } from '../../components/native/NativeBillingNote'
import { useProducts } from '../useProducts'
import { AppAbout } from '../../components/native/AppAbout'
import { useTeamTab } from '../useTeamPage'
import { roleLabel } from '../roleLabel1166'
import { UsersRound } from 'lucide-react'
import { label as productsLabel } from '../../lib/products.js'

// P908 — More on a phone: you, live-transfer status, then stacked rows for Billing, Activity and Settings (their full
// pages, with a back arrow), Messages, Submit, the app, help, sign out and delete. Rows 64 px.
function MoreRow({ to, icon: Icon, label, sub, right, onClick, danger }) {
  const inner = <><span className="mx-row-ic"><Icon size={19} aria-hidden="true" /></span><span className="tp-grow"><b>{label}</b>{sub && <small>{sub}</small>}</span>{right}<ChevronRight size={18} className="mx-chev" aria-hidden="true" /></>
  const cls = `mx-row is-link${danger ? ' is-danger' : ''}`
  if (to) return <li><Link to={to} className={cls}>{inner}</Link></li>
  return <li><button type="button" className={cls} onClick={onClick}>{inner}</button></li>
}

export default function MMore() {
  const account = useAccount()
  const native = isNativeApp()
  const [theme, setTheme] = useTheme()
  const { data: b } = useSampleBilling()
  const teamTab = useTeamTab()   // P1159: the Team tab (Team Leaders of our team, agency owners)
  const { data: s } = useSampleSettings()
  const { data: act } = useSampleActivity()
  const { data: threads } = useSampleThreads()
  const note = useNote()
  const money = usd()
  const [panel, setPanel] = useState(null)
  const close = () => setPanel(null)
  const DeleteDialog = account.DeleteDialog
  const unread = threads.reduce((n, t) => n + t.unread, 0)
  const days = s.hours?.days?.length
  // P955: without Leads there's no plan by spend, nightly charge or live transfers to show here.
  const { picked, has, serve } = useProducts()
  const leads = has('leads')
  return (
    <div className="mx-page">
      <section className="mx-card mx-me-card">
        <span className={`mx-me is-big av-${avatarHue(account.name)}`} aria-hidden="true">{initials(account.name).toUpperCase()}</span>
        <span className="tp-grow"><b>{account.name}</b><small>{roleLabel(teamTab)}</small></span>
        <button type="button" className="mx-ib is-soft" aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}</button>
      </section>

      {/* P1288: real or sample, only for an account that only looks */}
      <ViewToggle phone />

      {/* P1126: the live-transfer switch, in place (not a link to Settings) */}
      <section className="mx-card"><LiveSwitchPanel /></section>

      {/* P1165: Team first (on the desktop it sits between Clients and Calendar); the pages that aren't account rows */}
      <ul className="mx-stack">
        {teamTab.visible && <MoreRow to={paths.team()} icon={UsersRound} label="Team" sub={teamTab.show ? 'Your agents, live calls and leaderboard' : 'Leaderboard, team wins and your rank'} />}
        <MoreRow to={paths.messages()} icon={MessageSquare} label="Messages" sub="You and our team" right={unread > 0 ? <span className="mx-count">{unread}</span> : null} />
        {serve && <MoreRow to={paths.submit()} icon={FileUp} label="Submit a policy" sub="A sale for servicing" />}
      </ul>
      {/* P1166 (Brayden, Dec 12): the account rows in every role's order: Billing · Activity · Get the phone app · Help ·
          Settings, then Sign out (Dark mode is the button on the card above) */}
      <ul className="mx-stack" data-list="account">
        <MoreRow to={mp.billing()} icon={CreditCard} label="Billing" sub={native ? NATIVE_BILLING_TEXT : leads ? `${money(dailyTotal(b.spend))} a day · next charge ${money(b.nightNow.tonight.total)} ${b.nightly.at.toLowerCase()}` : `Your products: ${productsLabel(picked)}`} />
        <MoreRow to={mp.activity()} icon={History} label="Activity" sub={act[0] ? `${act[0].who}: ${act[0].text}` : 'Everything our team did for you'} />
        {!native && <MoreRow icon={Smartphone} label="Get the phone app" sub="Alerts the moment a lead comes in" onClick={() => setPanel('app')} />}
        <MoreRow icon={CircleHelp} label="Help and support" sub="Message Ohvara support, or report a bug" onClick={() => setPanel('help')} />
        <MoreRow to={mp.settings()} icon={Settings} label="Settings" sub={s.hours ? `${s.hours.start} to ${s.hours.end}${days ? ` · ${days} days` : ''}` : 'Your hours, alerts and account'} />
      </ul>
      {isTemplateAddress() && (
        <ul className="mx-stack">
          <MoreRow to={paths.signup()} icon={ShieldCheck} label="Sign-up preview" />
          <MoreRow to={paths.welcome()} icon={Home} label="Setup preview" />
          <MoreRow to={paths.deedstone()} icon={Globe} label="What a lead sees" />
        </ul>
      )}
      <ul className="mx-stack">
        <MoreRow icon={LogOut} label="Sign out" onClick={() => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))} />
        <MoreRow icon={Trash2} label="Delete my account" danger onClick={() => (DeleteDialog ? setPanel('delete') : note('Delete my account works once you sign in for real'))} />
      </ul>

      <AppAbout style={{ margin: '4px 8px 12px' }} />

      <GetApp open={panel === 'app'} onClose={close} />
      <Help open={panel === 'help'} onClose={close} onBug={() => setPanel('bug')} />
      <ReportBug open={panel === 'bug'} onClose={close} role="Agent" />
      {panel === 'delete' && DeleteDialog && <DeleteDialog onClose={close} />}
    </div>
  )
}

// The daily lead spend (the same slider as Billing), as a full-screen sheet. P924: one set of hours, set in Settings.
export function SpendSheet({ open, onClose }) {
  const { data: billing } = useSampleBilling()
  const { data: settings } = useSampleSettings()
  const { setSpend } = useSampleActions()
  const note = useNote()
  const [spend, setDraft] = useState({ daily: dailyTotal(billing.spend) })
  return (
    <Sheet open={open} onClose={onClose} title="Daily lead spend" kicker="Starts with the next day not yet paid"
      footer={<button type="button" className="mx-btn is-primary is-wide" disabled={!spendOk(billing.plan, spend)} onClick={() => { setSpend(spend); note('Lead spend saved. It starts with the next day not yet paid'); onClose() }}>Save lead spend</button>}>
      <section className="mx-card mx-plan"><SpendSliders spend={spend} onSpend={setDraft} plan={billing.plan} mode="both" id="m-spend" openSlots={openSlotsPerWeek(settings.week)} band={{ tier: planOf(billing), ...bandOf(planOf(billing)) }} /></section>
    </Sheet>
  )
}
