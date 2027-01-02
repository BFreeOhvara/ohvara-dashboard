// P1285 — What's new, on top of Admin › Agents › Our team: everything agents, Team Leaders, recruits and our VAs got since Dec 19.
//
// SHIP SOMETHING PEOPLE SEE? ADD ITS ROW ON TOP OF THIS LIST (Builder Rules). One line:
//   id    a short word, never used twice (what he closed is remembered by it)
//   at    when it went live, Central time
//   has   who has it. Never typed in as a name: 'everyone', 'vas' (our VAs), or the name of its switch. The server reads the switch itself
//         (admin_whats_new, migration 410: ours, sheet, pay, retention, saving, deals, eterna, forms, handbook, ideas, athena, asks, path, own,
//         news, licensed, delete, charges; and same, migration 415), so the row is right by itself when a switch changes. A new switch gets its line there first.
//   to    the page that shows it with sample information, as an address under /template
//   see   only when it's further down that page: the words it starts with there. The page brings it into view (template/LookBack1285.jsx)
//   name  what it's called on the page; text = one plain sentence
// No React, no imports: it runs under node --test (src/p1285.test.js checks every row).
export const WHATS_NEW = [
  { id: 'owl', at: '2027-01-01T21:00-06:00', has: 'athena', to: '/?a1235=closed', name: 'Athena has a new face', text: 'Her new owl is on every button, in her chat, while you talk to her, and in Activity.' },
  { id: 'packet', at: '2027-01-01T18:00-06:00', has: 'eterna', to: '/?way=fix', name: 'Eterna ticks the steps itself', text: 'The start checks itself off from Eterna, and says it when Eterna wants something fixed.' },
  { id: 'way', at: '2026-12-31T23:40-06:00', has: 'path', to: '/?way=sign', name: 'The way to the first sale', text: 'A new licensed agent sees what’s next on Overview, with every carrier contract, until they sell.' },
  { id: 'turns', at: '2026-12-31T23:39-06:00', has: 'path', to: '/team?agency=house&tab=agents', name: 'Team Leaders know it’s their turn', text: 'Who waits for them, in the bell and on Agents, with the button that does it.' },
  { id: 'old-call', at: '2026-12-31T12:05-06:00', has: 'oldcall', to: '/?deals=new', name: 'Calls to cancel an old policy', text: 'Submit a deal asks if there’s an old policy to cancel, and puts that call on the calendar.' },
  { id: 'pay-team', at: '2026-12-31T01:58-06:00', has: 'pay', to: '/pay?pay=lead&who=team', name: 'Team Leaders see pay', text: 'Every agent’s comp level, deals and pay, with or without an account. Their own page says so.' },
  { id: 'eterna-all', at: '2026-12-30T20:05-06:00', has: 'eterna', to: '/team?agency=house&tab=agents&eterna=on', name: 'Everybody in Eterna', text: 'Everyone there is on the Agents list, with their contracts, every policy and what they submitted.' },
  { id: 'same', at: '2026-12-30T19:00-06:00', has: 'same', to: '/?deals=alone', name: 'Everybody starts with the same', text: 'A new team, or an agent on their own, has Athena and Submit a deal from the first day.' },
  { id: 'pay-eterna', at: '2026-12-30T04:30-06:00', has: 'pay', to: '/pay?pay=real', name: 'Pay fills itself', text: 'Comp levels, products and payments come from Eterna, and nearly every carrier has a number now.' },
  { id: 'ask-eterna', at: '2026-12-29T21:10-06:00', has: 'handbook', to: '/?a1235=h-ask', name: 'Athena asks Eterna', text: 'When it isn’t in her notes, she asks, and the answer comes back in the same chat with the page it’s from.' },
  { id: 'charges', at: '2026-12-29T18:32-06:00', has: 'charges', to: '/settings?set=account', see: 'Delete', name: 'No charges after a delete', text: 'Deleting an account stops every charge first, and says so before they do it.' },
  { id: 'deals', at: '2026-12-29T18:09-06:00', has: 'deals', to: '/?deals=new', name: 'Submit a deal', text: 'Agents send in a sale with one short form, and it counts on the leaderboard right away.' },
  { id: 'athena', at: '2026-12-29T17:46-06:00', has: 'athena', to: '/?a1235=day', name: 'Athena for every agent', text: 'She finds their leads, books calls and saves results when they ask. New agents have her from day one.' },
  { id: 'licensed', at: '2026-12-27T19:51-06:00', has: 'licensed', to: '/signup', name: 'Are you licensed?', text: 'Create account asks it first. A yes goes straight to contracts, a no starts with studying.' },
  { id: 'forms', at: '2026-12-27T15:54-06:00', has: 'forms', to: '/recruit/form/today?forms=1', name: 'Forms fill themselves', text: 'A new agent says yes once, and Ohvara fills in and sends their Eterna forms.' },
  { id: 'days', at: '2026-12-27T12:32-06:00', has: 'everyone', to: '/calendar', name: 'Real days to book', text: 'Book a call shows the coming days and only the times that agent works.' },
  { id: 'draft', at: '2026-12-27T12:31-06:00', has: 'everyone', to: '/clients?products=leads,servicing&draft=missing', see: 'Draft day missing', name: 'Draft day missing', text: 'A sold client with no draft day stays on Clients, with a card that says so.' },
  { id: 'va-calls', at: '2026-12-27T12:15-06:00', has: 'vas', to: '/fulfillment/calendar', name: 'VAs finish calls on their phone', text: 'No answer, Cancelled and Pass on are right there after a booked call.' },
  { id: 'chapters', at: '2026-12-26T17:09-06:00', has: 'path', to: '/recruit/day5/today', name: 'A chapter a day', text: 'A recruit’s first page says which chapter is due, and every step is in the order it really happens.' },
  { id: 'saves', at: '2026-12-26T14:41-06:00', has: 'everyone', to: '/clients?products=leads,servicing', name: 'Client changes that stick', text: 'Lapsed, Still on the books and messages about a client only say done once they’re saved.' },
  { id: 'erase', at: '2026-12-26T14:27-06:00', has: 'delete', to: '/settings?set=account', see: 'Delete', name: 'A delete clears everything', text: 'Files, license photos, chats with Athena and old invites go with the account.' },
  { id: 'help', at: '2026-12-26T13:23-06:00', has: 'everyone', to: '/?s=help', name: 'New Help', text: 'Short answers for every page, only about what that person has.' },
  { id: 'retention', at: '2026-12-25T18:28-06:00', has: 'retention', to: '/team?agency=house&tab=retention&retention=on', name: 'Retention', text: 'Which policies are about to fall off, which did, and how each agent keeps theirs.' },
  { id: 'pay', at: '2026-12-25T17:32-06:00', has: 'pay', to: '/pay?pay=on', name: 'Pay', text: 'What each deal should pay and when, next to what it really paid.' },
  { id: 'team-link', at: '2026-12-25T16:11-06:00', has: 'ours', to: '/team?agency=house', see: 'Add', name: 'The team’s sign-up link', text: 'Team Leaders see it, copy it, or turn it off under Add.' },
  { id: 'eterna-books', at: '2026-12-25T15:28-06:00', has: 'handbook', to: '/?a1235=h-talk', name: 'Athena knows Eterna', text: 'Ask about offices, levels or carriers, and she answers from Eterna’s own documents.' },
  { id: 'old-policy', at: '2026-12-25T13:25-06:00', has: 'sheet', to: '/clients?old=1', name: 'Don’t cancel the old policy yet', text: 'When a sale replaces a policy, the client’s card says when it’s safe to cancel the old one.' },
  { id: 'own', at: '2026-12-25T13:05-06:00', has: 'own', to: '/?step=1', name: 'Agents update themselves', text: 'One question a day about their own steps. They tap an answer and the Agents list changes.' },
  { id: 'saving', at: '2026-12-25T12:40-06:00', has: 'saving', to: '/clients?saving=1', name: 'Policies that need saving', text: 'Missed, declined or lapsed at Eterna: who to call, why, and what happened.' },
  { id: 'quick-log', at: '2026-12-24T23:59-06:00', has: 'sheet', to: '/leads', name: 'Quick log', text: 'One tap for a call that didn’t sell, with the reason they called.' },
  { id: 'eterna', at: '2026-12-24T22:30-06:00', has: 'eterna', to: '/team?agency=house&eterna=1', name: 'Eterna updates', text: 'Contracts, carriers and policies come in from Eterna on their own.' },
  { id: 'portal', at: '2026-12-24T17:08-06:00', has: 'path', to: '/recruit/first', name: 'A portal for every recruit', text: 'Their steps, files, practice test and leader’s number, until they become an agent.' },
  { id: 'ideas', at: '2026-12-24T16:00-06:00', has: 'ideas', to: '/?a1235=i-good', name: 'Ideas through Athena', text: 'A Team Leader tells her what Ohvara should do, and it reaches you.' },
  { id: 'news', at: '2026-12-23T19:30-06:00', has: 'news', to: '/?teammember=house', name: 'Team announcements', text: 'A Team Leader posts news or a contest, and it’s on top of everyone’s Overview.' },
  { id: 'sheet', at: '2026-12-23T19:25-06:00', has: 'sheet', to: '/leads', name: 'Call sheet', text: 'What to ask on a call, saved as they type, with the sale at the end.' },
  { id: 'agents', at: '2026-12-23T18:00-06:00', has: 'ours', to: '/team?agency=house', name: 'One Agents list', text: 'Everyone’s steps, sales and who’s off track in one place. Tap a name for the rest.' },
  { id: 'activity', at: '2026-12-22T21:50-06:00', has: 'everyone', to: '/activity', name: 'Activity shows everything', text: 'Every change, call and message on an account, and who did it.' },
  { id: 'join', at: '2026-12-22T19:00-06:00', has: 'everyone', to: '/billing', see: 'Join our team', name: 'Join our team', text: 'An agent on no team can apply to ours and book a call, or build their own.' },
  { id: 'leader-links', at: '2026-12-21T20:11-06:00', has: 'ours', to: '/team?agency=house', see: 'Add', name: 'A sign-up link for each leader', text: 'Whoever joins through it is theirs, and only that leader gets the ping.' },
  { id: 'app', at: '2026-12-19T17:26-06:00', has: 'everyone', to: '/more?app=1', name: 'Get the Ohvara app', text: 'A code to scan on a computer, and the store button on a phone.' },
  { id: 'my-calls', at: '2026-12-19T16:18-06:00', has: 'everyone', to: '/activity', name: 'Their own calls are kept', text: 'Call rings the agent’s cell, and the lead shows when they talked and for how long.' },
  { id: 'outreach', at: '2026-12-19T15:47-06:00', has: 'everyone', to: '/leads?tab=outreach&show=all', name: 'Call or text their own list', text: 'They upload a list, then the Dialer calls it or Ohvara texts it for them.' },
  { id: 'result', at: '2026-12-19T15:38-06:00', has: 'everyone', to: '/leads/sample-lead-7?outcome=1', name: 'How did the call go?', text: 'One row of results after every call, and the follow-up saves with it.' },
]

const time = v => new Date(v).getTime()
const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const daysAgo = (at, now) => Math.round((day(now) - day(new Date(at))) / 864e5)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dated = at => { const d = new Date(at); return `${MONTHS[d.getMonth()]} ${d.getDate()}` }

// The day a row went live: Today, Yesterday, Dec 27.
export const dayWord = (at, now = new Date()) => { const n = daysAgo(at, now); return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : dated(at) }
// What went live after the last visit. No visit yet = all of it.
export const newSince = (since, rows = WHATS_NEW) => (since ? rows.filter(r => time(r.at) > time(since)) : rows)
// The card's one line: "3 new since Sunday". The first visit counts from the list's own first day.
export function newLine(n, since, now = new Date(), rows = WHATS_NEW) {
  const from = since || rows.at(-1)?.at
  if (!from) return 'Nothing yet'
  const d = daysAgo(from, now), when = d <= 0 ? 'today' : d === 1 ? 'yesterday' : since && d < 7 ? WEEK[new Date(from).getDay()] : dated(from)
  return `${n || 'Nothing'} new since ${when}`
}

// Who has it, from the switches as they are now (d = admin_whats_new): { all } = everyone, or the teams' names. The test team is called that.
export function whoHas(r, d) {
  if (r.has === 'everyone') return { all: true, names: ['Everyone'] }
  if (r.has === 'vas') return { all: true, names: ['Our VAs'] }
  if (!d) return null
  if (d.all?.[r.has]) return { all: true, names: ['Everyone'] }
  const on = new Set(d.on?.[r.has] || [])
  return { all: false, names: (d.teams || []).filter(t => on.has(t.id)).map(t => (t.test ? 'Test team' : t.name)) }
}

// ── Closed by hand: stays closed on this device until something newer is on the list. ──
const CLOSED = 'ohvara-whats-new', LOOK = 'ohvara-look'
const keep = kind => { try { return globalThis[kind] || null } catch { return null } }
export const closedAt = () => { try { return keep('localStorage')?.getItem(CLOSED) || null } catch { return null } }
export const setClosed = id => { try { const s = keep('localStorage'); if (id) s?.setItem(CLOSED, id); else s?.removeItem(CLOSED) } catch { /* private window: it opens again next time */ } }

// ── A row opens the sample page in this same tab; the way back waits in the tab (lib/practice.js does the same for a VA's practice). ──
const OURS = /^\/(preview\/)?admin(\/|\?|$)/
export function readLook() {
  try { const v = JSON.parse(keep('sessionStorage')?.getItem(LOOK) || 'null'); return v && OURS.test(String(v.back)) ? v : null } catch { return null }
}
export const endLook = () => { try { keep('sessionStorage')?.removeItem(LOOK) } catch { /* nothing was kept */ } }
export function startLook(back, r) {
  try { keep('sessionStorage')?.setItem(LOOK, JSON.stringify({ back, name: r.name, see: r.see })) } catch { /* the browser's own back button still works */ }
  return `/template${r.to}`
}
