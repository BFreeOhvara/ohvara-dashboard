// P1301 (Brayden, Jan 1) — the onboarding packet tracks itself. What Eterna shows about somebody's steps, in plain words: how we know a step is done, why
// one is open again, what Eterna wants fixed, and what a leader is told. Whether a step is done is in tracker1223.js, because the leader's list and the
// bot use that too. The facts come from the server as p.packet (packet_json in the database; what each one means is in tracker1223.js).
// Pure: no React, no network. supabase/functions/_shared/packet1301.js is a copy (npm run sync:athena; a test checks it).
import { anyMoved, carriersMet, daysSince, ETERNA_OK, eternaSays, eternaSaysNo, FORM_OPEN, saidFixed, shortDate, SIGN_OPEN, statesOf, withRules } from './tracker1223.js'

export const MY_REQUESTS = 'https://agent.goeterna.com/my-requests'
// The one place orientation's hours are written. start = weekday, hour and minute in New York. Eterna's own calendar says 3 to 6 PM.
export const ORIENTATION = { start: [1, 15, 0], days: 'Monday to Thursday', hours: '3 to 6 PM Eastern', by: '9 AM Eastern Monday' }
export const ORIENT_DAYS = `Come all four days, ${ORIENTATION.days}, ${ORIENTATION.hours}.`
export const ORIENT_SIGN_UP = `Sign up by ${ORIENTATION.by}. ${ORIENT_DAYS}`

export const FIX = 'Needs Agent Correction' // Eterna sent their form back, with a note that says what to change
export const LATE_DAYS = 2 // signed this long ago and no carrier has moved

// Eterna has their signature and looks at it, so no carrier has anything to sign yet.
const LOOKING = ['DocuSign Signed', 'Apps Submitted to Carriers', 'Pending Admin Review', 'Agent Creation Failed', FIX]
const first = n => String(n || '').trim().split(/\s+/)[0] || ''
const has = rules => rules?.eterna !== false

// ── How we know ──
const moved = p => (p.carriers || []).filter(c => c.at && anyMoved({ carriers: [c] })).map(c => String(c.at)).sort().at(-1) || null
// The day Eterna showed it, or '' when it says nothing about this step. undefined = Eterna says so, and nobody knows the day.
function eternaDay(p, key, rules) {
  const k = p.packet || {}
  if (key === 'contracts') return carriersMet(p, withRules(rules)) || anyMoved(p) ? moved(p) || k.read : ''
  if (key === 'states') { const s = statesOf(p, rules); return k.read && s.have >= s.now ? k.read : '' }
  if (key === 'eterna_form' || key === 'eterna_sign') return eternaSays(p, key) ? k.signed || (anyMoved(p) ? moved(p) : k.at) || k.kept : ''
  if (key === 'old_contracts') return eternaSays(p, key) ? k.read : ''
  if (key === 'eterna') return k.st && k.st !== 'Invalid' ? k.at || k.kept : ''
  if (key === 'new_email') return k.mail ? k.kept : ''
  if (key === 'npn_issued') return k.npn ? k.read || k.kept : ''
  if (key === 'license') return k.npn && p.states?.length && k.read ? k.read : ''
  if (key === 'fingerprints_done') return k.npn && ETERNA_OK.includes(k.st) ? k.at || k.kept : ''
  if (key === 'crm') return k.call || ''
  return ''
}
const PAGE = /\s*\(their page\)$/
// "From Eterna, Dec 30", "You said so", "Marcus said so". '' = only a later step shows it, and then it says nothing. you = the person reads it about
// themselves. who = the name on the leader's own sign-in, so their own tick says "You said so" to them. tick = theirs, when the page calls the step
// something else than the leader's list.
export function howKnown(p, key, rules, { you = false, who = '', tick = p.done?.[key] } = {}) {
  const d = has(rules) ? eternaDay(p, key, rules) : ''
  if (d !== '') return d ? `From Eterna, ${shortDate(d)}` : 'From Eterna'
  if (!tick) return ''
  const by = String(tick.by || '').trim(), own = !by || PAGE.test(by)
  if (own) return you ? 'You said so' : `${first(by || p.name) || 'They'} said so`
  if (/^eterna$/i.test(by)) return tick.at ? `From Eterna, ${shortDate(tick.at)}` : 'From Eterna'
  return !you && who && by === who ? 'You said so' : `${first(by)} said so`
}

// ── Open again ──
// They ticked it, and a newer update from Eterna that was kept says it isn't done. One plain line why. '' = nothing of the kind.
export function whyOpen(p, key, rules, you = true) {
  if (!has(rules) || !p.done?.[key] || !eternaSaysNo(p, key)) return ''
  const n = p.packet.outside, on = shortDate(key === 'old_contracts' ? p.packet.read : p.packet.kept), who = you ? 'You' : first(p.name) || 'They'
  return key === 'old_contracts' ? `${who} said ${you ? 'you' : 'they'} ended them. On ${on} Eterna still showed ${n} ${n === 1 ? 'carrier' : 'carriers'} at ${you ? 'your' : 'their'} last agency.`
    : key === 'eterna_form' ? `${who} said ${you ? 'you' : 'they'} filled it in. On ${on} Eterna was still waiting for it, so ${you ? 'open the link again and go through to the end' : 'go through it together'}.`
      : `${who} said ${you ? 'you' : 'they'} signed it. On ${on} Eterna was still waiting for it, so ${you ? 'open DocuSign’s email again' : 'look at DocuSign’s email together'}.`
}

// ── What Eterna wants fixed ──
// null, or { said, again, text, asked }: text = Eterna's own words, without names or numbers (null = the note didn't come along). said = they tapped "I fixed
// it" and Eterna looks at it now. again = they said so, and Eterna still shows it days later. The database has the same rule (packet_turn).
export function fixOf(p, rules) {
  const k = p?.packet
  if (!has(rules) || k?.st !== FIX) return null
  const said = saidFixed(k), again = !said && k.fixed && !(k.asked && Date.parse(k.asked) > Date.parse(k.fixed)) ? k.fixed : null // they said so, and days later Eterna still shows it
  return { text: k.fix || null, asked: k.asked || k.at || null, said, again }
}
export const FIX_TITLE = 'Eterna needs something from you'
export function fixWords(p, rules) {
  const f = fixOf(p, rules), lead = p.leader || 'your leader'
  if (!f) return null
  if (f.said) return { ...f, title: 'Eterna is looking at your fix', line: `You said you fixed it on ${shortDate(f.said)}. This goes away once Eterna says yes.` }
  return { ...f, title: FIX_TITLE, line: f.again ? `You said you fixed it on ${shortDate(f.again)}. Eterna still shows it, so look again.` : f.text ? '' : `Eterna sent your form back. ${lead} can see what they want changed.`,
    how: 'Change it on Eterna’s page, from the link in their email. Look in spam too.' }
}

// team_tracker() sends Eterna's own words next to the people, not in them, so nothing else that reads the list has them. Here they come together: for the
// leader's pages and the leader's Athena.
export const withFixes = d => (d?.fixes ? { ...d, people: (d.people || []).map(p => (p.packet && d.fixes[p.id] ? { ...p, packet: { ...p.packet, fix: d.fixes[p.id] } } : p)) } : d)

// ── Carrier contracts that can't have started ──
// What "Sign your carrier contracts" says while Eterna still looks at the form. '' = nothing to wait for.
export function lookingAt(p) {
  const k = p?.packet
  if (!k || !LOOKING.includes(k.st) || p.done?.contracts) return ''
  return k.st === FIX ? 'It goes on once Eterna has what they asked for.' : 'Eterna is checking your form. That takes 3 to 4 days.'
}
// Their start in Eterna is still open, wherever it stands: nobody can have sent them a contract yet.
export const eternaOpen = p => [...FORM_OPEN, ...SIGN_OPEN, ...LOOKING].includes(p?.packet?.st)
export const eternaBusy = p => eternaOpen(p) && !p.done?.contracts

// ── For the leader ──
// The form and the link: how long they've been on it. days = whole days since Eterna's status started.
export const onForm = (p, now = new Date()) => (eternaSays(p, 'eterna_form') === false && p.packet?.at ? Math.max(0, daysSince(p.packet.at, now) ?? 0) : null)
export const CONTRACT_CALL = 'Bring them to Eterna’s contracting call.'
// "SureLC email: Received" in the message for the VTR group: a carrier has moved, or they said they signed them.
export const gotSureLC = p => anyMoved(p) || !!p?.done?.contracts
