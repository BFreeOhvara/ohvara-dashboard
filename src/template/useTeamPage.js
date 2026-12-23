// P1159 — the Team tab's data. Real account: my_team (who sees the tab), team_page (agents and their numbers),
// team_invites, team_live_calls, team_live (P1165: live status, every few seconds). Sample (/template, ?agency=house|active|past_due|canceling): the
// same shapes from the sample agency, with Invite, Cancel, Approve and Decline changing them in memory only.
import { crowd, crowdSize } from './crowd1230.js'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useDataSource } from './data'
import { useAccount } from './kit'
import { useMyTeam } from './useMyTeam'
import { useAgency } from './useAgency'
import { showsTeamTab } from '../lib/team1120'
import { isTeamMember } from '../lib/team1183.js'
import { isOn } from '../lib/agency1131.js'
import { SAMPLE_TRACKER } from './trackerSample1223.js'

const at = n => new Date(Date.now() - n * 3600000).toISOString()
// P1169: the sample team's AP by day (last 30) and by month (last 12), for the header's sparkline.
const SAMPLE_TREND = {
  days: Array.from({ length: 30 }, (_, i) => Math.max(0, Math.round(1800 + 1400 * Math.sin(i / 3.2) + i * 90 - (i % 6 === 0 ? 1600 : 0)))),
  months: Array.from({ length: 12 }, (_, i) => Math.round(26000 + i * 4200 + 6000 * Math.sin(i / 1.7))),
}

// Sample numbers per agent: [week appts, week sales, week AP, month appts, month sales, month AP, dialer min this week, hours since active, on]
const NUMBERS = {
  's-own': [6, 2, 3600, 21, 6, 11400, 310, 1, true],
  's-ana': [5, 2, 4200, 18, 5, 12600, 280, 3, true],
  's-ben': [4, 1, 1500, 16, 4, 8800, 240, 5, true],
  's-cara': [3, 1, 2100, 11, 3, 6300, 95, 26, true],
  's-dev': [7, 3, 5400, 22, 7, 14100, 400, 2, true],
  's-eli': [0, 0, 0, 2, 0, 0, 0, 120, false],
  's-fay': [2, 1, 1800, 9, 2, 3900, 60, 30, true],
  's-gus': [1, 0, 0, 4, 1, 1200, 30, 48, true],
  's-hana': [0, 0, 0, 0, 0, 0, 0, 200, false],
}
// P1169: today and all time from the same numbers; Fay has one sale with no AP yet (the "add AP" nudge).
// s-own is the sample account (Dana): red = the colour her name gives the nav avatar, which has no saved colour here.
const COLORS = { 's-own': 'red', 's-ana': 'green', 's-ben': 'yellow', 's-cara': 'red', 's-dev': 'blue', 's-eli': 'green', 's-fay': 'yellow', 's-gus': 'red', 's-hana': 'blue' }
const row = (id, name, extra = {}) => {
  const n = NUMBERS[id] || [0, 0, 0, 0, 0, 0, 0, 2, false]
  const noAp = id === 's-fay' ? 1 : 0
  return {
    agent_id: id, name, avatar_color: COLORS[id] || null, on: n[8], last_active: at(n[7]), joined_at: at(24 * 12),
    today: { appointments: Math.ceil(n[0] / 4), sales: n[1] ? 1 : 0, ap: n[1] ? Math.round(n[2] / n[1]) : 0, no_ap: 0 },
    week: { appointments: n[0], sales: n[1], ap: n[2], no_ap: noAp }, month: { appointments: n[3], sales: n[4], ap: n[5], no_ap: noAp },
    all: { appointments: n[3] * 5, sales: n[4] * 5, ap: n[5] * 5, no_ap: noAp },
    dialer_minutes_week: n[6], dialer_month: { dials: n[6] * 3, connects: Math.round(n[6] / 4), talk_secs: n[6] * 25, sold: n[4] },
    ...extra,
  }
}

// ── Sample store (invites, join requests, agents who joined): shared by the page, reset on reload ──────────────────
let sample = null
const subs = new Set()
const emit = () => subs.forEach(f => f())
const state = () => {
  if (!sample) {
    sample = {
      invites: [
        { id: 'i1', channel: 'email', to: 'jordan.reyes@example.com', sent_at: at(30), expires_at: at(-24 * 5) },
        { id: 'i2', channel: 'sms', to: '+15125550147', sent_at: at(4), expires_at: at(-24 * 6.8) },
      ],
      requests: [
        { id: 'r1', agent_id: 's-ivy', name: 'Ivy Moreno', email: 'ivy.moreno@example.com', at: at(5) },
        { id: 'r2', agent_id: 's-jon', name: 'Jon Price', email: 'jon.price@example.com', at: at(28) },
      ],
      joined: [],
      listening: null,  // P1165: the sample call he's listening to
      leaders: { 's-ana': true },  // P1187: Team Leaders besides the owner (Make / Remove as Team Leader)
    }
  }
  return sample
}
const set = patch => { sample = { ...state(), ...patch }; emit() }
const wait = () => new Promise(r => setTimeout(r, 300))

export const SAMPLE_TEAM_API = {
  tracker: SAMPLE_TRACKER, // P1223
  async invites() { return state().invites },
  async invite(channel, to) {
    await wait()
    const s = state()
    const rest = s.invites.filter(i => i.to !== to)
    set({ invites: [{ id: `i${Date.now()}`, channel, to, sent_at: new Date().toISOString(), expires_at: at(-24 * 7) }, ...rest] })
    return { ok: true }
  },
  // P1184: the sample team's sign-up link.
  async joinLink() { return state().link || { code: 'saint-imperial', on: true, team: 'Saint Imperial', kind: 'house', joined: 3 } },
  async joinLinkSet(on) { await wait(); const l = { ...(await SAMPLE_TEAM_API.joinLink()), on: on === true }; set({ link: l }); return l },
  async joinLinkNew() { await wait(); const l = { ...(await SAMPLE_TEAM_API.joinLink()), on: true, code: `saint-imperial-${Math.random().toString(16).slice(2, 6)}` }; set({ link: l }); return l },
  // P1187: make / remove a Team Leader (sample: in memory).
  async leaderSet(id, on) { await wait(); set({ leaders: { ...state().leaders, [id]: on === true } }); return { ok: true, leader: on === true, changed: true } },
  async inviteCancel(id) { await wait(); set({ invites: state().invites.filter(i => i.id !== id) }); return { ok: true } },
  async requests() { return state().requests },
  async decide(id, approve) {
    await wait()
    const s = state()
    const r = s.requests.find(x => x.id === id)
    set({ requests: s.requests.filter(x => x.id !== id), joined: approve && r ? [...s.joined, row(r.agent_id, r.name, { joined_at: new Date().toISOString(), on: false, last_active: at(1) })] : s.joined })
    return { ok: true }
  },
  async live() { return [] },
  // P1165: live status per agent (sample: Ana on a call, Dev dialing, a few available, the rest offline).
  async agentsLive() {
    const since = new Date(Date.now() - 134000).toISOString()
    const call = { id: 'sc-ana', kind: 'dialer', client: 'Mary', since, listening: state().listening === 'sc-ana', can_listen: true }
    const live = { 's-ana': ['call', 7], 's-dev': ['dialing', 12], 's-own': ['available', 4], 's-ben': ['available', 9], 's-fay': ['available', 2], 's-cara': ['offline', 3] }
    return Object.keys(NUMBERS).concat(state().joined.map(j => j.agent_id)).map(id => ({
      agent_id: id, status: live[id]?.[0] || 'offline', calls_today: live[id]?.[1] ?? 0, call: id === 's-ana' ? call : null,
    }))
  },
  // P1188: sample delete / link (nothing leaves the page).
  async winDelete(id) { await wait(); set({ goneWins: [...(state().goneWins || []), id] }); return { ok: true } },
  async waLink(key, agentId) { await wait(); set({ linkedWa: { ...(state().linkedWa || {}), [key]: agentId || null } }); return { ok: true, deals: 2 } },
  async waName(key, name) { await wait(); set({ namedWa: { ...(state().namedWa || {}), [key]: String(name || '').trim() || null } }); return { ok: true } },
  async listenStart(callId) { await wait(); set({ listening: callId }); return { ok: true } },
  // P1210: Recruiting (sample applicants, in memory) and the WhatsApp team roster.
  async recruits() { return sampleRecruits() },
  async recruitUpdate(id, { stage = null, note = null, assign = null, unassign = false } = {}) {
    await wait()
    const cur = sampleRecruits().apps.find(a => a.id === id)
    if (!cur) throw new Error('That application is gone')
    const me = SAMPLE_ME
    const log = [...cur.log]
    const patch = {}
    if (stage && stage !== cur.stage) { log.unshift({ at: new Date().toISOString(), by: me.name, kind: 'stage', from: cur.stage, to: stage }); Object.assign(patch, { stage, stage_at: new Date().toISOString(), status: stage === 'not_fit' ? 'declined' : 'pending' }) }
    if (unassign) { log.unshift({ at: new Date().toISOString(), by: me.name, kind: 'assign', note: 'Nobody handling it' }); Object.assign(patch, { assigned_to: null, assigned_name: null }) }
    else if (assign) { const l = SAMPLE_LEADERS.find(x => x.id === assign); log.unshift({ at: new Date().toISOString(), by: me.name, kind: 'assign', note: `${l?.name} is handling it` }); Object.assign(patch, { assigned_to: assign, assigned_name: l?.name || null }) }
    if (note && note.trim()) log.unshift({ at: new Date().toISOString(), by: me.name, kind: 'note', note: note.trim() })
    set({ recruitEdits: { ...(state().recruitEdits || {}), [id]: { ...(state().recruitEdits || {})[id], ...patch, log } } })
    return { ok: true }
  },
  async recruitInvite(id) {
    await wait()
    const cur = sampleRecruits().apps.find(a => a.id === id)
    const log = [{ at: new Date().toISOString(), by: SAMPLE_ME.name, kind: 'invite', from: cur?.stage, to: 'joined', note: `Invite emailed to ${cur?.email}` }, ...(cur?.log || [])]
    set({ recruitEdits: { ...(state().recruitEdits || {}), [id]: { ...(state().recruitEdits || {})[id], status: 'invited', invited: true, stage: 'joined', log } } })
    return { ok: true }
  },
  // P1232: they have an Ohvara account: an offer they accept in Billing.
  async recruitOffer(id) {
    await wait()
    const cur = sampleRecruits().apps.find(a => a.id === id)
    const log = [{ at: new Date().toISOString(), by: SAMPLE_ME.name, kind: 'invite', from: cur?.stage, to: 'joined', note: 'Let them in. Waiting for their yes in Ohvara' }, ...(cur?.log || [])]
    set({ recruitEdits: { ...(state().recruitEdits || {}), [id]: { ...(state().recruitEdits || {})[id], offered: true, stage: 'joined', log } } })
    return { ok: true }
  },
  async waRoster() { return crowdSize() == null ? sampleRoster() : crowdSize() ? sampleRoster().slice(0, 3) : [] },
  async listenStop() { await wait(); set({ listening: null }); return { ok: true, ended: 1 } },
}

// Who sees the Team tab. show = they lead it (Team Leader of our team, or owner of an agency that's on): every leader
// tool keys off show. P1183: member = on a team (any agent, leaders too); visible = the tab shows (show or member).
// Sample: ?agency=house (our Team Leader) or an agency that's on; ?teammember=house|agency = a member of one.
export function useTeamTab() {
  const real = useDataSource() === 'real'
  const { data: mine, loading } = useMyTeam()
  const { data: a } = useAgency()
  if (real) {
    const show = showsTeamTab(mine)
    const member = isTeamMember(mine)
    return { show, kind: mine?.team?.kind || null, member, visible: show || member, loading: !!loading }
  }
  const asMember = sampleMemberKind()
  if (asMember) return { show: false, kind: asMember, member: true, visible: true, loading: false }
  const t = a?.team
  const show = !!t && (t.kind === 'house' || isOn(t.status))
  return { show, kind: show ? (t.kind === 'house' ? 'house' : 'agency') : null, member: show, visible: show, loading: false }
}
const sampleMemberKind = () => {
  const v = new URLSearchParams(window.location.search).get('teammember')
  return v === 'house' || v === 'agency' ? v : null
}

// ── P1183: the members' view (sample + real) ───────────────────────────────────────────────────────────────────────
// Sample: a teammate's view of our team (house) or an agency: AP per period, ranks, who's on a call, the last wins.
const MEMBERS = [
  // id, name, leader, on a call, AP [today, week, month, all], colour
  ['s-lead', 'Marcus T.', true, false, [0, 3200, 13800, 96000], 'blue'],
  ['s-ana', 'Ana R.', false, true, [1800, 4200, 12600, 61000], 'green'],
  ['s-dev', 'Dev P.', false, false, [2400, 5400, 14100, 72000], 'blue'],
  ['s-own', null, false, false, [0, 2100, 9300, 38000], 'red'],
  ['s-ben', 'Ben K.', false, true, [0, 1500, 8800, 41000], 'yellow'],
  ['s-cara', 'Cara M.', false, false, [0, 1900, 6300, 22000], 'red'],
  ['s-fay', 'Fay L.', false, false, [0, 0, 3900, 9000], 'yellow'],
  ['s-gus', 'Gus W.', false, false, [0, 0, 1200, 1200], 'red'],
]
const WINS = [
  ['s-dev', 'Americo', 'IUL', 2400, 0.4], ['s-ana', 'Mutual of Omaha', 'Term life', 1800, 2.5], ['s-dev', 'Aetna', 'Final expense', 1600, 20],
  ['s-cara', 'Foresters', 'Mortgage protection', 1900, 27], ['s-own', 'Transamerica', 'Term life', 2100, 30], ['s-lead', 'Corebridge', 'Whole life', 3200, 50],
  ['s-ana', 'Americo', 'Mortgage protection', 2400, 70], ['s-ben', 'Mutual of Omaha', 'Final expense', 1500, 96],
]
const shortOf = name => { const w = String(name || '').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0].toUpperCase()}.` : (w[0] || 'You') }
export function sampleMemberPage(kind = 'house', youName = 'You') {
  const P = ['today', 'week', 'month', 'all']
  const rows = MEMBERS.map(([id, name, leader, onCall, ap, color]) => ({
    agent_id: id, name: name || shortOf(youName), avatar_color: color, leader, you: id === 's-own', on_call: onCall,
    ...Object.fromEntries(P.map((p, i) => [p, { ap: ap[i], rank: 0 }])),
  }))
  // P1188: a WhatsApp seller who isn't on Ohvara yet, on the same board
  const senders = [{ id: 'wa:sample1', name: 'Rosalind S.', whatsapp: true, ...Object.fromEntries(P.map((p, i) => [p, { ap: [900, 1200, 7200, 7200][i], rank: 0 }])) }]
  for (const p of P) {
    [...rows, ...senders].sort((x, y) => y[p].ap - x[p].ap || x.name.localeCompare(y.name)).forEach((r, i) => { r[p].rank = i + 1 })
  }
  const byId = Object.fromEntries(rows.map(r => [r.agent_id, r]))
  return {
    team: { id: kind === 'house' ? 'sample-house' : 'sample-agency', name: kind === 'house' ? 'Saint Imperial' : 'Rivera Agency', kind },
    role: 'member',
    agents: rows,
    senders,
    // P1188: some wins came from the team WhatsApp (one also marked Sold: counted once)
    wins: WINS.map(([id, carrier, product, ap, h], i) => ({ agent_id: id, name: byId[id].name, avatar_color: byId[id].avatar_color, carrier, product, ap, at: at(h), sources: [['portal', 'whatsapp'], ['whatsapp'], ['portal']][i % 3] })),
    trend: SAMPLE_TREND,
  }
}

// P1188: the leader's sample wins, WhatsApp sellers (one number not on Ohvara) and linked numbers, following the sample
// deletes / names / links.
const LEADER_WINS = [
  [0, 'Mutual of Omaha', 'Final expense', 1440, 0.3, ['portal', 'whatsapp']], [null, 'Americo', 'IUL', 2400, 1.2, ['whatsapp']],
  [1, 'Aetna', 'Final expense', 900, 3, ['whatsapp']], [2, 'Transamerica', 'Term life', 2100, 20, ['portal']],
  [0, 'Foresters', 'Mortgage protection', 1900, 30, ['portal', 'whatsapp']], [null, 'Aetna', 'Final expense', 840, 50, ['whatsapp']],
]
function sampleLeaderWins(agents) {
  const s = state(); const gone = s.goneWins || []
  const wa = '+15125550999'
  const linkedTo = agents.find(a => a.agent_id === (s.linkedWa || {})[wa])
  const real = (s.namedWa || {})[wa] || null
  const sellerName = real || 'Roos 🔥'
  const wins = LEADER_WINS.map(([i, carrier, product, apv, h, sources], n) => {
    const win_id = sources.includes('whatsapp') ? `sw-${n}` : null
    const a = i === null ? linkedTo : agents[i % Math.max(1, agents.length)]
    return a
      ? { agent_id: a.agent_id, name: a.name, avatar_color: a.avatar_color, carrier, product, ap: apv, at: at(h), sources, win_id }
      : { agent_id: null, id: 'wa:sample1', whatsapp: true, named: !!real, name: sellerName, carrier, product, ap: apv, at: at(h), sources, win_id, sender_key: wa }
  }).filter(w => !gone.includes(w.win_id))
  const mine = wins.filter(w => w.whatsapp)
  const per = cut => { const x = mine.filter(w => Date.parse(w.at) >= cut); return { ap: x.reduce((t, w) => t + w.ap, 0), sales: x.length } }
  const day = new Date(); day.setHours(0, 0, 0, 0)
  const wk = new Date(day); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7))
  const mo = new Date(day.getFullYear(), day.getMonth(), 1)
  const senders = mine.length ? [{
    id: 'wa:sample1', sender_key: wa, name: sellerName, wa_name: 'Roos 🔥', named: !!real, ends: '0999',
    today: per(+day), week: per(+wk), month: per(+mo), all: per(0), first_at: at(50), last_at: at(1.2),
  }] : []
  const first = agents[0]
  const linked = [
    ...(first ? [{ sender_key: '+15125550111', wa_name: 'Benny', agent_id: first.agent_id, agent_name: first.name, how: 'cell', ends: '0111' }] : []),
    ...(linkedTo ? [{ sender_key: wa, wa_name: 'Roos 🔥', agent_id: linkedTo.agent_id, agent_name: linkedTo.name, how: 'hand', ends: '0999' }] : []),
  ]
  return { wins, senders, linked }
}

// P1210: sample applicants from saintimperialgroup.com, one per stage-ish, with ad sources. Fictional people, 555 numbers.
const SAMPLE_ME = { id: 's-own', name: 'Dana Whitfield' }
const SAMPLE_LEADERS = [SAMPLE_ME, { id: 's-marcus', name: 'Marcus Taylor' }]
const RECRUITS = [
  ['sr1', 'Maria', 'Lopez', 'TX', false, 'getting_licensed', 'new', 0.4, { source: 'fb', medium: 'paid', campaign: 'dec-recruit', content: 'vsl-30s', landing: 'saintimperialgroup.com/get-licensed' }, 'Ready to start ASAP. Evenings work best.', null],
  ['sr2', 'Andre', 'Wallace', 'GA', true, 'licensed', 'new', 2.5, { source: 'ig', medium: 'paid', campaign: 'dec-recruit', landing: 'saintimperialgroup.com/licensed' }, null, null],
  ['sr3', 'Keisha', 'Morgan', 'FL', true, 'team', 'contacted', 26, { source: 'fb', medium: 'paid', campaign: 'leaders-q1', landing: 'saintimperialgroup.com/leaders' }, 'Team builder: leads a team (picked "I lead a team" on the site).\nI run 6 agents now.', 's-own'],
  ['sr4', 'Tyler', 'Brooks', 'NC', true, 'licensed', 'interview', 50, {}, null, 's-marcus'],
  ['sr5', 'Priya', 'Nair', 'AZ', false, 'getting_licensed', 'contracting', 96, { source: 'tt', medium: 'paid', campaign: 'dec-recruit' }, null, 's-own'],
  ['sr6', 'Jordan', 'Ellis', 'OH', true, 'licensed', 'joined', 140, { source: 'fb', medium: 'paid', campaign: 'dec-recruit' }, null, 's-marcus'],
  ['sr8', 'Nora', 'Fields', 'TX', true, 'licensed', 'interview', 30, {}, 'I want live training and a leader I can call.', 's-own', { source: 'Ohvara account', account: true, states: ['TX', 'FL', 'GA'], npn: '19283746', contracted: true, contracted_with: 'Lakeside Benefits' }],
  ['sr7', 'Chris', 'Dunn', 'CA', false, 'getting_licensed', 'not_fit', 200, {}, 'Only part-time on weekends.', null],
]
function sampleRecruits() {
  const edits = state().recruitEdits || {}
  const apps = RECRUITS.map(([id, first, last, st, licensed, path, stage, h, utm, note, who, more], i) => {
    const base = {
      id, first, last, name: `${first} ${last}`, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.com`, phone: `+1512555${String(1010 + i).slice(-4)}`,
      state: st, licensed, path, years: ['new', '1-2', '6-10', '3-5', 'new', '1-2', '3-5', 'new'][i], note, utm,
      source: utm.landing || 'saintimperialgroup.com/apply', at: at(h), stage, stage_at: at(Math.max(0.2, h - 3)), status: stage === 'not_fit' ? 'declined' : 'pending', invited: false, team: 'Saint Imperial',
      assigned_to: who, assigned_name: SAMPLE_LEADERS.find(l => l.id === who)?.name || null,
      log: stage === 'new' ? [] : [{ at: at(Math.max(0.2, h - 3)), by: who === 's-marcus' ? 'Marcus Taylor' : 'Dana Whitfield', kind: 'stage', from: 'new', to: stage }],
    }
    return { ...base, ...more, ...(edits[id] || {}) }
  })
  return { me: SAMPLE_ME.id, leaders: SAMPLE_LEADERS, apps }
}
// P1210: the WhatsApp team: people who post deals in the team WhatsApp, account or not. Two still need a name.
const ROSTER = [
  ['+15125550901', 'Isa 🔥', null, null, [[1200, 0.5], [880, 30]], null],
  ['+15125550905', 'Mike', null, null, [], null],
  ['+15125550902', 'Patrick Page', 'Patrick Page', 'self', [[2400, 2], [2014, 75]], null],
  ['+15125550903', 'Selena L', 'Selena Le', 'self', [[3000, 5], [1883, 26]], null],
  ['+15125550904', 'Roosens', 'Marcus Taylor', 'self', [[2001, 7]], 'match'],
  ['+15125550111', 'Benny', 'Ben Carter', 'leader', [[1440, 0.3]], 'linked'],
]
function sampleRoster() {
  const s = state(); const names = s.namedWa || {}; const links = s.linkedWa || {}
  const day = new Date(); day.setHours(0, 0, 0, 0)
  const wk = new Date(day); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7))
  const mo = new Date(day.getFullYear(), day.getMonth(), 1)
  return ROSTER.map(([key, wa, realRaw, via, deals, kind]) => {
    const real = key in names ? names[key] : realRaw
    const linkedTo = links[key] ? { agent_id: links[key], name: links[key] === 's-marcus' ? 'Marcus Taylor' : 'Ben Carter' } : kind === 'linked' ? { agent_id: 's-ben', name: 'Ben Carter' } : null
    const per = cut => { const x = deals.filter(([, h]) => Date.now() - h * 3600000 >= cut); return { ap: x.reduce((t, [a]) => t + a, 0), deals: x.length } }
    return {
      sender_key: key, wa_name: wa, real_name: real, named: !!real || !!linkedTo, name: linkedTo?.name || real || wa,
      named_via: real ? (key in names ? 'leader' : via) : null, ends: key.slice(-4), agent_id: linkedTo?.agent_id || null, agent: linkedTo?.name || null,
      by_hand: !!links[key], match: !linkedTo && kind === 'match' ? { agent_id: 's-marcus', name: 'Marcus Taylor' } : null,
      today: per(+day), week: per(+wk), month: per(+mo), all: per(0),
      last_deal: deals.length ? at(Math.min(...deals.map(([, h]) => h))) : null, first_at: at(deals.length ? Math.max(...deals.map(([, h]) => h)) : 3),
    }
  }).sort((a, b) => Number(a.named) - Number(b.named) || String(b.last_deal || '').localeCompare(String(a.last_deal || '')) || a.name.localeCompare(b.name))
}

// The members' page data. Real: team_member_page(); an agency that's off answers "Your team is off right now".
export function useTeamMemberPage() {
  const real = useDataSource() === 'real'
  const account = useAccount()
  const [s, setS] = useState({ data: null, loading: real, error: null })
  const refresh = useCallback(() => (real
    ? TEAM.memberPage().then(d => setS({ data: d, loading: false, error: null }), e => setS({ data: null, loading: false, error: e.message }))
    : Promise.resolve()), [real])
  useEffect(() => { if (real) refresh() }, [real, refresh])
  if (real) return { ...s, refresh, real }
  return { data: sampleMemberPage(sampleMemberKind() || 'house', account?.name), loading: false, error: null, refresh, real }
}

// The page's data: { team, role, agents, roster } plus the api for its buttons.
export function useTeamPage() {
  const real = useDataSource() === 'real'
  const account = useAccount()
  const agency = useAgency()
  const snap = useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => sample, () => sample)
  const [s, setS] = useState({ data: null, loading: real, error: null })
  const refresh = useCallback(() => (real
    ? TEAM.page().then(d => setS({ data: d, loading: false, error: null }), e => setS({ data: null, loading: false, error: e.message }))
    : Promise.resolve()), [real])
  useEffect(() => { if (real) refresh() }, [real, refresh])
  if (real) return { ...s, refresh, api: TEAM, agency, real }
  void snap
  const a = agency.data
  const t = a?.team
  // P1169: ?team=N shows the first N people (1 to 5 for the podium checks).
  const only = Number(new URLSearchParams(window.location.search).get('team'))
  // P1187: ?teamrole=leader = a Team Leader who isn't the owner (the owner is Marcus; you're Dev).
  const coLead = new URLSearchParams(window.location.search).get('teamrole') === 'leader'
  const lead = state().leaders
  const data = t ? {
    team: { id: t.id, name: t.name, kind: t.kind === 'house' ? 'house' : 'agency', status: t.status },
    role: t.kind === 'house' ? 'leader' : 'owner',
    owner: !coLead,
    agents: [
      ...(a.roster || []).map(r => r.owner
        ? row(r.agent_id, coLead ? 'Marcus Taylor' : (account?.name || 'You'), { leader: true, owner: true, you: !coLead, joined_at: r.joined_at })
        : row(r.agent_id, coLead && r.agent_id === 's-dev' ? (account?.name || 'You') : r.name,
          { leader: !!lead[r.agent_id] || (coLead && r.agent_id === 's-dev'), owner: false, you: coLead && r.agent_id === 's-dev', joined_at: r.joined_at })),
      ...state().joined.map(j => ({ ...j, leader: !!lead[j.agent_id] })),
    ].slice(0, only > 0 ? only : undefined),
    trend: SAMPLE_TREND,
  } : null
  // P1188: sample wins (portal, WhatsApp, both), one WhatsApp seller not on Ohvara, and the linked numbers.
  // (?team=N podium checks show agents only)
  if (data) data.agents = crowd(data.agents)
  if (data) Object.assign(data, sampleLeaderWins(data.agents), only > 0 ? { senders: [] } : null)
  return { data, loading: false, error: null, refresh, api: SAMPLE_TEAM_API, agency, real }
}
