-- P1259: is everyone on the copy made up? Reads every row of every table and reports any phone number that isn't a 555-01xx one and any
-- email outside our made-up addresses. Any way of writing a number counts: +15125550100, 5125550100, (512) 555-0100, 512.555.0100. Ids and random codes are
-- taken out first: they hold ten digits in a row by chance.
create or replace function copy.not_made_up() returns table (place text, what text, times bigint) language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select n.nspname s, c.relname t from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth', 'storage', 'copy', 'cron', 'net') and (n.nspname, c.relname) not in (('copy', 'todo'), ('copy', 'tried'), ('auth', 'schema_migrations')) loop
    return query execute format($q$
      select %L, left(m[1], 6) || '...', count(*) from %I.%I x
        cross join lateral regexp_matches(regexp_replace(to_jsonb(x)::text, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|\m[0-9a-f]{20,}\M', '', 'gi'), '((?<![\d.-])(?:\+?1[-. ]?)?\(?[2-9]\d{2}\)?[-. ]?\d{3}[-. ]?\d{4}(?![\d-])|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)', 'g') m
       where regexp_replace(m[1], '\D', '', 'g') !~ '^1?[2-9]\d{2}55501\d{2}$' and m[1] !~* '(@example\.com|^robot\.[a-z]+\.[a-z]+@notices\.ohvara\.com|^(test\.agent|test-leader-2|admin|va2?|leader|full|empty|recruit|looks)@ohvara\.internal)$' group by 1, 2$q$, r.s || '.' || r.t, r.s, r.t);
  end loop;
end $$;
revoke all on function copy.not_made_up() from public, anon, authenticated;
