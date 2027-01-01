// P1235 — the portal's own rules, for Athena's server function: how a lead or client reads, which results fit, what a time
// means. Edge functions can't import from src, so `npm run sync:athena` packs this into supabase/functions/athena/portal.js
// (never edit that file); src/p1235.test.js fails when it is out of date.
export { toLead, toClient, wallOf } from './agentReal.js'
export { agentStatusOf, agentStatus, resultsFor, lockedWhy, needsResult, followUpPick } from '../template/agentView.js'
export { zoneOf } from './callSlots.js'
export { zonedTimeToUtcIso } from './timezones.js'
export { statusOf as listStatus, REMOVED_LABEL, REMOVED_ORDER, leadTypeLabel, peopleWords } from './reactivation.js'
export { CARRIER_CATALOG } from './carriers/catalog.js'
export { faqFor } from '../template/helpFaq.js'
export { fixText, wayText } from './way1300.js' // P1300: the way to the first sale, for somebody licensed who hasn't sold yet. P1301: and what Eterna wants fixed
export { GRID_WORD as PAY_GRID, LEAD_NOTE as PAY_LEAD_NOTE, SEES_LEAD as PAY_SEES_LEAD, SEES_WHAT as PAY_SEES, isGrid as payGrid, levelLine as payLevelLine, nameOf as payName, noOf as payNo, outWord as payOut, realLine as payRealLine, selfOf as paySelf, selfWord as paySelfWord, whoOf as payWho, whyOf as payWhy } from './pay1243.js' // P1243, P1286
