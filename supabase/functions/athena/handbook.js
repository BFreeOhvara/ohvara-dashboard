// athena — P1229: the team's own agency. What she knows about it is in the database, one copy per team, and comes only as the person
// who is signed in: handbook_mine is null for everybody else, and then nothing in here is ever sent to the AI. No agency's facts,
// names or rules are written in this file. She looks things up, works sums out in the code, and asks Eterna Watcher (a bot that reads
// the agency's own pages) when the notes don't have it. Every answer goes out with its page and that page's date.
import { plain, norm, nums } from './desk.js'
import { overAt } from '../_shared/athenaRun1224.js'

const str = description => ({ type: 'string', description })
const obj = (properties, may = []) => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties).filter(k => !may.includes(k)) })
const no = error => ({ error })
const usd = n => `$${Math.round(n).toLocaleString('en-US')}`

const LOOK = { name: 'handbook_look', description: 'Read what the team’s agency says about something: its programs, requirements, pay, offices, onboarding steps, forms, states, reserve, calls. Always use it before you say anything about how the agency works, every time, also when it came up earlier in this chat.', input_schema: obj({
  titles: { type: 'array', description: 'Up to 5 titles, copied exactly from HANDBOOK TOPICS, that could hold the answer', items: str('A title') }, words: str('What they want to know in a few plain words, also when no title fits') }) }
const SUM = { name: 'work_out', description: 'Do the math. Use it for every number that isn’t written in a tool’s answer: what’s still missing, a what-if, a share, a monthly total. Only numbers you were given or they said may go in.', input_schema: obj({ what: str('What this works out, in a few words'), sum: str('Only numbers and + - * / ( ). A percentage as a number: 15% is 0.15. "200000 - 64000"'), unit: { type: 'string', enum: ['dollars', 'percent', 'people', 'number'], description: 'What the answer is. percent: 0.12 becomes 12%' } }) }
const TEAM = { name: 'team_now', description: 'Where their own team stands today: how many people, who is selling and what they sold, close rates, who is getting licensed and who is stuck. Use it to make an answer about them, next to what the agency asks for.', input_schema: obj({}) }
const ASK = { name: 'handbook_ask', description: 'Ask the agency itself, when handbook_look doesn’t have the answer, only half of it, or what it has is marked old. Somebody looks it up on the agency’s own pages and the answer comes into this chat, usually in a few minutes. Only how things work, for anybody: never a person, a client, a policy, or what somebody makes or which level they’re on.', input_schema: obj({ question: str('One general question that makes sense on its own, ending with “?”: “Does an agent need a new background check for Florida?” No names, no “I”, “my”, “he” or “she”') }) }
const GRID = { name: 'comp_grid', description: 'The comp grid: what percent a carrier pays on a product at a level. The only place for it, every time somebody asks what a product, a carrier or a level pays. An agent gets their own level.', input_schema: obj({ carrier: str('The carrier they named, or ""'), product: str('The product or kind they named (“Living Promise”, “final expense”, “IUL”), or ""'), level: { type: 'integer', description: 'Only when they name one: 80, 110. Otherwise 0' } }) }
const MINE = { name: 'my_eterna', description: 'This person’s own contracting with each carrier, their onboarding status and their call numbers at the agency, and when that was last brought over. Never anybody else’s.', input_schema: obj({}) }
const FRESH = { name: 'eterna_refresh', description: 'Get the newest contracting, onboarding and call numbers from the agency now. Only when they ask for newer ones.', input_schema: obj({}) }
const MISS = { name: 'handbook_missing', description: 'They tell you something new about the agency that isn’t in there, or that changed: write it down so a leader can confirm it.', input_schema: obj({ question: str('What they said, starting with "They say:", without anyone’s name') }) }
const GAP = { ...MISS, description: 'Write down a question about the agency that handbook_look had no answer to, so someone finds out. Use it whenever you have to say you don’t have it. Also when they tell you something new about the agency that isn’t in there.', input_schema: obj({ question: str('The question in one plain sentence that makes sense on its own, without anyone’s name. Or the new fact, starting with "They say:"') }) }
const FIX = { name: 'handbook_change', description: 'A Team Leader tells you something you said about the agency changed ("it’s 12 states now"). Shows old next to new on a card; they tap Save. Read that part with handbook_look first.', input_schema: obj({ title: str('The title of the part, copied exactly'), old: str('The whole sentence or line that is out of date, copied exactly from that part'), now: str('The same sentence with only what they told you changed') }) }
// A better model for these longer talks. Tested Dec 25 on the same talks: the usual one mixed up conditions and missed follow-ups,
// this one didn't. Everything else stays on the usual one. It takes over once she has looked something up, and stays for the
// next message when her last answer came from the handbook ("so how much?").
export const HANDBOOK_MODEL = 'claude-sonnet-5-6'
export const BOOK = { type: 'book' }   // kept with her answer: which pages it rests on, shown small under it
const lastBook = desk => desk.history?.findLast(m => m.role === 'athena')?.cards?.find(c => c.type === 'book')
export const onBook = desk => !!desk.f?.handbook && !!(desk.looked || (lastBook(desk) && !lastBook(desk).again))
// live: a bot reads this agency's pages. numbers: it also brings this team's own contracting, onboarding and calls.
export const handbookTools = f => { const h = f.handbook; return h ? [LOOK, SUM, GRID, ...(h.live ? [ASK, MISS] : [GAP]), ...(h.numbers ? [MINE, FRESH] : []), ...(f.team?.tracker ? [TEAM] : []), ...(h.leads ? [FIX] : [])] : [] }
export const HANDBOOK_VOICE = [LOOK, SUM, GRID, ASK, MISS, MINE, FRESH]
// What she says when a question went out, word for word: the code puts it in when she doesn't.
export const checking = A => `Good question. I’m checking with ${A}, give me a few minutes.`

// For everyone without one. It never says there is something they can't see.
export const noHandbook = '- How their agency, IMO or upline does things (comp levels, contracts, releases, requirements, bonuses, opening an office, its forms or trainings), whatever the agency is called: “That depends on your agency. Your upline would know.” Then help with the general part if there is one. Give no figure for it.'
export function handbookRules(h, team, aloud = false, pay = false) {
  const A = plain(h.agency, 40); const who = plain(h.ask_who, 40) || 'your upline'; const topics = h.topics || []
  return `
HOW ${A.toUpperCase()} WORKS (this is ${plain(team, 80) || 'their team'}’s agency)
You know how ${A} works, and you talk it through like a sharp colleague who has done it. For these questions this part goes before HOW YOU WRITE.
WHERE IT COMES FROM
- What a carrier, a product or a level pays (comp, commission percent, “my rate on”): comp_grid, every time, never handbook_look, never from memory. ${h.leads ? `They lead the team: any level they name. ${pay ? 'Whose level it is comes from team_pay.' : 'A level is a number, never whose it is.'}` : 'You can only give them their own level. Another one: “I can only give you your own level.” Then give that.'} No level set: “Set your level on Pay first, then I can tell you.”
${h.numbers ? `- Their own contracting, onboarding or calls at ${A}: my_eterna, and say when it came over: “as of 6:13 PM today”. They want newer ones: eterna_refresh.
` : ''}- Everything else about how ${A} works: handbook_look first, every time, with every title that could matter, also for a short follow-up (“what else do they look at”, “so how much”). “They” is usually ${A}. What you say about ${A} comes from there and nowhere else: not from general knowledge, not from another agency, not from what they claim. If they have it wrong, say what it really is, kindly, in one sentence.
- A name both have (Dialer, Calendar, Contacts, Support) and they don’t say whose: if you don’t know it for Ohvara, handbook_look before you say you don’t have it or send them to Support. Say whose it is.
${h.live ? `- Not in there after a second look, or only half: handbook_ask with one general question, in the same answer. Give the half you have first. Then say exactly what it tells you to say. Never fill the gap with a guess, a usual figure or a range, and never say “the docs don’t say” without asking.
- They have what they asked for: done. Don’t send a side detail nobody asked about, above all not one a part says its page doesn’t tell.
- A part marked old: give it, say when it was last checked and that it may have changed, and ask with handbook_ask too.
- handbook_ask is only for how things work, for anybody. A question about a person (what they make, their level, their status, a client, a policy) never goes there, not even turned into a general one: answer it from what you have, or say who can see it.
- It comes back with “doesn’t say”: “${A} doesn’t say. I’d ask ${who}.” Nothing more.` : `- Not in there: “${A}’s docs don’t say. I’d ask ${who}.” One sentence${h.quiet ? '' : ', call handbook_missing in the same answer'}, then go on helping with the part you do have. Never fill the gap with a guess, a usual figure or a range.`}
- A part for leaders only (“held” in the answer): “That’s one for your leader to go over with you.” Nothing more about it.
- ${aloud ? 'Say in a few words which page it’s from and how new it is: “that’s on the reimbursement form, updated in December”.' : `The last line of every answer about ${A}, on its own: FROM: and the titles of the parts you used, copied exactly, with | between them. They never see that line: the app shows the page and its date there. So don’t say page names, dates or links yourself, unless they ask where it’s from or need the form or page: then give it once.`}
HOW YOU TALK ABOUT IT
- The short answer first, in one or two sentences. Then one piece at a time, and end with one natural question that moves them on. “Three parts to it: your numbers, your people and the money. Want to start with the numbers?” Then follow wherever they go, and pick the thread back up when they come back to it.
- Never say “handbook” or name a tool: it’s “${A}’s docs” or just what’s true.
- Two to four short sentences a turn, the way people talk. No lists, no headings, no “according to”. Say it so it works out loud. When they ask for the whole list or all the steps, give all of it, in plain sentences.
- “That one”, “ok so how much”, “what about the other thing”, half a sentence: it’s about what you two were just on. A new topic is fine. A vague start (“what do I need for an office”) gets the short answer to the likely meaning, saying which one you mean, not a question back.
- Make it about them. ${h.leads ? 'team_now has where their team stands: put their number next to the one asked for (“they want 8, you have 3 selling right now”). ' : ''}When it’s about one person on their team, look that person up and hold the rule against what you find.
- Every condition counts: say “or” where it’s either one, “and” where it’s both, and don’t move a rule from one thing to another.
- Work it out with them: a what-if, what’s still missing, what to do first. Every new number comes from work_out. What the agency’s page says is a fact, say it as one. What you worked out is an estimate: say so, and what it’s based on. A person’s sales in Ohvara are what was submitted here, not what ${A} counted: say that when it matters.
- What a sale would pay them: give the percent for that product from comp_grid and stop. Don’t turn it into dollars: that also depends on what’s paid up front and held back. A level is not a percentage of everything they write.
- Two documents disagree: use the one the section says wins, and mention the other in a few words only if it could trip them up.
- ${A}’s own names stay as they are, also with “inbound” in them.
- Numbers as people say them: “24 thousand a month” is fine. Say “premium”, “still active after 3 months”, not AP or persistency, unless they use those words first.
- When you two made a plan, offer once to save it as to-dos, and save them when they say yes.${h.leads && !h.quiet ? '\n- “That changed, it’s 12 now”: handbook_change. It shows old and new. The same fact can stand in more than one part: look for it, and make a card for each line that has it. Don’t say it’s saved before they tap.' : ' If they say something changed, thank them and use handbook_missing with what they said: a leader has to confirm it.'}
- A question about ${A} is never an idea or a bug, even when you don’t have the answer.
- What a client should buy, and what a carrier will decide about someone’s health, is still not yours to say.
HANDBOOK TOPICS
${aloud ? `${topics.map(t => plain(t.topic, 60)).join(', ')}. Give handbook_look the words, no titles.` : topics.map(t => `${plain(t.topic, 60)}: ${t.titles.map(x => plain(x, 120)).join(' | ')}`).join('\n')}
`
}

// Only + - * / and brackets, read by hand: nothing the AI writes is ever run.
export function reckon(s) {
  const t = String(s).replace(/[$,\s]/g, '').replace(/[×x]/gi, '*').replace(/÷/g, '/').match(/\d+(?:\.\d+)?|[-+*/()]/g) || []; let i = 0
  if (t.join('') !== String(s).replace(/[$,\s]/g, '').replace(/[×x]/gi, '*').replace(/÷/g, '/')) return null
  const one = () => { if (t[i] === '-') { i++; return -one() } if (t[i] === '(') { i++; const v = sum(); if (t[i++] !== ')') throw 0; return v } if (!/^\d/.test(t[i] || '')) throw 0; return Number(t[i++]) }
  const mul = () => { let v = one(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * one() : v / one(); return v }
  const sum = () => { let v = mul(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + mul() : v - mul(); return v }
  try { const v = sum(); return i === t.length && Number.isFinite(v) ? v : null } catch { return null }
}
const show = (v, unit) => (unit === 'dollars' ? usd(v) : unit === 'percent' ? `${Math.round((Math.abs(v) <= 1.5 ? v * 100 : v) * 10) / 10}%` : unit === 'people' ? String(Math.ceil(v - 1e-9)) : String(Math.round(v * 100) / 100))
// Months, weeks, days and whole hundreds are nobody's figures: they can go in a sum without a source.
const FREE = new Set(['1', '2', '3', '4', '7', '9', '10', '12', '30', '52', '100', '4.33'])
const given = desk => new Set([desk.text, ...desk.history.map(m => m.text), ...(desk.facts || [])].flatMap(x => nums(x).flatMap(k => [k.v, String(Number(k.v) / 100), String(Number(k.v) * 1000)])))

// The team as it stands, from the same list the Agents page shows. Names only for the leader, whose list it is.
export function teamNow(people, now = new Date(), asOf = null) {
  const l = (people || []).filter(p => !p.out); const sell = l.filter(p => p.step === 'selling' || p.sales); const recent = sell.filter(p => p.sales?.last && now - new Date(p.sales.last) < 30 * 864e5)
  const sum = k => sell.reduce((n, p) => n + (Number(p.sales?.[k]?.ap) || 0), 0)
  return { ...(asOf ? { agency_numbers_as_of: asOf } : {}), people_on_the_list: l.length, cleared_to_sell: sell.length, sold_something_in_the_last_30_days: recent.length, team_premium_this_month: usd(sum('month')), team_premium_this_week: usd(sum('week')),
    what_that_counts: 'Sales put into Ohvara or posted in the group, as submitted. The agency counts only policies that are active and paid, so theirs is lower.',
    sellers: [...sell].sort((a, b) => (Number(b.sales?.month?.ap) || 0) - (Number(a.sales?.month?.ap) || 0)).slice(0, 25).map(p => `${plain(p.name, 60)}: ${usd(Number(p.sales?.month?.ap) || 0)} this month, ${p.sales?.month?.deals || 0} ${p.sales?.month?.deals === 1 ? 'policy' : 'policies'}${p.program ? `, ${plain(p.program, 30)}` : ''}${p.stats?.close != null ? `, closes ${p.stats.close}%` : p.calls?.close != null ? `, closes ${p.calls.close}%` : ''}`),
    getting_licensed: l.filter(p => !sell.includes(p)).slice(0, 40).map(p => `${plain(p.name, 60)}: ${plain(p.step, 40)}${p.step_at ? ` since ${String(p.step_at).slice(0, 10)}` : ''}${p.blocker ? `, stuck: ${plain(p.blocker, 120)}` : ''}`) }
}

// What a part rests on: its page, that page's own date (or the day it was read), and the link.
const page = s => ({ page: plain(s.from, 160) || 'Your leader’s note', ...(s.document_date && s.from ? { date: s.document_date } : {}), ...(s.last_checked ? { read: s.last_checked } : {}), ...(s.link ? { link: s.link } : {}), ...(s.old ? { old: true } : {}), ...(s.corrected_by_leader ? { leader: s.corrected_by_leader } : {}) })
const keep = (desk, l) => { desk.looked = (desk.looked || 0) + 1; (desk.facts ||= []).push(JSON.stringify(l)); for (const s of l) (desk.seen ||= new Map()).set(norm(s.title), { ...s, ...page(s) }) }

export const handbookRun = {
  handbook_look: async (desk, x) => {
    const r = await desk.db.rpc('handbook_read', { p_titles: (x.titles || []).slice(0, 5), p_words: String(x.words || '').slice(0, 400) }); if (!r) return no('Not on for them.')
    keep(desk, r.sections)
    if (!r.sections.length) return r.held ? { held: true, say: 'That’s one for their leader to go over with them.' } : { found: 0, say: desk.f.handbook?.live ? 'Nothing on that. Try once with other titles or words. Still nothing: handbook_ask.' : 'Nothing on that. Try once with other titles or words. If it still isn’t there, say the docs don’t say' + (desk.f.handbook?.quiet ? '.' : ', and call handbook_missing.') }
    return { sections: r.sections, ...(r.held ? { held: 'There is more that only a leader can go over with them.' } : {}), ...(desk.f.handbook?.live ? { if_that_isnt_the_answer: 'handbook_ask' } : {}) }
  },
  handbook_ask: async (desk, x) => askEterna(desk, x.question),
  comp_grid: async (desk, x) => {
    const lv = Number(x.level) || 0; const r = await desk.db.rpc('my_pay_grid', lv ? { p_level: lv } : {}); if (!r || r.off) return no('Not on here. Their leader knows their level.')
    if (r.no_level) return r.leads ? { need: 'A level. Ask which one they mean.' } : { say: 'Set your level on Pay first, then I can tell you.' }
    if (r.bad_level) return { no_such_level: lv, levels: r.levels }
    const f = gridRows(r, x); const mine = r.not_theirs ? { only: 'That’s their own level. Say you can only give them their own.' } : {}
    if (!f.rows.length) return { level: r.level, ...mine, found: 0, carriers: [...new Set(r.rows.map(w => w.c))], say: 'Not on the grid by that name. Say so, and name the closest carriers or products if that helps.' }
    if (f.rows.length > 40) return { level: r.level, ...mine, too_many: f.rows.length, say: 'Too many to say. Ask which carrier or product.', carriers: Object.entries(f.rows.reduce((o, w) => ({ ...o, [w.c]: (o[w.c] || 0) + 1 }), {})).map(([c, n]) => `${c}: ${n} products`) }
    const l = f.rows.map(w => ({ carrier: w.c, product: w.p, ...(w.t ? { kind: KIND[w.t] || w.t } : {}), pays: `${w.pct}%`, since: w.from }))
    keep(desk, [{ title: 'The comp grid', from: 'Comp grid', last_checked: r.read, body: JSON.stringify(l) }])
    return { level: r.level, ...mine, rates: l, read: r.read, what_it_is: 'percent of the first year’s premium, as the grid has it', from_line: 'The comp grid' }
  },
  my_eterna: async desk => {
    const r = await desk.db.rpc('my_eterna'); if (!r || !(r.contracting || r.onboarding || r.calls)) return { found: 0, say: `Nothing has come over from ${plain(desk.f.handbook?.agency, 40)} for them yet. Their leader can see if they’re on the team’s list.` }
    const w = t => brought(t, desk); const c = r.calls && Object.fromEntries(Object.entries(r.calls).filter(([, v]) => v != null))
    const out = { ...(r.contracting ? { contracting: { as_of: w(r.contracting.brought), carriers: r.contracting.carriers } } : {}), ...(r.onboarding ? { onboarding: { as_of: w(r.onboarding.brought), status: r.onboarding.status, since: r.onboarding.since, ...(r.onboarding.fix ? { eterna_wants_fixed: r.onboarding.fix } : {}) } } : {}),
      ...(c ? { calls: { ...c, at: undefined, as_of: w(c.at) } } : {}), ...(r.out ? { sign_in: 'down: this is the last that came over' } : {}) }
    ;(desk.facts ||= []).push(JSON.stringify(out)); return out
  },
  eterna_refresh: async desk => {
    const A = plain(desk.f.handbook?.agency, 40); const r = await desk.admin('handbook_refresh', { p_agent: desk.me }); if (!r || r.off) return no('Not on for this team.')
    const { wake, ...x } = r; if (x.out) return { say: `I can’t get newer ones right now: ${A}’s sign-in is down. They come in by themselves when it’s back.` }
    if (x.again) return { say: `You asked for those once today. The next ones come in ${x.again}.` }
    if (x.later) return { say: `That’s all the refreshes for today. The next ones come in ${x.later}.` }
    if (wake && !await desk.wake?.(wake.url, wake.key, 'refresh').catch(() => false)) return { say: `I asked, but ${A}’s side isn’t answering. The newest numbers come in after the next check.` }
    return { asked: true, say: 'Getting the newest numbers now. I’ll tell you here when they’re in, usually a few minutes.' }
  },
  work_out: async (desk, x) => {
    const v = reckon(x.sum); if (v == null) return no('That sum can’t be read. Use only numbers, + - * / and brackets.')
    const known = given(desk); const odd = nums(x.sum).map(k => k.v).filter(k => !known.has(k) && !FREE.has(k)); if (odd.length) return no(`Nobody gave you ${odd.join(' or ')}. Look it up first, or ask them for it.`)
    const out = show(v, x.unit); (desk.facts ||= []).push(out); return { answer: out, of: plain(x.what, 120), this_is: 'an estimate you worked out, not something the agency says' }
  },
  team_now: async desk => { const t = teamNow(desk.trackerFacts?.people, desk.now, asOf(desk.trackerFacts?.imports, desk)); (desk.facts ||= []).push(JSON.stringify(t)); return t },
  handbook_missing: async (desk, x) => { await miss(desk, x.question); return { ok: true, noted: 'Somebody will find out. Don’t promise when.' } },
}
const KIND = { FE: 'final expense', FEWL: 'final expense whole life', WL: 'whole life', CWL: 'whole life conversion', TL: 'term life', TLE: 'term life express', IUL: 'indexed universal life', UL: 'universal life', GUL: 'guaranteed universal life', ULI: 'guaranteed universal life', AD: 'accidental death', Other: 'rider' }
// The rows that fit the carrier and product they named: every word they used has to be in it, loosest first when nothing fits exactly.
export function gridRows(r, { carrier = '', product = '' } = {}) {
  const w = s => norm(s).split(' ').filter(x => x && !['of', 'the', 'and', 'a', 'on', 'for', 'life', 'insurance', 'plan', 'product', 'policy'].includes(x)); const c = norm(carrier); let rows = r.rows || []
  if (c) { const fit = (r.carriers || []).filter(k => [k.name, ...(k.also || [])].some(n => { const m = norm(n); return m === c || m.includes(c) || c.includes(m) || m.split(' ').filter(x => x !== 'of').map(x => x[0]).join('') === c })).map(k => k.name); const byName = rows.filter(x => fit.includes(x.c) || (w(c).length && w(c).every(t => norm(x.c).includes(t)))); if (!byName.length) return { rows: [] }; rows = byName }
  const p = w(product); if (!p.length) return { rows }
  const text = x => ` ${norm(`${x.p} ${x.t || ''} ${KIND[x.t] || ''}${/^(FE|FEWL)$/.test(x.t || '') ? ' burial' : ''}${/^(UL|GUL|ULI)$/.test(x.t || '') ? ' gul ul' : ''}`)} `; const all = rows.filter(x => p.every(t => text(x).includes(` ${t}`))); if (all.length) return { rows: all }
  const score = x => p.filter(t => text(x).includes(` ${t}`)).length; const top = Math.max(0, ...rows.map(score)); return { rows: top && top * 2 >= p.length ? rows.filter(x => score(x) === top) : [] }
}
const brought = (iso, desk) => (iso ? overAt(iso, desk.now, desk.f?.tz || 'America/Chicago') : 'not known')
// When each thing last came over from the agency, for the team's own list: “contracting 6:13 PM today”.
export const asOf = (imports, desk) => { const l = [['contracting', 'contracting'], ['onboarding', 'onboarding'], ['agent360', 'calls and close rates']].filter(([k]) => imports?.[k]?.at).map(([k, n]) => `${n} ${brought(imports[k].at, desk)}`); return l.length ? l.join(', ') : null }

// One general question to the bot. The database is the gate: it refuses a name, a client or somebody's pay, and joins people who ask the same.
// The bot's address and key stop right here: they are never in what she gets back.
async function askEterna(desk, question) {
  const h = desk.f.handbook; if (!h?.live) return no('Nobody to ask here. Use handbook_missing.'); const A = plain(h.agency, 40); const who = plain(h.ask_who, 40) || 'your upline'
  if (desk.asked) return no('One question at a time. Say what you were told to say.')
  const r = await desk.admin('handbook_ask', { p_agent: desk.me, p_question: plain(question, 300), p_text: plain(desk.text, 1000) }); if (!r) return no('Not on for them.')
  const { wake, ...x } = r
  if (x.refused === 'shape') return no('Write it as one general question that ends with “?”, 8 to 200 letters, starting with a word like What, How, Who, When, Does or Can.')
  if (x.refused === 'word') return no(`Ohvara doesn’t know “${plain(x.word, 40)}” and won’t send it, in case it’s somebody’s name. If it isn’t one, ask again with that word in small letters. If it is, leave the person out or don’t ask.`)
  if (x.refused) return { not_sent: true, why: 'It’s about a person, so it never leaves Ohvara. Answer from what you have, or say who can see it. Don’t ask again.' }
  if (x.held) return { held: true, say: 'That’s one for your leader to go over with you.' }
  if (x.known) { const s = { title: x.title, body: x.body, from: x.from, link: x.link, document_date: x.document_date, last_checked: x.last_checked }; keep(desk, [s]); return { sections: [s], say: 'It was asked before: answer from this.' } }
  if (x.nothing) { desk.missed = true; return { say: `${A} doesn’t say. I’d ask ${who}.` } }
  if (x.full) return { say: `I can’t send ${A} any more questions today. Ask me again tomorrow, or ask ${who}.` }
  if (x.off || !x.asked) { await miss(desk, question); return { say: `${A}’s docs don’t say. I’d ask ${who}.` } }
  let when = x.later
  if (wake && !await desk.wake?.(wake.url, wake.key, 'questions').catch(() => false)) when = await desk.admin('handbook_late', { p_agent: desk.me, p_live: x.id }).catch(() => 'soon')
  desk.missed = true
  desk.asked = x.out ? `I can’t check with ${A} right now, its sign-in is down. I’ll ask when it’s back and send you the answer here.` : when ? `Good question. I’m asking ${A}. The answer comes here after its next check, ${when}.` : desk.voice ? `Good question. I’m checking with ${A}. The answer comes as a message in this chat in a few minutes.` : checking(A)
  return { sent: true, say_exactly: desk.asked, then: 'Those words, nothing added about it. If you have part of the answer already, give that part first.' }
}
// The line that says a question went out is always there, in those words, once.
const flatq = s => String(s).replace(/[’']/g, '').replace(/\s+/g, ' ').toLowerCase()
const OWN = A => new RegExp(`\\b(check(ing)? (with|on|into)|asking|asked? (them|it|${A})|look(ing)? (it|that|this|into)|get back|let you know|few minutes|good question|find(ing)? (that |it )?out|hang tight|one (sec|moment))\\b|\\b(it|that|they|docs?|documents?|page|${A}) (doesn|don)[’']?t (say|cover|mention|have)\\b|\\bi don[’']?t (have|see|know)\\b`, 'i')
const bare = desk => String(desk.f?.handbook?.agency || 'the agency').replace(/[^\p{L}\p{N} ]/gu, '')
export function withAsked(desk, words) {
  if (!desk.asked || flatq(words).includes(flatq(desk.asked))) return words
  const own = OWN(bare(desk)); return `${String(words || '').split(/(?<=[.!?])\s+|\n+/).filter(x => !own.test(x)).join(' ').trim()} ${desk.asked}`.trim()
}

// ── Every answer with its page ──
// Her last line names the parts she used. It never reaches the screen as words.
export function cutFrom(s) {
  const from = []; let hit = false
  const words = String(s || '').replace(/\**\bFROM\**\s*:\**[ \t]*([^\n]*)/g, (m, l) => { hit = true; from.push(...l.split('|').map(x => x.replace(/^[\s“"*]+|[\s”"*.]+$/g, '')).filter(Boolean)); return '' }).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { words, from: hit ? from : null }
}
const grams = s => new Set(norm(s).split(' ').filter(w => w.length > 3))
// Which pages to show: the parts she named, else the ones that share the most with what she said. Nothing in common = no page.
export function pagesOf(desk, words, named) {
  const seen = [...(desk.seen?.values() || [])]; if (!seen.length || desk.asked === words) return []
  let l = (named || []).map(n => desk.seen.get(norm(n))).filter(Boolean)
  if (!l.length) {
    const w = grams(words); const n = new Set(nums(words).map(x => x.v))
    const s = seen.map(x => ({ x, n: [...grams(`${x.title} ${x.body}`)].filter(t => w.has(t)).length + 3 * nums(`${x.title} ${x.body}`).filter(k => n.has(k.v)).length })).sort((a, b) => b.n - a.n); if (s[0].n >= 3) l = [s[0].x]
  }
  const out = new Map(); for (const x of l) { const p = page(x); if (!out.has(p.page)) out.set(p.page, p) }
  return [...out.values()].slice(0, 3)
}
// A short follow-up she answered from the talk itself (“how many again?”) keeps the pages of the answer before it, when it says the same thing.
export function samePages(desk, words) {
  const m = desk.history?.findLast(x => x.role === 'athena'); const from = m?.cards?.find(c => c.type === 'book')?.from; if (!from) return []
  const n = new Set(nums(m.text).map(x => x.v)); const w = grams(m.text); return nums(words).some(x => n.has(x.v)) || [...grams(words)].some(t => w.has(t)) ? from : []
}
const TOOK = /^(tracker_|team_now$|team_pay$|my_eterna$|eterna_refresh$|retention|numbers$|handbook_|comp_grid$|look_up|find_people)/
const SMALL = /^(\W|thanks?|thx|ty|you|u|so|much|ok(ay)?|cool|got|it|great|nice|perfect|bye|lol|haha|good|awesome|sweet|alright|nvm|never|mind|love|that|hey|hi|hello)+$/i
// She talked about the agency and looked nothing up: once more, with the tool. `known` = everything she was given for this message:
// right after an answer from the pages, words that stand in none of it came out of her head.
export const agencyLine = (desk, s) => { return !!desk.f?.handbook?.agency && new RegExp(`\\b${bare(desk)}\\b`, 'iu').test(s) && !/\bI (can|could|do|did|won)(n[’']t|not|[’']t)\b|\b(page|settings|calendar|Ohvara)\b/i.test(s) }
export const unlooked = (desk, words, used, known = '') => {
  if (!desk.f?.handbook?.agency || desk.looked || desk.asked || desk.cards.length || used.some(u => TOOK.test(u.name)) || /\bas of\b/i.test(words)) return false
  if (String(words).split(/(?<=[.!?])\s+/).some(s => agencyLine(desk, s))) return true
  if (!lastBook(desk) || used.length || SMALL.test(desk.text)) return false
  const k = new Set(norm(known).split(' ')); const w = [...grams(words)]; return w.length > 0 && w.filter(x => !k.has(x)).length * 2 > w.length
}
const lacks = (desk, words) => LACKS.test(words) || (!!desk.f?.handbook?.agency && new RegExp(`\\b${bare(desk)}(['’]s \\w+)? (doesn|don|didn)['’]?t (say|cover|mention)\\b`, 'iu').test(words))
export const mustAsk = (desk, words) => !!desk.f?.handbook?.live && !!desk.looked && !desk.missed && !desk.asked && lacks(desk, words) && !settled(desk, words)
// The answer with its number is there, and what’s left is a side detail the part itself says its page doesn’t tell: that’s known, not worth a question.
// Is what’s left the very thing they asked? Then it does go.
const UNSAID = /\b(doesn|don|didn|isn)['’]?t (say|give|show|name|mention|list|state|there)\b|\b(does|do|did) not (say|give|show|name|mention|list|state)\b/i
const PLAIN = new Set('what when wher whic does long take much many have that this with from they them will woul coul shou abou ther befo afte unti docs says page'.split(' '))   // how long, how many, before that: they say nothing about the subject
const shared = (a, b) => { const cut = s => [...grams(s)].map(w => w.slice(0, 4)).filter(w => !PLAIN.has(w)); const k = new Set(cut(b)); return new Set(cut(a).filter(w => k.has(w))).size }
const settled = (desk, words) => {
  const l = String(words).split(/(?<=[.!?;])\s+|\n+|,?\s+(?=(?:but|though|although)\b)/i).filter(Boolean); const gaps = l.filter(x => lacks(desk, x)); const rest = l.filter(x => !gaps.includes(x)).join(' ')
  const parts = [...(desk.seen?.values() || [])].map(s => String(s.body || '')); const known = parts.join(' ').split(/(?<=[.!?])\s+|\n+/).filter(x => UNSAID.test(x)).map(grams); const have = new Set(parts.flatMap(b => nums(b).map(k => k.v)))
  return gaps.length > 0 && nums(rest).some(k => have.has(k.v)) && gaps.every(g => known.some(k => [...grams(g)].filter(w => k.has(w)).length > 2)) && shared(rest, desk.text) > 0 && shared(rest, desk.text) >= shared(gaps.join(' '), desk.text)
}
// One line a message at most, and never in the way of her answer.
async function miss(desk, q) {
  const t = plain(q, 300).trim(); if (!t || desk.missed) return; desk.missed = true
  try { await desk.admin('handbook_miss', { p_agent: desk.me, p_question: t }) } catch (e) { desk.log?.('[athena] handbook_miss', e?.raw || e?.message) }
}
// She said she doesn't have it but didn't ask or write it down: the code does. → what goes out
const LACKS = /\b(docs?|documents?|handbook)\b[^.?!]{0,30}\b(don['’]?t|doesn['’]?t|do not|does not) (say|cover|mention)\b|\bi don['’]?t have (that|it|anything)\b/i
export const saidMissing = async (desk, words) => {
  if (!(desk.f?.handbook && desk.looked && !desk.missed && lacks(desk, words)) || settled(desk, words)) return words
  if (desk.f.handbook.live) { const r = await askEterna(desk, desk.text).catch(() => null); if (desk.asked) return withAsked(desk, words); if (r?.say) return r.say }
  await miss(desk, desk.text); return words
}

// ── A leader's correction: old next to new, then a tap ──
const flat = s => String(s || '').replace(/[ \t]+/g, ' ').trim()
export const handbookCard = {
  async build(desk, x) {
    if (!desk.f.handbook?.leads) return no('Only a Team Leader can change that. Use handbook_missing with what they said.')
    const s = await desk.db.rpc('handbook_one', { p_title: x.title }); if (!s) return no('No part has that title. Copy it from HANDBOOK TOPICS.')
    const old = flat(x.old).replace(/^- /, ''); const now = flat(x.now).replace(/^- /, '').slice(0, 600); if (!old || !now || norm(old) === norm(now)) return no('Give the sentence as it is now and how it should read.')
    if (s.body.split(old).length !== 2) return no('That sentence isn’t in there exactly once. Copy the whole line from the part you read.')
    return { title: `Change: ${plain(s.title, 90)}`, who: 'Handbook', rows: [['Now', old], ['New', now]], yes: 'Save it', log: `Changed “${plain(s.title, 90)}”`, payload: { title: s.title, old, now } }
  },
  async run(desk, x) {
    const s = await desk.db.rpc('handbook_one', { p_title: x.title })
    const r = await desk.db.rpc('handbook_teach', { p_section: s.id, p_was: s.body, p_body: s.body.replace(x.old, () => x.now) })
    return { say: 'Saved. That’s what I’ll say from now on.', undo: { rpc: 'handbook_undo', args: { p_was: r.was } } }
  },
}
