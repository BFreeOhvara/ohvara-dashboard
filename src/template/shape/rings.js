import { NEWS } from './agency.js'

// P1293 — what the bell says in the new version. Today's sample bell names people who aren't anywhere else in the sample, says our team is on it,
// and opens a page. Here every line is somebody they can find, and it opens exactly that person. Two new kinds: their agency's news (read right in
// the bell) and what a carrier is waiting for. at = the sample's own clock. Pure (node --test reads it).
//   who: 'team' = for people on a team, 'agency' = for people on our team. came = how many people Eterna brought in (a leader reads it once)
const news = NEWS.map((n, i) => ({ id: n.id, kind: 'news', at: n.wall, title: n.title, what: 'From your agency', read: i > 0, who: 'agency', news: n }))
export const RINGS = [
  { id: 'r-soon', kind: 'booking', at: '2026-11-02T13:45', title: 'In 15 minutes: Owen Price', what: '2:00 PM · Mesa, AZ', to: '/leads/sample-lead-7' },
  { id: 'r-need', kind: 'todo', at: '2026-11-02T13:40', title: 'Robert Chen needs a phone interview', what: 'Northfield Mutual asked for it', to: '/clients/sample-client-3', who: 'agency' },
  { id: 'r-book', kind: 'booking', at: '2026-11-02T11:02', title: 'Booked: Dana Example, Thu 3:00 PM', what: 'Austin, TX', to: '/leads/sample-lead-1' },
  { id: 'r-msg', kind: 'message', at: '2026-11-02T10:20', title: 'New message from Ohvara Support', what: 'We’ll look at your hours and come back to you today.', to: '/messages' },
  { id: 'r-miss', kind: 'live', at: '2026-11-02T09:12', title: 'You missed Carla Jones’s transfer', what: 'We’re calling them for you', to: '/leads/sample-lead-2' },
  { id: 'r-post', kind: 'message', at: '2026-11-02T09:10', title: 'Marcus posted: Most sales by Friday', what: 'Prize: Dinner for two, on me', to: '/?announcement=n-contest', who: 'team' },
  { id: 'r-sign', kind: 'todo', at: '2026-10-30T09:05', title: 'Larkfield Life is ready for you to sign', what: 'It takes about 5 minutes', to: '/carriers', who: 'agency', read: true },
  { id: 'r-pay', kind: 'risk', at: '2026-10-29T08:15', title: 'Ann Lee’s payment didn’t go through', what: '$64.10, due Oct 28', to: '/clients/sample-client-7', read: true },
  ...news,
]
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const clock = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const before = d => new Date(Date.parse(`${d}T12:00:00Z`) - 864e5).toISOString().slice(0, 10)
// In the shape every bell line has: { id, type, kind, title, what, time, group, to, unread, at }.
const cameIn = n => (n > 0 ? [{ id: 'r-came', kind: 'moved', at: '2026-11-02T12:14', title: `${n} ${n === 1 ? 'person' : 'people'} came in from Eterna`, what: 'Nobody got a message about it', to: '/team?show=eterna' }] : [])
export function ringsFor({ agency = false, team = false, came = 0 }, read = new Set(), today = '2026-11-02') {
  return [...RINGS, ...cameIn(came)].filter(r => (r.who === 'agency' ? agency : r.who === 'team' ? team : true)).map(({ read: old, at, ...r }) => {
    const d = at.slice(0, 10), group = d === today ? 'today' : d === before(today) ? 'yesterday' : 'earlier'
    return { ...r, type: r.id, group, time: group === 'today' ? clock(at.slice(11)) : `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`, unread: !old && !read.has(r.id), at: new Date(`${at}:00-06:00`).toISOString() }
  }).sort((a, b) => b.at.localeCompare(a.at))
}
