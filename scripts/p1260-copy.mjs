// P1260 — deleting an account, for real, on the test copy: its own database, files, sign-ins and server functions (the walk in p1260-walk.mjs has none
// of those). Six made-up people with real files each delete their own account by hand in the portal, and the copy is read back: every table, the file
// store and the sign-in side. Someone who stays keeps everything. Takes everything away again. Never live: the robot's core refuses it.
//   npm run copy -- keep supabase/migrations/397_p1260_delete_clears_all.sql ; npm run copy -- functions delete-account recruit-path ; npm run copy -- portal
//   node scripts/p1260-copy.mjs [who]        who: agent joined plain leader recruit va   (nothing = all)
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { CHAPTERS, PATH, RECORDINGS } from '../src/lib/path1234.js'
import { holding } from './copy/turn.mjs'
import { keys, onlyOnCopy, q } from './copy/db.mjs'
import { TEAM, cleanup, db, make, newRun, open, read, settle, signIn, sleep, sql } from './robot/lib.mjs'

const k = await keys(); onlyOnCopy('Deleting made-up people', k.url, k.service)
const only = process.argv.slice(2), run = newRun(), W = run.id[0].toUpperCase() + run.id.slice(1), people = [], lines = []
let n = 0, bad = 0
const ok = (what, pass, more = '') => { n++; if (!pass) bad++; console.log(`${pass ? 'ok ' : 'BAD'}  ${what}${pass ? '' : ` ${more}`}`) }
const still = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
// someone's own client: what they could do from their browser, and nothing more
const as = async who => { const s = await signIn(who); return createClient(k.url, k.anon, { ...still, global: { headers: { Authorization: `Bearer ${s.access_token}` } } }) }
const fn = async (c, name, body) => { const { data, error } = await c.functions.invoke(name, { body }); if (error) throw new Error(`${name} ${body.action || ''}: ${error.context ? (await error.context.text()).slice(0, 200) : error.message}`); return data }
const good = async (p, what) => { const { data, error } = await p; if (error) throw new Error(`${what}: ${error.message}`); return data }
const PDF = new Blob([`%PDF-1.4\n% ${W}\n`], { type: 'application/pdf' }), PNG = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' })

const number = async () => { for (;;) { const x = `+1512555${String(1000 + Math.floor(Math.random() * 8999))}`; if (await left(x.slice(2)) === '') return x } }
const person = async (kind, word, o = {}) => { const w = await make(run, kind, { as: word, ...o }); if (w.id) people.push(w.id); if (w.person) lines.push(w.person); return w }
let boss          // leads the team while the others go, and goes last
// Their own words, and a file sent the way the portal sends it.
async function filled(who) {
  const me = await as(who)
  await read(db.from('team_people').update({ handler: boss.id, phone: who.phone = await number() }).eq('id', who.person).select('id').single(), 'their line')
  await read(db.from('team_path').update({ hello_at: new Date().toISOString(), info: { first: 'Robot', last: W, street: `9 Zz${who.as} Street`, city: 'Austin', state: 'TX', zip: '78701' } }).eq('person_id', who.person).select('person_id').single(), 'their portal')
  const f = await fn(me, 'recruit-path', { action: 'file_new', kind: 'Certificate', name: `zz${who.as}.pdf`, type: 'application/pdf' })
  await good(me.storage.from('recruit-files').uploadToSignedUrl(f.path, f.token, PDF), 'sending the file'); await fn(me, 'recruit-path', { action: 'file_done', id: f.id })
  await good(db.storage.from('avatars').upload(`${who.id}/zz${who.as}.png`, PNG), 'a photo')
  await read(db.rpc('team_people_say', { p_id: who.person, p_by: null, p_who: 'Robot (their page)', p_kind: 'note', p_text: `I'm stuck: zz${who.as} car trouble` }), 'their words')
}
const ready = async who => {      // every step done, then a leader makes them an agent, like the button does
  const now = new Date().toISOString(), done = Object.fromEntries([...PATH.flatMap(i => [i.key, i.tk]).filter(Boolean), ...RECORDINGS.map(([r]) => `rec_${r}`)].map(x => [x, { at: now, by: boss.name }]))
  await read(db.from('team_people').update({ step: 'contracting', npn: who.npn = `2001${String(Date.now()).slice(-6)}`, states: ['TX'], training: ['a', 'b', 'c', 'd', 'e', 'f'], done, dates: { exam_result: 'passed', course_start: now.slice(0, 10) } }).eq('id', who.person).select('id').single(), 'their steps')
  await read(db.from('team_path').update({ sent_at: now, opened_at: now, course: { at: now, final: 'passed', list: Array.from({ length: CHAPTERS }, (_, i) => ({ n: i + 1, end: now.slice(0, 10) })) } }).eq('person_id', who.person).select('person_id').single(), 'their course')
  const r = await fn(await as(boss), 'recruit-path', { action: 'agent', id: who.person, on: true }); if (!r.ok) throw new Error(`not made an agent: ${JSON.stringify(r)}`)
  await read(db.from('profiles').update({ terms_accepted_at: now, timezone: 'America/Chicago', timezone_confirmed_at: now }).eq('id', who.id).select('id').single(), 'terms'); await read(db.from('agent_intro_seen').upsert({ user_id: who.id, how: 'existing' }), 'intro')
  return { ...who, kind: 'full' }      // signs in again: the old sign-in still says recruit
}

// Every table in the copy, the file store and the sign-in side: where are these words still?
const left = async (re, ids = []) => (await sql(`select coalesce(string_agg(t || ' ' || c, ', ' order by t), '') as l from (
    select s.table_schema || '.' || s.table_name t, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I x where x::text ~* %L', s.table_schema, s.table_name, ${q(re)}), false, true, '')))[1]::text::int c
      from information_schema.tables s where s.table_type = 'BASE TABLE' and s.table_schema in ('public', 'storage', 'auth') and has_table_privilege(format('%I.%I', s.table_schema, s.table_name), 'select')) z where c > 0`))[0].l.replaceAll('public.', '')
const filesOf = async (...ids) => (await sql(`select coalesce(string_agg(bucket_id || '/' || name, ', '), '') as l from storage.objects where name ~ ${q(ids.filter(Boolean).join('|'))}`))[0].l
const signedOut = async who => (await sql(`select (select count(*) from auth.users where id = ${q(who.id)} and deleted_at is null)::int + (select count(*) from auth.sessions where user_id = ${q(who.id)})::int + (select count(*) from account_devices where user_id = ${q(who.id)})::int as n`))[0].n === 0

const b = await chromium.launch()
const seen = p => p.evaluate(() => document.body.innerText)
async function visit(who, o, f) { const p = await open(b, who, { allow: 'all', ...o }); try { p.setDefaultTimeout(20e3); await settle(p); return await f(p) } catch (e) { const f_ = `${process.env.SHOTS || '.robot'}/p1260-${who.as}.png`; await p.screenshot({ path: f_ }).catch(() => {}); throw new Error(`${e.message.split('\n')[0]} (at ${new URL(p.url()).pathname}: ${(await seen(p).catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)}) ${f_}`) } finally { const x = p.problems.filter(y => y.kind === 'crash'); ok(`${who.as}: no crash`, !x.length, x[0]?.saw); await p.leave() } }
const erase = async (p, who) => { await p.waitForSelector('#del-title'); await p.fill('.ov-invite input', 'DELETE'); await p.click('.ov-invite button[type=submit]'); await p.waitForFunction(() => /account was deleted/i.test(document.body.innerText), null, { timeout: 40e3 }).then(() => ok(`${who.as}: the page says it's deleted`, true), async () => ok(`${who.as}: the page says it's deleted`, false, (await seen(p)).slice(-300).replace(/\n/g, ' '))) }
const phoneDelete = who => visit(who, { wide: 390, theme: 'dark', path: '/settings?set=account' }, async p => { await p.locator('.ma-quiet-danger').click(); await erase(p, who) })
const deskDelete = who => visit(who, { path: '/settings' }, async p => { const x = p.locator('button:visible', { hasText: /Delete my account/ }); if (!await x.count()) { const t = p.getByRole('button', { name: /^(Profile|Account)/ }).first(); if (await t.count()) await t.click(); await sleep(500) } await x.first().click(); await erase(p, who) })
const nothing = async (who, what, re, ids) => { await sleep(1500); const l = await left(re); ok(`${who.as}: nothing of ${what} in any table`, l === '', l); const f = await filesOf(...ids); ok(`${who.as}: no file left`, f === '', f); ok(`${who.as}: signed out everywhere, no device left`, await signedOut(who)) }

const go = {
  async agent() {      // was a recruit, made an agent
    const w = await person('recruit', 'agent'); await filled(w); await visit(w, { wide: 390, path: '/recruit' }, async p => ok('agent: their recruit portal opened', /Robot/.test(await seen(p))))
    const a = await ready(w)
    ok('agent: a file, a photo and a device are there before', (await filesOf(w.person, w.id)).split(', ').length === 2 && !await signedOut(w), await filesOf(w.person, w.id))
    await phoneDelete(a); await nothing(a, 'theirs', `robot agent ${run.id}|robot\\.${run.id}\\.agent@|zzagent|${w.phone.slice(2)}|${w.npn}`, [w.person, w.id])
  },
  async joined() {      // two portals of one person a leader joined, then made an agent: the second sign-in goes too
    const [x, y] = [await person('recruit', 'first'), await person('recruit', 'second')]; await filled(x); await filled(y)
    await visit(y, { wide: 390, path: '/recruit' }, async () => {}); await visit(x, { wide: 390, path: '/recruit' }, async () => {})
    await good((await as(boss)).rpc('team_people_same', { p_id: x.person, p_other: y.person, p_same: true }), 'joining them')
    const [w] = await read(db.from('team_path').select('person_id, user_id, was').in('person_id', [x.person, y.person]), 'their portal'), used = w.user_id === x.id ? x : y, other = used === x ? y : x, old = [x.person, y.person]; ok('joined: one portal, and it knows the other sign-in', w.was.some(e => e.user_id === other.id))
    used.person = w.person_id; const a = await ready(used); used.npn = a.npn; await deskDelete(a)
    await nothing(used, 'either', `robot (first|second) ${run.id}|robot\\.${run.id}\\.(first|second)@|zz(first|second)|${x.phone.slice(2)}|${y.phone.slice(2)}|${used.npn}`, [...old, x.id, y.id]); ok('joined: the second sign-in is gone too', await signedOut(other))
  },
  async plain() {      // an agent who never was a recruit, with leads, clients, papers and Athena
    const w = await person('full', 'plain'); await good(db.storage.from('licence-docs').upload(`${w.id}/zzplain.png`, PNG), 'license photo'); await good(db.storage.from('avatars').upload(`${w.id}/zzplain.png`, PNG), 'photo'); await good(db.storage.from('bug-screenshots').upload(`${w.id}/zzplain.png`, PNG), 'bug picture')
    await read(db.from('athena_todos').insert({ agent_id: w.id, text: 'zzplain call mom' }), 'to-do'); await read(db.from('profiles').update({ phone: w.phone = await number() }).eq('id', w.id).select('id').single(), 'phone')
    const had = (await sql(`select (select count(*) from policies where agent_id = ${q(w.id)})::int as p`))[0].p
    await deskDelete(w); await nothing(w, 'theirs', `robot plain ${run.id}|robot\\.${run.id}\\.plain@|zzplain|${w.phone.slice(2)}`, [w.id]); console.log(`     clients before ${had}, after ${(await sql(`select (select count(*) from policies where agent_id = ${q(w.id)})::int as p`))[0].p}`)
  },
  async recruit() {      // from their own portal. Their name stays on the leader's list as someone who left, as they're told
    const w = await person('recruit', 'recruit'); await filled(w)
    await visit(w, { wide: 390, path: '/recruit/info' }, async p => {
      if (!await p.locator('[data-delete-account]:visible').count()) for (const t of ['more', 'me', 'steps', 'today']) { await p.goto(`${new URL(p.url()).origin}/recruit/${t}`); await settle(p); if (await p.locator('[data-delete-account]:visible').count()) break }
      await p.locator('[data-delete-account]:visible').first().click(); await p.waitForSelector('[data-delete-me]'); await p.locator('input:visible').last().fill('DELETE'); await p.locator('button:visible', { hasText: /^Delete/ }).last().click()
      await p.waitForFunction(() => /account was deleted/i.test(document.body.innerText), null, { timeout: 40e3 }); ok('recruit: the page says it\'s deleted', true)
    })
    await nothing(w, 'theirs but the name', `robot\\.${run.id}\\.recruit@|zzrecruit|${w.phone.slice(2)}`, [w.person, w.id]); ok('recruit: their name stays as someone who left', (await read(db.from('team_people').select('name, out').eq('id', w.person).single(), 'line')).out === 'left')
  },
  async va() {      // on no team, so this one needs it on for everyone. Put back after
    const [{ was }] = await sql('select bool_or(delete_clears_all) as was from app_settings'); await sql('update app_settings set delete_clears_all = true returning 1 as ok')
    try { const w = await person('va', 'helper'); await good(db.storage.from('avatars').upload(`${w.id}/zzhelper.png`, PNG), 'photo'); await deskDelete(w); await nothing(w, 'theirs', `robot helper ${run.id}|robot\\.${run.id}\\.helper@|zzhelper`, [w.id]) } finally { await sql(`update app_settings set delete_clears_all = ${!!was} returning 1 as ok`) }
  },
  async leader() {      // the leader goes last. The recruit they looked after stays, with everything
    const w = await person('recruit', 'stays'); await filled(w); const was = await filesOf(w.person, w.id); await phoneDelete(boss)
    await nothing(boss, 'theirs', `robot boss ${run.id}|robot\\.${run.id}\\.boss@`, [boss.id])
    ok('stays: their files are all there', was && was === await filesOf(w.person, w.id)); await visit(w, { wide: 390, path: '/recruit' }, async p => { const t = await seen(p); ok('stays: their portal opens, with the next leader on it', /Step \d of \d/.test(t) && !/Deleted|Robot Boss/i.test(t), t.slice(0, 200).replace(/\n/g, ' ')) })
  },
}
// everything these people were, off the copy again: rows that name them by id, and the accounts
async function tidy() {
  const all = [...people, ...lines, ...run.leads, ...run.policies], ids = q(`{${all.join(',')}}`)
  for (const [bucket, name] of (await sql(`select coalesce(json_agg(json_build_array(bucket_id, name)), '[]') as l from storage.objects where name ~ ${q([...people, ...lines].join('|'))}`))[0].l) await db.storage.from(bucket).remove([name])
  await sql(`set session_replication_role = replica; do $$ declare r record; begin
    for r in select c.table_name t, string_agg(format('%I = any (%L::uuid[])', c.column_name, ${ids}), ' or ') w from information_schema.columns c join information_schema.tables b using (table_schema, table_name) where b.table_type = 'BASE TABLE' and c.table_schema = 'public' and c.data_type = 'uuid' group by 1 loop execute format('delete from public.%I where %s', r.t, r.w); end loop;
    delete from public.admin_audit_log where target_id = any (${ids}::text[]); delete from auth.users where id = any (${ids}::uuid[]); delete from public.pending_signups where email like 'robot.${run.id}.%'; delete from copy.caught where to_whom like '%robot.${run.id}.%'; end $$; reset session_replication_role; select 1 as ok`)
  await cleanup(run)
}
try { await holding('deleting made-up accounts (P1260)', async () => { try { boss = await person('leader', 'boss'); for (const [name, f] of Object.entries(go)) if (!only.length || only.includes(name)) await f().catch(e => ok(name, false, e.message.split('\n').slice(0, 3).join(' '))) } finally { await tidy().catch(e => console.log(`Not all taken away: ${e.message.slice(0, 300)}`)) } }) } finally { await b.close() }
console.log(`${n} checks, ${bad} bad`); process.exit(bad ? 1 : 0)
