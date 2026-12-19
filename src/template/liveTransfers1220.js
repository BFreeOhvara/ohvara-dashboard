// P1220 (Brayden, Dec 19) — live transfers only come from Fresh leads (the AI caller puts a lead who says yes through
// to the agent). An agent without the Fresh leads product gets no live-transfer switch (desktop rail, phone Home,
// search), no live parts on the Hot leads tab, and the tab reads just "Hot leads". While Fresh leads is closed
// (P1161) the tab says Live transfers is Coming soon, the same way Fresh leads does. Agents who have Fresh leads keep
// it all. Pure words and lists here; the screens ask useProducts().has('leads').
import { LEADS_TABS } from './leadsTabs1147.js'
import { FRESH_SOON } from '../lib/freshLeads1161.js'

export const LIVE_SOON = FRESH_SOON
export const LIVE_SOON_LINE = 'When Fresh leads open, a lead who says yes can be put straight through to you. Until then, people who reply to your texts come here as hot leads.'
export const HOT_EMPTY_LIVE = 'When someone replies to your texts wanting to talk, or a live transfer comes in, they show here first. Call them fast.'
export const HOT_EMPTY_OWN = 'When someone replies to your texts wanting to talk, they show here first. Call them fast.'

export const hotTabLabel = live => (live ? 'Hot leads & live transfers' : 'Hot leads')
export const leadsTabsFor = live => LEADS_TABS.map(([k, name]) => [k, k === 'hot' ? hotTabLabel(live) : name])

// Booking hours on Settings: name live transfers only with Fresh leads.
export const hoursLine = live => (live ? 'When clients can book a call with you. Live transfers don’t follow these hours: they ring your cell while Taking live transfers is on.' : 'When clients can book a call with you, in your time zone.')

// The cell line on Settings: name live transfers only when they can ring it.
export const cellLine = ({ team = false, live = true } = {}) =>
  `Every Call rings it first, then we connect them from your Kinward number. ${live ? 'The Dialer and live transfers ring it too' : 'The Dialer rings it too'}${team ? ', and when you dial your Kinward number from it we know it’s you.' : '.'}`
