// P1240 — the Eterna door's fourth kind: policies. The one place a client's name may come in, and only as a first name and one
// letter. Read here: policy number, client, carrier, status, status date, draft date, AP, writing agent, and the state (nobody can
// be offered a client in a state they aren't licensed in without it). Every other column is dropped unread. Packed with door1237.js.
// P1284: and the product, for the agent's own Pay page. P1289: it's on the policy too, for the leaders of that team, on the person's own page.
import { dayOf, leaks, keyOf, nameKey, nameOf, NEVER, no, npnOf, tidyRows } from './door1237.js'
import { freshOf, keysOf, tagOf, tooMany, whoAll } from './doorPeople1289.js'
import { accountOn, bossIn, isOwner, isTheirs } from './payWho1284.js'
import { isGone } from './personName.js'

export const MAX_POLICIES = 1500
export const RANK = { lapsed: 6, missed: 5, declined: 4, approved: 3, underwriting: 2, pending: 1 }
const key = h => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '')
const COLS = { word: ['status', 'policystatus'], num: ['policy', 'policynumber', 'policyno', 'policynum'], client: ['clientname', 'client', 'insured', 'insuredname'], agent: ['agent', 'agentname', 'writingagent', 'agentnamewithnpn'],
  npn: ['npn', 'agentnpn'], car: ['carrier', 'carriername'], st: ['st', 'state', 'clientstate'], ap: ['ap', 'annualpremium', 'annualizedpremium'], rep: ['reported', 'reportedon', 'datereported', 'solddate', 'submitted'],
  at: ['statusdate', 'statusupdated', 'statuschanged', 'statussince'], draft: ['draftdate', 'nextdraft', 'nextdraftdate', 'firstdraft', 'firstdraftdate'], prod: ['product', 'productname'] }
const KNOWN = new Set(Object.values(COLS).flat())
const get = (r, k) => { for (const c of COLS[k]) if (text(r[c])) return text(r[c]); return '' }

// P1262: every word on Eterna's page (seen Dec 25), and the small tags it puts beside them. The word decides what happens; a tag
// never does, so "EFF PAID Chargeback" is still paid. lost = nothing left to save; act = Eterna is waiting on somebody.
const ETERNA = { 'uw in process': { cls: 'underwriting' }, 'uw approved': { cls: 'approved' }, 'uw declined': { cls: 'declined' }, 'uw lapsed': { cls: 'lapsed' }, 'uw action needed': { cls: 'underwriting', act: true },
  'payment processing': { cls: 'approved' }, 'eff paid': { cls: 'ok' }, 'eff cancelled': { cls: 'lapsed', lost: 'cancelled' }, 'eff canceled': { cls: 'lapsed', lost: 'cancelled' }, 'eff rcb': { cls: 'lapsed', lost: 'chargeback' } }
const WORDS = Object.entries(ETERNA).map(([w, v]) => [key(w), v]), TAGS = ['action', 'conservation', 'chargeback']
// { cls, lost?, act? }, or null when it isn't one of Eterna's. Spaces and capitals don't matter: a tag may come glued to its word.
export function eternaWord(word) {
  let k = key(word)
  const tag = () => TAGS.find(t => k.startsWith(t))
  for (let t = tag(); t; t = tag()) k = k.slice(t.length)
  const hit = WORDS.find(([w]) => k.startsWith(w))
  if (!hit) return null
  k = k.slice(hit[0].length)
  for (let t = tag(); t; t = tag()) k = k.slice(t.length)
  return !k || (text(word).length >= 40 && TAGS.some(t => t.startsWith(k))) ? hit[1] : null   // we keep 40 letters, so the last tag may be cut
}
// What a status means: Eterna's own words first, then the plain ones any carrier uses.
export function clsOf(word) {
  const w = text(word).toLowerCase(), own = eternaWord(word)
  if (own) return own.cls
  if (!w) return 'unknown'
  if (/pending lapse|lapse (pending|notice|warning)|grace|\bnsf\b|insufficient|past due|overdue|unpaid|at risk|miss(ed)? .*(pay|premium|draft)|(pay|draft|premium).*(fail|declin|reject|return|miss|due)|returned (pay|draft|premium)/.test(w)) return 'missed'
  if (/laps|terminat|cancel|surrender|not taken|withdrawn|charge ?back/.test(w)) return 'lapsed'
  if (/declin|reject|postpone/.test(w)) return 'declined'
  if (/^(eff(ective)?[ ,/&-]*paid|active|in ?-?force|issued?[ ,/&-]*(and )?paid|paid)\b/.test(w)) return 'ok'
  if (/approved|payment processing|issued/.test(w)) return 'approved'
  if (/\buw\b|underwrit/.test(w)) return 'underwriting'
  if (/pending|waiting|stale|submitted|received|process/.test(w)) return 'pending'
  return 'unknown'
}
const luhn = d => { let t = 0; [...d].reverse().forEach((c, i) => { let n = Number(c); if (i % 2) { n *= 2; if (n > 9) n -= 9 } t += n }); return t % 10 === 0 }
// a policy number may be long, so it isn't held to the card rule unless it really adds up like a card
const badNumber = s => /^\D*\d{3}[- ]\d{2}[- ]\d{4}\D*$/.test(s) || (/^\d{15,16}$/.test(s.replace(/[ -]/g, '')) && luhn(s.replace(/[ -]/g, '')))
export const policyKey = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const cap = s => s.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, c => c.toUpperCase())
// "GOMEZ, MARIA ELENA" and "Maria Elena Gomez" are both Maria G. The rest of the last name is never kept.
export function clientOf(v) {
  const n = nameOf(v); if (!n) return { first: null, last1: null }
  const p = n.replace(/,? (jr|sr|ii|iii|iv)\.?$/i, '').split(' ').filter(Boolean)
  return { first: cap(p[0]).slice(0, 30), last1: p.length > 1 ? p[p.length - 1][0].toUpperCase() : null }
}

export function readPolicies(b, day, run) {
  const raw = b.rows
  if (!Array.isArray(raw) || raw.some(r => !r || typeof r !== 'object' || Array.isArray(r))) return no('rows is a list, one object per policy, with Eterna’s own column names.')
  if (raw.length > MAX_POLICIES) return no(`At most ${MAX_POLICIES} policies in one drop.`, 413)
  const heads = new Set(), rows0 = []; let extra = false
  for (const r of raw) {
    const o = {}
    for (const [h, v] of Object.entries(r)) {
      const k = key(h)
      if (NEVER.test(k)) return no(`Refused, nothing was kept: “${text(h).slice(0, 40).replace(/[^\p{L}\d %/#-]/gu, '')}” is private. Never send that column.`, 422)
      const isNum = COLS.num.includes(k)
      if (isNum ? badNumber(text(v)) : leaks(text(v))) return no('Refused, nothing was kept: a cell looks like a Social Security, card or bank number.', 422)
      if (!KNOWN.has(k)) { extra = true; continue }
      heads.add(k); o[k] = v
    }
    rows0.push(o)
  }
  const has = k => COLS[k].some(c => heads.has(c))
  const missing = raw.length ? [!has('agent') && 'Agent', !has('word') && 'Status', !has('num') && 'Policy #', !has('car') && 'Carrier'].filter(Boolean) : []
  if (missing.length) return no(`Missing ${missing.join(' and ')}. Nothing was kept. Use Eterna’s own column names.`)
  const rows = [], odd = {}; let bad = 0
  for (const r of rows0) {
    const cell = get(r, 'agent'), name = nameOf(cell), car = get(r, 'car').slice(0, 60).replace(/[^\p{L}\d &'’.+/-]/gu, ''), c = clientOf(get(r, 'client'))
    const num = /^[A-Za-z0-9][A-Za-z0-9 ./#-]{2,29}$/.test(get(r, 'num')) && /\d/.test(get(r, 'num')) ? get(r, 'num') : null
    if (!name || !car || (!num && !c.first)) { bad++; continue }
    const at = get(r, 'word'), w = eternaWord(at) ? at.replace(/^((?:(?:action|conservation|chargeback) ?)+)(.+)$/i, '$2 $1').trim() : at, word = w.replace(/[^\p{L}\d &/-]/gu, '').slice(0, 40), cls = clsOf(w)
    if (cls === 'unknown') odd[word || 'blank'] = (odd[word || 'blank'] || 0) + 1
    const m = /-?\d+(\.\d+)?/.exec(get(r, 'ap').replace(/,/g, '')), ap = m && Number(m[0]) >= 0 && Number(m[0]) <= 1000000 ? Math.round(Number(m[0]) * 100) / 100 : null
    const st = get(r, 'st').toUpperCase(), draft = dayOf(get(r, 'draft'))
    rows.push({ agent: name, npn: npnOf(get(r, 'npn')) || npnOf((/\d{4,}/.exec(cell) || [''])[0]), num, first: c.first, last1: c.last1, car, word, cls, at: dayOf(get(r, 'at'), day), rep: dayOf(get(r, 'rep'), day), draft, ap, st: /^[A-Z]{2}$/.test(st) ? st : null, prod: get(r, 'prod').slice(0, 160).replace(/[^\p{L}\d &'’.+/()*,-]/gu, '').trim() || null })
  }
  const notes = []
  if (bad) notes.push(`${bad} ${bad === 1 ? 'row' : 'rows'} skipped: no agent, carrier or policy we could read`)
  for (const [w, n] of Object.entries(odd).slice(0, 5)) notes.push(`“${w}” is a status we don’t know yet (${n}), so nothing was said about ${n === 1 ? 'it' : 'them'}`)
  if (extra) notes.push('Other columns were left out')
  const total = Number.isInteger(b.total) && b.total >= 0 && b.total <= 20000 ? b.total : null
  return { type: 'policies', run, day, rows, got: raw.length, total, notes }
}

const same = (r, k) => (k.car || '').toLowerCase() === r.car.toLowerCase() && (k.first || '').toLowerCase() === (r.first || '').toLowerCase() && (k.last1 || '') === (r.last1 || '') && Math.abs((k.ap ?? 0) - (r.ap ?? 0)) < 1
export const clientWord = x => (x.first ? `${x.first}${x.last1 ? ` ${x.last1}.` : ''}` : 'A client')
// ctx.known: what Ohvara has now, [{ id, key, p, word, cls, first, last1, car, ap, draft, st, prod, gone }]. A policy goes by its number;
// one that had no number yet is found again by its agent, carrier, client and AP. P1289: an agent nobody has comes in with their policies.
export function planPolicies(drop, ctx) {
  const people = ctx.people || [], known = ctx.known || [], byKey = new Map(known.map(k => [k.key, k]))
  const mine = new Map(), asks = [], others = [], found = [], tags = {}, used = new Set(), fresh = new Map(); let moved = 0, seenOld = 0, strangers = 0, unsure = 0
  // P1284: what goes to Pay and never into the run, only for an account that is surely that agent: the policies of somebody without a row on
  // the Agents page (the owner, or a leader), and each policy's product for their own page
  const boss = bossIn(ctx), products = [], own = [], ownGone = new Set()
  const alone = (a, r) => { const k = r.num ? policyKey(r.num) : `~${a.id}|${r.car}|${r.first}|${r.last1 || ''}|${r.ap ?? ''}`.toLowerCase(); if (own.some(x => x.a === a.id && x.key === k)) return; const x = { ...r, a: a.id, t: a.tie.id, key: k }; delete x.agent; delete x.npn; delete x.st; own.push(x) }
  const isBoss = r => !!boss && isOwner(boss, { name: r.agent, npn: r.npn })
  // everybody who wrote one, each once
  const agents = tidyRows('policies', drop.rows.filter(r => !isBoss(r)).map(r => ({ name: r.agent, npn: r.npn }))), whos = whoAll(agents, ctx)
  const byName = new Map(), byNum = new Map(); agents.forEach((a, i) => { if (a.npn) byNum.set(a.npn, i); for (const k of keysOf(a)) if (!byName.has(k) || (agents[byName.get(k)].npn && !a.npn)) byName.set(k, i) })
  const agentOf = r => (r.npn ? byNum.get(r.npn) : byName.get(keyOf(r.agent)))
  // A policy Ohvara has is somebody's already. A name nobody knows on one of those is that person under another spelling, or it went to somebody new: a leader is asked.
  // Never about somebody who deleted their account: whoever Eterna shows now has it
  const left = new Set(people.filter(p => p.out === 'left' && isGone(p)).map(p => p.id))
  const here = new Set(people.map(p => p.id)), kept = r => { const k = r.num ? byKey.get(policyKey(r.num)) : null; return k && here.has(k.p) ? k : null }, had1 = new Map()
  for (const r of drop.rows) { const i = isBoss(r) ? null : agentOf(r), k = i == null || !whos[i].fresh ? null : kept(r); if (k && !left.has(k.p)) had1.set(i, (had1.get(i) || new Set()).add(k.p)) }
  for (const [i, l] of had1) if (!(ctx.answers || []).some(a => keysOf(agents[i]).includes(a.key) && (a.npn || null) === (agents[i].npn || null))) whos[i] = { ask: [...l].slice(0, 6), who: [] }
  for (const r of drop.rows) {
    const row = { name: r.agent, npn: r.npn }
    if (isBoss(r)) { if (isTheirs(boss, row)) alone(boss, r); ownGone.add(nameKey(r.agent)); continue }
    const i = agentOf(r), m = whos[i], acct = accountOn(row, ctx), k0 = { key: keyOf(r.agent), name: r.agent, npn: r.npn }
    if (acct && !acct.person && !m.id) { alone(acct, r); continue }
    let pid
    if (m.ask || m.no) {
      const l = m.ask ? asks : others; if (!l.some(a => a.key === k0.key && a.npn === r.npn)) l.push(m.ask ? { ...k0, options: m.ask, who: m.who || [], row: null, ...(m.again ? { again: true } : {}) } : { ...k0, status: null })
      // until a leader says who that is, a policy that's here stays with who has it and is read like any other: a missed payment is on their list, and it isn't gone from Eterna
      const k = kept(r) || known.find(k => !used.has(k.id) && k.key.startsWith('~') && here.has(k.p) && (m.ask || []).includes(k.p) && same(r, k))
      if (!k) { if (m.ask) strangers++; else unsure++; continue }
      pid = k.p
    } else {
      if (!m.id && !fresh.has(i)) fresh.set(i, freshOf(agents[i], ctx, m))
      pid = m.id || fresh.get(i).id
      found.push(pid); tags[pid] = tagOf(agents[i], people.find(p => p.id === pid))
    }
    let old = r.num ? byKey.get(policyKey(r.num)) : null
    if (!old) old = known.find(k => !used.has(k.id) && k.p === pid && (!r.num || k.key.startsWith('~')) && same(r, k)) || null
    const k = r.num ? policyKey(r.num) : old?.key || `~${pid}|${r.car}|${r.first}|${r.last1 || ''}|${r.ap ?? ''}`.toLowerCase()
    const had = mine.get(k)
    const a = m.id && acct?.person === m.id ? acct : null
    if (had) { if (had.p !== pid) { if (had.old?.p === pid) { had.also.push(had.p); had.p = pid; had.a = a } else had.also.push(pid) } continue }
    if (old) used.add(old.id)
    mine.set(k, { k, p: pid, a, r, old, also: [] })
  }
  const items = []
  for (const { k, p, a, r, old, also } of mine.values()) {
    if (r.prod && a) products.push({ a: a.id, t: a.tie.id, k, prod: r.prod })
    const cls = r.cls === 'unknown' ? old?.cls || 'unknown' : r.cls, words = [], who = `${clientWord(r)}, ${r.car}`
    if (old) { seenOld++; if (old.cls !== cls) moved++ }
    if (!old) words.push(`${who}: ${r.word || 'no status'}`)
    else if (old.word !== r.word) words.push(`${who}: ${r.word || 'no status'} (was ${old.word || 'blank'})`)
    else if (old.p !== p) words.push(`${who}: now theirs`)
    else if (old.gone) words.push(`${who}: showing again`)
    else if (old.key !== k || (r.draft && r.draft !== old.draft) || (r.ap != null && r.ap !== old.ap) || (r.st && r.st !== old.st) || (r.prod && r.prod !== old.prod) || (also.length && !also.every(a => (old.also || []).includes(a)))) words.push(`${who}: details`)
    if (!words.length) continue
    const row = { ...r, cls, key: k, id: old?.id || null, also: [...new Set(also)] }; delete row.agent; delete row.npn; if (!row.prod) delete row.prod
    const isNew = [...fresh.values()].find(n => n.id === p), first = isNew && !items.some(x => x.p === p)   // they come in with their first policy
    items.push({ p, ...(first ? { new: isNew } : {}), name: isNew ? isNew.name : people.find(x => x.id === p)?.name || '', words, row })
  }
  // somebody new whose every policy turned out to be somebody else's doesn't come in for it
  const came = [...fresh.values()].filter(n => items.some(x => x.p === n.id)); for (const n of fresh.values()) if (!came.includes(n)) { delete tags[n.id]; for (const x of items) x.row.also = x.row.also.filter(v => v !== n.id) }
  const seen = [...new Set([...mine.values()].flatMap(x => [x.k, x.old?.key]).filter(Boolean))], open = known.filter(k => !k.gone), gone = open.filter(k => !seen.includes(k.key)).length
  const odd = !drop.got ? 'It sent no rows.'
    : drop.total != null && drop.got < drop.total ? `Eterna shows ${drop.total} policies and only ${drop.got} came in.`
      : open.length >= 4 && gone * 2 >= open.length ? `${gone} of the ${open.length} policies from last time are missing.`
        : moved >= 6 && moved * 2 > seenOld ? `${moved} of ${seenOld} statuses changed at once.` : tooMany(came.length, 'policies', ctx)
  return { items, asks, others, found: [...new Set(found)].filter(id => tags[id]), seen, same: mine.size - items.length, strangers, unsure, odd, fresh: came.length, tags, full: drop.total != null && drop.got > 0 && drop.got >= drop.total, ...(ctx.pay ? { pay: { products, own, gone: [...ownGone] } } : {}) }
}
