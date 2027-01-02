// P1298 — Help's answers are today's (helpFaq.js), and they say where things are. In the new look those places moved, so only that part of an answer
// is said differently here. [what today's answer says, what it says in the new look]. A test keeps each one matched to today's answers.
export const MOVED = {
  result: [[/tap (How did it go\?|Mark result)\./, 'say how it went.']],
  hot: [[/They wait in Leads, under (Hot leads & live transfers|Hot leads)\./, 'They wait on Leads, under Hot.']],
  live: [['Use the Taking live transfers switch on Home.', 'Open Leads and use the Live transfers switch at the top.'], ['Tap the Live transfers button on the left side of the page.', 'Open Leads and use the Live transfers switch at the top right.']],
  import: [[/Open Leads and tap (Import leads|Import)\./, 'Open Outreach and tap Import a list.']],
  dialer: [['It’s in Leads, under Outreach.', 'It’s on Outreach.']],
  book: [['Open Calendar, scroll down and tap Book a call.', 'Open Calendar and tap Book a call.'], ['Tap Book a call, the phone icon on the left side of the page.', 'Open Calendar and tap Book a call.']],
  sheet: [['Open Leads and tap New call.', 'Open Outreach and tap New call.'], ['is under Call sheets.', 'is in the Call log on Outreach.']],
  quick: [['In Leads, tap Quick log,', 'On Outreach, open the Call log, tap Quick log,']],
  sales: [[/In Leads, under All leads, (then|in) Sold\./, 'On Leads, as a list, with Sold picked.']],
  deal: [[/Tap Submit a deal on (Home|Overview) or Leads\./, 'Tap Submit a deal on Overview, under What you sold, or on Clients.']],
  dealwait: [[/It sits under Waiting for approval on (Home|Overview), and counts nowhere until you tap It’s approved\. To change a deal or take it back, tap Your deals\./, 'It waits on Clients, under Not in force yet, and counts nowhere until you open it and tap It’s approved. To change a deal or take it back, open that client.']],
  submit: [[/Or tap Submit a policy (on Account|on Clients)\./, 'Or tap Submit a deal on Clients.']],
  member: [['Open Account, then Team.', 'Open Menu, then Team.'], ['Open Team at the top.', 'Open Team.']],
  agents: [['Open Account, then Team, then Agents.', 'Open Menu, then Team. Agents comes first.'], ['Open Team, then Agents.', 'Open Team. Agents comes first.']],
  add: [['On the Team page, tap Add.', 'On Team, tap Add somebody.']],
  post: [['tap New on the announcements line at the top.', 'tap New on the team news line under the date.']],
  news: [[/At the top of (Home|Overview), and in the bell\./, 'On Overview, under the date, and in the bell.']],
  savingteam: [['They’re one line at the top of the Agents list.', 'They’re a row in Need you, under Agents.']],
  eternapeople: [['They’re under Licensed, below your own people,', 'They’re under Agents, in Getting started, with the last filter,']],
  retention: [['On the Team page, tap Retention.', 'On Team, tap the gear, then Who keeps their policies.']],
  myretention: [['Open Team and look under Your policies.', 'Open Clients and tap In force, then How well your policies hold up.']],
  athena: [['at the bottom of the screen', 'at the top right']],
  pay: [[/Open Pay( on Account| at the top)\./, 'Open Pay.']],
  cancel: [['open Leads, then Outreach, then Calls. Cancel is at the bottom.', 'tap your picture at the top right, then Billing. Cancel is there.'], ['open Billing, tap Products, card and charges,', 'open Billing']],
  app: [['Tap Get the phone app on the left side of the page', 'Tap your picture at the top right, then Get the app,']],
}
const EVERY = [[/\bon Home\b/g, 'on Overview'], [/\b([Oo])pen Settings\b/g, '$1pen Settings in the menu'], [/\b([Oo])pen Billing\b/g, '$1pen Billing under your picture']]
export const inNewPlaces = list => list.map(h => ({ ...h, a: [...(MOVED[h.id] || []), ...EVERY].reduce((a, [from, to]) => a.replace(from, to), h.a) }))
