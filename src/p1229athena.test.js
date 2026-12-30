// P1229 — Athena and Eterna Watcher, her side: the comp grid from the database, a question that goes to the bot, her exact words, and
// the page under every answer. The very code that's live, with a stand-in database, bot and AI. Every fact in here is made up (Acme).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { world, NOW, TZ } from '../scripts/athenaWorld1235.mjs'
import { withHandbook, ACME } from '../scripts/athenaHandbook1229.mjs'
import { handle, deskOf, systemText } from '../supabase/functions/athena/core.js'
import { toolsFor, runTool } from '../supabase/functions/athena/tools.js'
import { cutFrom, gridRows, HANDBOOK_VOICE } from '../supabase/functions/athena/handbook.js'
import { hook, llmBody } from '../supabase/functions/athena/voice.js'

const ai = (...rounds) => { let k = 0; const f = async body => { f.seen.push(structuredClone(body)); const r = rounds[k++] ?? 'Done.'; return { stop_reason: typeof r === 'string' ? 'end_turn' : 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 }, content: typeof r === 'string' ? [{ type: 'text', text: r }] : r.map(([name, input], i) => ({ type: 'tool_use', id: `t${k}${i}`, name, input })) } }; f.seen = []; return f }
const say = async (w, text, call) => { await handle({ action: 'say', text, tz: TZ, page: { key: 'p-team' } }, { ...w.ctx, now: NOW, call }); return w.last() }
const lead = o => withHandbook(world({ tracker: true }), { live: true, numbers: true, ...o }); const agent = o => withHandbook(world(), { leads: false, live: true, numbers: true, ...o })
const deskFor = (w, text = 'x') => deskOf({ ...w.ctx, text, msg: 'm' })
const LINE = 'Good question. I’m checking with Acme, give me a few minutes.'
const LOOK = ['handbook_look', { titles: [], words: 'dress code' }]; const Q = 'Is there a dress code for new agents?'; const ASK = ['handbook_ask', { question: Q }]
const book = m => m.cards.find(c => c.type === 'book')

test('who gets which tool: the bot’s only where one reads the agency, their own numbers only where it brings them', () => {
  const n = h => toolsFor({ handbook: { agency: 'Acme', topics: [], ...h } }).map(t => t.name).filter(x => /handbook|comp_grid|eterna/.test(x)).sort()
  assert.deepEqual(n({}), ['comp_grid', 'handbook_look', 'handbook_missing']); assert.deepEqual(n({ live: true }), ['comp_grid', 'handbook_ask', 'handbook_look', 'handbook_missing'])
  assert.deepEqual(n({ live: true, numbers: true, leads: true }), ['comp_grid', 'eterna_refresh', 'handbook_ask', 'handbook_change', 'handbook_look', 'handbook_missing', 'my_eterna'])
  assert.ok(!toolsFor({}).some(t => /handbook|comp_grid|eterna/.test(t.name)))
})
test('a name both have: she looks in the notes before she says she doesn’t know it', async () => {
  const text = async w => { const call = ai('Hi.'); await say(w, 'hey', call); return JSON.stringify(call.seen[0].system) }
  assert.match(await text(lead()), /A name both have \(Dialer, .*handbook_look before you say you don’t have it/); assert.doesNotMatch(await text(world()), /A name both have/)
})
test('not in there: it goes to the bot, she says exactly that, and the bot’s address and key reach nobody', async () => {
  const w = lead(); const call = ai([LOOK], [ASK], `Let me find that out for you. ${LINE}`); const m = await say(w, 'is there a dress code', call)
  assert.deepEqual(w.asks, [Q]); assert.deepEqual(w.woke, [['https://bot.example/hook', 'secret-hook-key', 'questions']]); assert.ok(m.text.endsWith(LINE)); assert.deepEqual(w.missed, [])
  assert.doesNotMatch(JSON.stringify(call.seen) + JSON.stringify(w.messages), /secret-hook-key|bot\.example/)
})
test('she forgets the words, or to ask at all: the code sees to both', async () => {
  let w = lead(); assert.equal((await say(w, 'is there a dress code', ai([LOOK], [ASK], 'You start in week one. I don’t have the rest, I’ll check with Acme and get back to you.'))).text, `You start in week one. ${LINE}`)
  w = lead(); let call = ai([LOOK], 'Acme’s docs don’t say. I’d ask Dana.', [ASK], LINE); assert.equal((await say(w, 'is there a dress code', call)).text, LINE); assert.match(JSON.stringify(call.seen.at(-2).messages.at(-1)), /CHECK: You said it isn’t in there, but you didn’t ask/)
  w = lead(); assert.equal((await say(w, 'is there a dress code for new agents?', ai([LOOK], 'Acme doesn’t say.', 'Acme doesn’t say.'))).text, LINE); assert.deepEqual(w.asks, ['is there a dress code for new agents?'])
  w = lead(); w.bot = () => ({ refused: 'shape' }); assert.equal((await say(w, 'dress code tho', ai([LOOK], 'Acme’s docs don’t say. I’d ask Dana.', 'Acme’s docs don’t say. I’d ask Dana.'))).text, 'Acme’s docs don’t say. I’d ask Dana.'); assert.deepEqual(w.missed, ['dress code tho'])
})
test('she has the answer, and the part itself says its page doesn’t tell the rest: that’s no question for the bot', async () => {
  const part = { title: 'Disputing a charge', topic: 'Pay', leaders: false, from: 'Purchases', last_checked: '2026-12-19', body: 'Acme looks at it and gets back to you. The page doesn’t say who decides or how long the review takes. A refund usually shows within 5–10 business days.' }
  const look = ['handbook_look', { titles: ['Disputing a charge'], words: '' }]; const FROM = '\nFROM: Disputing a charge'; const go = async (a, ...more) => { const w = lead({ sections: [part] }); return [(await say(w, go.q, ai([look], a, ...more))).text, w.asks.length] }; go.q = 'how long does a refund take'
  const half = 'A refund usually shows within 5–10 business days, but the docs don’t say how long the review before that takes.'; assert.deepEqual(await go(half + FROM), [half, 0])
  assert.deepEqual(await go(`Acme’s docs don’t say how long the review takes.${FROM}`, [ASK], LINE), [LINE, 1])                       // the very thing they asked: it goes
  assert.equal((await go(`A refund shows within 5–10 business days, but the docs don’t say which card it goes to.${FROM}`, [ASK], LINE))[1], 1)   // the part never said that isn’t there: it goes
  go.q = 'how long does acme take to review a disputed charge'; assert.equal((await go(half + FROM, [ASK], LINE))[1], 1)                       // with a number next to it, but the review is what they asked: it goes
})
test('no wake-up, signed out, enough for today, nobody knows: what she’s told to say', async () => {
  const go = async (bot, up = true) => { const w = lead(); w.up = up; w.bot = () => bot; const d = await deskFor(w); return [await runTool(d, ...ASK), w, d] }
  const wake = { url: 'https://bot.example/hook', key: 'secret-hook-key' }
  assert.equal((await go({ asked: true, id: 'q', wake }, false))[0].say_exactly, 'Good question. I’m asking Acme. The answer comes here after its next check, today at 6:00 PM.')
  assert.equal((await go({ asked: true, id: 'q', later: 'tomorrow at 8:00 AM' }))[0].say_exactly, 'Good question. I’m asking Acme. The answer comes here after its next check, tomorrow at 8:00 AM.')
  assert.equal((await go({ asked: true, id: 'q', out: 'today' }))[0].say_exactly, 'I can’t check with Acme right now, its sign-in is down. I’ll ask when it’s back and send you the answer here.')
  assert.match((await go({ full: true }))[0].say, /any more questions today.*ask Dana/); assert.equal((await go({ nothing: true }))[0].say, 'Acme doesn’t say. I’d ask Dana.'); assert.match((await go({ held: true }))[0].say, /one for your leader/)
  const [k, w, d] = await go({ known: true, title: 'Dress code', body: 'Business casual.', from: 'Agent FAQ', link: 'https://goeterna.com/faq', document_date: '2026-12-15', last_checked: '2026-12-29' }); assert.equal(k.sections[0].body, 'Business casual.'); assert.equal(w.woke.length, 0); assert.ok(d.looked)
  const [one, , desk] = await go({ asked: true, id: 'q', wake }); assert.equal(one.sent, true); assert.doesNotMatch(JSON.stringify(one), /secret|bot\.example/); assert.match((await runTool(desk, ...ASK)).error, /One question at a time/)
})
test('about a person: it never leaves, and she’s told why; an odd word may be tried again', async () => {
  const w = lead(); w.bot = () => ({ refused: 'person' }); const d = await deskFor(w, 'what did wes make'); const r = await runTool(d, 'handbook_ask', { question: 'What does an agent like Wes make?' }); assert.equal(r.not_sent, true); assert.equal(w.woke.length, 0)
  w.bot = () => ({ refused: 'word', word: 'Zentrix' }); assert.match((await runTool(d, ...ASK)).error, /“Zentrix”.*small letters/); w.bot = () => ({ refused: 'shape' }); assert.match((await runTool(d, ...ASK)).error, /ends with “\?”/)
})
test('the comp grid comes from the database: their own level, whatever they ask; a leader any', async () => {
  const a = await deskFor(agent()); let r = await runTool(a, 'comp_grid', { carrier: 'oak', product: 'golden years', level: 110 }); assert.equal(r.level, 80); assert.match(r.only, /their own level/); assert.deepEqual(r.rates.map(x => [x.product, x.pays]), [['Golden Years Level', '100%'], ['Golden Years Graded', '80%']])
  const l = await deskFor(lead()); r = await runTool(l, 'comp_grid', { carrier: 'PM', product: 'final expense', level: 110 }); assert.deepEqual(r.rates.map(x => [x.product, x.pays, x.since]), [['Final Promise', '100%', '2026-12-01']]); assert.ok(!r.only)
  assert.deepEqual((await runTool(l, 'comp_grid', { carrier: '', product: '', level: 77 })).levels, [80, 100, 110]); assert.equal((await runTool(l, 'comp_grid', { carrier: 'Elm', product: '', level: 0 })).found, 0)
  const none = await deskFor(agent({ level: null })); assert.match((await runTool(none, 'comp_grid', { carrier: '', product: '', level: 0 })).say, /Set your level on Pay first/)
  const big = agent(); big.grid = { ...big.grid, rows: Array.from({ length: 41 }, (_, i) => ['Oak Life', `Plan ${i}`, 'WL', 50]) }; assert.equal((await runTool(await deskFor(big), 'comp_grid', { carrier: '', product: '', level: 0 })).too_many, 41)
})
test('a rate goes out with the day the grid was read, and only when the grid has it', async () => {
  const w = agent(); const call = ai([['comp_grid', { carrier: 'Oak Life', product: 'Quick Term', level: 0 }]], 'Quick Term 20 pays you 90%.\nFROM: The comp grid'); const m = await say(w, 'what does oak pay me on quick term', call)
  assert.equal(m.text, 'Quick Term 20 pays you 90%.'); assert.deepEqual(book(m).from, [{ page: 'Comp grid', read: '2026-12-20' }])
  assert.doesNotMatch((await say(agent(), 'what does oak pay', ai([['comp_grid', { carrier: 'Oak Life', product: 'Quick Term', level: 0 }]], 'It pays 97%.', 'It pays 97%.'))).text, /97/)
})
test('grid words: short names, kinds, half names', () => {
  const r = { carriers: [{ name: 'Oak Life', also: ['OAK'] }, { name: 'Pine Mutual', also: [] }], rows: [{ c: 'Oak Life', p: 'Quick Term 20', t: 'TL', pct: 1 }, { c: 'Pine Mutual', p: 'Final Promise', t: 'FE', pct: 1 }, { c: 'Pine Mutual', p: 'Simple IUL', t: 'IUL', pct: 1 }] }; const n = (carrier, product) => gridRows(r, { carrier, product }).rows.map(x => x.p)
  assert.deepEqual(n('oak', ''), ['Quick Term 20']); assert.deepEqual(n('pm', 'final expense'), ['Final Promise']); assert.deepEqual(n('', 'term'), ['Quick Term 20']); assert.deepEqual(n('', 'IUL'), ['Simple IUL']); assert.deepEqual(n('Elm', 'term'), []); assert.deepEqual(n('', 'dental'), [])
})
test('every answer has its page: the ones she named, the best match when she forgets, and never the line itself', async () => {
  assert.deepEqual(cutFrom('It’s 10.\nFROM: How many states | Office'), { words: 'It’s 10.', from: ['How many states', 'Office'] }); assert.deepEqual(cutFrom('It’s 10. **FROM:** “How many states”'), { words: 'It’s 10.', from: ['How many states'] }); assert.equal(cutFrom('A letter from: him').from, null)
  const sections = [{ ...ACME[1], link: 'https://goeterna.com/states' }, ACME[0]]; const look = ['handbook_look', { titles: ['How many states', 'Opening a paid office'], words: '' }]; const from = [{ page: 'State Guide', date: '2026-10-01', read: '2026-11-01', link: 'https://goeterna.com/states' }]
  let m = await say(lead({ sections }), 'how many states', ai([look], 'You need 10 states to start.\nFROM: How many states')); assert.equal(m.text, 'You need 10 states to start.'); assert.deepEqual(book(m).from, from)
  m = await say(lead({ sections }), 'how many states', ai([look], 'You need 10 states to start.')); assert.deepEqual(book(m).from, from)
  m = await say(lead({ sections }), 'how many states', ai([look], 'Which one do you mean?')); assert.ok(!book(m).from)
})
test('“how many was it again” keeps the page; something new out of her head doesn’t go out as the agency’s word', async () => {
  const w = lead(); await say(w, 'how many states', ai([['handbook_look', { titles: ['How many states'], words: '' }]], 'You need 10 states to start.\nFROM: How many states'))
  const m = await say(w, 'how many was it again', ai('10.')); assert.equal(m.text, '10.'); assert.equal(book(m).from[0].page, 'State Guide'); assert.equal(book(m).again, true)
  const call = ai('Signs too, sure.', [['handbook_look', { titles: [], words: 'signs' }]], [['handbook_ask', { question: 'Does the agency pay for signs?' }]], LINE); assert.equal((await say(w, 'what about signs', call)).text, LINE); assert.match(JSON.stringify(call.seen[1].messages.at(-1)), /without looking it up/)
  assert.equal((await say(w, 'thanks', ai('Anytime.'))).text, 'Anytime.')
  assert.doesNotMatch((await say(lead(), 'does acme pay rent', ai('Yes, Acme pays all of it.', 'Yes, Acme pays all of it.'))).text, /Acme pays/)
})
test('their own contracting and calls, with when they came over; newer ones on asking', async () => {
  const w = agent(); assert.equal((await runTool(await deskFor(w), 'my_eterna', {})).found, 0)
  w.eterna = { contracting: { brought: new Date(NOW - 36e5).toISOString(), carriers: [{ carrier: 'Oak Life', status: 'Sent to Carrier', since: '2026-12-10' }] }, calls: { calls: 44, at: new Date(NOW - 864e5).toISOString(), talk: null }, out: true }
  const r = await runTool(await deskFor(w), 'my_eterna', {}); assert.match(r.contracting.as_of, /today$/); assert.match(r.calls.as_of, /yesterday$/); assert.ok(!('at' in JSON.parse(JSON.stringify(r.calls)))); assert.match(r.sign_in, /down/)
  assert.match((await runTool(await deskFor(w), 'eterna_refresh', {})).say, /Getting the newest numbers/); assert.deepEqual(w.woke, [['https://bot.example/hook', 'secret-hook-key', 'refresh']])
  for (const [x, m] of [[{ out: true }, /sign-in is down/], [{ again: 'today at 6:00 PM' }, /once today.*6:00 PM/], [{ later: 'tomorrow at 8:00 AM' }, /all the refreshes/]]) { w.ADMIN.handbook_refresh = () => x; assert.match((await runTool(await deskFor(w), 'eterna_refresh', {})).say, m) }
})
test('out loud: she asks too, says it comes as a message, and names the page in words', async () => {
  const w = lead(); const d = await deskOf({ ...w.ctx, text: 'is there a dress code', voice: { count: 0 } }); assert.match((await runTool(d, ...ASK)).say_exactly, /comes as a message in this chat/)
  const s = systemText(d.f, '', true); assert.match(s, /Say in a few words which page/); assert.doesNotMatch(s, /FROM:/); assert.match(systemText(d.f), /FROM: and the titles/)
  assert.deepEqual(HANDBOOK_VOICE.map(t => t.name).filter(n => !llmBody('u').general_tools.some(t => t.name === n)), [])
  const x = lead(); Object.assign(x.ADMIN, { athena_call_get: () => ({ id: 'k1', agent_id: x.me, status: 'live', on: true, provider_id: 'rc', waiting: 0, page: { key: 'home' } }), athena_call_as: ({ p_fn, p_args }) => x.ctx.db.rpc(p_fn, p_args) })
  const out = await hook({ name: 'handbook_ask', args: { question: Q }, call: { call_id: 'rc', metadata: { athena_call: 'k1' }, transcript_object: [{ role: 'user', content: 'is there a dress code' }] } }, x.ctx); assert.equal(out.sent, true, JSON.stringify([out, x.errors])); assert.equal(x.woke.length, 1); assert.doesNotMatch(JSON.stringify(out), /secret|bot\.example/)
})
test('a team with an agency but no bot stays as it was: write it down', async () => {
  const w = withHandbook(world({ tracker: true })); const m = await say(w, 'is there a dress code', ai([LOOK], 'Acme’s docs don’t say. I’d ask Dana.')); assert.equal(m.text, 'Acme’s docs don’t say. I’d ask Dana.'); assert.deepEqual(w.missed, ['is there a dress code']); assert.deepEqual(w.asks, [])
})
