// P1284 — 413's undo puts everything back exactly as it was before it: every function, right, column, check and index. Two throwaway databases in
// memory, one that never had 413 and one that had it and took it back.   node scripts/p1284-undo.mjs
import { readFileSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const FILE = '413_p1284_pay_from_eterna.sql'
const make = async skip => { const db = await PGlite.create({ extensions: EXTENSIONS }); const have = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name)); await db.exec(SUPABASE_STANDIN); await replay(db, have, { skip }); await db.exec('set search_path = public, extensions'); return db }
const look = async db => new Map((await db.query(`
  select 'function ' || p.oid::regprocedure k, md5(replace(pg_get_functiondef(p.oid), chr(13), '')) || ' ' || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '-') v from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  union all select 'column ' || table_name || '.' || column_name, data_type || coalesce(column_default, '') || is_nullable from information_schema.columns where table_schema = 'public'
  union all select 'check ' || conrelid::regclass || '.' || conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'index ' || indexname, indexdef from pg_indexes where schemaname = 'public'
  union all select 'trigger ' || tgrelid::regclass || '.' || tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'table ' || relname, coalesce(relacl::text, '') || relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v')`)).rows.map(r => [r.k, r.v]))
const diff = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k))
const never = await look(await make(f => f >= FILE)), db = await make(f => f > FILE)
const read = f => readFileSync(f, 'utf8').replace(/\r/g, ''), up = read(`supabase/migrations/${FILE}`), undo = read('supabase/undo/413_undo.sql')
// somebody who turned Eterna's payments off, and somebody who didn't: that's still so after out and in again
const who = { no: 'e1284000-0000-4000-8000-0000000000a1', yes: 'e1284000-0000-4000-8000-0000000000a2' }, said = async () => (await db.query('select agent_id, real_off::text w from pay_people order by agent_id')).rows.map(r => r.w).join(), marks = async () => (await db.query('select count(*)::int c from pay_marks')).rows[0].c
for (const u of Object.values(who)) await db.query(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"role":"agent"}', '{"full_name":"Una Test"}', now(), now())`, [u, `${u}@example.invalid`])
await db.exec(`insert into pay_people (agent_id, real_off) values ('${who.no}', '2026-12-30 15:00:00+00'), ('${who.yes}', null)`); const was = await said()
const on = await look(db); await db.exec(undo); const off = await look(db)
await db.exec(up); await db.exec(up); const again = await look(db), now = await said(), extra = await marks(); await db.exec(undo); const off2 = await look(db)
const left = diff(never, off), left2 = diff(never, off2), twice = diff(on, again), changed = diff(never, on), kept = was === now && /15:00/.test(now) && extra === 0
console.log(`413 changes ${changed.length} things. After its undo ${left.length} differ, after in, in again and out ${left2.length} differ, and running it twice changes ${twice.length} more. Who turned payments off is ${kept ? 'still off' : `NOT KEPT: ${was} is now ${now}, ${extra} marks left`}.`, [...left, ...left2, ...twice].slice(0, 20).join('\n'))
process.exit(left.length + left2.length + twice.length || !changed.length || !kept ? 1 : 0)
