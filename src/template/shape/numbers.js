// P1296 — every number in the new look, and if the real portal has it today. What it lacks says where it could come from. Nothing is built around a
// number we can't get: each one marked missing is only on the sample, and its place is empty or says so when this is built.
export const NUMBERS = [
  { what: 'Clients: the last 12 payments', has: false, from: 'We know the months since they started answering Did these payments go through, and what the bot reads from their agency’s portal each day. Older months stay empty until a carrier report or statement has them.' },
  { what: 'Overview: leads worked, month by month', has: false, from: 'Every lead is saved with its day and result. Nobody has added them up by month yet. No new source needed.' },
  { what: 'Carriers: which ones they can sell, and what a waiting one needs', has: false, from: 'The bot can read it from their agency’s portal. Until then they’d tell us once in Settings.' },
  { what: 'Leaderboard: contests and your place in them', has: false, from: 'A leader posts the contest as an announcement. The place could come from the deals we already have for our own contests, not for the whole agency’s.' },
  { what: 'Billing: leads ordered from the agency', has: false, from: 'The bot can read the orders and invoices from their agency’s portal.' },
  { what: 'Calendar: trainings', has: false, from: 'The bot can read the training calendar, or a leader adds them.' },
  { what: 'Call log: calls taken today from the agency’s phone line', has: false, from: 'The bot can read them. Calls through our own Dialer and the call sheets are there today.' },
  { what: 'Overview and Pay: next pay day', has: true, from: 'From the first payment dates and their comp level. It’s an estimate until the money lands, so it says expected.' },
  { what: 'Pay: submitted, paid, and Mine and Team', has: true, from: 'What Pay has today.' },
  { what: 'Clients: what one pays you', has: true, from: 'The same math as Pay, for the carriers Pay has rates for. The others say no number.' },
  { what: 'Overview: sold this week, and more or less than last week', has: true, from: 'Their deals.' },
  { what: 'Overview: booked this week', has: true, from: 'Their calendar.' },
  { what: 'Overview and Clients: not in force yet, in force, needs you', has: true, from: 'Their deals and clients, with the first payment dates.' },
  { what: 'Dialer hours left', has: true, from: 'The Dialer’s own count.' },
  { what: 'Leads: how many are hot, booked, follow up, sold, no show', has: true, from: 'Their leads.' },
  { what: 'Agents: how far each one is, what’s going on, right now, AP', has: true, from: 'The team’s list, the calls that are on, and the deals.' },
  { what: 'Recruiting: waiting, call booked, on their way, joined', has: true, from: 'The applications.' },
  { what: 'Call log: not finished, call back, sold, not interested, what’s working', has: true, from: 'The call sheets and quick logs.' },
]
