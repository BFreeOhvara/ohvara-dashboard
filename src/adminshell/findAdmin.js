// P1171 — what the admin side's search can find besides people: every admin page and its tabs, the + menu's adds
// and the rail's actions, and the week's numbers already on the admin's screen. Same entry shape as
// src/template/findIndex.js (agent and VA). No React here: it runs under node --test.
import { ap, ADM_TABS, ADM_LABELS } from './paths.js'

// The admin side. ctx: { owner (can invite admins), theme, pay (the owner's own Pay page is on) }.
const ADM_SUB = {
  agents: [['ours', 'Our team', 'house agents team leader'], ['agencies', 'Agencies', 'agency owners agencies'], ['solo', 'Solo agents', 'independent solo']],
  team: [['today', 'Today', 'on shift today vas'], ['calendar', 'Calendar', 'booked calls appointments'], ['rota', 'Rota', 'shifts rota schedule'], ['requests', 'Time off', 'days off requests vacation'], ['pay', 'Hours & pay', 'va pay hours payroll'], ['lines', 'Phone lines', 'kinward numbers phone lines twilio'], ['bank', 'Number bank', 'number bank buy numbers']],
  billing: [['revenue', 'By week', 'revenue weekly money'], ['results', 'Agent results', 'results per agent'], ['agents', 'Agent billing', 'agent billing past due'], ['va', 'VA time', 'va time minutes'], ['charges', 'Charges', 'charges payments failed'], ['payouts', 'Payouts', 'payouts bank transfers'], ['stripe', 'Stripe', 'stripe']],
  settings: [['profile', 'Profile', 'my profile'], ['people', 'People', 'users logins people'], ['audit', 'Audit log', 'audit log history'], ['prefs', 'Preferences', 'preferences days off settings']],
  ads: [['campaigns', 'Campaigns', 'ads campaigns'], ['creatives', 'Creatives', 'creatives images ad library']],
}
const ADM_WORDS = { pay: 'my pay commission commissions deals estimate override eterna comp level', tests: 'tests that need you ready call my phone test call', activity: 'activity history log what happened who did', overview: 'home dashboard today', agents: 'agents people', team: 'fulfillment vas va team shifts', leads: 'leads unmatched route', clients: 'pipeline clients policies servicing', setup: 'setup onboarding launch new agents', billing: 'revenue money billing payments profit', messages: 'chat inbox', settings: 'preferences', bugs: 'bug reports problems', teams: 'agent teams agencies', ads: 'ads campaigns paid', creatives: 'creatives images', compliance: 'compliance legal consent' }
export function adminIndex(ctx = {}) {
  const out = []
  const add = e => out.push(e)
  add({ id: 'a-invite-agent', kind: 'action', title: 'Invite an agent', sub: 'A link to set a password and sign up', words: 'invite agent add agent new agent', act: 'invite-agent', suggest: 1 })
  add({ id: 'a-invite-va', kind: 'action', title: 'Invite a VA', sub: 'A login for the Fulfillment side', words: 'invite va fulfillment add va', act: 'invite-va' })
  if (ctx.owner) add({ id: 'a-invite-admin', kind: 'action', title: 'Invite an admin', sub: 'Every page and permission you have', words: 'invite admin add admin', act: 'invite-admin' })
  add({ id: 'a-client', kind: 'action', title: 'Add a client', sub: 'A policy an agent already has, for servicing', words: 'add client new client policy', act: 'client' })
  add({ id: 'a-creative', kind: 'action', title: 'Upload a creative', sub: 'A new ad image and its text', words: 'upload creative ad image', to: `${ap('ads')}?tab=creatives&add=1` })
  add({ id: 'a-theme', kind: 'action', title: ctx.theme === 'dark' ? 'Light mode' : 'Dark mode', sub: 'Switch the theme', words: 'dark mode light mode theme', act: 'theme' })
  add({ id: 'a-app', kind: 'action', title: 'Get the phone app', sub: 'iPhone and Android', words: 'phone app mobile download', act: 'app' })
  add({ id: 'a-help', kind: 'action', title: 'Help and support', words: 'help support question', act: 'help' })
  add({ id: 'a-bug', kind: 'action', title: 'Report a problem', words: 'bug problem broken', act: 'bug' })
  add({ id: 'a-bell', kind: 'action', title: 'Notifications', words: 'notifications alerts bell', act: 'bell' })
  add({ id: 'a-signout', kind: 'action', title: 'Sign out', words: 'sign out log out logout', act: 'signout' })
  const pages = [...ADM_TABS.map(([k]) => k), 'messages', 'settings', 'bugs', 'teams', 'ads', 'compliance', 'activity', 'tests', ...(ctx.pay ? ['pay'] : [])] // Pay: the owner's own (P1284)
  for (const k of pages) {
    const label = ADM_LABELS[k] || k
    add({ id: `p-${k}`, kind: 'page', title: label, words: ADM_WORDS[k], to: ap(k), suggest: k === 'leads' ? 3 : k === 'bugs' ? 5 : 0 })
    for (const [t, tl, words] of ADM_SUB[k] || []) add({ id: `p-${k}-${t}`, kind: 'page', title: tl, sub: `${label} › ${tl}`, words, to: `${ap(k)}?tab=${t}`, suggest: k === 'team' && t === 'calendar' ? 4 : 0 })
  }
  add({ id: 'p-numbers', kind: 'page', title: 'Kinward numbers', sub: 'Fulfillment › Phone lines', words: 'kinward numbers phone lines', to: `${ap('team')}?tab=lines` })
  return out
}
// Numbers already on the admin's screen (useHeadStats). d: { revenue, profit, sold, leadsIn, unmatched, failed }.
export function adminAnswers(d = {}, money = v => `$${Math.round(Number(v) || 0).toLocaleString('en-US')}`) {
  const out = []
  const row = (id, title, value, money_, sub, words, to, boost = 0) => out.push({ id, kind: 'answer', title, value, money: money_, sub, words, to, boost })
  if (d.revenue != null) row('n-rev', 'Revenue this week', money(d.revenue), true, d.profit != null ? `${money(d.profit)} profit · opens Revenue` : 'Opens Revenue', 'revenue money brought in income this week sales', ap('billing'), 0.05)
  if (d.sold != null) row('n-sold', 'Sales this week', String(d.sold), false, 'Leads sold this week · opens Leads', 'sales sold ap submitted production this week', ap('leads'))
  if (d.leadsIn != null) row('n-in', 'Leads this week', String(d.leadsIn), false, d.unmatched ? `${d.unmatched} not matched · opens Leads` : 'Opens Leads', 'leads in this week how many', ap('leads'))
  if (d.failed != null) row('n-failed', 'Failed payments', String(d.failed), false, 'Opens Revenue › Charges', 'failed payments declined past due charges', `${ap('billing')}?tab=charges`)
  return out
}
