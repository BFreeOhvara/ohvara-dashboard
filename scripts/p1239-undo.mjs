// P1239 — writes supabase/undo/<n>_undo.sql from the migration, so both name the same functions and words.   node scripts/p1239-undo.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const f = readdirSync('supabase/migrations').find(x => /p1239/.test(x)), s = readFileSync(`supabase/migrations/${f}`, 'utf8'), n = f.slice(0, 3)
const patch = /do \$do\$\ndeclare d text[\s\S]*?end \$do\$;/.exec(s)[0].replace("raise exception 'P1239: %", "raise exception 'P1239 undo: %").replaceAll('c[i + 1]', 'c[@]').replaceAll('c[i + 2]', 'c[i + 1]').replaceAll('c[@]', 'c[i + 2]')
writeFileSync(`supabase/undo/${n}_undo.sql`, `-- Undo for ${n} (P1239). The forms go away: who said yes, a leader's answers, what was sent and when. Confirmation pictures stay in people's files as "Other",
-- and every tick on the Tracker stays. Turning it off for a team (form_teams.is_on) keeps everything and is the first thing to try.
begin;
${patch}
do $$ declare f text; begin for f in select oid::regprocedure::text from pg_proc where pronamespace = 'public'::regnamespace and proname like 'forms\\_%' loop execute 'drop function ' || f; end loop; end $$;
drop table public.form_links, public.form_jobs, public.form_facts, public.form_oks, public.form_teams;
update public.team_path_files set kind = 'Other' where kind = 'Form confirmation';
alter table public.team_path_files drop constraint team_path_files_kind_check;
alter table public.team_path_files add constraint team_path_files_kind_check check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate', 'Other'));
delete from public.notifications where type = 'form_check';
delete from public.notification_types where type = 'form_check';
commit;
`)
