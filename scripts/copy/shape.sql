-- P1259: the shape of an Ohvara database. One row per object: kind, name, def. Reads the catalogs only, never a row of anyone's data.
-- Live and the copy both answer this same question, so a difference between the two answers is a real difference.
-- The project's own web address is written as <ref>, so it never counts as one.
with
ext as (select classid, objid from pg_depend where deptype = 'e'),
rel as (
  select c.*, c.relname::text as nm from pg_class c
  where c.relnamespace = 'public'::regnamespace and not exists (select 1 from ext e where e.classid = 'pg_class'::regclass and e.objid = c.oid)
),
fn as (
  select p.*, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as nm from pg_proc p
  where p.pronamespace = 'public'::regnamespace and not exists (select 1 from ext e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)
),
who as (select oid, rolname::text from pg_roles union all select 0, 'PUBLIC'),
shape(kind, name, def) as (
  select 'extension', extname::text, 'in ' || n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  union all
  select 'role', r.rolname::text, format('login %s inherit %s bypassrls %s createdb %s createrole %s limit %s | member of %s | members %s',
      r.rolcanlogin, r.rolinherit, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole, r.rolconnlimit,
      (select string_agg(distinct g.rolname::text, ',' order by g.rolname::text) from pg_auth_members m join pg_roles g on g.oid = m.roleid where m.member = r.oid and g.rolname !~ '^supabase'),
      (select string_agg(distinct g.rolname::text, ',' order by g.rolname::text) from pg_auth_members m join pg_roles g on g.oid = m.member where m.roleid = r.oid and g.rolname !~ '^supabase'))
    from pg_roles r where r.rolname !~ '^(pg_|cli_login|supabase|postgres$|dashboard_user$|pgbouncer$)'   -- Supabase's own staff differ from version to version
  union all
  select 'role setting', coalesce(r.rolname::text, 'everyone') || case when s.setdatabase <> 0 then ' in this database' else '' end || ': ' || split_part(c, '=', 1), substr(c, strpos(c, '=') + 1)
    from pg_db_role_setting s left join pg_roles r on r.oid = s.setrole cross join unnest(s.setconfig) c
    where s.setdatabase in (0, (select oid from pg_database where datname = current_database())) and coalesce(r.rolname, '') !~ '^(cli_login|supabase|postgres$)' and split_part(c, '=', 1) <> 'pgrst.db_schemas'
  union all
  select 'schema grant', n.nspname::text, (select string_agg(w.rolname || ':' || a.privilege_type || case when a.is_grantable then '*' else '' end, ' ' order by w.rolname, a.privilege_type) from aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a join who w on w.oid = a.grantee)
    from pg_namespace n where n.nspname = 'public'
  union all
  select 'enum', t.typname::text, (select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)
    from pg_type t where t.typtype = 'e' and t.typnamespace = 'public'::regnamespace
  union all
  select 'domain', t.typname::text, format_type(t.typbasetype, t.typtypmod) || case when t.typnotnull then ' not null' else '' end || coalesce(' default ' || t.typdefault, '') || coalesce((select string_agg(' ' || pg_get_constraintdef(k.oid), '' order by k.conname) from pg_constraint k where k.contypid = t.oid and k.contype = 'c'), '')
    from pg_type t where t.typtype = 'd' and t.typnamespace = 'public'::regnamespace
  union all
  select 'row type', c.nm, (select string_agg(quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)
    from rel c where c.relkind = 'c'
  union all
  select 'sequence', c.nm, format('as %s increment %s min %s max %s start %s cache %s%s | owned by %s', format_type(s.seqtypid, null), s.seqincrement, s.seqmin, s.seqmax, s.seqstart, s.seqcache, case when s.seqcycle then ' cycle' else '' end,
      (select d.refobjid::regclass::text || '.' || a.attname || case d.deptype when 'i' then ' (identity)' else '' end from pg_depend d join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')))
    from rel c join pg_sequence s on s.seqrelid = c.oid
  union all
  select 'table', c.nm, format('%s%s%s owner %s%s', case c.relpersistence when 'u' then 'unlogged ' else '' end, case when c.relrowsecurity then 'rls' else 'NO RLS' end, case when c.relforcerowsecurity then ' forced' else '' end, pg_get_userbyid(c.relowner), coalesce(' with ' || array_to_string(c.reloptions, ', '), '')) || case when c.relreplident = 'd' then '' else ' replica ' || c.relreplident::text end
    from rel c where c.relkind in ('r', 'p')
  union all
  select 'column', c.nm || '.' || a.attname, lpad((row_number() over (partition by c.oid order by a.attnum))::text, 3, '0') || ' ' || format_type(a.atttypid, a.atttypmod)
      || case when a.attcollation <> 0 and a.attcollation <> t.typcollation then ' collate ' || a.attcollation::regcollation::text else '' end
      || case when a.attgenerated = 's' then ' generated always as (' || pg_get_expr(d.adbin, d.adrelid) || ') stored' when a.attidentity = 'a' then ' generated always as identity' when a.attidentity = 'd' then ' generated by default as identity' when d.adbin is not null then ' default ' || pg_get_expr(d.adbin, d.adrelid) else '' end
      || case when a.attnotnull then ' not null' else '' end
    from rel c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped join pg_type t on t.oid = a.atttypid left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
    where c.relkind in ('r', 'p')
  union all
  select 'constraint', c.nm || '.' || k.conname, pg_get_constraintdef(k.oid)
    from rel c join pg_constraint k on k.conrelid = c.oid where k.contype in ('p', 'u', 'f', 'c', 'x')
  union all
  select 'index', i.relname::text, pg_get_indexdef(x.indexrelid) || case when x.indisvalid then '' else ' INVALID' end
    from rel c join pg_index x on x.indrelid = c.oid join pg_class i on i.oid = x.indexrelid where not exists (select 1 from pg_constraint k where k.conindid = x.indexrelid and k.contype in ('p', 'u', 'x'))
  union all
  select case c.relkind when 'v' then 'view' else 'saved view' end, c.nm, coalesce('with (' || array_to_string(c.reloptions, ', ') || ') ', '') || 'owner ' || pg_get_userbyid(c.relowner) || ' as' || chr(10) || pg_get_viewdef(c.oid)
    from rel c where c.relkind in ('v', 'm')
  union all
  select 'function', f.nm, case when f.prokind in ('f', 'p') then pg_get_functiondef(f.oid) else 'aggregate' end || chr(10) || '/* owner ' || pg_get_userbyid(f.proowner) || ' */' from fn f
  union all
  select 'trigger', c.relnamespace::regnamespace::text || '.' || c.relname || '.' || t.tgname, pg_get_triggerdef(t.oid) || case t.tgenabled when 'O' then '' else ' | state ' || t.tgenabled::text end
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
    where not t.tgisinternal and (c.relnamespace = 'public'::regnamespace or p.pronamespace = 'public'::regnamespace)
  union all
  select 'policy', c.relnamespace::regnamespace::text || '.' || c.relname || '.' || p.polname, format('%s for %s to %s using (%s) with check (%s)', case when p.polpermissive then 'permissive' else 'restrictive' end, p.polcmd,
      (select string_agg(w.rolname, ', ' order by w.rolname) from unnest(p.polroles) r join who w on w.oid = r), pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid))
    from pg_policy p join pg_class c on c.oid = p.polrelid
  union all
  select 'grant', case c.relkind when 'S' then 'sequence ' else '' end || c.nm, (select string_agg(w.rolname || ':' || a.privilege_type || case when a.is_grantable then '*' else '' end, ' ' order by w.rolname, a.privilege_type) from aclexplode(coalesce(c.relacl, acldefault(case c.relkind when 'S' then 's' else 'r' end::"char", c.relowner))) a join who w on w.oid = a.grantee)
    from rel c where c.relkind in ('r', 'p', 'v', 'm', 'S')
  union all
  select 'column grant', c.nm || '.' || t.attname, (select string_agg(w.rolname || ':' || a.privilege_type || case when a.is_grantable then '*' else '' end, ' ' order by w.rolname, a.privilege_type) from aclexplode(t.attacl) a join who w on w.oid = a.grantee)
    from rel c join pg_attribute t on t.attrelid = c.oid where t.attacl is not null and not t.attisdropped
  union all
  select 'function grant', f.nm, (select string_agg(w.rolname || ':' || a.privilege_type || case when a.is_grantable then '*' else '' end, ' ' order by w.rolname, a.privilege_type) from aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a join who w on w.oid = a.grantee) from fn f
  union all
  select 'default grant', pg_get_userbyid(d.defaclrole) || ' ' || coalesce(d.defaclnamespace::regnamespace::text, 'anywhere') || ' ' || d.defaclobjtype::text, (select string_agg(w.rolname || ':' || a.privilege_type || case when a.is_grantable then '*' else '' end, ' ' order by w.rolname, a.privilege_type) from aclexplode(d.defaclacl) a join who w on w.oid = a.grantee)
    from pg_default_acl d where d.defaclnamespace in (0, 'public'::regnamespace)
  union all
  select 'live updates', p.pubname || ' ' || n.nspname || '.' || c.relname, coalesce('columns ' || (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum = any (r.prattrs::int2[])), 'all columns') || coalesce(' where ' || pg_get_expr(r.prqual, r.prrelid), '')
    from pg_publication_rel r join pg_publication p on p.oid = r.prpubid join pg_class c on c.oid = r.prrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'
  union all
  select 'comment', d.classoid::regclass::text || ' ' || coalesce(c.nm, f.nm) || case when d.objsubid > 0 then '.' || (select attname from pg_attribute where attrelid = d.objoid and attnum = d.objsubid) else '' end, d.description
    from pg_description d left join rel c on d.classoid = 'pg_class'::regclass and c.oid = d.objoid left join fn f on d.classoid = 'pg_proc'::regclass and f.oid = d.objoid where coalesce(c.nm, f.nm) is not null
  union all
  select 'bucket', b.id, format('public %s, limit %s, types %s', b.public, b.file_size_limit, b.allowed_mime_types) from storage.buckets b
)
