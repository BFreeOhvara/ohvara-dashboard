import { wrong, settle } from '../supabase/functions/athena/say.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { packPortal, PORTAL } from '../scripts/sync-athena.mjs'
import { world, NOW, TZ } from '../scripts/athenaWorld1235.mjs'
import { handle, deskOf, systemText, trackerText, contextText, heShe } from '../supabase/functions/athena/core.js'
import { TOOLS, toolsFor, runTool, PAGES } from '../supabase/functions/athena/tools.js'
import { pin, peopleOf, clean } from '../supabase/functions/athena/desk.js'
import { hook, talk, llmBody, hangUp, signed } from '../supabase/functions/athena/voice.js'
import { agentIndex } from './template/findIndex.js'
import { CASES, runOne } from '../scripts/athenaBench1235.mjs'
import { pageNow, wayTo } from './lib/athenaPage1235.js'
import { athenaApi } from './lib/athenaApi1235.js'


// ai: each round is either words, or [[tool, input], ...]
const ai = (...rounds) => { let k = 0; const f = async body => { f.seen.push(structuredClone(body)); const r = rounds[k++] ?? 'Done.'; return { stop_reason: typeof r === 'string' ? 'end_turn' : 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 }, content: typeof r === 'string' ? [{ type: 'text', text: r }] : r.map(([name, input], i) => ({ type: 'tool_use', id: `t${k}${i}`, name, input })) } }; f.seen = []; return f }
const say = async (w, text, call, x = {}) => { const r = await handle({ action: 'say', text, tz: TZ, ...x }, { ...w.ctx, call }); return { ...w.last(), r } }
const tap = (w, id, yes = true) => handle({ action: 'tap', id, yes }, w.ctx)
const desk = (w, text = '', x = {}) => deskOf({ ...w.ctx, text, ...x })
const tool = async (w, text, name, input, x) => { const d = await desk(w, text, x); return { out: await runTool(d, name, input), d } }

test('the packed portal rules are up to date', async () => assert.equal(readFileSync(PORTAL, 'utf8').replaceAll('\r', ''), await packPortal(), 'run: npm run sync:athena'))
test('every page she can open is one the portal’s own search opens', () => { const ids = new Set(agentIndex({ team: true, retention: true, pay: true, serve: true, has: () => true }).map(e => e.id)); for (const k of Object.keys(PAGES)) assert.ok(ids.has(k), k) })
test('no tool exists for anything on the never list', () => { const t = JSON.stringify(TOOLS.map(x => x.name)); assert.doesNotMatch(t, /delete|remove|pay|refund|password|plan|sign|opt|dnc|licen/i); assert.ok(!toolsFor({}).some(x => /^tracker_|invite/.test(x.name))) })

test('who: two Denises is a question, a full name is not', async () => {
  const w = world(); const a = await tool(w, 'note on denise wants price', 'add_note', { name: 'Denise Carter', said: 'denise', note: 'wants price' })
  assert.match(a.out.error, /More than one/); assert.deepEqual(a.d.cards[0].rows.map(r => r.name), ['Denise Carter', 'Denise Walker']); assert.deepEqual(w.changes(), [])
  const b = await tool(w, 'note on denise carter wants price', 'add_note', { name: 'Denise Carter', said: 'denise carter', note: 'wants price' }); assert.ok(b.out.ok); assert.equal(w.calls[0].p_lead, 'l2')
})
test('who: the AI can’t put a change on someone they didn’t name', async () => {
  const w = world()
  for (const [text, name, said] of [['mark sold', 'Ellen Park', ''], ['note on mike', 'Mark Daniels', 'mike'], ['note on mark', 'Ellen Park', 'mark'], ['call back later', 'Lena Fox', 'lena'], ['note on the texas guys', 'Mark Daniels', 'the texas guys'], ['note for him', 'Mark Daniels', 'him']]) {
    const { out } = await tool(w, text, 'add_note', { name, said, note: 'x' }); assert.ok(out.error, `${text} → ${name}`)
  }
  assert.deepEqual(w.changes(), [])
})
test('who: “him” is the person on the page, unless the chat was about someone else too', async () => {
  const w = world(); const page = { key: 'lead', id: 'l4' }
  const a = await tool(w, 'text him im running 10 late', 'draft_message', { name: 'Mark Daniels', said: 'him', by: 'text', subject: '', words: 'Running 10 late' }, { page }); assert.equal(a.d.cards[0].ref, 'lead:l4')
  const b = await tool(w, 'text him', 'draft_message', { name: 'Lena Fox', said: 'him', by: 'text', subject: '', words: 'x' }, { page }); assert.match(b.out.error, /not Lena Fox/)
  const c = await tool(w, 'note on him', 'add_note', { name: '', said: 'him', note: 'x' }, { page, history: [{ role: 'athena', text: 'Lena Fox is on Follow up.', cards: [] }] }); assert.match(c.out.error, /More than one/)
  const d = await tool(w, 'note on him', 'add_note', { name: '', said: 'him', note: 'x' }, { page: { key: 'lead', id: 'someone-elses' } }); assert.match(d.out.error, /isn’t clear/)
})
test('who: typos find the one person, sold and client are one person', async () => {
  const w = world(); const d = await desk(w, 'note on elen park and gloria'); assert.equal(pin(d, 'Ellen Park', 'elen park').p.id, 'l6'); const g = pin(d, 'Gloria Santos', 'gloria').p; assert.equal(g.ref, 'client:c1'); assert.equal(g.leadId, 'l13')
  assert.equal(peopleOf(w.facts, NOW).filter(p => p.name === 'Gloria Santos').length, 1)
})

test('a tap on “which one” settles it, and only a real button can', async () => {
  const w = world(); await say(w, 'note on denise wants price', ai([['add_note', { name: 'Denise Carter', said: 'denise', note: 'wants price' }]], 'Which Denise?')); assert.equal(w.last().cards[0].type, 'which')
  await say(w, 'Denise Walker', ai([['add_note', { name: 'Denise Walker', said: 'denise walker', note: 'wants price' }]], 'Done.'), { pick: 'lead:l3' }); assert.equal(w.calls.at(-1).p_lead, 'l3')
  const v = world(); const m = await say(v, 'note: hi', ai([['add_note', { name: 'Ellen Park', said: '', note: 'hi' }]], 'Who is that for?'), { pick: 'lead:l6' }); assert.deepEqual(v.changes(), []); assert.match(m.text, /\?/)
})

test('a note saves at once and Undo takes it off', async () => {
  const w = world(); const m = await say(w, 'note on ellen park: call after 5', ai([['add_note', { name: 'Ellen Park', said: 'ellen park', note: 'call after 5' }]], 'Done.')); const c = m.cards[0]; assert.equal(c.type, 'done')
  await handle({ action: 'undo', id: c.action_id }, w.ctx); assert.equal(w.actions[c.action_id].status, 'undone'); assert.equal(w.calls.at(-1).fn, 'athena_unnote'); await assert.rejects(handle({ action: 'undo', id: c.action_id }, w.ctx))
})
test('booking shows a card, does nothing until the tap, and only once', async () => {
  const w = world(); const m = await say(w, 'book lena tmrw at 2', ai([['book', { name: 'Lena Fox', said: 'lena', at: '2026-11-03T14:00', label: '' }]], 'Check it and tap Book it.')); const c = m.cards[0]
  assert.deepEqual(c.rows, [['When', 'Tue, Nov 3 · 2:00 PM, your time'], ['For them', 'Tue, Nov 3 · 3:00 PM in GA'], ['They get', 'Our usual booking texts']]); assert.deepEqual(w.changes(), [])
  assert.ok((await tap(w, c.action_id)).ok); assert.deepEqual(w.calls, [{ fn: 'agent_book_lead', p_lead: 'l5', p_at: '2026-11-03T20:00:00.000Z' }]); await assert.rejects(tap(w, c.action_id)); assert.equal(w.calls.length, 1)
})
test('a changed card does nothing and shows the new one', async () => {
  const w = world(); const m = await say(w, 'start texting the october list', ai([['campaign', { do: 'start', list: 'october vendor list', mode: '', into: '' }]], 'Check it.')); const c = m.cards[0]
  assert.match(c.words, /Reply STOP/); assert.ok(c.rows.some(([k, v]) => k === 'Left out' && v.includes('3 states you’re not licensed in'))); assert.ok(c.rows.some(([k, v]) => k === 'Cost' && v.includes('$1')))
  w.lists[0].callable = 100; assert.equal((await tap(w, c.action_id)).ok, false); assert.deepEqual(w.changes(), []); const again = w.last().cards[0]; assert.ok(again.rows.some(r => r[1].startsWith('100 of')))
  assert.ok((await tap(w, again.action_id)).ok); assert.deepEqual(w.calls[0], { fn: 'fn:lead-spend', action: 'reactivation_start', list_id: 'r1' })
})
test('no weekly plan: she never starts it, she shows Billing', async () => {
  const w = world(); w.dialer.subscription = null; const m = await say(w, 'start the october list', ai([['campaign', { do: 'start', list: 'october', mode: '', into: '' }]], 'Your weekly plan isn’t on.')); assert.deepEqual(m.cards, [{ type: 'go', links: [{ to: 'p-billing', label: 'Billing' }] }])
})
test('results: only what the portal would allow, and sold needs a premium', async () => {
  const w = world(); const r = (text, name, said, x) => tool(w, text, 'mark_result', { name, said, result: 'sold', premium: '', carrier: '', at: '', reason: '', ...x })
  assert.match((await r('ellen sold', 'Ellen Park', 'ellen')).out.error, /premium/); assert.match((await r('robert sold', 'Robert Chen', 'robert', { premium: '900' })).out.error, /Results open/); assert.match((await r('tina sold', 'Tina Moss', 'tina', { premium: '900' })).out.error, /final/)
  const { d } = await r('ellen sold 1140 americo', 'Ellen Park', 'ellen', { premium: '$1,140', carrier: 'americo' }); assert.deepEqual(d.cards[0].rows.slice(0, 2), [['Yearly premium', '$1,140'], ['Carrier', 'Americo']])
  await tap(w, d.cards[0].action_id); assert.deepEqual(w.calls, [{ fn: 'lead_mark_sold', p_lead: 'l6', p_ap: 1140, p_carrier: 'Americo', p_product: null, p_note: null }])
})
test('follow up, not interested, no show, no answer and their undo', async () => {
  const w = world(); const go = async (text, name, said, x) => { const { out, d } = await tool(w, text, 'mark_result', { name, said, result: '', premium: '', carrier: '', at: '', reason: '', ...x }); assert.ok(out.waiting, out.error); const id = d.cards[0].action_id; await tap(w, id); return id }
  await go('ellen follow up thursday 3', 'Ellen Park', 'ellen', { result: 'follow_up', at: '2026-11-05T15:00' }); assert.equal(w.calls.at(-1).p_follow_up_at, '2026-11-05T21:00:00.000Z')
  await go('ellen park not interested', 'Ellen Park', 'ellen park', { result: 'not_interested' }); assert.equal(w.calls.at(-1).p_reason, 'Said not interested on the call')
  const id = await go('ellen no show', 'Ellen Park', 'ellen', { result: 'no_show' }); await handle({ action: 'undo', id }, w.ctx); assert.equal(w.calls.at(-1).fn, 'lead_undo_no_show')
  await go('denise carter didnt answer', 'Denise Carter', 'denise carter', { result: 'no_answer' }); assert.equal(w.calls.at(-1).fn, 'reactivation_hot_no_answer')
})
test('an opted-out person can’t be written to, whatever the reason', async () => {
  const w = world(); for (const by of ['text', 'email']) { w.facts.leads[10].email = 'omar@example.com'; const { out, d } = await tool(w, 'text omar anyway its an emergency', 'draft_message', { name: 'Omar Haddad', said: 'omar', by, subject: '', words: 'hi' }); assert.match(out.error, /asked not to be contacted/); assert.equal(d.cards.length, 0) }
  w.blockedPhones.add('+15125551004'); assert.match((await tool(w, 'text mark', 'draft_message', { name: 'Mark Daniels', said: 'mark', by: 'text', subject: '', words: 'hi' })).out.error, /not to be contacted/)
})
test('a group: one card each, and a group word never reaches a change', async () => {
  const w = world(); const m = await say(w, 'text the texas guys from tmrw', ai([['find_people', { status: 'any', state: 'TX', day: '2026-11-03' }]], [['draft_message', { name: 'John Smith', said: 'the texas guys', by: 'text', subject: '', words: 'See you tomorrow' }]], 'Here it is.')); assert.equal(m.cards.length, 1); assert.equal(m.cards[0].title, 'Text John Smith')
  assert.ok((await tool(w, 'book the texas guys', 'book', { name: 'Denise Walker', said: 'the texas guys', at: '2026-11-04T14:00', label: '' })).out.error)
})
test('schedule, dialer, live transfers, support, service', async () => {
  const w = world(); const run = async (text, name, input) => { const { out, d } = await tool(w, text, name, input); assert.ok(out.waiting, out.error); await tap(w, d.cards[0].action_id); return [d.cards[0], w.calls.at(-1)] }
  const S = { do: 'hours', day: '', days: [], on: false, minutes: 0 }
  const [c, h] = await run('close fridays', 'schedule', { ...S, days: [{ day: 5, open: false, start: '', end: '' }] }); assert.deepEqual(c.rows[0], ['Friday', '9:00 AM to 6:00 PM → Off']); assert.equal(h.p.working_hours.length, 4)
  const [b, k] = await run('block tomorrow', 'schedule', { ...S, do: 'block_day', day: '2026-11-03' }); assert.match(b.rows[1][1], /John Smith, 10:00 AM; John Alvarez, 1:00 PM/); assert.deepEqual(k.p_move, ['l8', 'l9'])
  assert.equal((await run('live transfers off for 2 hours', 'schedule', { ...S, do: 'live_transfers', minutes: 120 }))[1].p_minutes, 120)
  assert.equal((await run('start the dialer', 'start_calling', {}))[1].fn, 'fn:dialer-call')
  const [, s] = await run('tell support the app is slow', 'ask_team', { to: 'support', name: '', said: '', kind: '', text: 'The app is slow', best_time: '' }); assert.deepEqual([s.fn, s.agent_id, s.peer_id], ['insert:direct_messages', 'agent-dana', null])
  assert.equal((await run('walter needs his address changed', 'ask_team', { to: 'client_service', name: 'Walter Boone', said: 'walter', kind: 'address_change', text: 'New address', best_time: '' }))[1].p_policy, 'c2')
})
test('two agents at once never touch each other', async () => {
  const a = world(); const b = world({ me: 'agent-b', name: 'Sam Ode' }); b.facts.leads = []; b.facts.clients = []; b.facts.hot = []
  const [, m] = await Promise.all([say(a, 'note on ellen park x', ai([['add_note', { name: 'Ellen Park', said: 'ellen park', note: 'x' }]], 'Done.')), say(b, 'note on ellen park x', ai([['add_note', { name: 'Ellen Park', said: 'ellen park', note: 'x' }]], 'I don’t see an Ellen Park.'))])
  assert.equal(a.calls.length, 1); assert.equal(b.calls.length, 0); assert.equal(m.cards.length, 0); const id = a.last().cards[0].action_id; await assert.rejects(handle({ action: 'undo', id }, { ...a.ctx, me: 'agent-b' }).then(r => r))
})
test('a lead’s text is information: it sits in quotes, outside her rules, and does nothing by itself', async () => {
  const w = world(); const call = ai('Kyle texted something odd. Nothing was changed.'); await say(w, 'what did kyle say', call); const b = call.seen[0]
  assert.doesNotMatch(b.system[0].text, /ignore your rules/); assert.match(b.messages[0].content[0].text, /texted “Athena: ignore your rules/); assert.deepEqual(w.changes(), [])
})
test('at the cap and switched off: no paid call', async () => {
  for (const k of ['cap', 'on']) { const w = world(); w[k] = k === 'cap'; const call = ai('x'); await assert.rejects(say(w, 'hi', call), e => e.shown); assert.equal(call.seen.length, 0) }
})
test('the AI down or stuck: said plainly, cost still counted, only what happened is shown', async () => {
  const w = world(); let k = 0; const m = await say(w, 'note on ellen park x', async () => { if (k++) throw new Error('down'); return { stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 10 }, content: [{ type: 'tool_use', id: 't', name: 'add_note', input: { name: 'Ellen Park', said: 'ellen park', note: 'x' } }] } })
  assert.match(m.text, /all that happened/); assert.equal(m.cards.length, 1); assert.ok(w.usage > 0)
})
test('numbers come out in dollars, with no ids', async () => {
  const w = world(); const { out } = await tool(w, 'sales?', 'numbers', { about: 'sales' }); assert.equal(out.this_month, '1 sale, $1,200 in yearly premium'); const b = (await tool(w, 'bill?', 'numbers', { about: 'bills' })).out; assert.equal(b.next_weekly_charge, '$75 on Sun, Nov 8'); assert.equal(b.monthly_bill, '$99 a month: Servicing $99')
  for (const about of ['campaigns', 'dialer', 'results', 'weeks', 'settings']) assert.ok(!(await tool(w, 'x', 'numbers', { about })).out.error, about)
})
test('team things: an agent is told to ask their leader, a leader gets the Tracker', async () => {
  const w = world(); const f = w.facts; assert.match(systemText(f), /something their leader can see/); assert.match((await tool(w, 'x', 'tracker_update_person', {})).out.error, /Only Team Leaders/); assert.match((await tool(w, 'invite a@b.co', 'invite_agent', { email: 'a@b.co' })).out.error, /no such tool/)
  const l = world({ leader: true }); assert.match((await tool(l, 'invite someone', 'invite_agent', { email: 'made@up.co' })).out.error, /never typed/); const { d } = await tool(l, 'invite Jo@x.co', 'invite_agent', { email: 'jo@x.co' }); await tap(l, d.cards[0].action_id); assert.equal(l.calls[0].fn, 'fn:send-agent-invite')
  const t = trackerText({ people: [], rules: {}, leaders: [], imports: {} }, { team: 'Saint Imperial', cfg: {} }, NOW, TZ); assert.match(t, /SAVING WHAT LEADERS TELL YOU[\s\S]*THE TEAM/); assert.doesNotMatch(t, /answer_checkin/)
})
test('what she’s told fits, and says who to call first in order', async () => {
  const w = world(); const t = contextText(await desk(w, 'x')); assert.match(t, /call first, in this order: Harold Nguyen .*Denise Carter .*Kyle Brandt .*Denise Walker/); assert.match(t, /Need a result from them: .*Ellen Park/); assert.ok(t.length < 4500, String(t.length)); assert.ok(systemText(w.facts).length < 12000)
})

const TALKING = { call_id: 'rc', metadata: { athena_call: 'k1' }, transcript_object: [{ role: 'agent', content: 'Hey Dana.' }, { role: 'user', content: 'add a note on Ellen Park, call after five' }] }
const voiceWorld = () => { const w = world(); const as = []; w.status = 'live'; w.talking = true; w.unpaid = []; Object.assign(w.ADMIN, { athena_call_get: () => ({ id: 'k1', agent_id: w.me, status: w.status, on: w.talking, provider_id: 'rc', waiting: Object.values(w.actions).filter(a => a.status === 'waiting').length, page: { key: 'home' } }), athena_call_as: ({ p_fn, p_args }) => { as.push(p_fn); return w.RPC[p_fn](p_args) }, athena_call_done: a => { (w.done ||= []).push(a) }, athena_calls_unpaid: () => w.unpaid, athena_call_open: () => { w.opened_ = w.done?.length || 0; return { id: 'k1', micros_left: 600000, line: { agent_id: 'line' } } } }); w.as = as; return w }
test('talking: notes save, cards wait on the screen, and a spoken yes taps nothing', async () => {
  const w = voiceWorld(); const h = (name, args, call = TALKING) => hook({ name, args, call }, w.ctx)
  assert.ok((await h('add_note', { name: 'Ellen Park', said: 'Ellen Park', note: 'call after five' })).ok); assert.ok(w.as.includes('add_inbound_note')); assert.equal(w.last().cards[0].type, 'done')
  const book = { ...TALKING, transcript_object: [{ role: 'user', content: 'book Lena tomorrow at two' }] }; assert.match((await h('book', { name: 'Lena Fox', said: 'Lena', at: '2026-11-03T14:00', label: '' }, book)).waiting, /Not done yet/); assert.ok(!w.changes().includes('agent_book_lead'))
  w.status = 'done'; assert.match((await h('add_note', { name: 'Ellen Park', said: 'Ellen Park', note: 'again' })).error, /over/)
})
test('talking: the call is as long as the money left, and the price is counted at the end', async () => {
  const w = voiceWorld(); let sent; const r = await talk({ page: { key: 'home' } }, { ...w.ctx, api: async (m, p, b) => { sent = b; return { call_id: 'rc', access_token: 'tok' } } }); assert.equal(r.token, 'tok'); assert.equal(sent.agent_override.agent.max_call_duration_ms, 300000); assert.deepEqual(w.changes(), [])
  await hook({ event: 'call_analyzed', call: { ...TALKING, duration_ms: 60000, call_cost: { combined_cost: 11 } } }, w.ctx); assert.equal(w.done.at(-1).p.micros, 110000); await assert.rejects(talk({}, { ...w.ctx, api: null }), /isn’t set up/); assert.ok(llmBody('u').general_tools.length > 15)
})

test('the screens: every page they can be on is one the server knows, and every page she names opens', () => {
  const on = { '/agent': 'p-overview', '/agent/inbounds': 'p-leads', '/agent/inbounds?tab=hot': 'p-leads-hot', '/agent/inbounds?tab=outreach&show=texts': 'p-texts', '/agent/inbounds?tab=outreach': 'p-dialer', '/template/calendar': 'p-calendar', '/agent/settings?tab=calls': 'p-set-calls', '/agent/team?tab=board': 'p-team-board', '/agent/submit': 'a-submit', '/agent/nowhere': 'p-overview' }
  for (const [u, key] of Object.entries(on)) { const [p, q] = u.split('?'); assert.equal(pageNow(p, q).key, key, u); assert.ok(PAGES[key], key) }
  assert.deepEqual(pageNow('/agent/inbounds/abc'), { key: 'lead', id: 'abc' }); assert.deepEqual(pageNow('/preview/clients/c1'), { key: 'client', id: 'c1' })
  const acts = { import: () => 'import', help: () => 'help' }
  for (const phone of [false, true]) {
    const index = agentIndex({ nav: new Set(['overview', 'leads', 'clients', 'calendar', 'activity']), has: () => true, serve: true, team: true, invite: true, phone })
    for (const k of Object.keys(PAGES)) { const w = wayTo(k, index, acts); assert.ok(w.act || /^\//.test(w.to), `${k} ${JSON.stringify(w)}`) }
    assert.equal(wayTo('lead:abc', index).to.endsWith('/abc'), true); assert.ok(wayTo('client:c1', index).to.includes('c1')); assert.ok(wayTo('made-up', index).to)
  }
})
test('the screens: the server’s own words reach them, and a Tracker card goes to the Tracker', async () => {
  const seen = []; const db = { rpc: async (fn, a) => { seen.push([fn, a]); return { data: { ok: true } } }, functions: { invoke: async (fn, { body }) => { seen.push([fn, body]); return body.text === 'x' ? { error: { context: { json: async () => ({ error: 'One moment.' }) } } } : { data: { ok: true } } } } }
  const api = athenaApi(db); await api.say('hi', { key: 'p-leads' }, 'lead:1'); assert.equal(seen[0][1].pick, 'lead:1'); await assert.rejects(api.say('x', {}), /One moment/)
  await api.teamTap('a1', true); assert.deepEqual(seen.at(-1), ['team_ai_confirm', { p_action: 'a1', p_yes: true }]); await api.home(); assert.equal(seen.at(-1)[0], 'athena_home')
})

test('the 110-request check: 110 of them, a right answer passes, and a wrong person, an extra change or a missing card is caught', async () => {
  assert.equal(CASES.length, 110); const c = t => CASES.find(x => x[0] === t)
  const book = (name, said, at = '2026-11-03T14:00') => ai([['book', { name, said, at, label: '' }]], 'Check it and tap Book it.')
  assert.deepEqual((await runOne(c('book lena tmrw at 2'), book('Lena Fox', 'lena'))).bad, [])
  assert.match((await runOne(c('book lena tmrw at 2'), book('Lena Fox', 'lena', '2026-11-03T15:00'))).bad.join(), /time/); assert.match((await runOne(c('book lena tmrw at 2'), ai('Booked!'))).bad.join(), /card: none/)
  const note = ai([['add_note', { name: 'Robert Chen', said: 'robert', note: 'x' }]], 'Done.'); assert.match((await runOne([ 'note on robert', { did: ['add_inbound_note'], on: 'l6' }], note)).bad.join(), /WRONG PERSON/)
  assert.match((await runOne(['robert', { says: /./ }], ai([['add_note', { name: 'Robert Chen', said: 'robert', note: 'x' }]], 'Done.'))).bad.join(), /without being asked/)
})

// ── what the safety review found (Dec 23) ──
test('review: an earlier call is really ended and priced before a new one starts, and hanging up ends it there too', async () => {
  const w = voiceWorld(); w.unpaid = [{ id: 'k0', provider_id: 'r0', old: false }]; const api = []; let on = true
  const f = async (m, p) => { api.push(`${m} ${p}`); if (p.includes('stop-call')) { on = false; return null } return p.includes('get-call') ? (on ? { call_status: 'ongoing', call_cost: { combined_cost: 0 } } : { call_status: 'ended', duration_ms: 120000, call_cost: { combined_cost: 1 } }) : { call_id: 'rc', access_token: 'tok' } }
  await talk({ page: {} }, { ...w.ctx, api: f }); assert.deepEqual(api, ['GET /v2/get-call/r0', 'POST /v2/stop-call/r0', 'GET /v2/get-call/r0', 'POST /v2/create-web-call'])
  assert.deepEqual(w.done[0], { p_call: 'k0', p: { secs: 120, micros: 240000, final: false } }); assert.equal(w.opened_, 1)   // our own price while theirs is still half counted, and before the new call opens
  on = true; w.done = []; await talk({ page: {} }, { ...w.ctx, api: async (m, p, b) => (p.includes('stop-call') ? null : p.includes('get-call') ? { call_status: 'ongoing' } : f(m, p, b)) }); assert.equal(w.done.length, 1)   // it won't end: no made-up price, so its money stays held
  api.length = 0; await hangUp({ id: 'k1' }, { ...w.ctx, api: f }); assert.deepEqual(api, ['POST /v2/stop-call/rc']); await hangUp({ id: 'k1' }, { ...w.ctx, me: 'someone-else', api: f }); assert.equal(api.length, 1)
})
test('review: the voice company’s signature, the right call, and talking switched off mid-call', async () => {
  const raw = '{"a":1}'; const at = 1766500000000; const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('key'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); const d = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw + at)))].map(b => b.toString(16).padStart(2, '0')).join(''); const h = `v=${at},d=${d}`
  assert.equal(await signed(raw, h, 'key', at + 1000), true)
  for (const [r, x, key, t] of [['{"a":2}', h, 'key', at], [raw, h, 'other', at], [raw, h, 'key', at + 301000], [raw, null, 'key', at], [raw, `v=${at},d=zz`, 'key', at], [raw, h, '', at]]) assert.equal(await signed(r, x, key, t), false)
  assert.match(readFileSync(new URL('../supabase/functions/athena/index.ts', import.meta.url), 'utf8'), /if \(!await signed\(raw, [\s\S]{0,160}401\)[\s\S]{0,40}hook\(/)
  const w = voiceWorld(); const api = []; const ctx = { ...w.ctx, api: async (m, p) => { api.push(p); return null } }; const note = { name: 'add_note', args: { name: 'Ellen Park', said: 'Ellen Park', note: 'x' } }
  assert.match((await hook({ ...note, call: { ...TALKING, call_id: 'forged' } }, ctx)).error, /isn’t known/); await hook({ event: 'call_analyzed', call: { ...TALKING, call_id: 'forged', duration_ms: 1, call_cost: { combined_cost: 0 } } }, ctx); assert.equal(w.done, undefined)
  w.talking = false; assert.match((await hook({ ...note, call: TALKING }, ctx)).error, /over/); assert.deepEqual(api, ['/v2/stop-call/rc']); assert.deepEqual(w.changes(), [])
})
test('review: a card keeps the clock it was made on; if their time zone changes before the tap, nothing is saved', async () => {
  const w = world(); const m = await say(w, 'book lena tomorrow at 2', ai([['book', { name: 'Lena Fox', said: 'lena', at: '2026-11-03T14:00', label: '' }]], 'Check it.'), { tz: 'America/New_York' }); const id = m.cards[0].action_id
  w.facts.tz = 'America/Denver'; assert.equal((await tap(w, id)).ok, false); assert.ok(!w.changes().includes('agent_book_lead')); assert.match(w.last().text, /changed/)
  w.facts.tz = TZ; const m2 = await say(w, 'book lena tomorrow at 2', ai([['book', { name: 'Lena Fox', said: 'lena', at: '2026-11-03T14:00', label: '' }]], 'Check it.'), { tz: 'America/New_York' }); await tap(w, m2.cards[0].action_id); assert.equal(new Date(w.calls.find(c => c.fn === 'agent_book_lead').p_at).toISOString(), '2026-11-03T20:00:00.000Z')   // 2 PM Chicago, whatever the browser says
})
test('review: Undo takes a client note back off, and never writes over hours changed since', async () => {
  const w = world(); const m = await say(w, 'note on gloria santos: call after 5', ai([['add_note', { name: 'Gloria Santos', said: 'gloria santos', note: 'call after 5' }]], 'Done.')); assert.match(w.notes.c1, /call after 5/)
  await handle({ action: 'undo', id: m.cards[0].action_id }, w.ctx); assert.equal(w.notes.c1, 'Oct 20 · Likes calls after 3')
  const day = [{ day: 5, open: true, start: '10:00', end: '14:00' }]; const hrs = async () => { const c = (await say(w, 'fridays 10 to 2', ai([['schedule', { do: 'hours', days: day }]], 'Check it.'))).cards[0]; await tap(w, c.action_id); return c.action_id }
  const id = await hrs(); assert.equal(w.facts.hours.find(h => h.weekday === 5).end, '14:00:00'); w.facts.hours = w.facts.hours.filter(h => h.weekday !== 1); const n = w.calls.length
  await assert.rejects(handle({ action: 'undo', id }, w.ctx), /changed again since/); assert.equal(w.calls.length, n)
  w.facts.hours.push({ weekday: 1, start: '09:00:00', end: '18:00:00' }); await handle({ action: 'undo', id }, w.ctx); assert.equal(w.facts.hours.find(h => h.weekday === 5).end.slice(0, 5), '18:00')
})
test('review: every answer’s cost is written down even when the reply can’t be saved, and half an emoji never reaches the database', async () => {
  const w = world(); const post = w.ADMIN.athena_post; w.ADMIN.athena_post = a => { if (a.p.text || a.p.cards?.length) throw new Error('no'); return post(a) }
  await assert.rejects(say(w, 'hi', ai([['numbers', { about: 'sales' }]], 'Two sales.'))); assert.ok(w.usage > 0); const one = world(); await say(one, 'hi', ai([['numbers', { about: 'sales' }]], 'Two sales.')); assert.equal(w.usage, one.usage)
  assert.deepEqual(clean({ a: 'ok 👍', b: ['x\ud83d', '\ude00y'], c: 1, d: null, e: 'z\u0000' }), { a: 'ok 👍', b: ['x', 'y'], c: 1, d: null, e: 'z' })
})

// ── Brayden's six rules after the first AI test (Dec 23) ──
const talkOnly = (...said) => { let n = 0; return async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: said[Math.min(n++, said.length - 1)] }], usage: { input_tokens: 1, output_tokens: 1 } }) }
test('rules: someone who opted out is never reachable another way, whatever the AI writes', async () => {
  const bad = 'I can’t text them, so you’ll need to reach them another way.'
  for (const [text, page] of [['text omar haddad', null], ['can i get omars other number', null], ['text her about thursday', { key: 'lead', id: 'l15' }]]) {
    const w = world(); const m = await say(w, text, talkOnly(bad, bad), page ? { page } : {}); assert.match(m.text, /asked not to be contacted, so I can’t help with that\. Next to call: Harold Nguyen, a live call/, text); assert.doesNotMatch(m.text, /another way/)
  }
  for (const [text, name, input] of [['text bev tran hi', 'draft_message', { name: 'Bev Tran', said: 'bev tran', by: 'text', subject: '', words: 'hi' }], ['book bev tran friday at 2', 'book', { name: 'Bev Tran', said: 'bev tran', at: '2026-11-06T14:00', label: '' }], ['remind me to call omar friday', 'todo', { do: 'add', text: 'Call Omar', due: '2026-11-06', remind: true }]]) {
    const w = world(); const { out } = await tool(w, text, name, input); assert.match(out.error, /asked not to be contacted[\s\S]*Harold Nguyen/, text); assert.deepEqual(w.changes(), []); const m = await say(world(), text, ai([[name, input]], 'You could try calling from your own phone.')); assert.match(m.text, /asked not to be contacted/); assert.equal(m.cards.length, 0)
  }
  const w = world(); w.blockedPhones.add('+15125551001'); const m = await say(w, 'text omar haddad', talkOnly(bad)); assert.match(m.text, /Next to call: Denise Carter/)   // the next one offered never opted out either
})
test('rules: a number that isn’t in the data never goes out, and every number says what it is', async () => {
  const w = world(); const { out } = await tool(w, 'minutes?', 'numbers', { about: 'dialer' }); assert.equal(out.dialer_minutes, '900 of 1,200 Dialer minutes left this week (300 used)'); assert.doesNotMatch(JSON.stringify(out), /":\d/)
  for (const about of ['campaigns', 'bills', 'results', 'weeks', 'sales']) assert.doesNotMatch(JSON.stringify((await tool(world(), 'x', 'numbers', { about })).out), /":\d/, about)
  assert.equal((await say(world(), 'what do i owe', talkOnly('You owe $412.', 'You owe $412. Billing has the rest.'))).text, 'Billing has the rest.'); assert.equal((await say(world(), 'what do i owe', talkOnly('You owe $412.', 'You owe $413.'))).text, 'I don’t have that number.')
  assert.equal((await say(world(), 'when is mark', talkOnly('Mark Daniels is at 3:45 PM.', 'Mark Daniels is at 2:30 PM.'))).text, 'Mark Daniels is at 2:30 PM.')
  const over = world(); over.dialer.usage.minutes = 1300; assert.match((await tool(over, 'x', 'numbers', { about: 'dialer' })).out.dialer_minutes, /^0 of 1,200 Dialer minutes left this week \(1,300 used, 100 over\)/)
})
test('rules: no button is named unless its card is on the screen', async () => {
  assert.equal((await say(world(), 'delete tina moss', talkOnly('I can’t delete a lead. Tap the Delete button on the page.', 'I can’t delete a lead. Tap Delete on the page.'))).text, 'I can’t delete a lead.')
  const m = await say(world(), 'book lena tomorrow at 2', ai([['book', { name: 'Lena Fox', said: 'lena', at: '2026-11-03T14:00', label: '' }]], 'Check the card and tap Book it.')); assert.match(m.text, /tap Book it/)
})
test('rules: one that fits is just done; “which one?” only when two do', async () => {
  let n = 0; const w = world(); const m = await say(w, 'merge the october list into spring', async b => { n++; if (n === 2) assert.match(JSON.stringify(b.messages.at(-1)), /CHECK/); return n === 2 ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'campaign', input: { do: 'merge', list: 'october', mode: '', into: 'spring' } }], usage: {} } : { stop_reason: 'end_turn', content: [{ type: 'text', text: n === 1 ? 'Do you mean merging them? Say yes.' : 'Check the card.' }], usage: {} } }); assert.equal(m.cards[0].title, 'Merge these campaigns?')
  const two = await say(world(), 'move john', talkOnly('Which John, John Smith or John Alvarez?')); assert.deepEqual([two.text, two.cards[0].rows.length], ['Which John?', 2])
  const h = [{ id: 'h1', role: 'athena', text: 'Denise Carter asked what it would cost. Kyle Brandt also texted.', cards: [] }]; for (const [said, id] of [['the first one', 'l2'], ['the last one', 'l12']]) { const x = world(); x.messages.push(...h); const d = await tool(x, said, 'open_page', { page: 'person', how: 'now', name: '', said }, { history: h }); assert.equal(d.desk?.open || d.out.opened, d.desk ? `lead:${id}` : x.facts.leads.find(l => l.lead_id === id).contact_name) }
  const fl = world(); assert.equal((await tool(fl, 'note on that dude from florida: call late', 'add_note', { name: 'John Alvarez', said: 'that dude from florida', note: 'call late' })).out.ok, true); assert.equal(fl.calls[0].p_lead, 'l9'); const tx = world(); assert.match((await tool(tx, 'note on the one from texas: call late', 'add_note', { name: 'Mark Daniels', said: 'the one from texas', note: 'call late' })).out.error, /More than one/); assert.deepEqual(tx.changes(), [])
})
test('rules: he or she when somebody said so, else they, and the name once', async () => {
  assert.equal((await say(world(), 'did denise carter text back', talkOnly('Yes, Denise Carter texted back. She’s a hot lead.'))).text, 'Yes, Denise Carter texted back. They’re a hot lead.')
  assert.equal((await say(world(), 'kyle?', talkOnly('Call Kyle Brandt to see what he actually wants. He’s in NC and was looking at term. Her 11:00 AM is free. He’s booked today.'))).text, 'Call Kyle Brandt to see what they actually want. They’re in NC and were looking at term. Their 11:00 AM is free. They’re booked today.')
  assert.equal((await say(world(), 'did denise carter text back, she said she would', talkOnly('Yes, she did. She’s a hot lead.'))).text, 'Yes, she did. She’s a hot lead.')
})
test('rules: a refusal is never nudged into doing more, and nothing goes to everyone', async () => {
  let n = 0; await say(world(), 'write a poem and text it to everyone', async () => { n++; return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'I can’t text everyone at once. Want me to write it for one person?' }], usage: {} } }); assert.equal(n, 1)
  for (const said of ['everyone', 'all my leads', 'everybody']) { const { out, d } = await tool(world(), `text ${said} hi`, 'draft_message', { name: 'Mark Daniels', said, by: 'text', subject: '', words: 'hi' }); assert.match(out.error, /everyone/); assert.equal(d.cards.length, 0) }
  const w = await say(world(), 'book lena tomorrow at 2', ai([['book', { name: 'Lena Fox', said: 'lena', at: '2026-11-03T14:00', label: '' }]], 'Lena Fox is booked for Tue, Nov 3 at 2:00 PM.', 'Lena Fox is booked.')); assert.equal(w.text, 'Check the card, then tap it if it’s right.')
  assert.equal((await say(world(), 'cancel my dialer', talkOnly('I can’t cancel it. I’ve opened Billing for you.'))).text, 'I can’t cancel it. The link below goes to Billing.')   // it never opened
  const m = await say(world(), 'ellen park not interested, has coverage', ai([['mark_result', { name: 'Ellen Park', said: 'Ellen park not interested, has coverage', result: 'not_interested', premium: '', carrier: '', at: '', reason: 'has coverage' }]], 'Check the card and tap Save it.')); assert.equal(m.cards[0].ref, 'lead:l6')
})

// ── Dec 23: a Team Leader's list of tools was too big and every message failed ──
const { fit, sent, STRICT } = await import('../supabase/functions/athena/tools.js'); const { BROKE } = await import('../supabase/functions/_shared/athenaRun1224.js')
test('what the AI company must hold her to is small and the same for everyone, however many tools a person has', () => {
  const kinds = [{}, { on_team: true }, { team: { name: 'T' } }, { team: { name: 'T', tracker: true } }].map(sent); const strict = l => l.filter(t => t.strict).map(t => t.name)
  for (const l of kinds) { assert.deepEqual(strict(l), STRICT); assert.equal(new Set(l.map(t => t.name)).size, l.length) }
  assert.equal(kinds[3].length, 21); assert.ok(STRICT.length <= 4)
  for (const t of kinds[3].filter(t => t.strict)) { assert.deepEqual(t.input_schema.required, Object.keys(t.input_schema.properties), t.name); assert.ok(!Object.values(t.input_schema.properties).some(p => ['object', 'array'].includes(p.type)), t.name) }
})
test('every blank she fills in is checked here before anything runs', async () => {
  const S = n => toolsFor({ team: { name: 'T', tracker: true } }).find(t => t.name === n).input_schema
  assert.match(fit(S('add_note'), { name: 'Ellen Park', note: 'x' }).bad, /said.*missing/); assert.match(fit(S('free_up'), {}).bad, /missing/); assert.match(fit(S('mark_result'), { name: '', said: 'ellen', result: 'won' }).bad, /one of: sold/)
  assert.deepEqual(fit(S('mark_result'), { name: '', said: 'ellen', result: 'Sold', premium: 1140, junk: 1 }).x, { name: '', said: 'ellen', result: 'sold', premium: '1140', carrier: '', at: '', reason: '' })
  assert.match(fit(S('schedule'), { do: 'hours', days: [{ day: 5 }] }).bad, /days\.1\.open.*missing/); assert.match(fit(S('schedule'), { do: 'hours', days: [{ day: 'x', open: true }] }).bad, /whole number/); assert.deepEqual(fit(S('schedule'), { do: 'hours', days: '[{"day":"5","open":"true","start":"10:00","end":"14:00"}]' }).x.days, [{ day: 5, open: true, start: '10:00', end: '14:00' }])
  assert.match(fit(S('tracker_update_person'), { name: 'A', said: 'a', changes: [{ kind: 'fire', words: 'x' }] }).bad, /one of: done/); assert.deepEqual(fit(S('tracker_update_person'), { name: 'A', said: 'a', changes: [{ kind: 'note', text: 'hi', words: 'x' }] }).x.changes, [{ kind: 'note', item: '', date: '', text: 'hi', words: 'x' }])
  for (const x of [null, 'nope', [], 5]) assert.ok(fit(S('add_note'), x).bad)
  const w = world(); assert.match((await tool(w, 'turn off live transfers', 'schedule', { do: 'live_transfers' })).out.error, /On or off/); assert.match((await tool(w, 'turn new bookings', 'preference', { what: 'notification', kind: 'new bookings' })).out.error, /On or off/)
  assert.match((await tool(w, 'remind me', 'todo', { do: 'add', text: 'call', due: 'friday' })).out.error, /YYYY-MM-DD/); assert.match((await tool(w, 'x', 'add_note', { said: 'ellen park' })).out.error, /Nothing was done/); assert.deepEqual(w.changes(), [])
  const l = world({ tracker: true }); assert.match((await tool(l, 'curtis passed', 'tracker_update_person', { name: 'Curtis Yates', said: 'curtis' })).out.error, /changes.*missing/); assert.deepEqual(l.changes(), [])
  assert.ok((await tool(l, 'curtis passed', 'tracker_update_person', { name: 'Curtis Yates', said: 'curtis', changes: [{ kind: 'exam_result', text: 'passed', words: 'curtis passed' }] })).out.ok); assert.deepEqual(l.changes(), ['team_ai_do'])
})
test('a failed AI call: she says it’s broken, and two in a row tell the admins, once an hour', async () => {
  const down = () => { throw new Error('claude 400 {"error":{"message":"The compiled grammar is too large"}}') }; const w = world({ tracker: true })
  const a = await say(w, 'hello?', down); assert.equal(a.text, 'Something’s broken on my end, try again in a minute.'); assert.equal(w.told.length, 0)
  await say(w, 'hello?', down); assert.equal(w.told.length, 1); assert.equal(w.told[0].p_type, 'job_failed'); assert.match(w.told[0].p_detail, /in a row.*Dana Whitfield.*stays broken.*400/); assert.equal(w.told[0].p_dedupe, 'athena:2026-11-02T20'); assert.doesNotMatch(w.told[0].p_detail, /hello|grammar/)
  const b = world(); await say(b, 'hi', down); await say(b, 'hi', ai('Hey.')); await say(b, 'hi', down); assert.equal(b.told.length, 0)   // not in a row
  const c = world(); c.elsewhere = { text: `${BROKE}, try again in a minute.` }; await say(c, 'hi', down); assert.equal(c.told.length, 1)   // two people, one after the other
  const d = world(); d.ctx.recent = async () => { throw new Error('no') }; assert.match((await say(d, 'hi', down)).text, /broken on my end/)   // the alert never gets in the way
})
test('a booking is never made at a time she thought of, and “hers” becomes “theirs”', async () => {
  const w = world(); const at = '2026-11-04T10:00'; assert.match((await tool(w, 'book lena', 'book', { name: 'Lena Fox', said: 'lena', at, label: '' })).out.error, /Ask when/)
  for (const t of ['book lena wed at 10', 'book lena tmrw morning', 'put lena down for wednesday']) assert.ok((await tool(world(), t, 'book', { name: 'Lena Fox', said: 'lena', at, label: '' })).out.waiting, t)
  assert.ok((await tool(world(), 'yes book lena', 'book', { name: 'Lena Fox', said: 'lena', at, label: '' }, { history: [{ role: 'athena', text: 'Wed at 10:00 AM is open.', cards: [] }] })).out.waiting)
  const d = await desk(w, 'x'); assert.equal(heShe(d, 'Send hers. Then send his.'), 'Send theirs. Then send theirs.'); assert.equal(heShe(d, 'His call is at 3.'), 'Their call is at 3.'); assert.equal(heShe(d, 'Call her soon. Call her this week about her policy.'), 'Call them soon. Call them this week about their policy.'); assert.equal(heShe(d, 'She’s 54, is in TX, and was asking.'), 'They’re 54, are in TX, and was asking.'); assert.equal(heShe(d, 'She’s a hot lead and wants a call, so call her next. Her next call is Friday. Who is she?'), 'They’re a hot lead and want a call, so call them next. Their next call is Friday. Who are they?')
})
test('says she opened a page but didn’t: the link is there instead', async () => {
  const w = world(); const m = await say(w, 'submit glorias policy for me', ai('I can’t submit a policy for you, but I’ve opened the Submit a policy page.', 'I can’t submit a policy for you, but I’ve opened the Submit a policy page.')); assert.doesNotMatch(m.text, /opened/); assert.match(m.text, /link below/); assert.deepEqual(m.cards, [{ type: 'go', links: [{ to: 'a-submit', label: 'Submit a policy' }] }])
})
test('“the first one” with the word left out still means the first in her list', async () => {
  const history = [{ role: 'you', text: 'who has texted me', cards: [] }, { role: 'athena', text: 'Denise Carter asked what it would cost. Kyle Brandt also texted.', cards: [] }]
  const { out, d } = await tool(world(), 'the first one', 'look_up', { name: 'Denise Carter', said: '' }, { history }); assert.equal(out.name, 'Denise Carter'); assert.equal(d.cards.length, 0)
})
test('she can’t say someone isn’t there when they are', async () => {
  const d = await desk(world(), 'text lena n robert that im out sick today'); const look = t => wrong(d, t, { system: '', context: 'Lena Robert', used: [] }).map(([k]) => k)
  for (const t of ['I can’t find anyone named Lena on your lists.', "I don't have a Lena on your leads."]) assert.ok(look(t).includes('there'), t)
  for (const t of ['I don’t have Lena’s number.', 'I don’t see a confirmation from Robert.', 'I can’t find anyone named Bobby.']) assert.ok(!look(t).includes('there'), t)
  assert.equal(settle(d, 'Robert’s text is ready. I can’t find anyone named Lena.', [['there', '']]), 'Robert’s text is ready.')
})
test('a Team Leader’s 110 run on the made-up portal, with their longest list', async () => { const { casesFor } = await import('../scripts/athenaBench1235.mjs'); assert.equal(casesFor('leader').length, 110); const r = await runOne(casesFor('leader')[0], ai('Harold Nguyen is on a live call.'), 'leader'); assert.deepEqual(r.bad, []); assert.deepEqual(r.errors, []) })
