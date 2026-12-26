// P1224 — who a leader means. The AI proposes a person; this file checks it against the words the leader really typed and
// says no when there is any doubt (Brayden, Dec 21: "if there's any doubt who they mean, she asks and saves nothing").
// Doubt = two people fit the word (same or sound-alike names), "he" could be two people, a name nobody here has, or a
// change taken from the part of the message about somebody else. Pure: no AI, no network.
import { bare, editDistance, firstOf, fullOf, withCfg } from './athena1224.js'
import { shortDate, stepWord } from './tracker1223.js'
import { isPlain } from './plainWords1265.js'

const toks = s => bare(String(s || '').replace(/n['’]t\b/gi, 'nt').replace(/['’](s|re|ll|d|ve)\b/gi, '')).split(' ').filter(Boolean)   // P1265: "don't" is one word, not somebody called Don
const SHE = /^(she|her|hers|shes)$/; const HE = /^(he|him|his|hes)$/; const THEY = /^(they|them|their|theirs|theyre)$/
const isPro = t => SHE.test(t) || HE.test(t) || THEY.test(t)
const SUBJ = /^(he|she|they|hes|shes|theyre)$/; const SAY = /^(says|said|thinks|swears|texted|told)$/
const BOTH = /^(both|all|everyone|everybody)$/
const JOIN = /^(and|n|plus|with|both|all|then|also|or)$/
// Common first names: one of these in the message that isn't on the team is somebody else, so "he" isn't clear any more.
const NAMES = new Set(`james robert john michael david william richard joseph thomas christopher charles daniel matthew anthony steven andrew paul joshua kenneth kevin brian george timothy ronald jason edward jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander patrick jack dennis jerry tyler aaron jose adam nathan henry zachary douglas peter kyle noah ethan jeremy walter christian keith roger terry austin sean gerald carl harold dylan arthur lawrence jordan jesse bryan billy bruce gabriel joe logan alan juan albert willie elijah wayne randy vincent mason roy ralph bobby russell bradley philip eugene mary patricia jennifer linda elizabeth barbara susan jessica karen sarah lisa nancy sandra betty ashley emily kimberly margaret donna michelle carol amanda melissa deborah stephanie rebecca sharon laura cynthia dorothy amy kathleen angela shirley emma brenda pamela nicole anna samantha katherine christine debra rachel carolyn janet maria olivia heather helen catherine diane julie victoria joyce lauren kelly christina ruth joan virginia judith evelyn hannah andrea megan cheryl jacqueline madison teresa abigail sophia martha sara gloria janice kathryn ann isabella judy charlotte julia amber alice jean denise frances danielle marilyn natalie beverly diana brittany theresa kayla alexis doris lori tiffany mike dave chris matt tony steve josh ken tim ron jeff nick greg sam alex ben zach pete kate katie jen jenny liz beth sue kim nate oscar carlos luis miguel jorge pedro rosa carmen darius jamal tyrone andre terrell deshawn malcolm isaiah xavier devin marcus trevor curtis malik jada jasmine destiny kiara aaliyah imani keisha latoya tasha monique ebony brianna`.split(/\s+/))

// Sounds the same out loud: Jaden / Jayden, Marcus / Markus, Sean / Shawn. Voice-to-text can't tell them apart.
const skel = w => w[0] + w.slice(1).replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/[aeiouyhw]/g, '').replace(/(.)\1+/g, '$1')
const hit = (w, t) => {
  if (w === t || w === `${t}s` || (w.length === 1 && t[0] === w)) return 3
  const n = Math.max(w.length, t.length); const m = Math.min(w.length, t.length)
  if (m < 3 || Math.abs(w.length - t.length) > 3) return 0
  const d = editDistance(w, t)
  if (w[0] === t[0] && d <= 2 && skel(w) === skel(t)) return 2
  if (m >= 4 && (d <= 1 || (w[0] === t[0] && d <= Math.max(1, Math.floor(n / 3))))) return 1
  return 0
}

// ── Names nobody can mix up (Brayden, Dec 22) ───────────────────────────────────────────────────────────────────────
// Two people whose first names are the same or sound alike (Kiana / Kiani, Josian / Josiah, Geoff / Jeff) are always named
// in full. No last name, or last names that sound alike too: their step is added, and if that's the same, the last 4 of the
// phone. This only makes a name longer, so when in doubt two names count as alike.
const sound = w => skel(w.replace(/^ph/, 'f').replace(/^c(?=[eiy])/, 's').replace(/^[cq]/, 'k').replace(/^g(?=[eiy])/, 'j').replace(/^[aeiouy]/, 'a'))
const alike = (a, b) => hit(a, b) > 0 || hit(b, a) > 0 || (Math.min(a.length, b.length) > 2 && sound(a) === sound(b) && editDistance(a, b) <= Math.floor(Math.max(a.length, b.length) / 2))
const split = n => { const first = toks(firstOf(n)); return { all: toks(n).join(' '), first: first.length > 1 ? first.filter(w => w.length > 1) : first, last: toks(n).slice(first.length) } }   // Ann-Merie = Ann and Merie
const mixed = (a, b) => a.first.some(x => b.first.some(y => alike(x, y)))
const sameLast = (a, b) => a.last.length > 0 && b.last.length > 0 && (alike(a.last.at(-1), b.last.at(-1)) || a.last.every(w => b.last.includes(w)) || b.last.every(w => a.last.includes(w)))
const tail = p => p.tail || (/\d{4}$/.exec(String(p.phone || '').replace(/\D/g, '')) || [null])[0]
// The team, with `call` on everyone who could be mixed up with somebody (a name already given in this chat stays), and `leads`
// when two leaders' first names could be.
export function named(people = [], leaders = [], cfg = {}) {
  if (!withCfg(cfg).clear_names) return people
  const here = people.filter(p => !p.out && p.name).map(p => ({ p, n: split(p.name) })); const lead = leaders.map(l => split(l.name))
  const of = new Map(here.map(x => [x.p.id, x]))
  const full = leaders.filter(l => leadName(l.name, leaders, people) === l.name).map(l => [l.name, l.name])
  return people.map(p => {
    const x = of.get(p.id); if (!x) return p
    const q = full.length ? { ...p, leads: Object.fromEntries(full) } : p
    if (p.call) return q
    const near = here.filter(y => y !== x && mixed(x.n, y.n)); const l = lead.filter(y => y.all !== x.n.all && mixed(x.n, y))
    if (!near.length && !l.length) return q
    const rivals = x.n.last.length ? near.filter(y => sameLast(x.n, y.n)) : near
    if (x.n.last.length && !rivals.length && !l.some(y => sameLast(x.n, y))) return { ...q, call: p.name }
    const by = rivals.every(y => y.p.step !== p.step) ? stepWord(p.step) : tail(p) && rivals.every(y => tail(y.p) !== tail(p)) ? `phone ending ${tail(p)}` : `${stepWord(p.step)} since ${shortDate(p.step_at)}`
    return { ...q, call: `${p.name} (${by})` }
  })
}
// A leader's first name, or the full one when somebody else on the team could be meant.
export function leadName(name, leaders = [], people = []) {
  const n = split(name)
  return [...leaders, ...people.filter(p => !p.out)].some(o => { const m = split(o.name); return m.all !== n.all && mixed(n, m) }) ? name : firstOf(name)
}
// Her own words: a bare first name that could be two people becomes the full one, when it's clear which of them she means.
export function spellOut(text, people, leaders = []) {
  const risky = people.filter(p => p.call); if (!risky.length) return text
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const longer = [...people, ...leaders].flatMap(p => [p.call, p.name]).filter(n => n && toks(n).length > 1).sort((a, b) => b.length - a.length)
  const re = new RegExp(`["“][^"”]*["”]|(?:${longer.map(esc).join('|') || '$^'})|(?<![\\p{L}\\p{N}])(?:${[...new Set(risky.map(p => esc(firstOf(p.name))))].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}])`, 'gu')
  return text.replace(re, (m, at, whole) => {
    if (/^["“]/.test(m) || longer.includes(m) || /\b(which|mean)\s+$/i.test(whole.slice(0, at)) || /^ \p{Lu}/u.test(whole.slice(at + m.length))) return m   // "Marcus Smith" is somebody else
    const could = risky.filter(p => firstOf(p.name) === m); const up = could.filter(p => whole.slice(0, at).includes(p.call) || (toks(p.name).length > 1 && whole.slice(0, at).includes(p.name)))
    return up.length === 1 ? up[0].call : could.length === 1 ? could[0].call : m
  })
}

const levelOf = (ws, p) => Math.max(0, ...[p.name, ...(p.aliases || [])].map(n => { const t = toks(n); return t.length && ws.length ? Math.min(...ws.map(w => Math.max(0, ...t.map(x => hit(w, x))))) : 0 }))
// Everybody the words could mean. A full name typed right settles it; a lone first name also brings in sound-alikes.
// Someone whose first name is easy to mix up with the one first name typed (Josian / Josiah), even when it was typed exactly.
const twin = (ws, p, exact) => !!p.call && ws.filter(w => w.length > 1).length === 1 && exact.some(e => e !== p && e.call && split(e.name).first.includes(ws[0]))
  && split(p.name).first.some(x => alike(ws[0], x)) && ws.slice(1).every(w => toks(p.name).some(x => x[0] === w))
export function couldBe(ws, people) {
  const l = people.map(p => [levelOf(ws, p), p]).filter(([n]) => n > 0)
  const exact = l.filter(([n]) => n === 3)
  if (exact.length && ws.filter(w => w.length > 1).length > 1) return exact.map(([, p]) => p)
  if (!exact.length) return l.map(([, p]) => p)
  const sure = exact.map(([, p]) => p)
  return people.filter(p => levelOf(ws, p) >= 2 || twin(ws, p, sure))
}

// P1265: an ordinary word ("dates", "rates", "read") is a name only when somebody's name is spelled exactly like it. One letter
// off, or sounding the same, isn't enough: "any dates for Marcus" is about Marcus, not about somebody called Yates.
const ordinary = (w, people) => isPlain(w) && !people.some(p => [p.name, ...(p.aliases || [])].some(n => toks(n).includes(w)))

// The names in a message, in order: [{ at, len, who: [people it could be] }], and names nobody here has.
export function mentions(text, people, leaders = []) {
  const clean = s => toks(String(s || '').replace(/\b(will|may)\b/g, ''))
  let t = clean(text); const out = []; const strangers = []
  // a name with its brackets, exactly as she wrote it (a tap on "Marcus (Studying)"), is that one person
  const tapped = new Map(people.filter(p => p.call && p.call !== p.name).flatMap(p => { const i = String(text || '').indexOf(p.call); return i < 0 ? [] : [[clean(String(text).slice(0, i)).length, people.filter(x => x.call === p.call)]] }))
  const lead = leaders.map(l => toks(l.name)).filter(x => x.length > 1)
  const isLead = i => lead.find(n => n.every((w, k) => t[i + k] === w))
  for (let i = 0; i < t.length;) {
    if (tapped.has(i)) { const who = tapped.get(i); const len = toks(who[0].call).length; out.push({ at: i, len, who }); i += len; continue }
    const ld = isLead(i); if (ld) { i += ld.length; continue }
    let took = 0
    for (const n of [3, 2, 1]) {
      const ws = t.slice(i, i + n); if (ws.length < n || (n === 1 && ws[0].length < 2) || ws[0].length < 2) continue
      if (n === 1 && ordinary(ws[0], people)) continue
      // a lone word that is only nearly a name must be long and one letter off ("zyrei"), or ordinary words turn into people
      const all = couldBe(ws, people); const sure = all.filter(p => levelOf(ws, p) === 3)
      const who = all.filter(p => twin(ws, p, sure) || (n > 1 ? levelOf(ws, p) === 3 || (n === 2 && !ordinary(ws[0], people) && ws[1].length > 2 && toks(p.name).includes(ws[1]) && toks(p.name)[0] !== ws[1] && levelOf(ws, p) >= 1) : levelOf(ws, p) >= 2 || (ws[0].length >= 5 && toks(p.name).some(x => editDistance(ws[0], x) <= 1))))
      if (who.length) { out.push({ at: i, len: n, who }); took = n; break }
    }
    if (!took && NAMES.has(t[i]) && !leaders.some(l => toks(l.name).includes(t[i]))) strangers.push({ at: i, len: 1, word: t[i], who: [] })
    i += took || 1
  }
  return { t, list: out, strangers }
}
const uniq = a => [...new Map(a.map(p => [p.id, p])).values()]
const names = a => { const n = a.map(fullOf); return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` }

// Who the chat was about just before this message: her last message (its cards, questions and names) and the leader's.
export function before(desk, here = desk.people.filter(p => !p.out)) {
  const h = desk.history || []
  const byName = n => here.filter(p => p.name === n); const byId = id => here.filter(p => p.id === id)
  const inText = m => mentions(m.text, here, desk.leaders).list.flatMap(x => x.who)
  const inCards = m => (m.cards || []).flatMap(c => [...(c.person_id ? byId(c.person_id) : c.name ? byName(c.name) : []), ...(c.options || []).flatMap(o => (o.id ? byId(o.id) : byName(o.name))), ...(c.ask_id ? byId(String(c.ask_id).split('|')[0]) : [])])
  if (!h.length) return { who: uniq((desk.asks || []).flatMap(a => (a.person_id ? byId(a.person_id) : []))), text: '' }
  const last = h.length - 1; const said = [...h].reverse().find(m => m.role === 'you')
  return { who: uniq([...(h[last].role === 'you' ? [] : [...inText(h[last]), ...inCards(h[last])]), ...(said ? inText(said) : [])]), text: said?.text || '' }
}

// "The second one" after "Which Marcus, Reed or Bell?": the order she named them in. Text and card must agree, or it's a doubt.
const NTH = /^(?:yeah |yes |yep |no |nah )?(?:the )?(first|1st|former|second|2nd|latter|third|3rd|last)(?: one| guy| person)?$/
// "The studying one", "0133": what stands in the brackets of one of the names she just offered, in a short answer.
function byExtra(desk, here, t) {
  const last = (desk.history || []).at(-1); const pick = last && last.role !== 'you' && (last.cards || []).filter(c => c.type === 'pick').pop()
  if (!pick || !t.length || t.length > 5 || t.some(w => /^(not|no|nah|isnt|neither|other)$/.test(w))) return undefined
  const all = pick.options.flatMap(o => here.filter(p => p.id === o.id)); const said = all.filter(p => { const x = /\(([^()]*)\)$/.exec(p.call && p.call !== p.name ? p.call : ''); const w = x ? toks(x[1].replace('phone ending ', '')) : []; return w.length && w.every(k => t.includes(k)) })
  return said.length === 1 && mentions(t.join(' '), here, desk.leaders).list.every(x => x.who.includes(said[0])) ? said[0] : undefined
}
function nth(desk, here, t) {
  const m = NTH.exec(t.join(' ')); if (!m) return byExtra(desk, here, t)
  const h = desk.history || []; const last = h[h.length - 1]; if (!last || last.role === 'you') return null
  const text = String(last.text || ''); const from = Math.max(0, text.search(/\b(which|who|do you mean|did you mean)\b/i))
  const a = uniq(mentions(text.slice(from), here, desk.leaders).list.filter(x => x.who.length === 1).flatMap(x => x.who))
  const b = ((last.cards || []).filter(c => c.type === 'pick').pop()?.options || []).flatMap(o => here.filter(p => (o.id ? p.id === o.id : p.name === o.name)))
  if (a.length > 1 && b.length > 1 && a.map(p => p.id).join() !== b.map(p => p.id).join()) return null
  const l = a.length > 1 ? a : b; if (l.length < 2) return null
  const k = /first|1st|former/.test(m[1]) ? 0 : /second|2nd/.test(m[1]) ? 1 : /third|3rd/.test(m[1]) ? 2 : m[1] === 'latter' && l.length !== 2 ? -1 : l.length - 1
  return l[k] || null
}

// name = who the AI picked, said = the leader's word for them, parts = the leader's words behind each change (or none):
// [{ words, fits }], fits(words) = can this change come from these words?
// → { p } or { error, ask: [people it could be] } or { error } (the AI can fix that one itself and try again)
export function whoMeant(desk, name, said, parts = []) {
  const here = desk.people.filter(p => !p.out)
  const n = toks(name).join(' '); const byCall = w => here.filter(p => p.call && p.call !== p.name && toks(p.call).join(' ') === w)
  const same = byCall(n).length ? byCall(n) : here.filter(p => toks(p.name).join(' ') === n)
  const named = same.length ? same : couldBe(toks(name), here)
  if (!named.length) return { error: `Nobody called ${String(name).slice(0, 60)} is on this team’s Agents list. Nothing was saved. Say so; offer to add them if they’re new.` }
  const M = mentions(desk.text, here, desk.leaders); const inMsg = uniq(M.list.flatMap(m => m.who))
  const doubt = (people, why) => ({ ask: uniq(people), error: `${why} Nothing was saved. Ask which person in a few words and wait for the answer.` })
  if (named.length > 1) return doubt(named, `${names(named)} both fit “${String(name).slice(0, 60)}”.`)
  const p = named[0]
  // only the words the leader really typed count, whatever the AI says they typed
  const order = nth(desk, here, M.t)
  if (order !== undefined) return order?.id === p.id ? { p } : doubt(order ? [order, p] : before(desk, here).who, 'It isn’t clear which one that is.')
  const word = toks(said).filter(w => !isPro(w) && M.t.includes(w) && !JOIN.test(w))
  if (word.length) {
    // the name in brackets counts as typed only if it really was
    const tap = byCall(toks(said).join(' ')).filter(x => String(desk.text).includes(x.call)); let could = tap.length === 1 ? tap : couldBe(word, here)
    if (!could.length) return { error: `Nobody here is called “${word.join(' ')}”. Nothing was saved. Say so, and ask who they mean; offer to add them if they’re new.` }
    // An ordinary word taken for a name (“move the dates”, “read passed”) is a doubt, whoever the AI picked.
    const odd = tap.length !== 1 && word.find(w => ordinary(w, here)); if (odd) return doubt(could, `“${odd}” may just be a word here, not a name.`)
    if (could.length > 1) { const full = uniq(M.list.filter(m => m.len > 1 && m.who.length === 1).flatMap(m => m.who)).filter(x => could.includes(x)); if (full.length === 1) could = full }
    if (could.length > 1) return doubt(could, `${names(could)} both fit “${word.join(' ')}”.`)
    if (could[0].id !== p.id) return doubt([could[0], p], `“${word.join(' ')}” is ${fullOf(could[0])}, not ${fullOf(p)}.`)
  } else {
    // "he", or nobody named: there has to be exactly one person it can be
    if (M.strangers.length) return doubt(inMsg, `“${M.strangers[0].word}” isn’t on the Agents list, so it isn’t clear who this is about.`)
    if (inMsg.length > 1) return doubt(inMsg, `This could be ${names(inMsg)}.`)
    if (inMsg.length === 1) { if (inMsg[0].id !== p.id) return doubt([inMsg[0], p], `The message names ${fullOf(inMsg[0])}, not ${fullOf(p)}.`) } else {
      const b = before(desk, here); const was = toks(b.text); const is = M.t
      const all = is.some(t => BOTH.test(t)) || is.some(t => THEY.test(t))
      if (all && b.who.length === 2 && b.who.includes(p) && is.includes('both')) return { p }
      if (b.who.length !== 1 || b.who[0].id !== p.id) return doubt(b.who, b.who.length ? `This could be ${names(b.who)}.` : 'The message doesn’t say who this is about.')
      if ((was.some(t => HE.test(t)) && !was.some(t => SHE.test(t)) && is.some(t => SHE.test(t))) || (was.some(t => SHE.test(t)) && !was.some(t => HE.test(t)) && is.some(t => HE.test(t)))) return doubt(b.who, 'The leader switched between “he” and “she”, so this may be somebody else.')
    }
  }
  // Several people in one message: each change must come from the part about this person.
  const people = [...M.list, ...M.strangers].sort((a, b) => a.at - b.at)
  if (inMsg.length + M.strangers.length > 1) for (const x of parts) {
    const part = typeof x === 'string' ? x : x.words; const fits = typeof x === 'string' ? s => s.split(' ').length > 1 : x.fits
    const q = toks(String(part || '').replace(/\b(will|may)\b/g, '')); let at = -1
    while (q.length && !M.t.includes(q[0])) q.shift()   // a stray word around the quote isn't the leader's
    while (q.length && !M.t.includes(q[q.length - 1])) q.pop()
    for (let i = 0; q.length && i + q.length <= M.t.length; i++) if (q.every((w, k) => M.t[i + k] === w)) { at = i; if (people.some(m => m.at >= i && m.at < i + q.length && m.who.includes(p))) break }
    if (at < 0) return { error: `Several people are in this message. In “words”, copy the exact words about ${p.name}, name included, and try again. Nothing was saved.` }
    const inside = people.filter(m => m.at >= at && m.at < at + q.length); const pro = q.some(isPro); const mine = inside.filter(m => m.who.includes(p)); const others = inside.filter(m => !m.who.includes(p))
    // "terrence did his prints. he also got his npn": with somebody else in the message, what follows "he" may be about them
    const fair = () => {
      const from = mine[mine.length - 1].at + mine[mine.length - 1].len - at; const cut = q.findIndex((w, k) => k >= from && SUBJ.test(w))
      if (cut < 0 || (cut === from + 1 && SAY.test(q[from]) && fits.loose)) return !M.t.some(w => SUBJ.test(w)) || fits(q.join(' ')) ? null : { error: `Those words don’t say that about ${p.name}. If it comes from the part that says “he” or “she”, ask who that is. Otherwise copy the words that say it. Nothing was saved.` }
      if (fits(q.slice(0, cut).join(' '))) return null
      const head = q.slice(from - mine[mine.length - 1].len, cut)
      if (fits.loose && head.length > 3) return { ask: inMsg, error: `“${q[cut]}” could be ${names(inMsg)}. Nothing was saved yet. Save only what comes before it for ${p.name}, with words = “${head.join(' ')}” and nothing from after it in text, then ask who the rest is about.` }
      return doubt(inMsg, `“${q[cut]}” could be ${names(inMsg)}.`)
    }
    if (mine.length && !others.length) { const no = fair(); if (no) return no; continue }
    if (mine.length) {
      // "curtis and marcus reed both passed": fine only when the names stand side by side
      const run = M.t.slice(inside[0].at, inside[inside.length - 1].at + inside[inside.length - 1].len).filter((_, k) => !inside.some(m => m.at <= inside[0].at + k && m.at + m.len > inside[0].at + k))
      const side = run.every(w => JOIN.test(w))
      if (side && (!q.some(t => HE.test(t) || SHE.test(t)))) { const no = fair(); if (no) return no; continue }
      if (pro && (side || !inside[inside.length - 1].who.includes(p))) return doubt(uniq(inside.flatMap(m => m.who)), 'It isn’t clear which of them this part is about.')
      return { error: `In “words”, copy only the part about ${p.name}, not the part about anybody else, and try again. Nothing was saved.` }
    }
    if (others.length) return doubt([p, ...others.flatMap(m => m.who)], `“${String(part).slice(0, 80)}” is about somebody else, not ${p.name}.`)
    const prior = people.filter(m => m.at < at); const wide = uniq(prior.flatMap(m => m.who))
    if (prior.some(m => !m.who.length) && pro) return doubt(wide, 'It isn’t clear who that part is about.')
    if (pro && wide.length > 1 && !(q.includes('both') && wide.length === 2)) return doubt(wide, `“${q.find(isPro)}” could be ${names(wide)}.`)
    const near = prior[prior.length - 1] || people.find(m => m.at > at)
    if (q.includes('both') && wide.length === 2 && wide.includes(p)) continue
    const joined = prior.length > 1 && M.t.slice(prior[prior.length - 2].at + prior[prior.length - 2].len, near.at).every(w => JOIN.test(w))
    if (!near.who.includes(p) || joined) return doubt([p, ...near.who, ...(joined ? prior[prior.length - 2].who : [])], `It isn’t clear that “${String(part).slice(0, 80)}” is about ${p.name}.`)
  }
  return { p }
}
