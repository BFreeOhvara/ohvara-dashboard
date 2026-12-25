// P1240 — 388 and 389 and their undos leave the database exactly as it was: every function, grant, column, check, index and notification type.
import { readFileSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const db = await PGlite.create({ extensions: EXTENSIONS })
const have = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN); await replay(db, have); await db.exec('set search_path = public, extensions')
const read = f => readFileSync(`supabase/${f}.sql`, 'utf8').replace(/\r/g, '')
const undo = `${read('undo/389_undo')}\n${read('undo/388_undo')}`, up = `${read('migrations/388_p1240_saving')}\n${read('migrations/389_p1240_servicing')}`
const look = async () => (await db.query(`select md5(string_agg(x, '|' order by x)) h, count(*)::int n from (
  select 'f ' || p.oid::regprocedure || md5(pg_get_functiondef(p.oid)) || coalesce(p.proacl::text, '') x from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
  union all select 'c ' || table_name || column_name || data_type || coalesce(column_default, '') || is_nullable from information_schema.columns where table_schema = 'public'
  union all select 'k ' || conrelid::regclass || conname || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'i ' || indexdef from pg_indexes where schemaname = 'public' union all select 't ' || relname || coalesce(relacl::text, '') || relrowsecurity from pg_class where relnamespace = 'public'::regnamespace
  union all select 'n ' || type || label from notification_types) q`)).rows[0]
await db.exec(undo); const a = await look(); await db.exec(up); const b = await look(); await db.exec(undo); const c = await look(); await db.exec(up); await db.exec(up)
console.log(a.h === c.h && b.h !== a.h ? 'undo is exact; running them twice is fine' : 'DIFFERENT', a.n, b.n, c.n); process.exit(a.h === c.h ? 0 : 1)
