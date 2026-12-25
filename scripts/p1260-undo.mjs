// P1260 — each step and its undo leave the database exactly as it was: every function, grant, column, trigger, check and index. In memory only.
//   node scripts/p1260-undo.mjs
import { readFileSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const file = f => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8').replace(/\r/g, '')
const db = await PGlite.create({ extensions: EXTENSIONS })
const have = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN); await replay(db, have, { skip: f => /_p1260_/.test(f) }); await db.exec('set search_path = public, extensions')
const look = async () => (await db.query(`select md5(string_agg(x, '|' order by x)) h, count(*)::int n from (
  select 'f ' || p.oid::regprocedure || md5(pg_get_functiondef(p.oid)) || coalesce(p.proacl::text, '') x from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  union all select 'c ' || table_name || column_name || data_type || coalesce(column_default, '') || is_nullable from information_schema.columns where table_schema = 'public'
  union all select 'k ' || conrelid::regclass || conname || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'g ' || tgrelid::regclass || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'i ' || indexdef from pg_indexes where schemaname = 'public' union all select 't ' || relname || coalesce(relacl::text, '') || relrowsecurity from pg_class where relnamespace = 'public'::regnamespace) q`)).rows[0]
let bad = 0
const steps = [['385', 'migrations/385_p1260_delete_clears_all.sql', 'undo/385_undo.sql'], ['everyone', 'drafts/p1260_everyone.sql', 'drafts/p1260_everyone_undo.sql']]
for (const [name, up, down] of steps) {
  const a = await look(); await db.exec(file(up)); const b = await look(); await db.exec(file(down)); const c = await look(); await db.exec(file(up))
  const ok = a.h === c.h && b.h !== a.h; if (!ok) bad++
  console.log(`${name}: ${ok ? 'undo is exact' : 'DIFFERENT'} (${a.n} → ${b.n} → ${c.n})`)
}
process.exit(bad ? 1 : 0)
