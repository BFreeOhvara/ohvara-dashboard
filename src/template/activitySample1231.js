import { dialerWords } from '../lib/activity1231.js'
// P1231 — sample Activity (nothing real). Three views: an agent, a Team Leader (the sample house team), admin.
// at = the viewer's wall time. `to` = where a tap goes. A teammate's billing never reaches a leader, so it isn't here either.
const T = '2026-11-02'
const day = back => new Date(Date.parse(`${T}T12:00:00Z`) - back * 86400000).toISOString().slice(0, 10)
let n = 0
const row = (back, time, kind, who, what, x = {}) => ({ id: `s${++n}`, at: `${day(back)}T${time}`, kind, who, what, by: 'me', byName: 'You', ...x })
const mate = { ana: { by: 's-ana', byName: 'Ana Ruiz' }, ben: { by: 's-ben', byName: 'Ben Cole' }, dev: { by: 's-dev', byName: 'Dev Shah' }, marcus: { by: 's-lead', byName: 'Marcus Taylor' }, nadia: { by: 's-nadia', byName: 'Nadia Voss' } }
const dial = (back, time, d, x) => row(back, time, 'dialer', 'Dialer', dialerWords(d), { to: { dialer: true }, ...x })

const MINE = [
  row(0, '14:06', 'text_auto', 'Gloria Santos', 'Automatic reminder text sent'),
  row(0, '13:41', 'hot', 'Tom Becker', 'Replied to your texts. Hot lead, call now', { to: { lead: 'sample-lead-1' } }),
  dial(0, '13:20', { calls: 48, connected: 6, booked: 1, secs: 4320 }),
  row(0, '13:05', 'request', 'Renee Ortiz', 'Address change sent to the carrier'),
  row(0, '12:32', 'text_auto', 'Owen Price', 'Automatic reminder text sent'),
  row(0, '11:58', 'agent_call', 'Ellen Park', 'You called · 6 min · Follow up', { connected: true }),
  row(0, '11:30', 'booked', 'Dana Example', 'Appointment booked for Thu, Nov 5, 3:00 PM'),
  row(0, '11:30', 'text_auto', 'Dana Example', 'Automatic confirmation text sent'),
  row(0, '11:28', 'lead_in', 'Dana Example', 'New lead'),
  row(0, '10:15', 'campaign', 'Spring mortgage list', 'Text campaign started · 412 leads'),
  row(0, '10:12', 'list_added', 'Spring mortgage list', '431 leads uploaded, 19 removed (12 repeats, 7 Do not call)'),
  row(0, '09:40', 'lapsed', 'Ann Lee', 'Payment didn’t go through. Save call opened', { icon: 'risk' }),
  row(0, '09:12', 'transfer', 'Carla Jones', 'Missed live call. We’re booking her a time'),
  row(0, '08:02', 'paid', 'Dialer plan', 'Renewed for November'),
  row(1, '20:00', 'paid', 'Lead spend', 'Payment went through'),
  row(1, '11:02', 'servicing', 'Luis Ortega', 'Old policy confirmed cancelled'),
  row(1, '10:40', 'voicemail', '(214) 555-0136', 'Left a voicemail on your number'),
  row(2, '16:20', 'form', 'Gloria Santos', 'Signed the cancel form'),
  row(2, '15:10', 'campaign', 'Fall refinance list', 'Text campaign finished · 388 texted, 41 replied, 6 booked'),
  row(2, '14:01', 'spend', 'Leads', 'Paused until Mon, Nov 2'),
  row(2, '09:30', 'dnc', 'Paul Greer', 'Marked Do not call'),
  row(3, '17:45', 'sold', 'Denise Walker', 'Sold. Now a client'),
  dial(3, '15:30', { calls: 62, connected: 9, booked: 2, sold: 1, secs: 6540 }),
  row(3, '13:15', 'outcome', 'Robert Chen', 'Follow up on Mon, Nov 2'),
  row(3, '12:20', 'pay_failed', 'Lead spend', 'Payment failed. We try again at 8 AM'),
  row(3, '10:05', 'clients_added', 'Client file', '12 clients added'),
]
// Older days, so the list has somewhere to scroll to.
const NAMES = ['Mark Daniels', 'Lena Fox', 'Owen Price', 'Ellen Park', 'Priya Nair', 'Hugh Carson', 'Rita Boyd', 'Sal Moreno', 'Kim Tran', 'Joan Pike']
const older = who => Array.from({ length: 24 }, (_, i) => i + 4).flatMap(b => {
  const a = NAMES[b % 10]; const c = NAMES[(b * 3 + 1) % 10]; const x = who[b % who.length]
  return [
    dial(b, '16:10', { calls: 30 + (b * 7) % 40, connected: 3 + b % 6, booked: b % 3, secs: 2400 + b * 130 }, x),
    row(b, '14:22', 'booked', a, 'Appointment booked', x),
    ...['13:40', '12:10', '11:45', '10:30'].map((t, k) => row(b, t, 'text_auto', NAMES[(b + k) % 10], 'Automatic text sent', x)),
    row(b, '10:28', 'lead_in', c, 'New lead', x),
    row(b, '09:15', b % 4 ? 'agent_call' : 'sold', c, b % 4 ? 'Called · no answer' : 'Sold. Now a client', x),
  ]
})

const TEAM = [
  row(0, '14:09', 'deal', 'Ana Ruiz', 'Deal posted on WhatsApp · American Amicable, term · $1,284 AP', { ...mate.ana, to: { team: 'agents' } }),
  row(0, '13:55', 'athena', 'Jasmine Whitmore', 'Exam booked → Passed. You said “She passed this morning”', { by: 'me', byName: 'You', undo: 'act-1', to: { team: 'tracker' } }),
  row(0, '13:48', 'recruit_call', 'Peter Nolan', 'Recruiting call done · Good fit', { ...mate.marcus, to: { team: 'recruiting' } }),
  dial(0, '13:02', { calls: 71, connected: 11, booked: 3, secs: 7080 }, mate.dev),
  row(0, '12:40', 'athena', 'Malik Osborne', 'North American → Completed. Marcus said “All done”', { ...mate.marcus, to: { team: 'tracker' } }),
  row(0, '12:15', 'applied', 'Bianca Flores', 'Applied from the sign-up link', { by: 'x', byName: '', to: { team: 'recruiting' } }),
  row(0, '11:44', 'tracker_step', 'Curtis Yates', 'Studying → Exam booked for Fri, Nov 6', { ...mate.nadia, to: { team: 'tracker' } }),
  row(0, '11:05', 'sold', 'Hugh Carson', 'Sold. Now a client', mate.ben),
  row(0, '10:50', 'joined', 'Grace Kim', 'Joined the team', { by: 'x', byName: '', to: { team: 'agents' } }),
  row(0, '09:58', 'deal_fixed', 'Dev Shah', 'Deal corrected on WhatsApp · $960 AP to $1,120 AP', { ...mate.dev, to: { team: 'agents' } }),
  row(1, '18:31', 'recruit_call', 'Tasha Greene', 'Booked a recruiting call for Tue, Nov 3, 5:00 PM', { by: 'x', byName: '', to: { team: 'recruiting' } }),
  row(1, '15:20', 'tracker_file', 'Eterna file', '6 people updated, 1 added', { ...mate.nadia, to: { team: 'tracker' } }),
  row(2, '13:36', 'carrier', 'Victor Andrade', 'Mutual of Omaha → Sent to Carrier', { ...mate.nadia, to: { team: 'tracker' } }),
  row(2, '11:20', 'coached', 'Ben Cole', 'You listened to a call · 8 min'),
  row(3, '16:05', 'leader', 'Nadia Voss', 'Made a Team Leader'),
  row(3, '11:10', 'left', 'Eli Park', 'Left the team', { by: 'x', byName: '' }),
]
const sort = rows => [...rows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
const ME = { by: 'me', byName: 'You' }
const AGENT_ROWS = sort([...MINE, ...older([ME])])
const LEADER_ROWS = sort([...MINE, ...TEAM, ...older([ME, mate.ana, mate.ben, mate.dev])])

const ADMIN_NAMES = { me: 'Dana Whitfield' }
const ADMIN_ROWS = sort(LEADER_ROWS.map(r => ({ ...r, byName: ADMIN_NAMES[r.by] || r.byName, to: null, undo: null, what: r.what.replace('You said', 'Dana said').replace(/^You called/, 'Called').replace('You listened', 'Dana listened').replace('your number', 'their number').replace('your texts', 'their texts') }))
  .concat([
    row(0, '12:58', 'plan', 'Growth plan', 'Changed from Starter, from Dec 1', { by: 's-cara', byName: 'Cara Lin' }),
    row(0, '09:20', 'pay_failed', 'Servicing plan', 'Payment failed. We try again at 8 AM', { by: 's-gus', byName: 'Gus Hale' }),
    row(0, '08:45', 'admin', 'Dialer price', 'Changed by admin', { by: 'x', byName: 'Brayden' }),
  ]))

const PEOPLE = Object.values(mate).map(m => ({ id: m.by, name: m.byName })).sort((a, b) => a.name.localeCompare(b.name))
export const sampleActivity = scope => (scope === 'admin'
  ? { rows: ADMIN_ROWS, people: [{ id: 'me', name: 'Dana Whitfield' }, ...PEOPLE, { id: 's-cara', name: 'Cara Lin' }, { id: 's-gus', name: 'Gus Hale' }].sort((a, b) => a.name.localeCompare(b.name)) }
  : scope === 'leader' ? { rows: LEADER_ROWS, people: PEOPLE } : { rows: AGENT_ROWS, people: [] })
