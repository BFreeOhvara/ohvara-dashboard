// P1242 — sample announcements, in memory only (the sample clock is Mon, Nov 2 2026, 2:14 PM Central).
// ?teammember=house = a teammate; ?agency=house = the leader. ?news=post|picture|contest|read|two|none picks what's up.
import { SAMPLE_CLOCK_MS } from './recruitCalls1211.js'
import PIC from '../assets/sample-trip-1242.svg'
import { dayEnd } from '../lib/announce1242.js'

const BOARD = you => [
  { id: 's-dev', name: 'Dev P.', sales: 3, ap: 5400 }, { id: 's-ana', name: 'Ana R.', sales: 2, ap: 4200 },
  { id: 's-lead', name: 'Marcus T.', sales: 1, ap: 3200 }, { id: 's-own', name: 'You', sales: 1, ap: 2100, you },
  { id: 's-ben', name: 'Ben K.', sales: 1, ap: 1500 }, { id: 'wa:sample1', name: 'Rosalind S.', sales: 1, ap: 1200 },
].map(p => (p.id === 's-own' && !you ? { ...p, name: 'Dana W.' } : p))
const base = { picture: null, ends_at: null, ended_at: null, goal: null, prize: '', count_from: null, read: false, reads: 5, people: 8, discord: false, by: 'Marcus T.' }
const at = s => new Date(s).toISOString()
const CONTEST = { ...base, id: 'n-contest', title: 'Most sales by Friday', body: 'Every sale from this morning counts. Post your deals so they show.', prize: 'Dinner for two, on me', goal: 'sales',
  at: at('2026-11-02T15:10:00Z'), count_from: at('2026-11-02T06:00:00Z'), ends_at: dayEnd('2026-11-06') }
const POST = { ...base, id: 'n-post', title: 'Training moves to 8:30 tomorrow', body: 'Same Discord room, 15 minutes earlier. We’re going over the new Mutual of Omaha rates, so bring your questions.', at: at('2026-11-02T18:40:00Z') }
const PAST = [
  { ...base, id: 'n-oct', title: 'Most AP in October', body: 'Biggest month wins.', goal: 'ap', prize: 'A new headset', at: at('2026-10-01T14:00:00Z'), count_from: at('2026-10-01T05:00:00Z'), ends_at: dayEnd('2026-10-31'), read: true, reads: 8,
    board: [{ id: 's-dev', name: 'Dev P.', sales: 7, ap: 14100 }, { id: 's-ana', name: 'Ana R.', sales: 5, ap: 12600 }, { id: 's-ben', name: 'Ben K.', sales: 4, ap: 8800 }] },
  { ...base, id: 'n-fay', title: 'Welcome Fay to the team', body: 'She passed her exam on Tuesday and starts calls this week. Say hi.', at: at('2026-10-20T16:00:00Z'), ends_at: dayEnd('2026-10-27'), read: true, reads: 7 },
]
const q = () => new URLSearchParams(window.location.search)
const SCENES = { post: [POST], picture: [{ ...POST, id: 'n-pic', title: 'Team trip is booked', body: 'January 16 to 18. Everyone on the team is invited. Details are in the Discord.', picture: PIC }], contest: [CONTEST], read: [{ ...CONTEST, read: true }], two: [POST, CONTEST], none: [] }
let rows = null
const subs = new Set()
const list = () => (rows ||= [...(SCENES[q().get('news')] || SCENES.contest), ...PAST])
const put = next => { rows = next; subs.forEach(f => f()) }
const wait = () => new Promise(r => setTimeout(r, 250))
export const sampleSub = f => { subs.add(f); return () => subs.delete(f) }
export const sampleSnap = () => list()
export const sampleBoard = (a, leader) => a.board || (a.goal ? BOARD(true).map(p => (leader && p.you ? { ...p, name: 'You' } : p)) : [])
export const SAMPLE_NOW = SAMPLE_CLOCK_MS
export const SAMPLE_NEWS_API = {
  async read(id) { put(list().map(a => (a.id === id ? { ...a, read: true, reads: a.read ? a.reads : a.reads + 1 } : a))) },
  async save(v) {
    await wait()
    const fields = { title: v.title.trim(), body: v.body.trim(), picture: v.picture || null, goal: v.goal || null, prize: v.goal ? v.prize.trim() : '', ends_at: v.end ? dayEnd(v.end) : null, discord: !!v.discord }
    put(v.id ? list().map(a => (a.id === v.id ? { ...a, ...fields } : a)) : [{ ...base, ...fields, id: `n${Date.now()}`, at: at(SAMPLE_NOW), count_from: at('2026-11-02T06:00:00Z'), reads: 0, by: 'You' }, ...list()])
  },
  async end(id) { await wait(); put(list().map(a => (a.id === id ? { ...a, ended_at: at(SAMPLE_NOW) } : a))) },
  async remove(id) { await wait(); put(list().filter(a => a.id !== id)) },
}
