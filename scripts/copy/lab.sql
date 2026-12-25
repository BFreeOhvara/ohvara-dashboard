-- P1259: what `npm run copy -- practice` runs on. Lives in the copy's own corner; live never has it, so this can't be run there by mistake.
-- The shape view (copy.shape) is made from shape.sql just before this file.

-- The database can make web calls by itself. On the copy it may only call the copy's own functions; anything else is written in the caught list
-- and dropped before the sender sees it.
create or replace function copy.hold_request() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.url ~ '^https://vypxkgwhhhsfdyehubnm\.supabase\.co/' then return new; end if;
  insert into copy.caught (kind, sent_by, to_whom, said, method, url) values ('web call', 'the database', substring(new.url from '^\w+://([^/]+)'), left(convert_from(coalesce(new.body, ''), 'UTF8'), 4000), new.method::text, split_part(new.url, '?', 1));
  return null;
end $$;
do $$ begin if not exists (select 1 from pg_trigger where tgname = 'hold_request') then create trigger hold_request before insert on net.http_request_queue for each row execute function copy.hold_request(); end if; end $$;   -- it can be added but not taken off: Supabase owns that table

-- how many rows each table has, and a fingerprint of what's in them
create or replace function copy.rows_now() returns jsonb language plpgsql set search_path = '' as $$
declare r record; j jsonb := '{}'; v text;
begin
  for r in select c.relname::text t from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    execute format($q$select count(*) || ' rows ' || coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '') from public.%I x$q$, r.t) into v;
    j := j || jsonb_build_object(r.t, v);
  end loop;
  return j;
end $$;

-- a fingerprint of every table, column, rule and function; for a function, of its words without comments and spacing
create or replace function copy.shape_now() returns jsonb language sql stable set search_path = public, extensions as $$
  select jsonb_object_agg(kind || ' ' || name, md5(case kind when 'function' then regexp_replace(regexp_replace(def, '--[^\n]*', '', 'g'), '\s+', '', 'g') else def end)) from copy.shape
$$;

-- Every kind of person opens everything they can open without being asked for anything more: each table, and each read-only call. What they
-- got is kept as a fingerprint, or as the refusal. This replaces "check every account before and after" on live.
create or replace function copy.answers() returns jsonb language plpgsql set search_path = public, extensions as $$
declare p record; f record; v text; j jsonb := '{}'; part jsonb;
begin
  for p in select null::uuid id, 'a stranger' who, 'anon' as_role union all
           select x.id, split_part(x.email, '@', 1), case when x.role::text = 'recruit' then 'recruit' else 'authenticated' end from profiles x where x.email like '%@ohvara.internal' order by 2 loop
    part := '{}';
    for f in select 'call ' || q.proname what, format('select md5(coalesce(string_agg(x::text, ''|''), '''')) from public.%I() x', q.proname) s from pg_proc q
              where q.pronamespace = 'public'::regnamespace and q.prokind = 'f' and q.pronargs = q.pronargdefaults and q.provolatile in ('s', 'i') and q.prorettype <> 'trigger'::regtype and has_function_privilege(p.as_role, q.oid, 'execute')
             union all
             -- only the columns this person may read: asking for the whole row would be refused, and a leak would hide behind the refusal
             select 'table ' || c.relname, format('select count(*) || '' rows '' || coalesce(md5(string_agg(x::text, ''|'' order by x::text)), '''') from (select %s from public.%I) x', g.cols, c.relname) from pg_class c
              cross join lateral (select string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and has_column_privilege(p.as_role, c.oid, a.attnum, 'select')) g
              where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v') and g.cols is not null loop
      begin
        perform set_config('request.jwt.claims', case when p.id is null then '{"role":"anon"}' else json_build_object('sub', p.id, 'role', p.as_role)::text end, true), set_config('role', p.as_role, true);
        execute f.s into v;
      exception when query_canceled then raise; when others then v := 'refused ' || sqlstate; end;
      perform set_config('role', 'postgres', true);
      part := part || jsonb_build_object(p.who || ' > ' || f.what, v);
    end loop;
    j := j || part;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return j;
end $$;

create or replace function copy.differ(a jsonb, b jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(coalesce(x.key, y.key) || case when x.key is null then ' (new)' when y.key is null then ' (gone)' else '' end order by coalesce(x.key, y.key)), '[]')
    from jsonb_each_text(a) x full join jsonb_each_text(b) y on y.key = x.key where x.value is distinct from y.value
$$;

-- One practice run: look, put the change in, look, take it out again with its undo file, look. Then everything is rolled back, so the copy
-- is left as it was whatever happened.
create or replace function copy.practice(p_sql text, p_undo text) returns jsonb language plpgsql set search_path = public, extensions as $$
declare s0 jsonb; s1 jsonb; s2 jsonb; w0 jsonb; w1 jsonb; w2 jsonb; a0 jsonb; a1 jsonb; a2 jsonb; shaky jsonb; t timestamptz; ms int; undo_ms int; at text := 'looking before'; m text; c text;
begin
  begin
    s0 := copy.shape_now(); w0 := copy.rows_now(); a0 := copy.answers();
    shaky := copy.differ(a0, copy.answers());   -- answers that change by themselves (they hold a clock or a random word) prove nothing
    at := 'putting it in'; t := clock_timestamp(); execute p_sql; set constraints all immediate; ms := extract(milliseconds from clock_timestamp() - t)::int + 60000 * extract(minute from clock_timestamp() - t)::int;
    at := 'looking after'; s1 := copy.shape_now(); w1 := copy.rows_now(); a1 := copy.answers();
    if p_undo is not null then
      at := 'taking it out'; t := clock_timestamp(); execute p_undo; set constraints all immediate; undo_ms := extract(milliseconds from clock_timestamp() - t)::int;
      at := 'looking after the undo'; s2 := copy.shape_now(); w2 := copy.rows_now(); a2 := copy.answers();
    end if;
    raise exception using errcode = 'CP001', message = 'back to how it was';
  exception when sqlstate 'CP001' then null;
    when others then get stacked diagnostics m = message_text, c = pg_exception_context; return jsonb_build_object('failed', at, 'why', m, 'where', left(c, 600));
  end;
  return jsonb_build_object('ms', ms, 'undo_ms', undo_ms, 'shape', copy.differ(s0, s1), 'rows', copy.differ(w0, w1), 'answers', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(copy.differ(a0, a1)) x where not shaky @> jsonb_build_array(x)), 'asked', (select count(*) from jsonb_object_keys(a0)), 'shaky', jsonb_array_length(shaky),
    'undone', case when p_undo is null then null else jsonb_build_object('shape', copy.differ(s0, s2), 'rows', copy.differ(w0, w2), 'answers', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(copy.differ(a0, a2)) x where not shaky @> jsonb_build_array(x))) end);
end $$;
revoke all on function copy.hold_request(), copy.rows_now(), copy.shape_now(), copy.answers(), copy.practice(text, text), copy.differ(jsonb, jsonb) from public, anon, authenticated;
