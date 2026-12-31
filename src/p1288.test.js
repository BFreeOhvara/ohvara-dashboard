// P1288 — an account that only looks (profiles.ghost) saves, sends, calls and charges nothing. The database's side of it is tested in
// supabase/tests/p1288_ghost.sql; here: every server function that acts for the person signed in asks first, and no later migration brings
// back one of the database functions without its first line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { world, NOW, TZ } from '../scripts/athenaWorld1235.mjs'
import { withHandbook } from '../scripts/athenaHandbook1229.mjs'
import { handle, deskOf } from '../supabase/functions/athena/core.js'
import { toolsFor, runTool, LOOKS, LOOK_ONLY as HERS } from '../supabase/functions/athena/tools.js'
import { BROKE as BROKE_ } from '../supabase/functions/_shared/athenaRun1224.js'
import { resolveMode, canPreviewReal } from './lib/dataMode.js'
import { isTestProfile } from './lib/testAccounts.js'
import { statusLine } from './lib/deals1282.js'
import { faqFor } from '../supabase/functions/athena/portal.js'
import { LOOK_ONLY, leaves, lookFetch, lookNo, looksReal, onLookNo, ownWords, setLooking } from './lib/onlyLooks1288.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const FN = new URL('../supabase/functions/', import.meta.url), MIG = new URL('../supabase/migrations/', import.meta.url)

// ── server functions ──
// Not wrapped in lookOnly(), and why that's fine. A new one that reads who is signed in needs the wrapper, or a line here.
const WHY = {
  'account-email': 'its own email and password: that has to work',
  athena: 'answers it, and refuses to do anything for it, in athena/core.js',
  'claim-invite': 'only for an account with no portal yet; one with a portal gets nothing from it',
  'app-review-logins': 'admins only', 'eterna-door': 'admins, or a door key', 'fetch-secrets': 'names for anybody, everything else admins only',
  'fulfillment-recording': 'admins only', 'fulfillment-stripe-balance': 'admins only', 'indeed-scraper': 'admins only', 'maps-scraper': 'admins only',
  'meta-ads': 'admins only', 'number-bank': 'admins only', 'payment-intake': 'admins only', 'stripe-pay-commission': 'admins only',
}
const code = dir => readdirSync(new URL(`${dir}/`, FN)).filter(f => /\.(ts|js)$/.test(f) && !/\.test\./.test(f)).map(f => readFileSync(new URL(`${dir}/${f}`, FN), 'utf8')).join('\n')
const dirs = readdirSync(FN, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== '_shared' && existsSync(new URL(`${d.name}/index.ts`, FN))).map(d => d.name)

test('every server function that reads who is signed in asks whether they only look, or says why not', () => {
  const asks = dirs.filter(d => /auth\.getUser\(|getClaims\(|personOf\(/.test(code(d)))
  assert.ok(asks.length > 25, 'the search still finds them')
  for (const d of asks) {
    const has = /Deno\.serve\(lookOnly\(/.test(code(d))
    assert.ok(has || WHY[d], `${d}: put lookOnly() around its handler (supabase/functions/_shared/ghost.ts), or a line in WHY`)
    assert.ok(!(has && WHY[d]), `${d} has it, so its line in WHY can go`)
  }
  for (const d of Object.keys(WHY)) assert.ok(asks.includes(d), `${d} doesn't read who is signed in any more: its line in WHY can go`)
})
test('what stays open for it are looks: nothing that saves, sends, calls or charges', () => {
  const open = Object.fromEntries(dirs.flatMap(d => { const m = code(d).match(/b => \[([^\]]*)\]\.includes\(b\?\.action\)\)\)/); return m ? [[d, m[1].replace(/['\s]/g, '').split(',')]] : [] }))
  assert.deepEqual(open, {
    'agent-billing': ['inbound_get', 'overview'], 'dialer-call': ['pending', 'next_up'], 'lead-spend': ['signup_quote'], 'recruit-call': ['view'],
    'recruit-path': ['look', 'form_pic', 'leader_file', 'agent_look', 'file', 'back_file'], 'send-agent-invite': ['status'], 'team-numbers': ['status'],
  })
})

// The wrapper itself, run here with a made-up answer from the database.
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const key = p => `Bearer x.${b64(p)}.y`
const ID = 'a1288000-0000-4000-8000-0000000000ee'
const load = async () => {
  const js = read('../supabase/functions/_shared/ghost.ts').replace(/^import .*$/m, '').replace(/^type Ask.*$/m, '').replace(/: ReturnType<typeof createClient> \| null/, '').replace(/ask: Ask/, 'ask').replaceAll('q: Ask', 'q')
    .replace(/\(db as any\)/, 'db').replace(/authorization: string \| null\): string \| null/, 'authorization)').replace(/id: string, /, 'id, ').replace(/\): Promise<boolean>/, ')').replace(/\(e as Error\)/g, 'e')
    .replace(/body: unknown, status: number/, 'body, status').replace(/handler: \(req: Request\) => Response \| Promise<Response>, open\?: \(body: any\) => boolean/, 'handler, open').replace(/req: Request\): Promise<Response>/, 'req)').replaceAll('_KEY\')!', '_KEY\')').replaceAll('_URL\')!', '_URL\')')
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
}
const post = (headers, body) => new Request('http://x/', { method: 'POST', headers, body: JSON.stringify(body) })

test('the wrapper: refused with the sentence, looks go through, everybody else as before', async () => {
  const { lookOnly, LOOK_ONLY: said, personOf } = await load()
  assert.equal(said, LOOK_ONLY); assert.equal(HERS, LOOK_ONLY); assert.equal(LOOK_ONLY, 'This is real information, so nothing is saved from here.')
  assert.ok(read('../supabase/migrations/414_p1288_ghost.sql').includes(`raise exception '${LOOK_ONLY}'`), 'the database says the same')
  let ran = 0, asked = 0
  const h = async req => { ran++; return Response.json({ got: (await req.json()).action }) }
  const q = yes => async () => { asked++; return { data: { ghost: yes }, error: null } }
  const me = { Authorization: key({ role: 'authenticated', sub: ID }) }

  let r = await lookOnly(h, undefined, q(true))(post(me, { action: 'send' }))
  assert.deepEqual([r.status, await r.json(), ran], [403, { error: LOOK_ONLY, code: 'ghost' }, 0])
  r = await lookOnly(h, b => ['view'].includes(b?.action), q(true))(post(me, { action: 'view' }))
  assert.deepEqual([r.status, await r.json(), ran], [200, { got: 'view' }, 1], 'a look goes through, body and all')
  r = await lookOnly(h, b => ['view'].includes(b?.action), q(true))(post(me, { action: 'send' }))
  assert.deepEqual([r.status, ran], [403, 1])
  r = await lookOnly(h, b => ['view'].includes(b?.action), q(true))(new Request('http://x/', { method: 'POST', headers: me, body: 'not json' }))
  assert.deepEqual([r.status, ran], [403, 1], 'a body nobody can read is no look')
  r = await lookOnly(h, undefined, q(false))(post(me, { action: 'send' }))
  assert.deepEqual([r.status, ran], [200, 2], 'anybody else: nothing changed')

  asked = 0
  for (const a of [undefined, 'Bearer sb_secret_abc', key({ role: 'service_role' }), key({ role: 'anon' }), 'Bearer a.b.c'])
    await lookOnly(h, undefined, q(true))(post(a ? { Authorization: a } : {}, { action: 'tick' }))
  assert.deepEqual([asked, ran], [0, 7], 'the server\'s own keys and timers are never asked about')
  assert.equal(personOf(key({ role: 'authenticated', sub: 'x' })), null)
  r = await lookOnly(() => new Response('ok'), undefined, q(true))(new Request('http://x/', { method: 'OPTIONS', headers: me }))
  assert.equal(r.status, 200, 'the browser\'s own check before a call')
})
test('no answer from the database is never a yes: the handler doesn\'t run', async () => {
  const { lookOnly, looksOnly } = await load(), me = { Authorization: key({ role: 'authenticated', sub: ID }) }
  let n = 0, ran = 0
  const down = async () => { n++; return { data: null, error: { code: '57014' } } }, err = console.error
  console.error = () => {}
  const r = await lookOnly(() => { ran++; return new Response('ok') }, undefined, down)(post(me, {}))
  console.error = err
  assert.deepEqual([r.status, n, ran], [503, 2, 0], 'asked twice, then it says so')
  let k = 0
  assert.equal(await looksOnly(ID, async () => (k++ ? { data: { ghost: false }, error: null } : { data: null, error: { code: '57014' } })), false, 'the second try counts')
  assert.equal(await looksOnly(ID, async () => ({ data: null, error: { code: '42703' } })), false, 'a database from before 414 has nobody like that')
})

// ── Athena ──
const ai = (...rounds) => { let k = 0; const f = async body => { f.seen.push(structuredClone(body)); const r = rounds[k++] ?? 'Done.'; return { stop_reason: typeof r === 'string' ? 'end_turn' : 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 }, content: typeof r === 'string' ? [{ type: 'text', text: r }] : [r].map(([name, input], i) => ({ type: 'tool_use', id: `t${k}${i}`, name, input })) } }; f.seen = []; return f }
const looker = () => { const w = withHandbook(world({ tracker: true }), { live: true, numbers: true }); w.facts.ghost = true; return w }
const say = async (w, text, call) => { await handle({ action: 'say', text, tz: TZ, page: { key: 'p-team', deals: true, sheets: true } }, { ...w.ctx, now: NOW, call }); return w.last() }

test('Athena: she answers it with the tools that read, and has no others', () => {
  const f = { ghost: true, team: { tracker: true }, ideas: true, sheets: true, deals: true, retention: 'team', pay: true, handbook: { agency: 'Acme', topics: [], live: true, numbers: true, leads: true } }
  assert.deepEqual(toolsFor(f).map(t => t.name).sort(), [...LOOKS].sort())
  const all = toolsFor({ ...f, ghost: false }).map(t => t.name)
  assert.ok(LOOKS.every(n => all.includes(n)), 'every one of them is still a tool she has')
  // the other ones, by name: a new tool shows up here, and whoever adds it says which kind it is
  assert.deepEqual(all.filter(n => !LOOKS.includes(n)).sort(), ['add_note', 'ask_team', 'book', 'call_sheet', 'campaign', 'draft_message', 'eterna_refresh', 'free_up', 'handbook_ask', 'handbook_change', 'handbook_missing', 'idea_add', 'idea_save',
    'invite_agent', 'mark_result', 'report_bug', 'schedule', 'start_calling', 'submit_deal', 'todo', 'tracker_add_person', 'tracker_change_rule', 'tracker_remove_person', 'tracker_update_person'])
})
test('Athena: every tool that does something is refused with the sentence, before it runs', async () => {
  const w = looker(), d = await deskOf({ ...w.ctx, now: NOW, text: 'note on denise carter: call her at 5', msg: 'm' }), before = JSON.stringify([w.calls, w.log, w.actions, w.asks, w.missed, w.woke])
  for (const n of ['add_note', 'todo', 'book', 'draft_message', 'handbook_ask', 'handbook_missing', 'eterna_refresh', 'handbook_change', 'idea_save', 'report_bug', 'ask_team', 'invite_agent', 'submit_deal', 'call_sheet', 'tracker_update_person', 'tracker_add_person', 'made_up'])
    assert.match((await runTool(d, n, {})).error, /^Say exactly this, .*“This is real information, so nothing is saved from here\.” Nothing was done\.$/, n)
  assert.equal(JSON.stringify([w.calls, w.log, w.actions, w.asks, w.missed, w.woke]), before); assert.deepEqual(d.cards, [])
})
test('Athena: she reads the Agents list for it, and leaves nothing in the list\'s own log', async () => {
  const w = looker(), desk = text => deskOf({ ...w.ctx, now: NOW, text, msg: 'm' }), first = p => p.name.split(' ')[0], l = (await desk('hey')).trackerFacts.people
  const one = l.find(p => p.name.includes(' ') && l.filter(q => first(q) === first(p)).length === 1), d = await desk(`tell me about ${one.name}`)
  const r = await runTool(d, 'tracker_look_up', { name: one.name, said: one.name })
  assert.ok(!r.error, JSON.stringify(r)); assert.equal(d.trackerOpen, undefined); assert.ok(!w.calls.some(c => c.fn === 'team_ai_say'))
})
test('Athena: a question nobody has an answer to stays with her: no bot, no leader, no list', async () => {
  const Q = 'is there a dress code for new agents?', look = ['handbook_look', { titles: [], words: 'dress code' }]
  let w = looker(), call = ai(look, 'Acme’s docs don’t say. I’d ask Dana.'), m = await say(w, Q, call)
  assert.equal(m.text, 'Acme’s docs don’t say. I’d ask Dana.'); assert.deepEqual([w.asks, w.missed, w.woke], [[], [], []])
  const sys = call.seen[0].system[0].text
  assert.ok(sys.trimEnd().endsWith('those you do change.') && sys.includes('THIS SIGN-IN ONLY LOOKS'), 'its rule goes last')
  assert.doesNotMatch(sys, /call handbook_missing in the same answer|handbook_ask with one general question|SAVING WHAT LEADERS TELL YOU|it saves small changes at once/)
  assert.doesNotMatch(JSON.stringify(call.seen.at(-1).messages.at(-1)), /handbook_missing|handbook_ask/)
  // the same question from a leader does go out: nothing changed for them
  w = looker(); delete w.facts.ghost; await say(w, Q, ai(look, ['handbook_ask', { question: Q.replace(/^i/, 'I') }], 'ok')); assert.equal(w.asks.length, 1)
})
test('Athena: she breaks twice in a row on it, and nobody gets an alert', async () => {
  const go = async w => { const told = [], admin = w.ctx.admin, ctx = { ...w.ctx, admin: (fn, a) => { if (fn === 'route_notify_admins') { told.push(a); return null } return admin(fn, a) }, recent: async () => ({ all: [{ text: BROKE_ }, { text: BROKE_ }], mine: [{ text: BROKE_ }, { text: BROKE_ }] }), log: () => {}, now: NOW, call: async () => { throw new Error('claude 500 down') } }; await handle({ action: 'say', text: 'hey', tz: TZ, page: {} }, ctx); return told.length }
  const w = looker(); delete w.facts.ghost
  assert.deepEqual([await go(looker()), await go(w)], [0, 1])
})
test('Athena: a tap on a card does nothing for it', async () => {
  const w = looker(); delete w.facts.ghost
  await say(w, 'book lena tomorrow at 2', ai(['book', { name: 'Lena Fox', said: 'lena', at: '2026-11-03T14:00', label: '' }], 'Check it and tap Book it.'))
  const card = w.last().cards.find(c => c.action_id); assert.ok(card, 'there is a card to tap')
  w.facts.ghost = true; const n = w.calls.length
  await assert.rejects(handle({ action: 'tap', id: card.action_id, yes: true }, { ...w.ctx, now: NOW }), /nothing is saved from here/)
  assert.ok(!w.calls.slice(n).some(c => /book|appointment/.test(c.fn)))
})

// ── the database, from here on ──
const GUARD = /ghost_(guard|own)\(\)/
test('a later migration that writes one of these functions again keeps its first line', () => {
  const files = readdirSync(MIG).filter(f => /^\d+.*\.sql$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)), at = files.findIndex(f => /^\d+_p1288_ghost\.sql$/.test(f))
  assert.ok(at > 0)
  const sql = read(`../supabase/migrations/${files[at]}`)
  const names = new Set([...sql.split('-- 5. The guard')[1].split('-- 6. ')[0].matchAll(/([a-z_0-9]+)\(/g)].map(m => m[1]))
  assert.ok(names.size > 300 && names.has('book_appointment') === sql.includes('book_appointment('), `${names.size} names`)
  for (const f of files.slice(at + 1)) {
    const t = read(`../supabase/migrations/${f}`)
    for (const m of t.matchAll(/create or replace function (?:public\.)?([a-z_0-9]+)\s*\(([\s\S]*?)(\$[a-z_]*\$)([\s\S]*?)\3/gi)) {
      if (!names.has(m[1])) continue
      assert.match(m[4], GUARD, `${f}: ${m[1]} lost "declare ghost_ boolean := public.ghost_guard();"`)
    }
  }
})

// ── the app ──
const GHOST = { id: ID, role: 'agent', is_test: true, is_demo: true, ghost: true }, OPEN = { ...GHOST, ghost_real_at: '2026-12-31T00:00:00Z' }
test('real or sample: it picks once its real side is open; a made-up account never does', () => {
  assert.equal(resolveMode({ profile: GHOST }), 'sample'); assert.equal(resolveMode({ profile: { ...GHOST, data_view: 'real' }, view: 'real' }), 'sample', 'not before a new password was set'); assert.equal(canPreviewReal(GHOST), false)
  assert.equal(resolveMode({ profile: OPEN }), 'real'); assert.equal(resolveMode({ profile: { ...OPEN, data_view: 'sample' } }), 'sample'); assert.equal(resolveMode({ profile: { ...OPEN, data_view: 'sample' }, view: 'real' }), 'real'); assert.equal(canPreviewReal(OPEN), true)
  assert.deepEqual([isTestProfile(GHOST), isTestProfile(OPEN)], [true, false])
  const made = { ...OPEN, ghost: false }   // App Review and the other test accounts
  assert.deepEqual([resolveMode({ profile: made, view: 'real' }), canPreviewReal(made), isTestProfile(made)], ['sample', false, true])
  assert.deepEqual([resolveMode({ profile: { role: 'agent', data_view: 'sample' } }), canPreviewReal({ role: 'agent' })], ['real', false], 'an agent has no such switch')
  assert.deepEqual([resolveMode({ profile: { ...OPEN, role: 'admin' } }), looksReal({ ...OPEN, role: 'admin' }), looksReal({ ...OPEN, deleted_at: 'x' }), looksReal(null)], ['sample', false, false, false], 'only ever an agent')
})
test('a refusal shows one sentence, whatever the server called it, and only for that account', async () => {
  const say = (status, body, o = {}) => ({ url: 'https://x/rest/v1/rpc/team_page', ...o, res: () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }) })
  const NO = [say(403, { code: '42501', hint: 'ghost', message: LOOK_ONLY }), say(405, { code: '25006', message: 'cannot execute UPDATE in a read-only transaction' }), say(403, { error: LOOK_ONLY, code: 'ghost' }, { url: 'https://x/functions/v1/team-ai' }),
    say(400, { statusCode: '403', message: 'new row violates row-level security policy' }, { url: 'https://x/storage/v1/object/recruit-files/a.png', method: 'POST' })]
  const YES = [say(403, { code: '42501', message: 'Only a Team Leader can open that' }), say(400, { code: 'P0001', message: 'Pick a day' }), say(500, 'oops'), say(401, { code: 'PGRST301', message: 'JWT expired' }), say(404, { message: 'not found' }, { url: 'https://x/storage/v1/object/a.png' })]
  let told = 0; const off = onLookNo(() => { told++ })
  const go = async x => { const r = await lookFetch(async () => x.res())(x.url, { method: x.method || 'POST' }); return [r.status, await r.text()] }
  for (const x of [...NO, ...YES]) assert.deepEqual(await go(x), [x.res().status, await x.res().text()], 'everybody else gets the server\'s own answer')
  assert.equal(told, 0)
  setLooking(true)
  for (const x of NO) { const [s, t] = await go(x); assert.equal(s, 403); assert.equal(JSON.parse(t).message, LOOK_ONLY); assert.equal(JSON.parse(t).error, LOOK_ONLY) }
  assert.equal(told, NO.length)
  for (const x of YES) assert.deepEqual(await go(x), [x.res().status, await x.res().text()])
  assert.equal(told, NO.length, 'another refusal keeps its own words')
  await go({ ...NO[0], url: 'https://x/rest/v1/rpc/presence_ping' }); assert.equal(told, NO.length, 'nobody tapped anything: no note')
  setLooking(false); lookNo(); assert.equal(told, NO.length); off()
})
test('the button\'s own words never show around a refusal, and nobody else waits for them', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() + 1e7 })
  const seen = [], say = w => ownWords(() => seen.push(w)), pass = ms => t.mock.timers.tick(ms)
  say('Saved'); assert.deepEqual(seen, ['Saved'], 'everybody else: at once'); seen.length = 0
  setLooking(true)
  say('Dark mode on'); assert.deepEqual(seen, []); pass(900); assert.deepEqual(seen, ['Dark mode on'], 'its own settings do save, a moment later'); seen.length = 0
  say('Fri blocked'); pass(300); lookNo(); pass(5000); assert.deepEqual(seen, [], 'said before the server answered')
  lookNo(); pass(60); say('Not blocked'); pass(5000); assert.deepEqual(seen, [], 'said right after')
  lookNo(); pass(2000); say('Copied'); pass(900); assert.deepEqual(seen, ['Copied'], 'something else, later')
  setLooking(false)
})
test('links to Phone, Messages, Mail and WhatsApp stop; links inside Ohvara and to a page don\'t', () => {
  for (const h of ['tel:+15125550100', 'sms:+15125550100?&body=hi', ' MAILTO:a@example.com', 'https://wa.me/?text=hi', 'https://api.whatsapp.com/send?phone=1', 'whatsapp://send', 'facetime:x']) assert.ok(leaves(h), h)
  for (const h of ['/team', '#x', 'https://ohvara.com', 'https://goeterna.com/telephone', 'https://notwa.me/x', '', null, 'https://example.com/?u=tel:1']) assert.ok(!leaves(h), String(h))
})
test('the switch is in both menus, the note is one place, and every call to the server goes through it', () => {
  assert.match(read('./template/TemplateFrame.jsx'), /<ViewToggle \/>/); assert.match(read('./template/m/MMore.jsx'), /<ViewToggle phone \/>/); assert.match(read('./template/AgentShell.jsx'), /<OnlyLooks real=\{real\} \/>/)
  assert.match(read('./lib/supabase.js'), /guardedFetch\(lookFetch\(/); assert.match(read('./template/kit.jsx'), /onLookNo\(/)
})

// ── the same for everybody ──
test('an agent with no team has Submit a deal, and nothing there speaks of a team', () => {
  const d = (discord, whatsapp, x = {}) => ({ status: 'approved', discord, whatsapp, ...x })
  assert.equal(statusLine(d('off', 'off'), false), 'Saved. It’s with your sales'); assert.equal(statusLine(d('off', 'off')), 'Saved. It counts on your team’s leaderboard')
  assert.equal(statusLine(d('off', 'off', { status: 'waiting' }), false), 'Saved. It counts once it’s approved')
  const help = c => faqFor(c).find(([q]) => q === 'How do I submit a deal?')[1]
  const f = { name: 'Dana', products: { leads: true }, deals: true }
  assert.doesNotMatch(help({ ...f, alone: true }), /team|leaderboard/); assert.match(help({ ...f, alone: true }), /Your deals/); assert.match(help({ ...f, on_team: true }), /leaderboard/)
})
