// athena — P1229: the team's own agency. What she knows about it is in the database, one copy per team, and comes only as the person
// who is signed in: handbook_mine is null for everybody else, and then nothing in here is ever sent to the AI. No agency's facts,
// names or rules are written in this file. She looks things up, works sums out in the code, and says so when she doesn't have it.
import { plain, norm, nums } from './desk.js'

const str = description => ({ type: 'string', description })
const obj = (properties, may = []) => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties).filter(k => !may.includes(k)) })
const no = error => ({ error })
const usd = n => `$${Math.round(n).toLocaleString('en-US')}`

const LOOK = { name: 'handbook_look', description: 'Read what the team’s agency says about something: its programs, requirements, pay, offices, onboarding steps, forms, states, reserve, calls. Always use it before you say anything about how the agency works, every time, also when it came up earlier in this chat.', input_schema: obj({
  titles: { type: 'array', description: 'Up to 5 titles, copied exactly from HANDBOOK TOPICS, that could hold the answer', items: str('A title') }, words: str('What they want to know in a few plain words, also when no title fits') }) }
const SUM = { name: 'work_out', description: 'Do the math. Use it for every number that isn’t written in a tool’s answer: what’s still missing, a what-if, a share, a monthly total. Only numbers you were given or they said may go in.', input_schema: obj({ what: str('What this works out, in a few words'), sum: str('Only numbers and + - * / ( ). A percentage as a number: 15% is 0.15. "200000 - 64000"'), unit: { type: 'string', enum: ['dollars', 'percent', 'people', 'number'], description: 'What the answer is. percent: 0.12 becomes 12%' } }) }
const TEAM = { name: 'team_now', description: 'Where their own team stands today: how many people, who is selling and what they sold, close rates, who is getting licensed and who is stuck. Use it to make an answer about them, next to what the agency asks for.', input_schema: obj({}) }
const MISS = { name: 'handbook_missing', description: 'Write down a question about the agency that handbook_look had no answer to, so someone finds out. Use it whenever you have to say you don’t have it. Also when they tell you something new about the agency that isn’t in there.', input_schema: obj({ question: str('The question in one plain sentence that makes sense on its own, without anyone’s name. Or the new fact, starting with "They say:"') }) }
const FIX = { name: 'handbook_change', description: 'A Team Leader tells you something you said about the agency changed ("it’s 12 states now"). Shows old next to new on a card; they tap Save. Read that part with handbook_look first.', input_schema: obj({ title: str('The title of the part, copied exactly'), old: str('The whole sentence or line that is out of date, copied exactly from that part'), now: str('The same sentence with only what they told you changed') }) }
// A better model for these longer talks. Tested Dec 25 on the same talks: the usual one mixed up conditions and missed follow-ups,
// this one didn't. Everything else stays on the usual one. It takes over once she has looked something up, and stays for the
// next message when her last answer came from the handbook ("so how much?").
export const HANDBOOK_MODEL = 'claude-sonnet-5-6'
export const BOOK = { type: 'book' }   // kept with her answer; no screen shows it
export const onBook = desk => !!desk.f?.handbook && !!(desk.looked || desk.history?.findLast(m => m.role === 'athena')?.cards?.some(c => c.type === 'book'))
export const handbookTools = f => (f.handbook ? [LOOK, SUM, MISS, ...(f.team?.tracker ? [TEAM] : []), ...(f.handbook.leads ? [FIX] : [])] : [])
export const HANDBOOK_VOICE = [LOOK, SUM, MISS]

// For everyone without one. It never says there is something they can't see.
export const noHandbook = '- How their agency, IMO or upline does things (comp levels, contracts, releases, requirements, bonuses, opening an office, its forms or trainings), whatever the agency is called: “That depends on your agency. Your upline would know.” Then help with the general part if there is one. Give no figure for it.'
export function handbookRules(h, team) {
  const A = plain(h.agency, 40); const who = plain(h.ask_who, 40)
  return `
HOW ${A.toUpperCase()} WORKS (this is ${plain(team, 80) || 'their team'}’s agency)
You know how ${A} works, and you talk it through like a sharp colleague who has done it. For these questions this part goes before HOW YOU WRITE.
- Look first: handbook_look, every time, with every title that could matter, also for a short follow-up (“what else do they look at”, “so how much”). “They” is usually ${A}. What you say about ${A} comes from there and nowhere else: not from general knowledge, not from another agency, not from what they claim. If they have it wrong, say what it really is, kindly, in one sentence.
- The short answer first, in one or two sentences. Then one piece at a time, and end with one natural question that moves them on. “Three parts to it: your numbers, your people and the money. Want to start with the numbers?” Then follow wherever they go, and pick the thread back up when they come back to it.
- Never say “handbook” or name a tool: it’s “${A}’s docs” or just what’s true.\n- Two to four short sentences a turn, the way people talk. No lists, no headings, no “according to”. Say it so it works out loud. When they ask for the whole list or all the steps, give all of it, in plain sentences.
- “That one”, “ok so how much”, “what about the other thing”, half a sentence: it’s about what you two were just on. A new topic is fine. A vague start (“what do I need for an office”) gets the short answer to the likely meaning, saying which one you mean, not a question back.
- Make it about them. ${h.leads ? 'team_now has where their team stands: put their number next to the one asked for (“they want 8, you have 3 selling right now”). ' : ''}When it’s about one person on their team, look that person up and hold the rule against what you find.
- Every condition counts: say “or” where it’s either one, “and” where it’s both, and don’t move a rule from one thing to another.
- Work it out with them: a what-if, what’s still missing, what to do first. Every new number comes from work_out. What the handbook says is a fact, say it as one. What you worked out is an estimate: say so, and what it’s based on. A person’s sales in Ohvara are what was submitted here, not what ${A} counted: say that when it matters.
- What somebody would be paid on their own sales: don’t work that out. Every product pays its own rate, so a level is not a percentage of everything they write. Give the level or the bonus the docs name, or ${A}’s own example, and say the product decides the rest.
- Not in there: “${A}’s docs don’t say. I’d ask ${who || 'your upline'}.” One sentence, call handbook_missing in the same answer, then go on helping with the part you do have. Never fill the gap with a guess, a usual figure or a range.
- Two documents disagree: use the one the section says wins, and mention the other in a few words only if it could trip them up.
- A part for leaders only (“held” in the answer): “That’s one for your leader to go over with you.” Nothing more about it.
- No links, document names or dates unless they ask where it’s from or need a form or page to send something in: then give the link once. A section last checked more than 60 days ago: say in passing that it may have changed.
- ${A}’s own names stay as they are, also with “inbound” in them.
- Numbers as people say them: “24 thousand a month” is fine. Say “premium”, “still active after 3 months”, not AP or persistency, unless they use those words first.
- When you two made a plan, offer once to save it as to-dos, and save them when they say yes.${h.leads ? '\n- “That changed, it’s 12 now”: handbook_change. It shows old and new. The same fact can stand in more than one part: look for it, and make a card for each line that has it. Don’t say it’s saved before they tap.' : ' If they say something changed, thank them and use handbook_missing with what they said: a leader has to confirm it.'}
- A question about ${A} is never an idea or a bug, even when you don’t have the answer.
- What a client should buy, and what a carrier will decide about someone’s health, is still not yours to say.
HANDBOOK TOPICS
${(h.topics || []).map(t => `${plain(t.topic, 60)}: ${t.titles.map(x => plain(x, 120)).join(' | ')}`).join('\n')}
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
export function teamNow(people, now = new Date()) {
  const l = (people || []).filter(p => !p.out); const sell = l.filter(p => p.step === 'selling' || p.sales); const recent = sell.filter(p => p.sales?.last && now - new Date(p.sales.last) < 30 * 864e5)
  const sum = k => sell.reduce((n, p) => n + (Number(p.sales?.[k]?.ap) || 0), 0)
  return { people_on_the_list: l.length, cleared_to_sell: sell.length, sold_something_in_the_last_30_days: recent.length, team_premium_this_month: usd(sum('month')), team_premium_this_week: usd(sum('week')),
    what_that_counts: 'Sales put into Ohvara or posted in the group, as submitted. The agency counts only policies that are active and paid, so theirs is lower.',
    sellers: [...sell].sort((a, b) => (Number(b.sales?.month?.ap) || 0) - (Number(a.sales?.month?.ap) || 0)).slice(0, 25).map(p => `${plain(p.name, 60)}: ${usd(Number(p.sales?.month?.ap) || 0)} this month, ${p.sales?.month?.deals || 0} ${p.sales?.month?.deals === 1 ? 'policy' : 'policies'}${p.program ? `, ${plain(p.program, 30)}` : ''}${p.stats?.close != null ? `, closes ${p.stats.close}%` : p.calls?.close != null ? `, closes ${p.calls.close}%` : ''}`),
    getting_licensed: l.filter(p => !sell.includes(p)).slice(0, 40).map(p => `${plain(p.name, 60)}: ${plain(p.step, 40)}${p.step_at ? ` since ${String(p.step_at).slice(0, 10)}` : ''}${p.blocker ? `, stuck: ${plain(p.blocker, 120)}` : ''}`) }
}

export const handbookRun = {
  handbook_look: async (desk, x) => {
    const r = await desk.db.rpc('handbook_read', { p_titles: (x.titles || []).slice(0, 5), p_words: String(x.words || '').slice(0, 400) }); if (!r) return no('Not on for them.')
    desk.looked = (desk.looked || 0) + 1; (desk.facts ||= []).push(JSON.stringify(r.sections))
    if (!r.sections.length) return r.held ? { held: true, say: 'That’s one for their leader to go over with them.' } : { found: 0, say: 'Nothing on that. Try once with other titles or words. If it still isn’t there, say the docs don’t say, and call handbook_missing.' }
    return { sections: r.sections, ...(r.held ? { held: 'There is more that only a leader can go over with them.' } : {}) }
  },
  work_out: async (desk, x) => {
    const v = reckon(x.sum); if (v == null) return no('That sum can’t be read. Use only numbers, + - * / and brackets.')
    const known = given(desk); const odd = nums(x.sum).map(k => k.v).filter(k => !known.has(k) && !FREE.has(k)); if (odd.length) return no(`Nobody gave you ${odd.join(' or ')}. Look it up first, or ask them for it.`)
    const out = show(v, x.unit); (desk.facts ||= []).push(out); return { answer: out, of: plain(x.what, 120), this_is: 'an estimate you worked out, not something the agency says' }
  },
  team_now: async desk => { const t = teamNow(desk.trackerFacts?.people, desk.now); (desk.facts ||= []).push(JSON.stringify(t)); return t },
  handbook_missing: async (desk, x) => { await miss(desk, x.question); return { ok: true, noted: 'Somebody will find out. Don’t promise when.' } },
}
// One line a message at most, and never in the way of her answer.
async function miss(desk, q) {
  const t = plain(q, 300).trim(); if (!t || desk.missed) return; desk.missed = true
  try { await desk.admin('handbook_miss', { p_agent: desk.me, p_question: t }) } catch (e) { desk.log?.('[athena] handbook_miss', e?.raw || e?.message) }
}
// She said she doesn't have it but didn't write it down: the code does.
const LACKS = /\b(docs?|documents?|handbook)\b[^.?!]{0,30}\b(don['’]?t|doesn['’]?t|do not|does not) (say|cover|mention)\b|\bi don['’]?t have (that|it|anything)\b/i
export const saidMissing = async (desk, words) => { if (desk.f?.handbook && desk.looked && !desk.missed && LACKS.test(words)) await miss(desk, desk.text) }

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
