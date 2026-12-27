// P1239 — forms, end to end on a throwaway Ohvara in memory: the real migrations, the real door code, the real rules, made-up people.
// Nothing touches live and nothing is sent. The bot here is a stand-in.   node scripts/p1239-door.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { handle } from '../supabase/functions/forms-door/core.js'
import { withPaths } from '../src/lib/path1234.js'
import { ASKED, factKey, formOf, formState, needsLeader, okWords } from '../src/lib/forms1239.js'

let n = 0, bad = 0
const ok = (what, pass, more) => { n++; if (!pass) { bad++; console.log('BAD ', what, more === undefined ? '' : JSON.stringify(more)?.slice(0, 700)) } }
const db = await PGlite.create({ extensions: EXTENSIONS })
const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, available)
const NO = readdirSync(new URL('../supabase/migrations', import.meta.url)).find(f => /p1239/.test(f)).slice(0, 3)
ok('the migration applies', !rep.failures.some(f => f.file.startsWith(NO)), rep.failures.map(f => [f.file, f.message || f.error?.message]))
await db.exec('set search_path = public, extensions')
const sql = async (q, a) => (await db.query(q, a)).rows
const id = i => `e1239000-0000-4000-8000-00000000000${i}`, U = { admin: id(1), nate: id(2), other: id(3), ria: id(4), sam: id(5), agent: id(6) }
const T = 'b1239000-0000-4000-8000-000000000001', T2 = 'b1239000-0000-4000-8000-000000000002'
const NAMES = { admin: 'Ada Min', nate: 'Nate Lead', other: 'Olive Other', ria: 'Ria Stone', sam: 'Sam Reed', agent: 'Abe Gent' }
const REC = new Set([U.ria, U.sam])
for (const [k, u] of Object.entries(U)) {
  const role = REC.has(u) ? 'recruit' : 'agent'
  if (REC.has(u)) await sql(`insert into pending_signups (email, role, created_at) values ($1, 'recruit', now())`, [`${k}@example.invalid`])
  await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', $5, $2, $4, $3, now(), now())`, [u, `${k}@example.invalid`, JSON.stringify({ full_name: NAMES[k] }), JSON.stringify({ provider: 'email', role }), REC.has(u) ? 'recruit' : 'authenticated'])
}
const SID = {}; for (const u of REC) { SID[u] = crypto.randomUUID(); await sql('insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())', [SID[u], u]) }
ok('recruits are recruits', (await sql(`select count(*)::int c from profiles where role::text = 'recruit'`))[0].c === 2)
await sql(`update profiles set is_active = true, full_name = coalesce(nullif(full_name, ''), 'x') where id::text like 'e1239%'`); await sql(`update profiles set role = 'admin' where id = $1`, [U.admin])
for (const [k, v] of Object.entries(NAMES)) await sql('update profiles set full_name = $2 where id = $1', [U[k], v])
await sql(`insert into agent_teams (id, name, leader_id, kind, status, active, is_test, created_at) values ($1, 'Practice Team', $2, 'house', 'active', true, true, now()), ($3, 'Second', $4, 'house', 'active', true, false, now())`, [T, U.nate, T2, U.other])
await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'leader', 'admin'), ($3, $4, 'leader', 'admin'), ($1, $5, 'member', 'admin') on conflict do nothing`, [T, U.nate, T2, U.other, U.agent])
await sql(`insert into team_tracker_settings (team_id, paths_on) values ($1, true), ($2, true) on conflict (team_id) do update set paths_on = true`, [T, T2])
const INFO = { first: 'Ria', last: 'Stone', email: 'ria.vtr@example.invalid', phone: '5125550144', street: '1 Elm', city: 'Austin', state: 'Texas', zip: '78701' }
const S10 = 'AZ CO FL GA MD MI NC OH PA TX'.split(' ')
const cars = s => ['Mutual of Omaha', 'Ethos', 'Foresters'].map(name => ({ name, status: s, at: '2026-12-20' }))
const person = async (name, user, x = {}) => {
  const [p] = await sql(`insert into team_people (team_id, name, step, npn, phone, email, carriers, states, done, handler) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`, [x.team || T, name, x.step || 'signoff', x.npn === undefined ? '20010099' : x.npn, '+15125550144', `${user ? 'a' : 'b'}${name.split(' ')[0].toLowerCase()}@example.invalid`, JSON.stringify(x.carriers || cars('Completed')), x.states || S10, JSON.stringify(x.done || {}), x.handler || null])
  await sql(`insert into team_path (person_id, team_id, token, email, made_by, info, agreed_at, user_id, done) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [p.id, x.team || T, `${p.id.replaceAll('-', '')}${'0'.repeat(32)}`, `${name.split(' ')[0].toLowerCase()}@example.invalid`, x.team ? U.other : U.nate, JSON.stringify({ ...INFO, first: name.split(' ')[0], last: name.split(' ')[1] }), x.shared === false ? null : new Date(), user, JSON.stringify(x.own || {})])
  return p.id
}
const addFile = async (p, kind) => (await sql(`insert into team_path_files (person_id, kind, name, path, ready) values ($1, $2, $2, $3, true) returning id`, [p, kind, `${T}/${p}/${crypto.randomUUID()}.pdf`]))[0].id
const as = (u, q, a) => db.transaction(async t => { await t.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [u ? (REC.has(u) ? 'recruit' : 'authenticated') : 'anon', JSON.stringify(u ? { sub: u, role: REC.has(u) ? 'recruit' : 'authenticated', session_id: SID[u] } : { role: 'anon' })]); return (await t.query(q, a)).rows })
const no = async (what, p, re) => { try { await p; ok(what, false, 'was allowed') } catch (e) { ok(what, !re || re.test(e.message), e.message) } }
const val = x => (x && typeof x === 'object' && !Array.isArray(x) ? JSON.stringify(x) : x)
const call = async (u, fn, ...a) => (await as(u, `select ${fn}(${a.map((_, i) => `$${i + 1}`).join(', ')}) as r`, a.map(val)))[0].r
const store = new Map(), hits = {}
let now = new Date('2026-12-27T18:00:00Z')
const rpc = async (fn, args) => { const k = Object.keys(args); return (await db.transaction(async t => { await t.query(`select set_config('role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true)`); return (await t.query(`select ${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map(x => (args[x] && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])))).rows }))[0].r }
let max = Infinity
const deps = { rpc, over: async (b, k, m) => { hits[b + k] = (hits[b + k] || 0) + 1; return hits[b + k] > Math.min(m, max) }, get: async p => { if (p === 'boom') throw new Error('x'); return { bytes: new TextEncoder().encode(`file ${p}`), type: 'application/pdf' } }, put: async (p, b, t) => { store.set(p, [b.length, t]) }, drop: async l => { for (const p of l) store.delete(p) }, url: 'https://door.invalid/forms-door', now: () => now }
let KEY = null
const go = (b, { key = KEY, method = 'POST', q = '' } = {}) => handle(deps, { method, auth: `Bearer ${key}`, params: new URLSearchParams(q), bytes: b instanceof Uint8Array ? b : new TextEncoder().encode(typeof b === 'string' ? b : JSON.stringify(b || {})), ip: '1.1.1.1' })
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3])
const page = async () => withPaths(await call(U.nate, 'team_tracker'))
const at = async (p, form) => { const d = await page(); return formState(form, d.people.find(x => x.id === p), d.rules) }
const job = async (p, form) => (await sql('select * from form_jobs where person_id = $1 and form = $2', [p, form]))[0]
const link = u => new URL(u).search.slice(1)
const read = j => j.fields.map(f => ({ field: f.field, value: f.how === 'file' ? 'document.pdf' : f.put }))
const fill = async (j, x = {}) => { if (x.pic !== false) ok('the picture goes in', (await go(PNG, { q: link(j.picture) })).status === 200); return go({ type: 'done', job: j.job, did: 'filled', read: read(j), ...x }) }
const next = async () => (await go({ type: 'next' })).body
const yes = (u, form, v = 1) => call(u, 'recruit_save', { forms: { [form]: v }, words: okWords('Practice Team', [form]) }, 'America/Chicago')
const said = async (p, form, asks) => call(U.nate, 'forms_do', p, form, 'facts', Object.fromEntries(asks.map(a => [factKey(form, a.k), { v: a.options.includes('No outside carriers') ? 'No outside carriers' : 'Yes', saw: a.saw }])))

const ria = await person('Ria Stone', U.ria), sam = await person('Sam Reed', U.sam, { shared: false }), olga = await person('Olga Far', null, { team: T2 })

// a. off: nothing anywhere
ok('a1 off, the page says nothing', !(await page()).forms && (await call(U.ria, 'recruit_home', 'America/Chicago')).me.forms == null)
await no('a2 off, no yes', yes(U.ria, 'upline'), /isn't on/)
await no('a3 off, no leader', call(U.nate, 'forms_do', ria, 'upline', 'facts', {}), /aren't on/)
for (const [who, u] of [['a leader', U.nate], ['an agent', U.agent], ['a recruit', U.ria]]) for (const [fn, ...a] of [['forms_admin'], ['forms_set', T, true], ['forms_key_new', T], ['forms_key_off', T], ['forms_auto', T, 'orientation', true], ['forms_hook_set', T, 'https://x.ai/a', 'abcdefghij']]) await no(`a4 ${fn} isn’t for ${who}`, call(u, fn, ...a), /Admins only|permission denied/)
for (const fn of ['forms_json', 'forms_mine', 'forms_say', 'forms_done', 'forms_open', 'forms_ctx', 'forms_plan', 'forms_take', 'forms_link', 'forms_link_use', 'forms_link_back', 'forms_pic_in', 'forms_job', 'forms_bell', 'forms_settle', 'forms_wake', 'forms_move', 'forms_forget', 'forms_on', 'forms_practice', 'forms_row']) ok(`a5 ${fn} is the server’s`, (await sql(`select bool_or(has_function_privilege('authenticated', oid, 'execute') or has_function_privilege('anon', oid, 'execute')) x from pg_proc where proname = $1`, [fn]))[0].x === false)
ok('a6 signed out: none', (await sql(`select count(*)::int c from pg_proc where proname like 'forms\\_%' and has_function_privilege('anon', oid, 'execute')`))[0].c === 0)
for (const t of ['form_teams', 'form_oks', 'form_facts', 'form_jobs', 'form_links']) for (const u of [U.admin, U.nate, U.ria]) await no(`a7 ${t} can't be read`, as(u, `select * from ${t}`), /permission denied/)
await no('a8 not without portals', (async () => { await sql('update team_tracker_settings set paths_on = false where team_id = $1', [T]); try { await call(U.admin, 'forms_set', T, true) } finally { await sql('update team_tracker_settings set paths_on = true where team_id = $1', [T]) } })(), /portals first/)
KEY = (await call(U.admin, 'forms_key_new', T)).key
ok('a9 a key, once, and only its hash is kept', /^fdoor_[0-9a-f]{64}$/.test(KEY) && !JSON.stringify(await sql('select * from form_teams')).includes(KEY.slice(6)) && !JSON.stringify(await call(U.admin, 'forms_admin')).includes(KEY.slice(6, 40)))
ok('a10 off: the door is shut', (await go({ type: 'next' })).status === 409)
ok('a11 wrong keys', (await go({ type: 'next' }, { key: `fdoor_${'a'.repeat(64)}` })).status === 401 && (await go({ type: 'next' }, { key: `edoor_${KEY.slice(6)}` })).status === 401)
await call(U.admin, 'forms_set', T, true); await call(U.admin, 'forms_set', T2, true)

// b. nobody said yes: the door has nothing, and never reads anyone
ok('b1 nothing to do', (await next()).job === null)
await no('b2 a leader can’t say yes for them', call(U.nate, 'recruit_fill', ria, { forms: { upline: 1 }, words: 'x' }), /Only Ria/)
await no('b3 not before sharing', yes(U.sam, 'upline'), /Share your info/)
await no('b4 only our forms', call(U.ria, 'recruit_save', { forms: { bank: 1 }, words: 'x' }, null), /Pick a form/)
await no('b5 the words are kept, so they’re needed', call(U.ria, 'recruit_save', { forms: { upline: 1 } }, null), /Pick a form/)
ok('b6 before a yes it asks', (await at(ria, 'upline')).state === 'ask')
let me = (await yes(U.ria, 'upline')).me
ok('b7 their page shows the yes', me.forms.oks.upline.v === 1 && me.forms.practice === true, me.forms)
ok('b8 one form only', (await at(ria, 'orientation')).state === 'ask')

// c. the upline form: every line is a leader's tap, and it waits for the Academy
let s = await at(ria, 'upline')
ok('c1 waits for the exam', s.state === 'wait' && s.missing[0].text.includes('Academy exam') && s.asks.length === 9, s)
ok('c2 nothing goes to the bot', (await next()).job === null)
await sql(`update team_people set done = done || '{"academy_exam":{"at":"2026-12-26T18:00:00Z","by":"Ria (their page)"}}' where id = $1`, [ria])
ok('c3 their own tick isn’t proof', (await at(ria, 'upline')).missing.length === 1)
const certOld = await addFile(ria, 'Academy certificate')
s = await at(ria, 'upline'); ok('c4 with the certificate it is', s.missing.length === 0 && s.state === 'wait', s.missing)
ok('c5 eight of nine isn’t enough', (await said(ria, 'upline', s.asks.slice(0, 8)), (await at(ria, 'upline')).state === 'wait') && (await next()).job === null)
await no('c6 another team’s leader can’t answer', call(U.other, 'forms_do', ria, 'upline', 'facts', { up_crm: { v: 'Yes', saw: '' } }), /aren't on your list/)
await no('c7 an agent can’t', call(U.agent, 'forms_do', ria, 'upline', 'facts', {}), /Team Leaders only/)
await no('c8 only yes or no', call(U.nate, 'forms_do', ria, 'upline', 'facts', { up_crm: { v: 'Maybe', saw: '' } }), /Pick an answer/)
await said(ria, 'upline', s.asks.slice(8)); ok('c9 ready', (await at(ria, 'upline')).state === 'ready')
await sql(`update team_people set states = $2 where id = $1`, [ria, S10.slice(0, 9)]); ok('c10 something changed, so that line is asked again', (await at(ria, 'upline')).asks.map(a => a.k).join() === 'states'); await sql(`update team_people set states = $2 where id = $1`, [ria, S10])

// d. the bot fills it and stops
let j = await next()
ok('d1 a practice job', j.do === 'fill' && j.practice === true && j.open === 'https://portal.ohvara.com/practice-forms/upline.html' && !/eternaops/.test(JSON.stringify(j)), j)
ok('d2 every answer is there, and only for this form', j.fields.length === 14 && j.fields[0].put === 'Ria Stone' && j.fields.find(f => /Upline email/.test(f.field)).put === 'nate@example.invalid' && !/20010099|78701|1 Elm/.test(JSON.stringify(j)), j.fields)
ok('d3 the same one isn’t handed out twice', (await next()).job === null)
ok('d4 with the bot', (await at(ria, 'upline')).state === 'bot')
let r = await fill(j, { read: read(j).map(x => (/CRM/.test(x.field) ? { ...x, value: 'No' } : x)) })
ok('d5 a wrong answer on the page is caught', r.body.did_not_match?.[0].includes('CRM') && (await job(ria, 'upline')).status === 'fill', r)
j = await next(); r = await fill(j); ok('d6 right this time: it stops for a leader', /leader looks/.test(r.body.result) && (await at(ria, 'upline')).state === 'check', r)
ok('d7 the bot can’t send it by itself', (await go({ type: 'done', job: j.job, did: 'sent', said: 'Received' })).body.result.includes('changed') && (await job(ria, 'upline')).status === 'check')
ok('d8 nothing more to do', (await next()).job === null)
ok('d9 a bell, once', (await sql(`select count(*)::int c from notifications where type = 'form_check' and profile_id = $1`, [U.nate]))[0].c === 1)
const pic = await call(U.nate, 'forms_pic', j.job); ok('d10 the picture is in her own folder', pic.startsWith(`${T}/${ria}/form-`) && store.has(pic))
await no('d11 another leader can’t open it', call(U.other, 'forms_pic', j.job), /isn't here/); await no('d12 nor she', call(U.ria, 'forms_pic', j.job), /permission denied/)

// e. the leader sends it
await no('e1 not an old version of it', call(U.nate, 'forms_do', ria, 'upline', 'send', { hash: 'x' }), /changed/)
await no('e2 not another team', call(U.other, 'forms_do', ria, 'upline', 'send', { hash: (await job(ria, 'upline')).hash }), /aren't on your list/)
await call(U.nate, 'forms_do', ria, 'upline', 'send', { hash: (await job(ria, 'upline')).hash })
await no('e3 not twice', call(U.nate, 'forms_do', ria, 'upline', 'send', { hash: (await job(ria, 'upline')).hash }), /changed/)
j = await next(); ok('e4 now it’s a send', j.do === 'send' && j.page_says === 'Received', j)
await no('e5 too late to take it back', call(U.ria, 'recruit_save', { forms: { upline: null } }, null), /being sent right now/)
await go(PNG, { q: link(j.picture) }); r = await go({ type: 'done', job: j.job, did: 'sent', said: 'Received. Thank you' })
const p1 = (await sql('select * from team_people where id = $1', [ria]))[0]
ok('e6 sent, ticked, with who checked it', /It’s sent/.test(r.body.result) && p1.done.upline?.by === 'Nate Lead' && (await at(ria, 'upline')).state === 'sent', [r, p1.done])
ok('e7 the confirmation is in her files', (await call(U.ria, 'recruit_home', null)).me.files.some(f => f.kind === 'Form confirmation'))
ok('e8 her page says it went', (await call(U.ria, 'recruit_home', null)).me.forms.sent.upline.how === 'bot')
ok('e9 the history says so', (await sql(`select text from team_people_log where person_id = $1 and kind = 'done' order by id desc limit 1`, [ria]))[0].text.includes('filled in by the forms bot (practice page)'))
ok('e10 the check picture is gone', store.size === 1 && !store.has(pic), [...store.keys()])
ok('e11 the same answer twice changes nothing', (await go({ type: 'done', job: j.job, did: 'sent', said: 'Received' })).body.result.includes('changed') && (await next()).job === null)
await no('e12 never again without checking', call(U.nate, 'forms_do', ria, 'upline', 'again', {}), /Check with Eterna/)

// f. orientation: its own yes, the file once, and what Eterna and a leader say
ok('f1 it asked first', (await at(ria, 'orientation')).state === 'ask'); await yes(U.ria, 'orientation')
s = await at(ria, 'orientation'); ok('f2 Dialpad is a leader’s answer; contracts come from Eterna', s.asks.map(a => a.k).join() === 'dialpad' && s.missing.length === 0, s)
await sql('update team_people set carriers = $2 where id = $1', [ria, JSON.stringify([...cars('Completed'), { name: 'Americo', status: 'Sent to Producer' }])]); s = await at(ria, 'orientation'); ok('f3 a contract waiting for her signature: no Yes from Eterna', s.asks.some(a => a.k === 'contracts' && /waiting on Americo/.test(a.saw)), s.asks)
await call(U.nate, 'forms_do', ria, 'orientation', 'facts', { contracts: { v: 'No', saw: s.asks.find(a => a.k === 'contracts').saw }, dialpad: { v: 'Yes', saw: s.asks.find(a => a.k === 'dialpad').saw } })
s = await at(ria, 'orientation'); ok('f4 a leader said No, so it waits and says why', s.state === 'wait' && /still has contracts/.test(s.missing[0].text), s); ok('f5 and nothing goes', (await next()).job === null)
await sql('update team_people set carriers = $2 where id = $1', [ria, JSON.stringify(cars('Completed'))])
j = await next(); ok('f6 off it goes', j.form === 'New Agent Orientation' && j.tab === 'New Agent Orientation' && j.fields.find(f => /Phone/.test(f.field)).put === '(512) 555-0144' && j.fields.find(f => /State/.test(f.field)).put === 'Texas', j)
const cert = j.fields.find(f => f.how === 'file').file
ok('f7 no file name, no person in the link', /\?file=[0-9a-f]{64}$/.test(cert))
r = await go(null, { method: 'GET', q: link(cert) }); ok('f8 the file comes', r.status === 200 && new TextDecoder().decode(r.file).includes((await sql('select path from team_path_files where id = $1', [certOld]))[0].path))
ok('f9 once', (await go(null, { method: 'GET', q: link(cert) })).status === 410); ok('f10 a picture link isn’t a file link', (await go(null, { method: 'GET', q: `file=${link(j.picture).split('=')[1]}` })).status === 410)
ok('f11 only a picture', (await go('hello', { q: link(j.picture) })).status === 415); ok('f12 base64 works too', (await go({ data: btoa(String.fromCharCode(...PNG)) }, { q: link(j.picture) })).status === 200); ok('f13 once', (await go(PNG, { q: link(j.picture) })).status === 410)
await sql(`update form_links set expires_at = now() - interval '1 minute'`)
// she changes her mind while it's being looked at
await fill(j, { pic: false }); ok('f14 for a leader', (await at(ria, 'orientation')).state === 'check')
await call(U.ria, 'recruit_save', { forms: { orientation: null } }, null); ok('f15 a no stops it', (await job(ria, 'orientation')).status === 'stopped' && (await at(ria, 'orientation')).no === true && (await next()).job === null)
await no('f16 and it can’t be sent', call(U.nate, 'forms_do', ria, 'orientation', 'send', { hash: (await job(ria, 'orientation')).hash }), /changed/)
await yes(U.ria, 'orientation'); j = await next(); ok('f17 a yes again starts over', j.do === 'fill')
// her number changes while the bot has it
await sql(`update team_people set npn = '20010077' where id = $1`, [ria]); await next(); r = await fill(j, { pic: false }).catch(e => e); ok('f18 old answers are never used', (await job(ria, 'orientation')).answers.find(a => a.k === 'npn').value === '20010077' && (await job(ria, 'orientation')).status !== 'check', [r?.body, (await job(ria, 'orientation')).status])
j = (await job(ria, 'orientation')).status === 'filling' ? null : await next()
if (!j) { await sql(`update form_jobs set lease_until = now() - interval '1 minute' where status = 'filling'`); j = await next() }
await fill(j); await call(U.nate, 'forms_do', ria, 'orientation', 'send', { hash: (await job(ria, 'orientation')).hash })
j = await next(); await go(PNG, { q: link(j.picture) }); r = await go({ type: 'done', job: j.job, did: 'sent', said: 'You are registered' })
ok('f19 the class is on the Tracker, on her own clock', (await sql('select dates from team_people where id = $1', [ria]))[0].dates.orientation_at === '2026-12-28T14:00', [(await sql('select dates from team_people where id = $1', [ria]))[0].dates, r])

// g. trouble while sending: a person, never a second try
await yes(U.ria, 'state_proof'); ok('g1 it needs the receipt', (await at(ria, 'state_proof')).missing.map(m => m.text).join() === 'NIPR receipt'); await addFile(ria, 'NIPR receipt')
j = await next(); ok('g2 the states, spelled out', j.fields.find(f => f.how === 'tick').put.join() === 'Arizona,Colorado,Florida,Georgia,Maryland,Michigan,North Carolina,Ohio,Pennsylvania,Texas', j.fields)
await fill(j); await call(U.nate, 'forms_do', ria, 'state_proof', 'send', { hash: (await job(ria, 'state_proof')).hash }); j = await next()
await sql(`update form_jobs set lease_until = now() - interval '1 minute' where status = 'sending'`); ok('g3 the bot went quiet: nothing is handed out', (await next()).job === null)
s = await at(ria, 'state_proof'); ok('g4 and a person checks', s.state === 'hand' && s.job.unsure && s.job.why === 'lost', s.job)
ok('g5 late news changes nothing', (await go({ type: 'done', job: j.job, did: 'sent', said: 'Received' })).body.result.includes('changed'))
ok('g6 it’s on the leader’s list', needsLeader((await page()).people, {}).some(x => x.kind === 'hand' && x.key === 'state_proof'))
await no('g7 not again without a check', call(U.nate, 'forms_do', ria, 'state_proof', 'again', {}), /Check with Eterna/)
await call(U.nate, 'forms_do', ria, 'state_proof', 'again', { sure: true }); j = await next(); ok('g8 with it, from the start', j?.do === 'fill', j)
for (let i = 0; i < 3; i++) { await go({ type: 'done', job: j.job, did: 'failed', pressed: false }); const k = await next(); if (k.job) j = k }
ok('g9 three tries, then by hand', (await at(ria, 'state_proof')).state === 'hand' && !(await at(ria, 'state_proof')).job.unsure && (await job(ria, 'state_proof')).tries === 3, await job(ria, 'state_proof'))
await call(U.nate, 'forms_do', ria, 'state_proof', 'sent', {}); ok('g10 "I sent it"', (await at(ria, 'state_proof')).state === 'sent' && (await job(ria, 'state_proof')).how === 'hand')

// h. by itself: only after five clean ones, never the upline form, and one bad one ends it
await no('h1 not yet', call(U.admin, 'forms_auto', T, 'orientation', true), /5 clean/); await no('h2 never the upline form', call(U.admin, 'forms_auto', T, 'upline', true), /always checks/)
const clean = async () => (await sql('select clean, auto from form_teams where team_id = $1', [T]))[0]
ok('h3 a form with trouble isn’t a clean one', (await clean()).clean.state_proof === 0 && (await clean()).clean.upline === 0, await clean())
const base = { academy_exam: { at: '2026-12-26T18:00:00Z', by: 'Nate Lead' }, crm: { at: '2026-12-26T18:00:00Z', by: 'Nate Lead' }, upline: { at: '2026-12-26T18:00:00Z', by: 'Nate Lead' } }
const mk = async i => { const p = await person(`Pat${'abcdefghij'[i]} Test`, null, { done: base }); await addFile(p, 'Academy certificate'); await sql(`insert into form_oks (person_id, form, v, words) values ($1, 'orientation', 1, 'yes')`, [p]); return p }
const send1 = async p => { let k = await next(); await fill(k); if ((await job(p, 'orientation')).status === 'check') await call(U.nate, 'forms_do', p, 'orientation', 'send', { hash: (await job(p, 'orientation')).hash }); k = await next(); ok('h4 a send', k.do === 'send', k); await go(PNG, { q: link(k.picture) }); await go({ type: 'done', job: k.job, did: 'sent', said: 'You are registered' }) }
await sql(`update form_teams set clean = '{}' where team_id = $1`, [T]); for (let i = 0; i < 5; i++) await send1(await mk(i))
ok('h5 five clean ones', (await clean()).clean.orientation === 5, await clean()); await call(U.admin, 'forms_auto', T, 'orientation', true)
let p = await mk(5); j = await next(); r = await fill(j); ok('h6 it goes by itself, after its answers are checked', /approved/.test(r.body.result) && (await job(p, 'orientation')).auto === true, r)
j = await next(); await go(PNG, { q: link(j.picture) }); await go({ type: 'done', job: j.job, did: 'sent', said: 'You are registered' })
ok('h7 the history says it went by itself', (await sql(`select text from team_people_log where person_id = $1 and kind = 'done' order by id desc limit 1`, [p]))[0].text.includes('It went by itself'))
p = await mk(6); j = await next(); r = await fill(j, { pic: false }); ok('h8 no picture: a leader looks', (await job(p, 'orientation')).status === 'check', r)
await call(U.nate, 'forms_do', p, 'orientation', 'mine', { wrong: true }); ok('h9 one that looked wrong ends it for everyone', !(await clean()).auto.orientation && (await clean()).clean.orientation === 0)
await call(U.nate, 'forms_do', p, 'orientation', 'sent', { when: '2026-12-28T14:00' }); await no('h10 by hand, once', call(U.nate, 'forms_do', p, 'orientation', 'sent', { when: '2026-12-28T14:00' }), /already went/)
p = await mk(7); j = await next(); await go({ type: 'done', job: j.job, did: 'changed', why: 'new question' }); ok('h11 a changed page: by hand right away', (await at(p, 'orientation')).state === 'hand' && (await at(p, 'orientation')).job.why === 'changed')
await sql(`update team_people set done = done || '{"orientation":{"at":"2026-12-27T18:00:00Z","by":"Nate Lead"}}' where id = $1`, [p]); ok('h12 ticked on the Tracker: nothing left to do', (await at(p, 'orientation')).state === 'done')

// i. a real team gets the real pages, never the practice ones; and teams never mix
await sql(`update team_people set done = $2, handler = $3 where id = $1`, [olga, JSON.stringify(base), U.other]); await sql(`insert into form_oks (person_id, form, v, words) values ($1, 'orientation', 1, 'yes')`, [olga]); await sql(`insert into team_path_files (person_id, kind, name, path, ready) values ($1, 'Academy certificate', 'c', $2, true)`, [olga, `${T2}/${olga}/c.pdf`])
ok('i1 the first team’s key never sees her', (await next()).job === null)
const k1 = KEY; KEY = (await call(U.admin, 'forms_key_new', T2)).key; j = await next(); ok('i2 the real page', j.open === 'https://signoff.eternaops.com/orientation' && !j.practice, j)
KEY = k1; ok('i3 one team’s key can’t answer for another', (await go({ type: 'done', job: j.job, did: 'filled', read: read(j) })).status === 404)
await call(U.admin, 'forms_set', T2, false); ok('i4 turned off: a file link dies too', (await go(null, { method: 'GET', q: link(j.fields.find(f => f.how === 'file').file) })).status === 410)

// j. deleted, joined, left
await sql(`update team_people set out = 'left' where id = $1`, [p]); ok('j1 somebody who left isn’t on any list', !(await page()).forms.people[p])
const a = await person('Dee Two', null), b = await person('Dee Two', null); await sql(`insert into form_oks (person_id, form, v, words, off_at) values ($1, 'vtr', 1, 'x', now()), ($2, 'vtr', 1, 'x', null)`, [a, b]); await sql(`insert into form_jobs (team_id, person_id, form, practice, status, v, answers, hash, sent_at) values ($1, $2, 'upline', true, 'sent', 1, '[]', 'h', now()), ($1, $3, 'upline', true, 'check', 1, '[]', 'h', null)`, [T, a, b])
await rpc('team_people_merge', { p_keep: b, p_drop: a, p_said: true }); ok('j2 two rows become one: a no stays a no, and sent stays sent', (await sql('select off_at from form_oks where person_id = $1', [b]))[0].off_at && (await job(b, 'upline')).status === 'sent' && (await sql('select count(*)::int c from form_jobs where person_id = $1', [b]))[0].c === 1, await sql('select * from form_jobs where person_id = any($1)', [[a, b]]))
await rpc('recruit_delete', { p_uid: U.ria }); ok('j3 deleting her account clears it all', (await sql(`select (select count(*) from form_jobs where person_id = $1) + (select count(*) from form_oks where person_id = $1) + (select count(*) from form_facts where person_id = $1) + (select count(*) from form_links l join form_jobs j on j.id = l.job_id where j.person_id = $1) c`, [ria]))[0].c == 0)
// k. waking the bot
ok('k1 no webhook, no wake', await rpc('forms_wake', { p_team: T }) === null); await no('k2 only Grok’s address', call(U.admin, 'forms_hook_set', T, 'https://evil.example/x', 'abcdefghij'), /isn’t a Grok/); await call(U.admin, 'forms_hook_set', T, 'https://x.ai/hook/1', 'abcdefghij'); ok('k3 once in five minutes', (await rpc('forms_wake', { p_team: T })).url && await rpc('forms_wake', { p_team: T }) === null); ok('k4 the key never comes back', !JSON.stringify(await call(U.admin, 'forms_admin')).includes('abcdefghij') && !JSON.stringify(await page()).includes('abcdefghij'))
max = 0; ok('k5 wrong keys run out', (await go({ type: 'next' }, { key: 'x' })).status === 429); max = Infinity
// l. ASKED and the database agree on the list
ok('l1 same forms', ASKED.every(x => formOf(x)) && (await sql(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'form_oks'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%eterna%'`))[0].d.match(/'(\w+)'/g).map(x => x.slice(1, -1)).sort().join() === [...ASKED].sort().join())

// the bell's switch in Settings is only there for a leader whose team has forms on
const bell = async u => (await call(u, 'my_notification_list')).some(x => x.type === 'form_check')
await sql(`update form_teams set is_on = false where team_id = $1`, [T]); const lead0 = await bell(U.nate); await sql(`update form_teams set is_on = true where team_id = $1`, [T])
ok('l2 agents never see the bell’s switch', !(await bell(U.agent)) && !lead0, lead0)

// m. undo puts every page back and leaves nothing
const undo = readFileSync(new URL(`../supabase/undo/${NO}_undo.sql`, import.meta.url), 'utf8')
await db.exec(undo).then(() => ok('m1 undo runs', true), e => ok('m1 undo runs', false, e.message)); ok('m2 nothing left', (await sql(`select count(*)::int c from pg_proc where proname like 'forms\\_%'`))[0].c === 0 && (await sql(`select to_regclass('form_jobs') x`))[0].x === null && !(await sql(`select prosrc from pg_proc where proname in ('recruit_change', 'recruit_view', 'team_tracker', 'team_people_merge', 'account_part', 'recruit_delete', 'recruit_delete_other', 'account_clear_person', 'my_notification_list')`)).some(x => /forms_|form_oks/.test(x.prosrc)))
ok('m3 the pages still work', !(await page()).forms && (await call(U.nate, 'recruit_open', b)).me.name === 'Dee Two')
console.log(`${n - bad} of ${n} checks passed`)
process.exit(bad ? 1 : 0)
