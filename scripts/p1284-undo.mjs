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
const on = await look(db); await db.exec(undo); const off = await look(db)
await db.exec(up); await db.exec(up); const again = await look(db); await db.exec(undo); const off2 = await look(db)
// one column stays on purpose: who turned Eterna's payments off is never forgotten
const KEPT = 'column pay_people.real_off', less = l => l.filter(k => k !== KEPT)
const left = less(diff(never, off)), left2 = less(diff(never, off2)), twice = diff(on, again), changed = diff(never, on)
console.log(`413 changes ${changed.length} things. After its undo ${left.length} differ, after in, in again and out ${left2.length} differ, and running it twice changes ${twice.length} more.`, [...left, ...left2, ...twice].slice(0, 20).join('\n'))
process.exit(left.length + left2.length + twice.length || !changed.length ? 1 : 0)
