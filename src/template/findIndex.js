// P1171 — what search can find besides people: pages, their tabs, actions and the cards on a page, per role. Built
// from each shell's own route and tab lists (paths.js, leadsTabs1147.js, team1120.js, the admin and VA paths), so a
// renamed or added tab shows up here on its own. Only what the role can reach is ever listed.
//
// An entry: { id, kind: 'action' | 'page' | 'section', title, sub (where it is), words (plain words people use),
//   to (an address), act (an action the shell runs: opens its drawer), find (a CSS selector the page scrolls to and
//   lights up), ask (P1255: the Help answer to open, helpFaq.js helpEntries), soon (shows "Coming soon"), suggest (shown on an empty search), phone (false: desktop only) }.
// No React here: it runs under node --test.
import { paths } from './paths.js'
import { leadsTabsFor } from './liveTransfers1220.js'
import { TEAM_TABS } from '../lib/team1120.js'
import { fp, FUL_TABS } from './ful/paths.js'

const LEADS_WORDS = {
  all: 'list every lead status booked follow up sold to mark',
  outreach: 'outreach calls texts campaigns dialer text campaign',
  dialer: 'calls call dial dialing power dialer two at a time',
  campaigns: 'text texts sms reactivation uploaded lists message campaigns text campaign',
  hot: 'replies reply live transfers transfer hot leads waiting',
}
const TEAM_WORDS = {
  agents: 'members people roster who is on a call active now tracker getting licensed studying exam contracting steps off track',
  board: 'leaderboard ranking top agents podium best sales',
  retention: 'retention persistency chargebacks rapid chargeback rcb lapsed lapses fell off falling off keeping policies saved losing carrier goals',
  pays: 'billing pays for team fee what the team pays sponsor',
}
// P1255: the phone's Settings has its own screens (?set=, m/ASettings.jsx), so a phone row opens that screen, not the list.
const PHONE_SET = { profile: ['profile', 'Account'], setup: ['setup', 'Settings › Calls and calendar'], licence: ['licence', 'Edit profile'], alerts: ['notify', 'Settings'], calls: ['calls', 'Settings › Calls and calendar'], email: ['email', 'Settings › Calls and calendar'], billing: ['billing', 'Settings'], look: ['appearance', 'Settings › Account'] }
const SETTINGS = [
  ['profile', 'Profile', 'name email carriers time zone cell phone number'],
  ['setup', 'Your setup', 'setup steps launch onboarding ticket progress', 'leads'],
  ['licence', 'Licence', 'license licences states npn licensed'],
  ['alerts', 'Notifications', 'alerts push email text notify'],
  ['calls', 'Booking hours', 'hours availability working hours when we book appointments schedule'],
  ['email', 'Carrier emails', 'forwarding carrier email address', 'serve'],
  ['billing', 'Billing', 'receipts billing email card'],
  ['look', 'Appearance', 'theme dark light mode colours'],
]

// The agent side (agents, Team Leaders, agency owners). ctx: { nav (Set of the tabs their plan opens), has(k), serve,
// team (Team Leader / owner: the Team tab), pay (P1243), invite (can invite agents), freshOpen, servicingSoon, theme, phone }.
export function agentIndex(ctx = {}) {
  const nav = ctx.nav || new Set(['overview', 'leads', 'clients', 'calendar', 'activity', 'billing'])
  const has = ctx.has || (k => nav.has(k))
  const leads = nav.has('leads')
  const phone = !!ctx.phone
  const out = []
  const add = e => out.push(e)

  // Actions first: they do the thing, not just open the page.
  add({ id: 'a-import', kind: 'action', title: 'Import leads', sub: 'Upload a list of your own leads. We text them', words: 'upload csv spreadsheet file list bring in my own leads reactivation', act: 'import', to: `${paths.leads()}?react=1`, suggest: 1 })
  add({ id: 'a-addlead', kind: 'action', title: 'Add a lead', sub: 'One person, by hand', words: 'new lead create person manually', act: 'addlead', phoneAct: 'import' })
  if (ctx.serve) add({ id: 'a-client', kind: 'action', title: 'Add a client', sub: 'A policy you already have, for servicing', words: 'new client add clients policy existing book', act: 'client', to: `${paths.clients()}?add=1` })
  if (ctx.invite) add({ id: 'a-invite', kind: 'action', title: 'Invite an agent', sub: 'Email or text an invite to join your team', words: 'invite recruit add agent team member downline', act: 'invite', to: `${paths.team()}?tab=invite`, suggest: 4 })
  if (ctx.sheets) add({ id: 'a-sheet', kind: 'action', title: 'New call sheet', sub: 'Fill it in while you’re on the phone', words: 'call sheet new call fill in info intake application notes fact finder', act: 'sheet' })
  if (ctx.sheets) add({ id: 'a-quick', kind: 'action', title: 'Quick log', sub: 'A call that went nowhere, in 10 seconds', words: 'quick log a call note short wrong number not interested call dropped reason', act: 'quick' })
  if (ctx.sheets) add({ id: 'a-sheets', kind: 'action', title: 'Call sheets', sub: 'Everyone you’ve talked to, and what’s working', words: 'call sheets list talked to unfinished working lead source stats', act: 'sheets' })
  add({ id: 'a-book', kind: 'action', title: 'Book a call', sub: ctx.serve ? 'An appointment, or a service call our team makes' : 'An appointment on your calendar', words: 'book schedule appointment call meeting calendar', act: 'book', suggest: 5 })
  add({ id: 'a-dialer', kind: 'action', title: 'Start the Dialer + Text campaign', sub: 'Dialer', words: 'start dialer text campaign weekly plan calls texts', to: paths.dialer() })
  // P1282: a deal is every sale; Submit a policy is Servicing's own form
  if (ctx.deals) add({ id: 'a-deal', kind: 'action', title: 'Submit a deal', sub: ctx.deals === true ? 'A sale you closed. It counts right away' : `A sale you closed. We post it to ${ctx.deals}`, words: 'submit deal sale sold post whatsapp discord app application policy leaderboard win', act: 'deal', to: `${paths.home()}?deals=new`, suggest: 4 })
  if (ctx.deals) add({ id: 'a-deals', kind: 'action', title: 'Your deals', sub: 'What you submitted, and what’s waiting for approval', words: 'my deals submitted waiting approval approved carrier change take back edit deal', act: 'deals', to: `${paths.home()}?deals=waiting` })
  if (ctx.serve) add({ id: 'a-submit', kind: 'action', title: 'Submit a policy', sub: 'A policy our team services', words: 'submit sale sold policy app application', to: paths.submit() })
  if (!ctx.serve) add({ id: 'a-servicing', kind: 'action', title: 'Add servicing', sub: 'Billing › Add a product', words: 'servicing service clients cancellations add product', to: `${paths.billing()}?add=servicing`, soon: !!ctx.servicingSoon, find: ctx.servicingSoon ? '.b48-add' : null })
  if (!has('leads')) add({ id: 'a-fresh', kind: 'action', title: 'Fresh leads', sub: 'Billing › Add a product', words: 'fresh leads buy leads new leads get leads', to: paths.billing(), find: '.b48-add', soon: !ctx.freshOpen })
  if (has('leads')) add({ id: 'a-live', kind: 'action', title: 'Taking live transfers', sub: 'Turn live transfers on or off', words: 'live transfers on off duty available switch', act: 'live', phone: false })
  add({ id: 'a-password', kind: 'action', title: 'Change password', sub: phone ? 'Settings › Privacy and security' : 'Settings › Profile', words: 'password reset change login security', to: `${paths.settings()}?${phone ? 'set=password' : 'tab=profile&open=password'}` })
  add({ id: 'a-theme', kind: 'action', title: ctx.theme === 'dark' ? 'Light mode' : 'Dark mode', sub: 'Switch the theme', words: 'dark mode light mode theme night appearance', act: 'theme' })
  add({ id: 'a-app', kind: 'action', title: 'Get the phone app', sub: 'iPhone and Android', words: 'phone app mobile iphone android download install', act: 'app', phone: false })
  add({ id: 'a-help', kind: 'action', title: 'Help and support', sub: 'Questions, guides, message our team', words: 'help support question contact faq stuck', act: 'help' })
  add({ id: 'a-bug', kind: 'action', title: 'Report a problem', sub: 'Something broken? Tell us', words: 'bug problem broken error issue report', act: 'bug', phone: false })
  add({ id: 'a-bell', kind: 'action', title: 'Notifications', sub: 'New bookings, missed transfers, payment news', words: 'notifications alerts bell news', act: 'bell', phone: false })
  add({ id: 'a-signout', kind: 'action', title: 'Sign out', sub: 'Log out of Ohvara', words: 'sign out log out logout signout exit', act: 'signout' })

  // Pages and their tabs.
  add({ id: 'p-overview', kind: 'page', title: 'Overview', words: 'home dashboard start today', to: paths.home() })
  if (leads) {
    add({ id: 'p-leads', kind: 'page', title: 'Leads', words: 'prospects', to: paths.leads() })
    for (const [k, label] of leadsTabsFor(has('leads'))) {
      if (phone) continue // the phone's Leads has its own stages, not these tabs
      add({ id: `p-leads-${k}`, kind: 'page', title: label, sub: `Leads › ${label}`, words: LEADS_WORDS[k], to: `${paths.leads()}?tab=${k}`, suggest: k === 'hot' ? 3 : 0 })
    }
  }
  // P1212: the Dialer is Outreach › Calls, the Text campaign Outreach › Texts.
  add({ id: 'p-dialer', kind: 'page', title: 'Dialer', sub: 'Leads › Outreach › Calls', words: LEADS_WORDS.dialer, to: paths.dialer(), suggest: 2, suggestTitle: 'Open the Dialer' })
  if (leads && !phone) add({ id: 'p-texts', kind: 'page', title: 'Text campaign', sub: 'Leads › Outreach › Texts', words: LEADS_WORDS.campaigns, to: paths.outreach('texts') })
  if (nav.has('clients')) {
    add({ id: 'p-clients', kind: 'page', title: 'Clients', words: 'book policies customers servicing', to: paths.clients() })
    for (const [k, label] of [['needs_attention', 'Needs attention'], ['working', 'Working'], ['protected', 'Protected']]) {
      add({ id: `p-clients-${k}`, kind: 'page', title: label, sub: `Clients › ${label}`, words: 'clients status', to: paths.clients(k), phone: false })
    }
  }
  if (ctx.team) {
    add({ id: 'p-team', kind: 'page', title: 'Team', words: 'agents agency downline members', to: paths.team() })
    for (const [k, label] of TEAM_TABS) if (k !== 'retention' || ctx.retention) add({ id: `p-team-${k}`, kind: 'page', title: label, sub: `Team › ${label}`, words: TEAM_WORDS[k], to: `${paths.team()}?tab=${k}` })
  } else if (ctx.member) {
    // P1183: an agent on a team: the members' Team page (leaderboard, wins, rank). No leader tabs.
    add({ id: 'p-team', kind: 'page', title: 'Team', sub: 'Leaderboard, team wins and your rank', words: 'team leaderboard rank wins sales agents members', to: paths.team() })
  }
  add({ id: 'p-calendar', kind: 'page', title: 'Calendar', words: 'appointments schedule booked week', to: paths.calendar() })
  if (ctx.pay) add({ id: 'p-pay', kind: 'page', title: 'Pay', sub: 'What deals should pay, and when', words: 'pay commission commissions money calendar paycheck payout estimate estimated advance reserve slip slips when do i get paid', to: paths.pay() })
  if (ctx.pay && ctx.payTeam) add({ id: 'p-pay-team', kind: 'page', title: 'Team pay', sub: 'Pay › Team', words: 'team pay agents pay comp levels what they make submitted expected paid commission see an agent’s pay', to: `${paths.pay()}?who=team` })
  if (ctx.pay) add({ id: 'a-paylevel', kind: 'action', title: 'My comp level', sub: 'Pay › How this works', words: 'comp level contract percent program sparkx limitless spark owe balance overrides', to: `${paths.pay()}?open=how` })
  add({ id: 'p-activity', kind: 'page', title: 'Activity', words: 'history log what happened', to: paths.activity() })
  add({ id: 'p-billing', kind: 'page', title: 'Billing', words: 'money payment card charges plan invoices', to: paths.billing() })
  add({ id: 'p-messages', kind: 'page', title: 'Messages', words: 'chat inbox texts support team', to: paths.messages() })
  add({ id: 'p-settings', kind: 'page', title: 'Settings', words: 'preferences account profile', to: paths.settings() })
  for (const [k, label, words, need] of SETTINGS) {
    if (need === 'leads' && !has('leads')) continue
    if (need === 'serve' && !ctx.serve) continue
    add({ id: `p-set-${k}`, kind: 'page', title: label, sub: phone ? PHONE_SET[k][1] : `Settings › ${label}`, words, to: `${paths.settings()}?${phone ? `set=${PHONE_SET[k][0]}` : `tab=${k}`}` })
  }

  // Cards on a page (desktop): the page opens, scrolls to it and lights it up.
  if (!phone) {
    const ov = (id, title, words, find) => add({ id, kind: 'section', title, sub: `Overview › ${title}`, words, to: paths.home(), find })
    ov('s-next', 'Next up', 'next appointment upcoming call today', '.fx-ovl-next')
    ov('s-todos', 'Your to-dos', 'todos to do tasks needs you waiting', '.fx-ovl-needs')
    if (ctx.serve) ov('s-book', 'Your book', 'book clients protected working ring', '.fx-ovl-book')
    if (leads) ov('s-mix', 'Lead mix', 'lead mix statuses breakdown', '.fx-ovl-mix')
    ov('s-week', 'This week', 'calls this week mon fri week strip', '.fx-ovl-week')
    ov('s-hero', leads ? 'Delivered this week' : 'Your Dialer + Text campaign', 'delivered chart weekly results campaign numbers', '.fx-ovl-hero')
    const bl = (id, title, words, find) => add({ id, kind: 'section', title, sub: `Billing › ${title}`, words, to: paths.billing(), find })
    bl('s-b-weekly', 'Weekly', 'weekly bill dialer text campaign plan', '.b48-week')
    bl('s-b-monthly', 'Monthly', 'monthly bill subscription next bill', '.b48-month:not(.b48-week)')
    bl('s-b-card', 'Payment method', 'card payment method update card visa', '[data-testid="payment-method"]')
    bl('s-b-add', 'Add a product', 'add product buy start servicing fresh leads', '.b48-add')
    bl('s-b-charges', 'Charges', 'charges receipts invoices history', '.bl-ch')
    bl('s-b-cancel', 'Pause or cancel', 'pause cancel stop subscription', '.sp-acts')
    if (leads) bl('s-b-results', 'Results', 'what lead spend bought results', '#results')
    if (ctx.team) {
      add({ id: 's-t-stats', kind: 'section', title: 'Team stats', sub: 'Team › AP, sales, appointments, active now', words: 'ap sales appointments active now header totals numbers', to: paths.team(), find: '.t69-head' })
      add({ id: 's-t-top', kind: 'section', title: 'Top agent', sub: 'Team › Top agent this month', words: 'top agent crown best', to: paths.team(), find: '.t69-top' })
    }
  }
  return out.filter(e => !(phone && e.phone === false))
}

// What a Team Leader or owner can read off the Team page in one line. tot: teamTotals for each period. A row's
// `value` is the figure (shown after the title, money in the mono face); matching reads the title and words.
export function teamAnswers({ month, week, today, top } = {}, money = v => `$${Math.round(Number(v) || 0).toLocaleString('en-US')}`) {
  const out = []
  const row = (id, title, value, money_, sub, words, period, boost = 0) => out.push({ id, kind: 'answer', title, value, money: money_, sub, words, to: `${paths.team()}?tab=agents&period=${period}`, boost })
  if (month) {
    row('n-ap-month', 'Team AP this month', money(month.ap), true, `${month.sales} ${month.sales === 1 ? 'sale' : 'sales'} · opens Team`, 'ap annual premium submitted production total team this month sales', 'month', 0.08)
    row('n-sales-month', 'Team sales this month', String(month.sales), false, `${money(month.ap)} AP · opens Team`, 'sales sold submitted deals closed team this month', 'month', 0.04)
    row('n-appts-month', 'Team appointments this month', String(month.appointments), false, 'Opens Team', 'appointments booked team this month', 'month')
  }
  if (week) row('n-ap-week', 'Team AP this week', money(week.ap), true, `${week.sales} ${week.sales === 1 ? 'sale' : 'sales'} · opens Team`, 'ap annual premium submitted production sales team this week', 'week')
  if (today) row('n-ap-today', 'Team AP today', money(today.ap), true, `${today.sales} ${today.sales === 1 ? 'sale' : 'sales'} · opens Team`, 'ap annual premium submitted production sales team today', 'today')
  if (top) out.push({ id: 'n-top', kind: 'answer', title: 'Top agent this month', value: top.name, sub: `${money(top.ap)} AP · ${top.sales} ${top.sales === 1 ? 'sale' : 'sales'}`, words: 'top agent best leaderboard leader this month', to: `${paths.team()}?tab=board&period=month` })
  return out
}

// The VA (Fulfillment) side. ctx: { theme, phone }.
const VA_WORDS = { overview: 'today home dashboard next call', calendar: 'booked calls appointments', clients: 'clients pipeline', schedule: 'shift shifts rota hours clock in out time off cover', pay: 'pay money hours earnings' }
const VA_SETTINGS = [['profile', 'Profile', 'name email'], ['hours', 'Shift', 'shift hours availability'], ['pay', 'Pay details', 'bank pay details payout'], ['alerts', 'Notifications', 'alerts notify'], ['look', 'Appearance', 'theme dark light']]
export function vaIndex(ctx = {}) {
  const phone = !!ctx.phone
  const out = []
  const add = e => out.push(e)
  add({ id: 'a-next', kind: 'action', title: 'Next call', sub: 'Call the next client on your list', words: 'next call dial start calling', act: 'next', suggest: 1, phone: false })
  add({ id: 'a-live', kind: 'action', title: 'Live call', sub: 'The call coming in now', words: 'live call incoming transfer', act: 'live', phone: false })
  add({ id: 'a-log', kind: 'action', title: 'Log a call', sub: 'Save the result on the call', words: 'log call result notes outcome', act: 'log', suggest: 2, phone: false })
  add({ id: 'a-dayoff', kind: 'action', title: 'Request a day off', sub: 'Tell the team ahead of time', words: 'day off time off vacation sick request', act: 'dayoff', suggest: 4, phone: false })
  add({ id: 'a-theme', kind: 'action', title: ctx.theme === 'dark' ? 'Light mode' : 'Dark mode', sub: 'Switch the theme', words: 'dark mode light mode theme', act: 'theme' })
  add({ id: 'a-app', kind: 'action', title: 'Get the phone app', words: 'phone app mobile download', act: 'app', phone: false })
  add({ id: 'a-help', kind: 'action', title: 'Help and support', words: 'help support question', act: 'help', phone: false })
  add({ id: 'a-bug', kind: 'action', title: 'Report a problem', words: 'bug problem broken', act: 'bug', phone: false })
  add({ id: 'a-signout', kind: 'action', title: 'Sign out', words: 'sign out log out logout', act: 'signout' })
  for (const [k, label] of [...FUL_TABS, ['training', 'Training'], ['messages', 'Messages'], ['settings', 'Settings']]) {
    add({ id: `p-${k}`, kind: 'page', title: label, words: VA_WORDS[k] || '', to: fp(k), suggest: k === 'calendar' ? 3 : 0 })
  }
  for (const [k, label, words] of VA_SETTINGS) add({ id: `p-set-${k}`, kind: 'page', title: label, sub: `Settings › ${label}`, words, to: `${fp('settings')}?tab=${k}`, phone: false })
  if (!phone) add({ id: 's-train', kind: 'section', title: 'Training', sub: 'Overview › Training', words: 'training lessons progress', to: fp('overview'), find: '.ov946-train' })
  return out.filter(e => !(phone && e.phone === false))
}

// The suggestions an empty search shows, in their order.
export const suggestions = entries => entries.filter(e => e.suggest).sort((a, b) => a.suggest - b.suggest).slice(0, 5)
