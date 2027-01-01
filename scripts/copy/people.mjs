// P1259: fills the copy. Settings come from the past migrations in this repo, replayed in memory, never from live. Everyone is made up:
// emails end in example.com or ohvara.internal, and every phone number is a 555-01xx one, which nobody has.
import { readFileSync } from 'node:fs'
import { change, q } from './db.mjs'

export const TEAM = 'bd8e5c95-dbef-46df-bc48-4bafbb1ce654', AGENCY = 'c0c0c0c0-0000-4000-8000-0000000000a1'
// The people a test can sign in as. The second carries the same id as live's Casey, so a script works on both.
export const CAST = [
  ['3f2b2df7-40b1-4921-80e2-09981c819642', 'test.agent@ohvara.internal', 'Test Agent', 'agent', { test: true, demo: true }],   // leads CC Test Agency, sees sample info
  ['7e570000-0000-4000-8000-000000000002', 'test-leader-2@ohvara.internal', 'Casey Rivers', 'agent', { demo: true }],            // leads it too, sees the real pages
  ['c0c0c0c0-0000-4000-8000-000000000001', 'admin@ohvara.internal', 'Ada Admin', 'admin', {}],
  ['c0c0c0c0-0000-4000-8000-000000000002', 'va@ohvara.internal', 'Val Reyes', 'fulfillment', {}],
  ['c0c0c0c0-0000-4000-8000-000000000003', 'va2@ohvara.internal', 'Vic Lang', 'fulfillment', {}],
  ['c0c0c0c0-0000-4000-8000-000000000010', 'leader@ohvara.internal', 'Lena Marsh', 'agent', {}],                               // leads Maple Street, an everyday paying-style team
  ['c0c0c0c0-0000-4000-8000-000000000011', 'full@ohvara.internal', 'Felix Ward', 'agent', {}],                                 // lots of leads and clients
  ['c0c0c0c0-0000-4000-8000-000000000012', 'empty@ohvara.internal', 'Emery Stone', 'agent', {}],                               // nothing yet
  ['c0c0c0c0-0000-4000-8000-000000000013', 'looks@ohvara.internal', 'Sky Monroe', 'agent', { test: true, demo: true, looks: true }], // only looks (P1288): reads Maple Street the way its Team Leader does, and saves nothing
]
export const RECRUIT = 'recruit@ohvara.internal'   // Marcus Dunn on CC Test Agency, made together with that team because his account hangs on it

const PHONE = /(?<![\d-])(?:\+?1[-. ]?)?\(?[2-9]\d{2}\)?[-. ]?\d{3}[-. ]?\d{4}(?!\d)/g, MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
let n = 0
const seen = new Map(), swap = (v, make) => { if (!seen.has(v)) seen.set(v, make()); return seen.get(v) }
// Same look, nobody's number: (800) 432-9876 -> (800) 555-0142
export const madeUp = s => s.replace(PHONE, m => swap(m, () => { const d = `${m.replace(/\D/g, '').length === 11 ? '1' : ''}80055501${String(n++ % 100).padStart(2, '0')}`; let i = 0; return m.replace(/\d/g, () => d[i++]) })).replace(MAIL, m => swap(m, () => `someone${n++}@example.com`))

// Every settings row the migrations make. A row that mentions one of the accounts they once made for real people is left out.
export async function settings() {
  const { PGlite, EXTENSIONS, SUPABASE_STANDIN, replay } = await import('../run-sql-tests.mjs')
  const db = await PGlite.create({ extensions: EXTENSIONS })
  await db.exec(SUPABASE_STANDIN)
  await replay(db, new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name)))
  const all = async s => (await db.query(s)).rows
  const people = (await all('select id::text, email from public.profiles')).flatMap(p => [p.id, p.email])
  const out = {}
  for (const { t } of await all(`select c.relname as t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('profiles', 'admin_audit_log') order by 1`)) {
    const rows = (await all(`select to_jsonb(x)::text as j from public."${t}" x`)).map(r => r.j).filter(j => !people.some(p => p && j.includes(p)))
    if (rows.length) out[t] = rows.map(madeUp)
  }
  await db.close()
  return out
}

const load = (t, rows) => `
do $l$ declare cols text; begin
  select string_agg(quote_ident(a.attname), ', ') into cols from pg_attribute a where a.attrelid = 'public.${t}'::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and jsonb_exists(${q(rows[0])}::jsonb, a.attname);
  execute format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict do nothing', '${t}', cols, cols, '${t}') using ${q(`[${rows.join(',')}]`)}::jsonb;
end $l$;`

export async function fill({ rows = settings(), agents = 30, leads = 40, clients = 20, say = console.log } = {}) {
  const s = await rows, names = Object.keys(s)
  say(`Settings: ${names.length} tables, ${Object.values(s).flat().length} rows, all from the migrations in this repo`)
  let part = ''
  const send = async () => { if (part) await change(`set session_replication_role = replica; ${part}; reset session_replication_role`); part = '' }
  for (const t of names) for (let i = 0; i < s[t].length; i += 400) { const x = load(t, s[t].slice(i, i + 400)); if (part.length + x.length > 12e5) await send(); part += x }
  await send()
  // numbered tables carry on after the rows just put in
  await change(`do $$ declare r record; begin for r in select c.relname t, a.attname c from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and pg_get_serial_sequence(format('public.%I', c.relname), a.attname) is not null loop execute format('select setval(pg_get_serial_sequence(%L, %L), greatest((select max(%I) from public.%I), 1))', 'public.' || quote_ident(r.t), r.c, r.c, r.t); end loop; end $$;`)
  await change(readFileSync(new URL('./people.sql', import.meta.url), 'utf8') + `
    select copy.person(x.id, x.email, x.name, x.role, x.test, x.demo) from jsonb_to_recordset(${q(JSON.stringify(CAST.map(([id, email, name, role, f]) => ({ id, email, name, role, test: !!f.test, demo: !!f.demo }))))}::jsonb) as x(id uuid, email text, name text, role text, test boolean, demo boolean);`)
  await change(`select copy.test_team('${TEAM}'); select copy.agency('${AGENCY}', ${agents}, ${leads}, ${clients}); ${CAST.filter(c => c[4].looks).map(c => `select copy.looks('${c[0]}');`).join(' ')} update copy.about set filled_at = now(); update app_settings set licensed_ask = 'all';`)   // a word, so takeSwitches leaves it: live asks everybody who signs up if they're licensed (P1278)
}
