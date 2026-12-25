-- 385: P1257 two people signing up at the same moment both get in.
-- Before: agent_code_make looked for a free code, but two sign-ups at once couldn't see each other's, so both picked the same one and the second
-- failed on profiles_agent_code_key ("duplicate key value"). Now sign-ups whose first name starts with the same three letters take turns: the next
-- one waits until the one before has saved, then sees its code and takes the next free one. The lock lets go by itself when that sign-up ends.
-- Who can run it, the trigger and every code already given stay as they are. Undo: supabase/undo/385_undo.sql.

create or replace function public.agent_code_make(p_name text, p_id uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  base text := upper(regexp_replace(coalesce(p_name, ''), '[^A-Za-z]', '', 'g'));
  c text;
  i int;
begin
  if char_length(base) >= 3 then
    -- P1257: every code from this name starts with its first three letters (DS-ROBE, DS-ROB2...), so the turn is on those.
    perform pg_advisory_xact_lock(hashtext('agent_code_make'), hashtext(left(base, 3)));
    c := 'DS-' || left(base, 4);
    if not exists (select 1 from profiles where agent_code = c and id <> p_id) then return c; end if;
    for i in 2..99 loop
      c := 'DS-' || left(base, 3) || i;
      if not exists (select 1 from profiles where agent_code = c and id <> p_id) then return c; end if;
    end loop;
  end if;
  loop
    c := 'DS-' || upper(substr(md5(p_id::text || clock_timestamp()::text || random()::text), 1, 4));
    exit when not exists (select 1 from profiles where agent_code = c and id <> p_id);
  end loop;
  return c;
end; $$;
