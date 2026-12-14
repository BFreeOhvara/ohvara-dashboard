// P1169 — which price column an agent is on, and the words that follow from it (no React: node --test reads it; the hooks are in tier1169.js).
//   public  on no team                       Servicing $499/mo + $299 per extra 100 clients
//   agency  on an agency (or owns one)       Servicing $429/mo + $249 per extra 100 clients
//   house   on our team (Saint Imperial)     Servicing $399/mo flat
import { AGENCY_PRICES, HOUSE_PRICES, PUBLIC_PRICES } from '../lib/agency1131.js'

const usd = c => `$${Math.round(Number(c) / 100).toLocaleString('en-US')}`

// my_team() -> the column. A team member's team kind; an agency owner is on agency prices.
export function tierOf(mine) {
  const kind = mine?.team?.kind || (mine?.own_agency ? 'agency' : null)
  return kind === 'house' ? 'house' : kind === 'agency' ? 'agency' : 'public'
}

// Settings' role line: Team Leader (our team), Agency owner, else Agent.
export function roleWord(mine) {
  if (mine?.own_agency || (mine?.leader && mine?.team?.kind === 'agency')) return 'Agency owner'
  return mine?.leader ? 'Team Leader' : 'Agent'
}

const SERVICING = { public: PUBLIC_PRICES, agency: AGENCY_PRICES, house: HOUSE_PRICES }
// "$399/mo" and, where it applies, "+ $249 per extra 100 clients".
export function servicingPrice(tier = 'public', prices = null) {
  const p = prices || SERVICING[tier] || PUBLIC_PRICES
  const step = tier === 'house' ? 0 : Number(p.servicing_step_cents || 0)
  return { main: `${usd(p.servicing_cents)}/mo`, extra: step ? `+ ${usd(step)} per extra 100 clients` : 'Flat, any number of clients' }
}

