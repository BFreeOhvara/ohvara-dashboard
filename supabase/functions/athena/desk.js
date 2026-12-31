// athena — P1235: what she can see for one person, and who they mean. Built fresh from athena_facts() (migration 370), which
// only ever returns the signed-in person's own things. The one rule here: any doubt about WHO = ask, whatever the AI picked.
import { toLead, toClient, wallOf, agentStatusOf, agentStatus, needsResult, zoneOf, zonedTimeToUtcIso } from './portal.js'

export const wall = (at, tz) => wallOf(at, tz)
export const instant = (w, tz) => zonedTimeToUtcIso(w.slice(0, 16), tz)
const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const dayWord = w => { const d = new Date(`${w.slice(0, 10)}T12:00Z`); return `${D[d.getUTCDay()]}, ${M[d.getUTCMonth()]} ${d.getUTCDate()}` }
export const timeWord = w => { const [h, m] = w.slice(11, 16).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
export const whenWord = w => (w.length > 10 ? `${dayWord(w)} · ${timeWord(w)}` : dayWord(w))
// Their words, names and files are information: no tags, no line breaks, nothing that can pose as the app's own text.
// Half an emoji (a text cut in the middle of one) or a zero byte would make the database refuse the whole save.
export const clean = x => (typeof x === 'string' ? x.replaceAll('\u0000', '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '') : Array.isArray(x) ? x.map(clean) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clean(v)])) : x)
export const plain = (s, n = 300) => String(s ?? '').replace(/[<>[\]{}`\s]+/g, ' ').trim().slice(0, n)

const byId = (list, k) => { const m = new Map(); for (const x of list || []) { if (!m.has(x[k])) m.set(x[k], []); m.get(x[k]).push(x) } return m }
// Everyone this person can ask about: leads, clients, and (Team Leaders) the people on the Tracker.
export function peopleOf(f, now, team = []) {
  const tz = f.tz; const at = wallOf(now, tz); const ev = byId(f.events, 'lead_id'); const hot = new Map((f.hot || []).map(h => [h.lead_id, h])); const st = new Map((f.status || []).map(s => [s.policy_id, s]))
  const out = []; const soldTo = new Map()
  for (const r of f.leads || []) {
    const L = toLead(r, ev.get(r.lead_id) || [], tz); const h = hot.get(L.id); const key = h ? 'hot' : agentStatusOf(L)
    const p = { ref: `lead:${L.id}`, kind: 'lead', id: L.id, leadId: L.id, policyId: null, name: plain(`${L.first_name} ${L.last_name}`, 80) || 'No name', phone: L.rawPhone, state: L.state, L, hot: h || null, key,
      status: h ? 'Hot lead' : agentStatus(key).label, needs: !h && needsResult(L, at) }
    out.push(p); if (L.clientId) soldTo.set(L.clientId, p)
  }
  for (const c of f.clients || []) {
    const C = { ...toClient(c, st.get(c.id), [], tz), notes: c.notes }; const was = soldTo.get(c.id)
    const p = { ref: `client:${c.id}`, kind: 'client', id: c.id, leadId: was?.leadId || null, policyId: c.id, name: plain(`${c.client_first_name || ''} ${c.client_last_name || ''}`, 80) || 'No name', phone: c.client_phone || was?.phone || '', state: c.state || was?.state || '', C, L: was?.L || null, key: 'client',
      status: C.stage === 'needs_attention' ? 'Client, needs attention' : 'Client' }
    if (was) out.splice(out.indexOf(was), 1)   // one person, not two: the sale and the client it became
    out.push(p)
  }
  for (const t of team) if (!t.out) out.push({ ref: `team:${t.id}`, kind: 'team', id: t.id, name: plain(t.name, 80), phone: t.phone || '', state: '', key: 'team', status: 'On your team' })
  return out
}
// Who asked not to be contacted: closed that way, or their number is on the opt-out list (p.out, looked up in core.js).
export const isOut = p => !!p && (p.out || p.L?.stage === 'opted_out')
export const opted = desk => desk.people.filter(isOut)
// Who to call first, in order: live calls, hot leads (newest reply first), follow-ups that are due. Never someone who opted out.
export function nextUp(desk) {
  const day = wall(desk.now, desk.f.tz).slice(0, 10); const l = desk.people.filter(p => !isOut(p))
  return [...l.filter(p => p.key === 'live').map(p => ({ p, why: 'a live call to take or mark' })), ...l.filter(p => p.hot).sort((a, b) => (a.hot.hot_at < b.hot.hot_at ? 1 : -1)).map(p => ({ p, why: `a hot lead${p.state ? ` in ${p.state}` : ''}` })),
    ...l.filter(p => p.key === 'follow' && p.L.followAt && p.L.followAt.slice(0, 10) <= day).map(p => ({ p, why: 'a follow-up that’s due' }))].map(x => ({ ...x, name: x.p.name }))
}
export const sub = p => [isOut(p) ? 'Opted out, don’t contact' : p.status, p.state, p.L?.apptAt && p.key === 'booked' ? whenWord(p.L.apptAt) : null].filter(Boolean).join(' · ')

// ── Who they mean ──────────────────────────────────────────────────────────────────────────────────────────────────
export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const words = s => norm(s).split(' ').filter(Boolean)
function near(a, b) {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 9
  let row = Array.from({ length: b.length + 1 }, (_, i) => i); let last = null
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), last && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? last[j - 2] + 1 : 99)
    last = row; row = next
  }
  return row[b.length]
}
const slip = w => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0)
export function findPeople(people, said) {
  const t = words(said); if (!t.length) return []
  const all = f => people.filter(p => { const n = words(p.name); return t.every(w => n.some(x => f(w, x))) })
  const exact = all((w, x) => w === x); if (exact.length) return exact
  const part = all((w, x) => w.length >= 3 && x.startsWith(w)); if (part.length) return part
  return all((w, x) => near(w, x) <= Math.min(slip(w), slip(x)))
}
// Anyone a message names, loosely ("omars", "hadad"): only for checking who opted out, never for deciding who is meant.
export const named = (desk, text = desk.text) => { const t = words(text); return desk.people.filter(p => p.kind !== 'team' && words(p.name).some(w => w.length > 2 && t.some(x => x === w || x === `${w}s` || (w.length > 4 && near(x, w) <= 1)))) }
const close = (people, s) => { const l = [...new Set(people.filter(p => s.length > 2 && norm(p.name).startsWith(s.slice(0, 2))).map(p => p.name))].slice(0, 3); return l.length ? ` Nearest: ${l.join(', ')}. Ask if that is who they mean; don’t assume it.` : '' }
const POINTS = /^(he|him|his|she|her|hers|they|them|their|theirs|this|that|it|this one|that one|this person|that person|this lead|that lead|the lead|this client|that client|the client|this guy|that guy|the same one|same person)$/
export const refsIn = m => [...new Set((m?.cards || []).filter(c => c.type !== 'which').map(c => c.ref).filter(Boolean))]
// The people the chat was just about: the last message with anyone in it.
export function lastAbout(desk) {
  for (const m of [...desk.history].reverse().slice(0, 4)) {
    const r = refsIn(m); if (r.length) return r
    const at = p => norm(m.text).indexOf(norm(p.name))
    const named = desk.people.filter(p => p.name.includes(' ') && at(p) >= 0).sort((a, b) => at(a) - at(b)); if (named.length) return named.map(p => p.ref)   // in the order they were said
  }
  return []
}
export const ask = (desk, list) => {
  const rows = list.slice(0, 8).map(p => ({ ref: p.ref, name: p.name, sub: sub(p) })); const key = rows.map(r => r.ref).sort().join()
  if (!desk.cards.some(c => c.type === 'which' && c.key === key)) desk.cards.push({ type: 'which', key, rows })
  return { error: `More than one person fits, so nothing was done. The app shows them as buttons. Ask which one, in a few words${list.length > 8 ? `, or for the last name (${list.length} fit)` : ''}.` }
}
// name = who the AI thinks; said = the word the person typed for them. → { p } or { error }
// group: "the texas guys", for drafts and opening pages only, where the person still presses send themselves.
const GROUP = /\b(guys|people|folks|leads|clients|ones|everyone|everybody|all|both|them|those|these|appointments|calls|bookings|no shows?|follow ups?)\b/
const STATES = Object.fromEntries('AL:alabama AK:alaska AZ:arizona AR:arkansas CA:california CO:colorado CT:connecticut DE:delaware FL:florida GA:georgia HI:hawaii ID:idaho IL:illinois IN:indiana IA:iowa KS:kansas KY:kentucky LA:louisiana ME:maine MD:maryland MA:massachusetts MI:michigan MN:minnesota MS:mississippi MO:missouri MT:montana NE:nebraska NV:nevada NH:new_hampshire NJ:new_jersey NM:new_mexico NY:new_york NC:north_carolina ND:north_dakota OH:ohio OK:oklahoma OR:oregon PA:pennsylvania RI:rhode_island SC:south_carolina SD:south_dakota TN:tennessee TX:texas UT:utah VT:vermont VA:virginia WA:washington WV:west_virginia WI:wisconsin WY:wyoming'.split(' ').map(x => { const [k, v] = x.split(':'); return [k, v.replace('_', ' ')] }))
const NTH = /^(?:the )?(first|1st|second|2nd|third|3rd|last)(?: (?:one|person|lead|client|guy))?$/
const ORDER = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, last: -1 }
export function pin(desk, name, said, only = () => true, group = false) {
  if (!norm(said) && NTH.test(norm(desk.text))) said = desk.text   // "the first one" was the whole message
  const s = norm(said); const people = desk.people.filter(only)
  if (desk.pick) {   // they just tapped one of the buttons
    const p = desk.people.find(x => x.ref === desk.pick)
    if (p && (!s || POINTS.test(s) || findPeople([p], said).length || findPeople([p], name).length)) return only(p) ? { p } : { error: `That can’t be done for ${p.name}: ${p.status}.` }
  }
  if (!s || POINTS.test(s)) {
    const page = desk.page?.ref ? desk.people.find(p => p.ref === desk.page.ref) : null
    const refs = new Set([...lastAbout(desk), ...(page ? [page.ref] : [])]); const l = desk.people.filter(p => refs.has(p.ref))
    if (!l.length) return { error: 'It isn’t clear who they mean. Nothing was done. Ask who.' }
    if (l.length > 1) return ask(desk, l)
    if (name && !findPeople(l, name).length) return { is: l[0].name, error: `They’re talking about ${l[0].name}, not ${plain(name, 60)}. Nothing was done. Ask who they mean.` }
    return only(l[0]) ? { p: l[0] } : { error: `That can’t be done for ${l[0].name}: ${l[0].status}.` }
  }
  // "the first one": counted in the list she just gave
  const nth = s.match(NTH)
  if (nth) { const refs = lastAbout(desk); const p = desk.people.find(x => x.ref === refs.at(ORDER[nth[1]])); if (p && refs.length > 1 && name && !findPeople([p], name).length) return { is: p.name, nth: p, error: `“${plain(said, 40)}” is ${p.name}, from the list you just gave, not ${plain(name, 60)}. Try again with ${p.name}.` }; return p && refs.length > 1 ? (only(p) ? { p } : { error: `That can’t be done for ${p.name}: ${p.status}.` }) : { error: 'It isn’t clear who they mean. Nothing was done. Ask who.' } }
  // the word has to be theirs, from this message or the one just before
  const mine = [desk.text, ...desk.history.filter(m => m.role === 'you').slice(-2).map(m => m.text)].map(norm)
  if (!mine.some(t => ` ${t} `.includes(` ${s} `))) return { error: `They never said “${plain(said, 60)}”. Copy the word they typed, or ask who. Nothing was done.` }
  let l = findPeople(people, said)
  // The whole sentence copied instead of the name ("ellen park not interested, has coverage"): keep the words that are the name.
  if (!l.length && name && s.split(' ').length > 2) { const w = words(name).filter(x => s.split(' ').includes(x)); if (w.length) l = findPeople(people, w.join(' ')) }
  if (!l.length && group && GROUP.test(s)) { const one = people.filter(p => norm(p.name) === norm(name)); return one.length === 1 ? { p: one[0] } : one.length ? ask(desk, one) : { error: `Nobody on their list is called ${plain(name, 60)}. Copy the full name.` } }
  // "that dude from florida": one person from that state on the whole list, so it can only be them
  if (!l.length) { const st = Object.keys(STATES).find(k => ` ${s} `.includes(` ${STATES[k]} `)); const from = st ? desk.people.filter(p => p.kind !== 'team' && p.state === st) : []; if (from.length > 1 && !group) return ask(desk, from); if (from.length === 1) return only(from[0]) ? { p: from[0] } : { error: `That can’t be done for ${from[0].name}: ${from[0].status}.` } }
  if (!l.length) { const other = findPeople(desk.people, said); return { error: other.length === 1 ? `That can’t be done for ${other[0].name}: ${other[0].status}.` : `Nobody on their leads or clients is called “${plain(said, 60)}”.${close(people, s)} Nothing was done. Say so and ask for the name.` } }
  if (l.length > 1) { const full = l.filter(p => p.name.includes(' ') && ` ${norm(desk.text)} `.includes(` ${norm(p.name)} `)); if (full.length === 1) l = full }
  if (l.length > 1) return ask(desk, l)
  if (name && !findPeople(l, name).length) return { is: l[0].name, error: `“${plain(said, 60)}” is ${l[0].name}, not ${plain(name, 60)}. Nothing was done. Try again with the right person, or ask.` }
  return { p: l[0] }
}

// ── Their day ──────────────────────────────────────────────────────────────────────────────────────────────────────
const ITEM = { packet_check: 'packet check by our team', review_call: 'review call by our team', check_in: 'check-in call by our team' }
export function calendarOf(desk, from, to) {
  const { f, people } = desk; const rows = []
  for (const p of people) if (p.L?.apptAt && ['booked', 'showed'].includes(p.L.stage)) rows.push({ at: p.L.apptAt, ref: p.ref, name: p.name, what: p.L.kind === 'live_call' ? 'live call' : 'appointment', lead: p.leadId })
  const client = id => people.find(p => p.policyId === id)
  // P1281: the call to cancel an old policy is there for somebody who isn't a client yet too.
  for (const c of f.calls || []) if (c.old && !client(c.policy_id)) rows.push({ at: wallOf(c.at, f.tz), name: plain(c.who, 60) || 'Client', what: plain(c.label, 60) })
  for (const c of f.calls || []) if (client(c.policy_id)) rows.push({ at: wallOf(c.at, f.tz), ref: `client:${c.policy_id}`, name: client(c.policy_id).name, what: plain(c.label, 60) })
  for (const t of f.items || []) if (t.due_at && !t.done_at && ITEM[t.kind] && client(t.policy_id)) rows.push({ at: wallOf(t.due_at, f.tz), ref: `client:${t.policy_id}`, name: client(t.policy_id).name, what: ITEM[t.kind], ours: true })
  return rows.filter(r => r.at.slice(0, 10) >= from && r.at.slice(0, 10) <= to).sort((a, b) => (a.at < b.at ? -1 : 1))
}
export const theirZone = p => { const z = p.state ? zoneOf(p.state, p.L?.city) : null; return z || null }
// Every number in some words: { v: '1200', money, at: '$1,200' }. Clock times aren't numbers.
export const nums = s => [...String(s).replace(/\d{1,2}:\d{2}/g, ' ').matchAll(/(\$ ?)?(\d[\d,]*(?:\.\d+)?)(\s?%|\s?(?:percent|k|thousand|million)\b)?/gi)].map(m => ({ v: String(Number(m[2].replace(/,/g, '')) * (/k|thousand/i.test(m[3] || '') ? 1e3 : /million/i.test(m[3] || '') ? 1e6 : 1)), money: !!(m[1] || m[3]), at: m[0].trim() }))
