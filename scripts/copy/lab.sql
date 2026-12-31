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

-- A fingerprint of every table, column, rule, function, timer and the name of every stored secret. For a function, comments and spacing between
-- words don't count (an undo file often has the comments live lost), but everything inside quotes does.
create or replace function copy.shape_now() returns jsonb language sql stable set search_path = public, extensions as $$
  select (select jsonb_object_agg(kind || ' ' || name, md5(case kind when 'function' then regexp_replace(def, '(''(?:[^'']|'''')*'')|--[^\n]*|\s+', '\1', 'g') else def end)) from copy.shape)
      || (select coalesce(jsonb_object_agg('timer ' || coalesce(jobname, jobid::text), md5(schedule || command)), '{}') from cron.job)
      || (select coalesce(jsonb_object_agg('stored secret ' || name, ''), '{}') from vault.secrets where name is not null)
$$;
-- web calls made since a moment, by address. In a practice run they're only waiting in line, and the rollback throws them away.
create or replace function copy.calls_since(p_queue bigint, p_caught bigint) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(u || ' x' || n order by n desc, u), '[]') from (select split_part(url, '?', 1) u, count(*) n from net.http_request_queue where id > p_queue group by 1 union all select url, count(*) from copy.caught where id > p_caught group by 1) z
$$;

-- Every kind of person opens everything they can open without being asked for anything more: each table, and each read-only call. What they
-- got is kept as a fingerprint, or as the refusal. This replaces "check every account before and after" on live. A call that needs something
-- filled in isn't asked; practice names the changed ones so somebody looks.
-- p_only: ask just these again.
drop function if exists copy.answers();
create or replace function copy.answers(p_only text[] default null) returns jsonb language plpgsql set search_path = public, extensions as $$
declare p record; f record; v text; j jsonb := '{}'; part jsonb;
begin
  for p in select null::uuid id, 'a stranger' who, 'anon' as_role union all
           select x.id, split_part(x.email, '@', 1), case when x.role::text = 'recruit' then 'recruit' else 'authenticated' end from profiles x where x.email like '%@ohvara.internal' and x.email !~ '^(va2|test\.agent)@' order by 2 loop   -- one of each kind
    part := '{}';
    for f in select 'call ' || q.proname what, format('select md5(coalesce(string_agg(x::text, ''|''), '''')) from public.%I() x', q.proname) s from pg_proc q
              where q.pronamespace = 'public'::regnamespace and q.prokind = 'f' and q.pronargs = q.pronargdefaults and q.provolatile in ('s', 'i') and q.prorettype <> 'trigger'::regtype and has_function_privilege(p.as_role, q.oid, 'execute')
             union all
             -- only the columns this person may read: asking for the whole row would be refused, and a leak would hide behind the refusal
             select 'table ' || c.relname, format('select count(*) || '' rows '' || coalesce(md5(string_agg(x::text, ''|'' order by x::text)), '''') from (select %s from public.%I) x', g.cols, c.relname) from pg_class c
              cross join lateral (select string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and has_column_privilege(p.as_role, c.oid, a.attnum, 'select')) g
              where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v') and g.cols is not null loop
      if p_only is not null and not (p.who || ' > ' || f.what) = any (p_only) then continue; end if;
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

drop function if exists copy.differ(jsonb, jsonb);
create or replace function copy.differ(a jsonb, b jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(coalesce(x.key, y.key) order by coalesce(x.key, y.key)), '{}') from jsonb_each_text(a) x full join jsonb_each_text(b) y on y.key = x.key where x.value is distinct from y.value
$$;
create or replace function copy.words(p_keys text[], a jsonb, b jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(k || case when not jsonb_exists(a, k) then ' (new)' when not jsonb_exists(b, k) then ' (gone)' else '' end order by k), '[]') from unnest(p_keys) k
$$;
-- What changed in the answers. The ones that did are asked once more: an answer that changes by itself, because it holds a clock or a random
-- word, proves nothing and is left out.
create or replace function copy.answers_differ(a jsonb, b jsonb) returns text[] language plpgsql set search_path = public, extensions as $$
declare k text[] := copy.differ(a, b); again jsonb;
begin
  if cardinality(k) = 0 then return k; end if;
  again := copy.answers(k);
  return array(select x from unnest(k) x where (again -> x) is not distinct from (b -> x) order by x);
end $$;

-- One practice run: look, put the change in, look, take it out again with its undo file, look. Then everything is rolled back, so the copy
-- is left as it was whatever happened.
create or replace function copy.practice(p_sql text, p_undo text) returns jsonb language plpgsql set search_path = public, extensions as $$
declare s0 jsonb; s1 jsonb; w0 jsonb; w1 jsonb; a0 jsonb; a1 jsonb; r jsonb := '{}'; k text[]; q0 bigint; c0 bigint; t timestamptz; at text := 'looking before'; m text; c text;
begin
  -- After a few times the database may pick another plan for the same question, and a list without an order comes out in another order.
  -- That looked like something the undo had left behind (P1288). So it plans each one afresh.
  perform set_config('plan_cache_mode', 'force_custom_plan', true);
  begin
    s0 := copy.shape_now(); w0 := copy.rows_now(); a0 := copy.answers();
    q0 := (select coalesce(max(id), 0) from net.http_request_queue); c0 := (select coalesce(max(id), 0) from copy.caught);
    at := 'putting it in'; t := clock_timestamp(); execute p_sql; set constraints all immediate;
    r := jsonb_build_object('ms', round(extract(epoch from clock_timestamp() - t) * 1000), 'asked', (select count(*) from jsonb_object_keys(a0)));
    at := 'looking after'; s1 := copy.shape_now(); w1 := copy.rows_now(); a1 := copy.answers();
    k := copy.differ(s0, s1);
    r := r || jsonb_build_object('calls', copy.calls_since(q0, c0), 'untried', (select coalesce(jsonb_agg(p.proname order by p.proname), '[]') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.pronargs > p.pronargdefaults
      and 'function ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' = any (k) and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))));
    r := r || jsonb_build_object('shape', copy.words(k, s0, s1), 'rows', copy.words(copy.differ(w0, w1), w0, w1), 'answers', copy.words(copy.answers_differ(a0, a1), a0, a1));
    if p_undo is not null then
      at := 'taking it out'; t := clock_timestamp(); execute p_undo; set constraints all immediate; r := r || jsonb_build_object('undo_ms', round(extract(epoch from clock_timestamp() - t) * 1000));
      at := 'looking after the undo'; s1 := copy.shape_now(); w1 := copy.rows_now(); a1 := copy.answers();
      r := r || jsonb_build_object('undone', jsonb_build_object('shape', copy.words(copy.differ(s0, s1), s0, s1), 'rows', copy.words(copy.differ(w0, w1), w0, w1), 'answers', copy.words(copy.answers_differ(a0, a1), a0, a1)));
    end if;
    raise exception using errcode = 'CP001', message = 'back to how it was';
  exception when sqlstate 'CP001' then return r;
    when query_canceled then raise;
    when others then get stacked diagnostics m = message_text, c = pg_exception_context; return jsonb_build_object('failed', at, 'why', m, 'where', left(c, 600));
  end;
end $$;
revoke all on all functions in schema copy from public, anon, authenticated;
