// P1259: live's on/off switches and numbers, so the copy behaves like live and not like the day each setting was invented. They come from the
// settings tables with a single row, and from the made-up test team's own row in each table that has one row per team. Only true/false,
// numbers and times are asked for, never a word, so nobody's name, number or key can come along.
import { COPY, LIVE, change, q, read } from './db.mjs'
import { column } from './ddl.mjs'
import { TEAM } from './people.mjs'

const PLAIN = /^(boolean|smallint|integer|bigint|numeric(\([\d,]+\))?|real|integer\[\]|smallint\[\]|time without time zone)$/

// Which tables and columns to ask for, worked out from the shape. Returns [{ t, cols, who }], who = null for a one-row table.
export function wanted(shape) {
  const cols = {}, perTeam = new Set()
  for (const r of shape) {
    const [t, ...rest] = r.name.split('.')
    if (r.kind === 'column') { const d = column(r.def); (cols[t] ??= {})[rest.join('.')] = d.made ? 'made by the database' : d.type } else if (r.kind === 'constraint' && r.def === 'PRIMARY KEY (team_id)') perTeam.add(t)
  }
  return Object.entries(cols).map(([t, c]) => ({
    t, cols: Object.keys(c).filter(k => k !== 'id' && PLAIN.test(c[k])),
    who: perTeam.has(t) ? 'team_id' : t === 'agent_teams' ? 'id' : /(_settings|_config|_rules)$/.test(t) && !Object.keys(c).some(k => /^(agent|team|profile|user|leader|va|person)_id$/.test(k)) ? null : undefined,
  })).filter(x => x.who !== undefined && x.cols.length)
}
const ask = list => list.map(({ t, cols, who }) => `select '${t}' as t, to_jsonb(y) as v from (select ${cols.map(c => `"${c}"`).join(', ')} from public."${t}" where ${who ? `"${who}" = '${TEAM}'` : `(select count(*) from public."${t}") = 1`}) y`).join(' union all ')

export const switchesOf = async (ref, shape) => (await read(ref, ask(wanted(shape)))).flatMap(({ t, v }) => Object.entries(v).map(([k, x]) => ({ kind: 'switch', name: `${t}.${k}`, def: JSON.stringify(x) })))

export async function takeSwitches(shape, { say = console.log } = {}) {
  const list = wanted(shape), rows = await read(LIVE, ask(list)), who = new Map(list.map(x => [x.t, x.who]))
  const [{ failed }] = await change(`set session_replication_role = replica; drop table if exists no_go; create temp table no_go (t text, why text);
    do $$ declare r record; cols text; made text; begin
      for r in select * from jsonb_to_recordset(${q(JSON.stringify(rows.map(x => ({ ...x, who: who.get(x.t) }))))}::jsonb) as x(t text, v jsonb, who text) loop begin
        select string_agg(quote_ident(k), ', ') into cols from jsonb_object_keys(r.v) k;
        if r.who = 'team_id' then   -- a word the table insists on is made up here, never taken from live
          made := (select 'insert into public.' || quote_ident(r.t) || ' (team_id' || coalesce(string_agg(', ' || quote_ident(a.attname), '' order by a.attnum), '') || ') values (' || quote_literal('${TEAM}')
              || coalesce(string_agg(', ' || case when a.atttypid = 'text'::regtype then quote_literal('Made up') when a.atttypid = 'jsonb'::regtype then quote_literal('{}') when a.atttypid = 'timestamptz'::regtype then 'now()' when a.atttypid = 'boolean'::regtype then 'false' else '0' end, '' order by a.attnum), '') || ') on conflict do nothing'
            from pg_attribute a where a.attrelid = ('public.' || quote_ident(r.t))::regclass and a.attnum > 0 and not a.attisdropped and a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attname <> 'team_id');
          execute made;
        end if;
        execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) %s', r.t, cols, cols, r.t, case when r.who is not null then format('where %I = %L', r.who, '${TEAM}') else 'where true' end) using r.v;
      exception when others then insert into no_go values (r.t, sqlerrm); end; end loop;
    end $$; reset session_replication_role; select coalesce(jsonb_agg(t || ': ' || why), '[]') as failed from no_go`)
  say(`Took live's switches: ${rows.length} settings tables, true/false and numbers only${failed.length ? `. Not taken: ${failed.join('; ')}` : ''}`)
}
