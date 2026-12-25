// P1264 — 395 and its undo leave the database exactly as it was: every function, grant, column, trigger, check and index. In memory only.
//   node scripts/p1264-undo.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const DIR = new URL('../supabase/', import.meta.url), FILE = readdirSync(new URL('migrations/', DIR)).find(f => /_p1264_/.test(f)), N = FILE.slice(0, 3)
const file = f => readFileSync(new URL(f, DIR), 'utf8').replace(/\r/g, '')
const db = await PGlite.create({ extensions: EXTENSIONS })
const have = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN); await replay(db, have, { skip: f => f >= FILE }); await db.exec('set search_path = public, extensions')
// spacing and comments inside a function don't count (live has lost some), what's in quotes does
const look = async () => new Map((await db.query(String.raw`select 'function ' || p.oid::regprocedure k, md5(regexp_replace(pg_get_functiondef(p.oid), '(''(?:[^'']|'''')*'')|--[^\n]*|\s+', '\1', 'g')) || coalesce(p.proacl::text, '') v from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  union all select 'column ' || table_name || '.' || column_name, data_type || coalesce(column_default, '') || is_nullable from information_schema.columns where table_schema = 'public'
  union all select 'check ' || conrelid::regclass || '.' || conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'trigger ' || tgrelid::regclass || '.' || tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'index ' || indexname, indexdef from pg_indexes where schemaname = 'public' union all select 'table ' || relname, coalesce(relacl::text, '') || relrowsecurity from pg_class where relnamespace = 'public'::regnamespace`)).rows.map(r => [r.k, r.v]))
const differ = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k))
const a = await look(); await db.exec(file(`migrations/${FILE}`)); const b = await look(); await db.exec(file(`undo/${N}_undo.sql`)); const c = await look()
await db.exec(file(`migrations/${FILE}`)); const d = await look()   // and it goes back on, twice without harm
await db.exec(file(`migrations/${FILE}`)); const e = await look()
const left = differ(a, c)
console.log(`${N}: changes ${differ(a, b).length} things. ${left.length ? `The undo leaves ${left.length} different:\n  ${left.join('\n  ')}` : 'The undo is exact.'} ${differ(b, d).length || differ(d, e).length ? 'Putting it on again gives something else.' : 'Putting it on again gives the same.'}`)
process.exit(left.length || !differ(a, b).length || differ(b, d).length || differ(d, e).length ? 1 : 0)
