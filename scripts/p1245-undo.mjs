// P1245 — writes supabase/undo/<n>_undo.sql and proves it on a throwaway database: the file, then the undo, and every function, right, column,
// trigger and check is as it was. node scripts/p1245-undo.mjs [file with live's md5 per function, JSON { sig: md5 }]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const FNS = ['team_ai_ask_put(uuid,uuid,date,jsonb)', 'team_tracker()', 'team_tracker_asks(text)', 'my_path_quiet(timestamptz)', 'my_path_mail_list(timestamptz)', 'recruit_nudge(uuid)', 'recruit_view(uuid,boolean)', 'recruit_save(jsonb,text)', 'my_notification_list()']
const file = readdirSync('supabase/migrations').find(f => f.endsWith('_p1245_own_updates.sql')), no = file.slice(0, 3), up = readFileSync(`supabase/migrations/${file}`, 'utf8')
const db = await PGlite.create({ extensions: EXTENSIONS }); await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name)), { skip: f => f === file }); if (rep.failures.length) throw new Error(rep.failures.map(f => f.file).join())
const def = async f => (await db.query(`select pg_get_functiondef('public.${f}'::regprocedure) d`)).rows[0].d.replaceAll('\r', '')
const now = {}; for (const f of FNS) now[f] = await def(f)
if (process.argv[2] && existsSync(process.argv[2])) { const live = JSON.parse(readFileSync(process.argv[2], 'utf8')); for (const f of FNS) console.log(f, createHash('md5').update(now[f]).digest('hex') === live[f] ? 'same as live' : 'DIFFERENT FROM LIVE') }
const NEW = [...up.matchAll(/create function public\.(\w+)\(([^)]*)\)/g)].map(m => `${m[1]}(${m[2].split(',').map(a => a.trim().split(/\s+/).slice(1).join(' ')).filter(Boolean).join(', ')})`)
writeFileSync(`supabase/undo/${no}_undo.sql`, `-- Undo for ${no} (P1245). Run whole. Put team-ai, recruit-path, athena and the site back first.
-- What people answered stays on their own record. Lost: which questions were open or answered. Questions to leaders start again by themselves.
begin;
drop trigger if exists team_own_settle on public.team_people;
${FNS.map(f => `${now[f].trimEnd()}\n;`).join('\n')}
drop table if exists public.team_own_asks;
${NEW.map(f => `drop function if exists public.${f};`).join('\n')}
delete from public.notification_pushes where notification_id in (select id from public.notifications where type in ('my_step', 'my_step_nudge', 'tracker_day'));
delete from public.notifications where type in ('my_step', 'my_step_nudge', 'tracker_day');
delete from public.notification_types where type in ('my_step', 'my_step_nudge', 'tracker_day');
update public.team_tracker_settings set rules = rules - 'own' where rules ? 'own';
alter table public.team_tracker_settings drop column if exists own_updates;
commit;
`)
const all = async () => (await db.query(`select 'f ' || p.oid::regprocedure || ' ' || md5(replace(p.prosrc, chr(13), '')) || coalesce(p.proacl::text, '') x from pg_proc p where pronamespace = 'public'::regnamespace
  union all select 'c ' || attrelid::regclass || '.' || attname from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and attnum > 0 and not attisdropped
  union all select 'g ' || tgrelid::regclass || '.' || tgname from pg_trigger where not tgisinternal union all select 'k ' || conrelid::regclass || conname from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'n ' || type from public.notification_types order by 1`)).rows.map(r => r.x)
const undo = readFileSync(`supabase/undo/${no}_undo.sql`, 'utf8'), a = await all(); await db.exec(up); const m = await all(); await db.exec(undo); const b = await all()
console.log(`${a.length} pieces; ${no} changed or added ${m.filter(x => !a.includes(x)).length}; after the undo ${a.join() === b.join() ? 'exactly as before' : `DIFFERENT: ${a.filter(x => !b.includes(x)).concat(b.filter(x => !a.includes(x))).slice(0, 8).join(' | ')}`}`)
await db.exec(up); console.log('and it goes back on cleanly'); process.exit(a.join() === b.join() ? 0 : 1)
