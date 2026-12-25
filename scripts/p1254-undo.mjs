// P1254 — writes supabase/undo/384_undo.sql and proves it on a throwaway database: 384, then the undo, and every function, right,
// column and check is as it was. node scripts/p1254-undo.mjs [file with live's four functions, one JSON { sig: text }]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const FNS = ['my_path_me(uuid)', 'recruit_view(uuid,boolean)', 'recruit_change(uuid,jsonb,text,text)', 'team_paths_json(uuid)'], up = readFileSync('supabase/migrations/384_p1254_recruit_rest.sql', 'utf8').replaceAll('\r', '')
const db = await PGlite.create({ extensions: EXTENSIONS }); await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name)), { skip: f => /^384_/.test(f) }); if (rep.failures.length) throw new Error(rep.failures[0].file)
const def = async f => (await db.query(`select pg_get_functiondef('public.${f}'::regprocedure) d`)).rows[0].d.replaceAll('\r', '')
const now = {}; for (const f of FNS) now[f] = await def(f)
if (process.argv[2] && existsSync(process.argv[2])) { const live = JSON.parse(readFileSync(process.argv[2], 'utf8')); for (const f of FNS) { const l = live[f].replaceAll('\r', ''); console.log(f, l === now[f] ? 'same on live' : 'DIFFERENT on live'); now[f] = l } for (const f of FNS) await db.exec(now[f]) }
const NEW = ['recruit_before(jsonb)', 'recruit_lead_file_new(uuid,text,text,text)', 'recruit_lead_file_done(uuid)', 'recruit_delete_files(uuid)', 'recruit_delete(uuid)', 'recruit_old_contracts(public.team_path)']
const undo = `-- Undo for 384 (P1254). Run whole. Put recruit-path and the site back first.
-- Loses only what 384 added: the last-agency answers and who added each file. Files themselves stay.
begin;
${FNS.map(f => `${now[f].trimEnd()}\n;`).join('\n')}
${NEW.map(f => `drop function if exists public.${f};`).join('\n')}
alter table public.team_path drop column if exists before;
alter table public.team_path_files drop column if exists by_name;
-- not valid: a file already saved as Other stays
alter table public.team_path_files drop constraint team_path_files_kind_check, add constraint team_path_files_kind_check
  check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate')) not valid;
commit;
`
writeFileSync('supabase/undo/384_undo.sql', undo)
const all = async () => (await db.query(`select 'f ' || p.oid::regprocedure || ' ' || md5(replace(p.prosrc, chr(13), '')) || coalesce(p.proacl::text, '') x from pg_proc p where pronamespace = 'public'::regnamespace
  union all select 'c ' || attrelid::regclass || '.' || attname from pg_attribute where attrelid in ('public.team_path'::regclass, 'public.team_path_files'::regclass) and attnum > 0 and not attisdropped
  union all select 'k ' || conname || ' ' || replace(pg_get_constraintdef(oid), ' NOT VALID', '') from pg_constraint where conrelid in ('public.team_path'::regclass, 'public.team_path_files'::regclass) order by 1`)).rows.map(r => r.x)
const a = await all(); await db.exec(up); const m = await all(); await db.exec(undo); const b = await all()
console.log(`${a.length} pieces; 384 changed ${m.filter(x => !a.includes(x)).length}; after the undo ${a.join() === b.join() ? 'exactly as before' : `DIFFERENT: ${a.filter(x => !b.includes(x)).concat(b.filter(x => !a.includes(x))).slice(0, 5)}`}`); process.exit(a.join() === b.join() ? 0 : 1)
