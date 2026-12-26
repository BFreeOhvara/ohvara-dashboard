// P1233 — the Tracker's own notifications for Team Leaders (they replace Athena's check-ins). Two kinds:
//   a question ("Did Marcus pass?") = one shared row in team_ai_asks, answered in the bell or on the person's page;
//   news ("Priya moved to Contracting") = one bell row per leader, nothing to answer.
// Pure: no network, no AI. supabase/functions/_shared/trackerNotes1233.js is a copy (npm run sync:athena; a test checks it).
// What it can work out itself (countdowns, days waiting, days since a sale) is news and never a question.
import { waitingCarriers, stepWord, stepIndex, withRules, examDay, failedExam } from './tracker1223.js'
import { inZone, asksFor, askId, checkin, quietNow, localParts, withCfg, withPrefs, firstOf, clock, whenWord } from './athena1224.js'
import { named } from './athenaWho1224.js'

// One notification type each, so each has its own mute. Questions can't be muted: they are bundled, never lost.
export const NOTE = { ask: 'tracker_question', exam: 'tracker_exam', move: 'tracker_move', stuck: 'tracker_stuck', day: 'tracker_day' }
export const isTrackerNote = t => String(t || '').startsWith('tracker_')
const PAGE = '/agent/team?tab=agents'
export const personLink = id => `${PAGE}&person=${id}`
export const BELL_LINK = `${PAGE}&bell=1`
const MANY = 4   // more news of one type than this in one go = one row

const gap = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
const days = n => `${n} ${n === 1 ? 'day' : 'days'}`
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
const some = (a, n = 3) => (a.length > n + 1 ? `${a.slice(0, n).join(', ')} and ${a.length - n} more` : list(a))
const nm = p => p.call || firstOf(p.name)
const poss = n => `${n}${/s$/i.test(n) ? '’' : '’s'}`
const short = s => { let h = 5381; for (const x of s) h = ((h * 33) ^ x.codePointAt(0)) >>> 0; return h.toString(36) }

// ── Questions ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Things the Tracker knows by itself, so nobody is asked: the day before an exam, the first day, days with no sale.
const KNOWN = /^(luck|day1|quiet):/
export const worthAsking = a => !KNOWN.test(a.key)
// The question as the bell shows it (Brayden, Dec 22: "too many buttons"): one thing per question, the two likely answers
// first, and always a "Not sure" (asks again tomorrow, open for the others).
export function noteAsk(a, cfg) {
  const f = a.person_id ? nm(a) : ''; const kind = a.key.split(':')[0]
  let text = a.text; let answers = (a.answers || []).map(x => (x.id === 'failed' ? { ...x, label: 'Didn’t pass' } : x.unsure ? { ...x, id: 'unsure', label: 'Not sure' } : x))
  const has = id => answers.some(x => x.id === id)
  if (kind === 'cutoff') text = text.replace('Remove, or a real blocker?', 'Is it booked, or is there a real blocker?')
  if (kind === 'week') { text = `Is ${poss(f)} exam booked yet?`; answers = [{ ...answers[0], label: 'Booked' }, ...(has('not_yet') ? [] : [{ id: 'not_yet', label: 'Not yet', again: 2 }]), ...answers.slice(1).map(x => (/^pct\d+$/.test(x.id) ? { ...x, label: `${x.id.slice(3)}% through the course` } : x))] }
  if (kind === 'noexamdate' && !has('not_yet')) answers = [answers[0], { id: 'not_yet', label: 'No day yet', again: 2 }, ...answers.slice(1)]
  if (kind === 'blocker') answers = [...answers.filter(x => ['still', 'clear'].includes(x.id)), ...answers.filter(x => !['still', 'clear'].includes(x.id))]
  if (kind === 'carriers' && !has('none')) answers = [{ id: 'none', label: 'Nothing new', again: withCfg(cfg).carrier_every }, ...answers]
  return { ...a, text, answers: answers.some(x => x.unsure) ? answers : [...answers, { id: 'unsure', label: 'Not sure', again: 1, unsure: true }] }
}
// The two likely answers are buttons, the rest waits under "Something else": Remove last, and never a button unless it is
// one of the only two answers. ticks = things to mark, one row each (carriers, "which are done?", who came to training).
export function askParts(q) {
  const all = q.answers || []; const tick = x => q.multi && !x.again && x.id !== 'nobody'
  const ticks = q.rows || all.filter(tick); const free = all.filter(x => !x.unsure && !tick(x)); const rose = x => x.tone === 'rose'
  const main = [...free.filter(x => !rose(x)), ...free.filter(rose)].slice(0, 2); const left = all.filter(x => !main.includes(x) && !tick(x))
  return { main, ticks: q.multi ? ticks : [], rest: [...left.filter(x => !x.unsure && !rose(x)), ...left.filter(x => x.unsure), ...left.filter(rose)] }
}
// What an answer means, for its colour and icon (Brayden, Dec 22): good = green, bad = red, wait = yellow, part = blue,
// none = gray. The icon says the same, so it never depends on the colour alone.
const TONE = { failed: 'bad', no_show: 'bad', rough: 'bad', waiting: 'wait', blocker: 'wait', still: 'wait', moved: 'wait', help: 'wait', partial: 'part', none: 'none', not_yet: 'none', unsure: 'none', nobody: 'none', off: 'none' }
const WORD = { Done: 'good', Completed: 'good', Partial: 'part', Rejected: 'bad' }
export function answerTone(x) {
  if (x.unsure) return 'none'
  if (x.tone === 'rose' || x.status === 'Rejected') return 'bad'
  if (['leader', 'file'].includes(x.id)) return WORD[x.label] || 'wait'   // two answers on a carrier
  if (/^pct/.test(x.id)) return 'part'
  return TONE[x.id] || (x.again || x.id === 'no' ? 'none' : 'good')
}
// The Tracker items a question can settle, so the person's page doesn't show the same button twice.
export const settles = q => [...new Set((q.answers || []).flatMap(a => [a.date, ...(a.changes || []).map(c => c.done)]).filter(Boolean))]
// A question that isn't open is one line: who and what about.
export function askLine(q) {
  if (!q.person_id) return q.text
  const f = nm(q); const kind = String(q.key || '').split('|').pop().split(':')[0]; const left = /^(\d+ days?) left/.exec(q.text)?.[1]
  const say = {
    retake: `${f} needs a retake day`, nostart: `${f} has no course start day`, blocker: `Is ${f} still stuck?`, cutoff: `${f} is past the cutoff`,
    warn: left ? `${f} has ${left} until the cutoff` : `${f} is close to the cutoff`, week: `Is ${poss(f)} exam booked yet?`, start: `Did ${f} start the course?`, noexamdate: `${f} has no exam day yet`,
    result: `Did ${f} pass?`, after: `${f} passed. What’s done since?`, prints: `Did ${f} get fingerprinted?`, npn: `Is ${poss(f)} NPN in?`, eterna: `Is ${f} onboarded in Eterna?`,
    carriers: q.rows?.length === 1 ? `${f} is waiting on ${q.rows[0].label}` : `${f} is waiting on ${q.rows?.length || 'some'} carriers`, nocarriers: `${f} has no carriers on file`, file: `Two answers on a carrier for ${f}`,
    orient: `Is ${f} registered for orientation?`, mocks: `Did ${f} pass the mock calls?`, still: `Is ${f} still in?`,
  }
  return say[kind] || q.text
}
// Which question is open: the one picked, or, when that one is answered, the one that took its place.
export function openAt(list, was) {
  const at = list.findIndex(q => q.id === was?.id); if (at >= 0) return { id: list[at].id, at }
  const n = list[was?.at ?? 0] ? was?.at ?? 0 : 0; return list.length ? { id: list[n].id, at: n } : null
}
// The database hands an object back with its keys in another order: compare what's in it.
const flat = v => (Array.isArray(v) ? `[${v.map(flat).join()}]` : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${k}:${flat(v[k])}`).join()}}` : JSON.stringify(v ?? null))
// P1234: "Did they pass?" goes to the recruit first, on their own page. The leaders get it the next morning if nobody answered.
// cfg.first_ids = the people who opened their page and can be reached (my_path_first); the ten-minute run fills it in.
export const recruitFirst = (ask, cfg, day) => !!cfg?.first_ids?.includes(ask.person_id) && ask.key.startsWith(`result:${day}`)
// Follow-ups right after an answer (passed → fingerprints; didn't pass → the retake).
export const isFollow = key => /^(after|retake|eterna)/.test(key)

// ── Countdowns: what the calendar says today, per person ───────────────────────────────────────────────────────────
// → [{ key, type, person_id, text, topic, today? }]. key names the thing and its date, so a moved exam counts down afresh
// and nothing is said twice.
export function countdowns(p, rules, now = new Date(), tz = undefined) { return inZone(tz, () => countIn(p, rules, now, tz)) }
function countIn(p, rules, now, tz) {
  if (p.out || p.leader) return []
  const r = withRules(rules); const L = localParts(now, tz); const d = p.dates || {}; const n = nm(p); const out = []
  const since = v => (v ? gap(String(v).slice(0, 10), L.day) : null)
  const add = (type, key, topic, text, x = {}) => out.push({ key: `${key.split(':')[0]}:${p.id}:${key.split(':').slice(1).join(':')}`, type, person_id: p.id, name: n, topic, text, ...x })
  const retake = failedExam(p); const examAt = examDay(p)
  if (examAt) {
    const left = -since(examAt); const at = clock(examAt) ? ` at ${clock(examAt)}` : ''; const what = retake ? ' (retake)' : ''
    const hour = clock(examAt) ? +examAt.slice(11, 13) + +examAt.slice(14, 16) / 60 : null
    if (left === 0) { if (L.hour + L.min / 60 < (hour ?? 17)) add(NOTE.exam, `today:${examAt}`, 'exam', `${n} tests today${at}${what}`, { today: true, at: clock(examAt) || null, hour }) }
    else if (left === 1) add(NOTE.exam, `tomorrow:${examAt}`, 'exam', `${n} tests tomorrow${at}${what}`)
    else if (left > 1 && left <= 3) add(NOTE.exam, `soon:${examAt}`, 'exam', `${n} tests in ${days(left)}, ${whenWord(examAt)}${what}`)
  }
  if (p.step === 'studying' && !retake && d.course_start) {
    const day = since(d.course_start); const left = r.exam_off - day
    // P1276: a day is booked and the course isn't done by day 14. The leader sees it and talks to them.
    if (examAt) { if (day >= r.exam_off && since(examAt) < 0) add(NOTE.stuck, `cutoff:${d.course_start}:course`, 'exam', `${n} is Off Track: day ${day} and the course isn’t done`) }
    else if (day >= r.exam_off) add(NOTE.stuck, `cutoff:${d.course_start}:off`, 'exam', `${n} is Off Track: day ${day} with no exam booked`)
    else if (left === 1) add(NOTE.stuck, `cutoff:${d.course_start}:last`, 'exam', `1 day left before ${poss(n)} cutoff, no exam booked`)
    else if (day >= r.exam_watch) add(NOTE.stuck, `cutoff:${d.course_start}:watch`, 'exam', `${days(left)} left before ${poss(n)} cutoff, no exam booked`)
  }
  for (const c of waitingCarriers(p, r, now)) if (c.at && c.days >= r.carrier_off) add(NOTE.stuck, `carrier:${c.name}:${c.at}`, 'carrier', `${n} has waited ${days(c.days)} on ${c.name}`)
  if (p.step === 'selling') {
    const last = p.sales?.last ? localParts(new Date(p.sales.last), tz).day : null; const from = last || d.live_at; const quiet = since(from)
    if (!last && quiet === 0) add(NOTE.move, `day1:${d.live_at}`, 'selling', `Today is ${poss(n)} first day`)
    if (from && quiet >= r.deal_watch) add(NOTE.stuck, `sale:${String(from).slice(0, 10)}:${quiet >= r.deal_off ? 2 : 1}`, 'selling', last ? `${n} hasn’t had a sale in ${days(quiet)}` : `${n} has been live ${days(quiet)} with no sale yet`)
  }
  return out
}

// ── What somebody changed ──────────────────────────────────────────────────────────────────────────────────────────
// n = one row of team_tracker_news { id, person_id, kind, step, was, note, old, by_id, at }. null = it isn't true any more
// (undone, or moved again since), so nobody hears it.
export function newsText(n, p) {
  if (!p) return null
  const who = nm(p); const d = p.dates || {}
  if (n.kind === 'out') return p.out ? { type: NOTE.move, text: `${who} was taken off the Agents list` } : null
  if (p.out || p.leader) return null
  if (n.kind === 'result') {
    if (d.exam_result !== n.note) return null
    return { type: NOTE.exam, text: n.note === 'passed' ? `${who} passed the exam` : n.note === 'failed' ? `${who} didn’t pass the exam` : `${who} missed the exam` }
  }
  if (n.kind === 'stuck') return p.blocker?.note === n.note ? { type: NOTE.stuck, text: `${who} is stuck: ${n.note}` } : null
  if (n.kind === 'exam') {
    const at = failedExam(p) ? d.retake_at : d.exam_at
    return at && at === n.note ? { type: NOTE.move, text: `${who} ${n.old ? 'moved the exam to' : 'booked the exam:'} ${whenWord(at)}` } : null
  }
  if (n.kind === 'step') {
    if (p.step !== n.step) return null
    return { type: NOTE.move, text: stepIndex(n.step) < stepIndex(n.was) ? `${who} was moved back to ${stepWord(n.step)}` : n.step === 'selling' ? `${who} is selling now` : `${who} moved to ${stepWord(n.step)}` }
  }
  return null
}

// ── The ten-minute run ─────────────────────────────────────────────────────────────────────────────────────────────
// t0 = one team from team_ai_tick_data() with notes on. live = its open questions, already cleaned (tickPlan in
// athenaRun1224.js closes the ones the Tracker answered). Each leader's told = { key: { at, read } }.
// → { unconfirmed: [ask keys], retext: [{ key, ask }], posts: [{ leader_id, checked?, asks, notes }], hold: [asks for the recruit first] }
export function notePlan(t0, live, now = new Date()) {
  const c = withCfg(t0.cfg); const people = named(t0.people, t0.leaders, c); const T = { rules: t0.rules, cfg: c }
  const byId = new Map(people.map(p => [p.id, p])); const rows = new Map(live.map(a => [a.key, a]))
  const out = { unconfirmed: [], retext: [], posts: [], hold: [] }; const lost = new Set(); const held = new Set()
  if (!t0.leaders.length) return out
  // The count inside an open question keeps up: "4 days left" becomes "3 days left".
  const owner = t0.leaders.find(l => l.id === t0.owner) || t0.leaders[0]
  for (const a of live.filter(a => ['open', 'unconfirmed'].includes(a.status) && a.person_id && byId.get(a.person_id))) {
    const fresh = asksFor(byId.get(a.person_id), t0.rules, c, now, owner.tz).find(x => x.key === a.ask.key)
    if (fresh && flat(noteAsk(fresh, c)) !== flat(a.ask)) out.retext.push({ key: a.key, ask: noteAsk(fresh, c) })
  }
  for (const l of t0.leaders) {
    const p = withPrefs(l.prefs); const L = localParts(now, l.tz); const told = l.told || {}; const mute = new Set(l.muted || [])
    if (quietNow(p, now, l.tz)) continue
    const daily = p.days.includes(L.dow) && L.hour >= p.hour && l.checked_on !== L.day
    const post = { leader_id: l.id, asks: [], notes: [] }
    const open = a => a.status === 'open' && !lost.has(a.key)
    // asked on two days, answered by nobody: it leaves the bell and stays marked on the person in the Tracker
    if (daily) live.filter(a => a.status === 'open' && a.asked_on < L.day && a.times >= 2).forEach(a => lost.add(a.key))
    const mine = a => a.unsure?.[l.id] !== L.day   // "Not sure" is that leader's answer for today
    const due = a => {
      if (!worthAsking(a)) { const r = rows.get(askId(a)); return !!r && open(r) && mine(r) }   // asked before this went live: kept, not started
      if (recruitFirst(a, c, L.day)) { if (!held.has(askId(a)) && !rows.has(askId(a))) { held.add(askId(a)); out.hold.push({ key: askId(a), ask: noteAsk(a, c) }) } return false }
      const r = rows.get(askId(a)); if (!r) return true
      if (r.status === 'snoozed') return !r.next || r.next <= L.day
      return open(r) && mine(r)
    }
    const ask = a => { post.asks.push({ key: askId(a), ask: noteAsk(a, c) }) }
    const isNew = a => { const r = rows.get(askId(a)); return !r?.shown?.[l.id] || r.status === 'snoozed' }
    const push = (type, title, detail, link, key, x = {}) => post.notes.push({ type, title, detail, link, key, keys: [key], push: false, ...x })

    // 1. Exam day comes on its own: who tests today (an hour before the first one, or at check-in time)…
    const all = people.filter(x => !x.out).flatMap(x => countdowns(x, t0.rules, now, l.tz)).filter(x => !told[x.key])
    const today = all.filter(x => x.today)
    if (today.length) {
      if (L.hour >= Math.min(p.hour, ...today.map(x => (x.hour ?? 24) - 1))) {
        push(NOTE.exam, today.length === 1 ? today[0].text : `${today.length} exams today`, today.length === 1 ? 'We’ll ask how it went.' : `${some(today.map(x => `${x.name}${x.at ? ` ${x.at}` : ''}`), 6)}.`,
          today.length === 1 ? personLink(today[0].person_id) : PAGE, today.length === 1 ? today[0].key : `today:${L.day}:${short(today.map(x => x.key).join())}`, { keys: today.map(x => x.key), push: true, person_id: today.length === 1 ? today[0].person_id : null })
      }
    }
    // …and "Did they pass?" once the exam is over.
    const results = people.filter(x => !x.out).flatMap(x => asksFor(x, t0.rules, c, now, l.tz)).filter(a => a.today && a.key.startsWith(`result:${L.day}`) && due(a) && isNew(a))
    results.forEach(ask)
    const every = daily ? checkin(people, { ...T, cfg: { ...c, max: 999 } }, { due: a => due(a) && !results.some(x => askId(x) === askId(a)), now, tz: l.tz }).asks : []
    const q = every.slice(0, c.max)   // the rest wait for tomorrow, most urgent first
    if (results.length && p.on) {
      const one = results.length === 1; const names = results.map(a => a.call || firstOf(a.name))
      push(NOTE.ask, one ? results[0].text : `Did ${results.length} people pass?`, one ? 'Tap to answer.' : `${some(names, 6)} tested today. Tap to answer.`, one ? personLink(results[0].person_id) : BELL_LINK,
        `ask:${short(results.map(askId).join())}`, { push: true, person_id: one ? results[0].person_id : null, asks: results.map(askId) })
    }

    // 2. What somebody changed. It goes in the bell now; only an exam result alerts. Never told to whoever did it.
    const news = []; const from = new Map()   // where each person was before the first change this leader hasn't heard of
    for (const n of t0.news || []) {
      const key = `news:${n.id}`
      if (told[key] || n.by_id === l.id) continue
      if (!from.has(n.person_id)) from.set(n.person_id, n.was)
      if (n.kind === 'step' && from.get(n.person_id) === n.step) continue   // there and back: put right with Undo
      const x = newsText(n, byId.get(n.person_id))
      if (x) news.push({ key, person_id: n.person_id, name: nm(byId.get(n.person_id)), kind: n.kind, ...x })
    }
    // 3. The countdowns, once a day with the rest. A question about the same thing (asked, or next in line) already says it.
    if (daily) {
      const asking = new Set([...live.filter(a => open(a) && a.person_id).map(a => `${a.person_id}|${a.ask.topic}`), ...every.map(a => `${a.person_id}|${a.topic}`)])
      news.push(...all.filter(x => !x.today && !asking.has(`${x.person_id}|${x.topic}`)))
    }
    const lines = []
    for (const type of [NOTE.exam, NOTE.stuck, NOTE.move]) {
      const of = news.filter(x => x.type === type); if (!of.length) continue
      const loud = of.filter(x => x.kind === 'result'); const calm = of.filter(x => x.kind !== 'result')
      const row = (x, alert) => push(type, x.text, '', personLink(x.person_id), x.key, { push: alert, person_id: x.person_id })
      if (loud.length > MANY) push(type, `${loud.length} exam results are in`, `${some(loud.map(x => x.text), 4)}.`, PAGE, `many:${short(loud.map(x => x.key).join())}`, { keys: loud.map(x => x.key), push: true })
      else loud.forEach(x => row(x, true))
      if (calm.length > MANY) push(type, type === NOTE.exam ? `${calm.length} exams coming up` : type === NOTE.stuck ? `${calm.length} people are falling behind` : `${calm.length} people moved`,
        `${some([...new Set(calm.map(x => x.name))], 5)}.`, PAGE, `many:${short(calm.map(x => x.key).join())}`, { keys: calm.map(x => x.key) })
      else calm.forEach(x => row(x, false))
      if (!mute.has(type) && calm.length) lines.push(...(calm.length > MANY ? [post.notes[post.notes.length - 1].title] : calm.map(x => x.text)))
    }

    // 4. The one alert of the day: how many people need an update, and what's new since the last one.
    if (daily) {
      post.checked = L.day
      q.forEach(ask)
      const since = at => { const x = localParts(new Date(at), l.tz); return l.checked_on ? x.day > l.checked_on || (x.day === l.checked_on && x.hour >= p.hour) : now - new Date(at) < 864e5 }
      // in the bell since the last one, quietly, and not opened yet
      for (const v of Object.values(told)) if (!v.read && !v.push && isTrackerNote(v.type) && v.type !== NOTE.ask && !mute.has(v.type) && since(v.at)) lines.push(v.title)
      const fresh = q.filter(isNew); const also = [...new Set(lines)]
      const who = [...new Set(q.map(a => (a.person_id ? a.call || firstOf(a.name) : 'live training')))]
      if (p.on && (fresh.length || also.length)) {
        const news1 = also.length ? `${some(also, 2)}.` : ''
        if (fresh.length) push(NOTE.ask, q.length === 1 ? q[0].text : who.length === 1 ? `${who[0]} needs an update` : `${who.length} ${who.includes('live training') ? 'things' : 'people'} need an update`,
          [q.length === 1 ? 'Tap to answer.' : `${some(who, 5)}.`, news1 && `Also: ${news1}`].filter(Boolean).join(' '), q.length === 1 && q[0].person_id ? personLink(q[0].person_id) : BELL_LINK, `day:${L.day}`, { push: true, person_id: null })
        else push(NOTE.ask, also.length === 1 ? also[0] : `${also.length} updates on your team`, also.length === 1 ? 'Nothing for you to do.' : news1, BELL_LINK, `day:${L.day}`, { push: true, person_id: null })
      }
    }
    if (post.checked || post.asks.length || post.notes.length) out.posts.push(post)
  }
  out.unconfirmed = [...lost]
  return out
}

// ── What the bell shows ────────────────────────────────────────────────────────────────────────────────────────────
// home = team_tracker_asks(). → { needs: questions waiting for this leader, done: answered ones, one line each }
// back = { ask id: … }: answered a moment after another leader, and still to be settled. A Remove waits for its own tap.
export function bellAsks(home, back = {}) {
  const asks = home?.on ? home.asks || [] : []
  const mine = a => (a.status === 'open' && !a.unsure) || !!back[a.id] || !!a.waiting?.mine
  const needs = asks.filter(mine).sort((a, b) => (a.urgent ?? 9) - (b.urgent ?? 9) || String(a.name).localeCompare(String(b.name)))
  const done = asks.filter(a => ['answered', 'snoozed'].includes(a.status) && a.said && a.by && a.said_at && !mine(a)).sort((a, b) => String(b.said_at).localeCompare(String(a.said_at)))
  return { needs, done }
}
// The questions about one person, for their Tracker page: also the ones nobody answered in time.
export const asksOf = (home, id) => (home?.on ? (home.asks || []).filter(a => a.person_id === id && ['open', 'unconfirmed'].includes(a.status)).sort((a, b) => (a.urgent ?? 9) - (b.urgent ?? 9)) : [])
