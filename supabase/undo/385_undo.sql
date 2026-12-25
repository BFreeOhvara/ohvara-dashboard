-- Undo of 385 (P1257): agent_code_make exactly as 253 left it. Codes given in the meantime stay.
create or replace function public.agent_code_make(p_name text, p_id uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  base text := upper(regexp_replace(coalesce(p_name, ''), '[^A-Za-z]', '', 'g'));
  c text;
  i int;
begin
  if char_length(base) >= 3 then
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
