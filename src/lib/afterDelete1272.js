// P1272 — after somebody deletes their account, in words: what stops (the delete window), and the clients who need an agent (the admin's
// list). Pure, no React. The rules are the server's (407_p1272_after_delete.sql); this only says them.
import { nameOf } from './oldPolicy1250.js'
import { shortDate } from './tracker1223.js'

// The delete window for an agent. s: my_delete_stops(), null where it isn't on (the window then says what it always did).
export const BOOKINGS = 'Bookings you made stay on the calls Fulfillment already handled, without your name.'
export function stopLines(s) {
  if (!s) return null
  const told = s.agents > 0 ? ` ${s.agents === 1 ? 'Its agent is' : `Its ${s.agents} agents are`} told.` : ''
  return [
    `Nothing is charged to you again${s.card ? ', and your card comes off' : ''}. Time you already paid for isn’t refunded.`,
    s.dialer && 'Your Dialer stops right away.',
    s.team && `${s.team} ends ${s.ends ? shortDate(s.ends) : 'right away'}.${told}`,
    s.pays && 'You stop paying for your agents. What they keep goes on their own bills.',
    BOOKINGS,
  ].filter(Boolean)
}

// The admin's list. x: one client from admin_clients_alone().
export const aloneTitle = items => (items.length === 1 ? `${nameOf(items[0])} needs an agent` : `${items.length} clients need an agent`)
export const aloneSub = items => `Between two policies, and their agent is gone${items.every(x => x.test) ? ' · Test team' : ''}`
// Once the old one may go: who makes that call.
export const nextFor = x => (x.state !== 'ok' ? null
  : x.ours ? 'Our team makes the call to cancel it.'
    : `${x.couldnt ? 'Our team couldn’t finish this one. ' : ''}Somebody has to call ${x.old_car || 'the old carrier'} with them to cancel it.`)
// Who they can be given to: the test team's to the test team, everyone else's to everyone else (the server checks it too). Their old team first.
export const agentsFor = (x, agents, find = '') => (agents || [])
  .filter(a => !!a.test === !!x.test && `${a.name} ${a.team || ''}`.toLowerCase().includes(find.trim().toLowerCase()))
  .sort((a, b) => (b.team_id === x.team_id) - (a.team_id === x.team_id) || a.name.localeCompare(b.name))
