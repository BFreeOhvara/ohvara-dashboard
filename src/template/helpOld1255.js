// P1255 — who has the new Help. Until Brayden says yes for everyone it's the test team only; everybody else keeps the seven
// answers from before, word for word. To turn it on for all: HELP_FOR_ALL = true (then this list can go).
export const HELP_FOR_ALL = false
export const HELP_TEAMS = ['bd8e5c95-dbef-46df-bc48-4bafbb1ce654'] // CC Test Agency
export const newHelp = ({ team = null, test = false, sample = false } = {}) => HELP_FOR_ALL || test || sample || HELP_TEAMS.includes(team)

const BEFORE = [
  ['How do I tell you how a call went?', 'Open Leads. An appointment is under All leads; live calls and hot leads are under Hot leads & live transfers. Tap Mark result (or the result buttons) and pick one. Our team handles what comes next.'],
  ['Who works my clients?', 'Our team does: the review call, the carrier and every change after. You see where each one stands under Clients.'],
  ['When am I charged?', 'Your first payment covers your first 4 days of leads. Your leads start once that payment reaches us, usually 2 to 3 business days later, and Billing shows the day. Then each night we charge one more day, so you’re always paid 4 days ahead and your leads never stop. If a payment fails, your leads keep running through the days already paid while you fix it. Your products, card and charges are in Billing.'],
  ['Can I change the hours I take calls?', 'Yes. Open Settings, then your call hours. We only book inside those hours.'],
  // P1120
  ['What is the team?', 'Agents on our team pay team prices and get live coaching from their Team Leader on calls. To join, open Billing, tap Apply on Join our team, then pick a time for a 15-minute call. Or join from a Team Leader’s invite.'],
  ['How do I start my own team?', 'Open Billing and tap Start your team on Build your own team. It’s a separate thing from joining ours: you run your own agents and pay a monthly team fee.'],
  ['How do I reach a person?', 'Message Ohvara Support. We answer, usually the same day.'],
]
export const OLD_HELP = BEFORE.map(([q, a], i) => ({ id: `before-${i}`, group: '', q, a, words: '' }))
