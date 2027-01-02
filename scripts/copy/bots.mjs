// The made-up people the Grok bots look at on the test copy. A reset takes them away, `npm run copy -- bots` brings them back (again is fine: nothing comes twice).
// CC Test Agency gets 30 people from Eterna, 44 policies and 27 comp levels, through the copy's own door, the way Eterna Watcher sends them. Pay gets a made-up comp grid,
// it's on for Maple Street too, and agent1 there gets a level and three deals. Every name, client, rate and amount is made up.
import { change, keys, onlyOnCopy, q } from './db.mjs'
import { CAST, TEAM } from './people.mjs'

const MADE = 'made up for the bots', ADMIN = CAST.find(c => c[3] === 'admin')[0], FIRST = 'Abel Bea Dov Eli Fay Gale Hollis Ira Juno Kip Lou Mabel Nell Opal Pip Quill Rae Sol Tess Uma Vera Wes Yves Zane Alma Bram Cleo Dora Enzo Flor'.split(' ')
const LAST = 'Ashdown Birchby Cloverly Dunmore Elmcote Fernhill Goldwick Hazelby Ivydale Jadeford Kestrel Larkspur Mossley Nettleby Oakhurst Pinewell Quartzby Rosewick Sandelby Thistleton Umberly Violetby Willowby Yarrowby Amberton Brookmere Cedarby Dewhurst Eastwell Foxcroft'.split(' ')
const GRID = [['Americo', 'Made Up Whole Life', 1], ['Americo', 'Made Up Term', 0.9], ['Mutual of Omaha', 'Made Up Whole Life', 0.95], ['Mutual of Omaha', 'Made Up Term', 1.05], ['Foresters', 'Made Up Whole Life', 0.9], ['Foresters', 'Made Up Term', 0.8], ['Corebridge', 'Made Up Whole Life', 1], ['Corebridge', 'Made Up IUL', 0.85]]
// where the ones who aren't in yet are: the word, days in it, who invited them (Case Rivers is almost their leader's name, so Agents asks), and what Eterna wrote
const OPEN = [['Pending Agent Action', 2, 'Casey Rivers'], ['Pending Agent Action', 12, 'Casey Rivers'], ['Pending Agent Action', 5, 'Case Rivers'], ['DocuSign Sent to Agent', 3, 'Casey Rivers'], ['DocuSign Sent to Agent', 1, ''], ['DocuSign Signed', 4, 'Casey Rivers'],
  ['Needs Agent Correction', 1, 'Casey Rivers', 'The voided check is blurry. Please upload a new one.'], ['Needs Agent Correction', 6, 'Casey Rivers', 'The address on the license does not match the address on the form.'], ['Pending Admin Review', 2, 'Casey Rivers'], ['Pending Admin Review', 4, 'Somebody Unknown'], ['Awaiting Financial Info', 1, 'Casey Rivers'],
  ['Pending Agent Action', 45, 'Casey Rivers'], ['Pending Admin Review', 60, 'Casey Rivers']]

export async function bots() {
  const k = await keys(); onlyOnCopy('These made-up people', k.url, k.service)
  const [{ today }] = await change('select door_today()::text today'), us = back => { const d = new Date(Date.parse(`${today}T12:00:00Z`) - back * 86400e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}` }
  const people = FIRST.map((f, i) => ({ name: `${f} ${LAST[i]}`, npn: String(51000001 + i), email: `eterna-${i + 1}@example.com` })), inside = people.slice(OPEN.length)
  // both teams have Pay, the deal form and a comp grid; agent1 has a level and three deals
  await change(`insert into pay_teams (team_id, is_on) select id, true from agent_teams where name in ('CC Test Agency', 'Maple Street Agency') on conflict (team_id) do update set is_on = true;
    insert into deal_teams (team_id, form_on, form_at) select id, true, now() from agent_teams where name in ('CC Test Agency', 'Maple Street Agency') on conflict (team_id) do update set form_on = true, form_at = coalesce(deal_teams.form_at, now());
    insert into door_teams (team_id, is_on, oks) values (${q(TEAM)}, true, '{"contracting":3,"onboarding":3,"calls":3,"policies":3}') on conflict (team_id) do update set is_on = true, oks = excluded.oks;
    insert into save_teams (team_id, is_on) values (${q(TEAM)}, true) on conflict (team_id) do update set is_on = true;
    insert into pay_carriers (name, note) select distinct c, ${q(MADE)} from unnest(array[${GRID.map(g => q(g[0])).join(', ')}]) c on conflict (name) do nothing;
    delete from pay_rates where source = ${q(MADE)};
    ${GRID.map(([c, p, x]) => `insert into pay_rates (carrier, product, level, pct, from_day, source) select ${q(c)}, ${q(p)}, l, round(l * ${x}, 2), '2020-01-01', ${q(MADE)} from generate_series(50, 145, 5) l on conflict do nothing;`).join('\n    ')}
    insert into pay_rules (carrier, kind, val, from_day, source) select '*', r, v, '2020-01-01', ${q(MADE)} from (values ('advance', 75), ('reserve', 10), ('limit', 2000), ('lag', 2), ('bank', 1)) x (r, v) where not exists (select 1 from pay_rules z where z.carrier = '*' and z.product is null and z.kind = x.r);
    select 1 as done`)
  await change(`do $$ declare a uuid := (select id from profiles where email = 'agent1@example.com'); r record; begin
      perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true); perform my_pay_set('{"level": "90", "program": "Spark", "how": "advance"}');
      if not exists (select 1 from deals where agent_id = a) then for r in select * from (values ('Dora', 'Finchley', 'Americo', 'Made Up Whole Life', 1200, 3), ('Hugh', 'Larkin', 'Foresters', 'Made Up Term', 840, 9), ('Iris', 'Mapleton', 'Corebridge', 'Made Up IUL', 2400, 16)) v (f, l, c, p, ap, d) loop
        perform deal_submit(gen_random_uuid(), jsonb_build_object('first', r.f, 'last', r.l, 'carrier', r.c, 'product', r.p, 'ap', r.ap, 'approved', true, 'draft', (door_today() - r.d)::text, 'replaces', false)); end loop; end if; end $$; select 1 as done`)
  const { key } = (await change(`select set_config('request.jwt.claims', ${q(JSON.stringify({ sub: ADMIN, role: 'authenticated' }))}, false); select door_key_new(${q(TEAM)}) ->> 'key' as key`)).at(-1)
  const send = async (type, rows) => {
    const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type, run: `bots-${Date.now()}`, total: rows.length, rows }) }), b = await r.json().catch(() => ({}))
    if (r.status !== 200) throw new Error(`The door said no to ${type}: ${r.status} ${b.error || ''}`)
    console.log(`  ${type}, ${rows.length} rows: ${b.result || 'in'}`)
  }
  await send('onboarding', [...OPEN.map(([word, days, by, fix], i) => ({ 'Agent Name': people[i].name, NPN: people[i].npn, Email: people[i].email, Status: word, 'Days in Status': days, 'Last Updated': us(days), ...(by ? { Upline: by } : {}), ...(fix ? { Fix: fix } : {}) })),
    ...inside.map((p, i) => ({ 'Agent Name': p.name, NPN: p.npn, Email: p.email, Upline: 'Casey Rivers', Status: 'Onboarding Complete', 'Days in Status': 20 + i * 9, 'Last Updated': us(20 + i * 9) }))])
  await send('contracting', people.filter((_, i) => ![2, 4, 9].includes(i)).map((p, i) => ({ 'Agent Name': p.name, 'Agent NPN': p.npn, 'Program Type': ['Spark', 'Limitless', 'Spark+'][i % 3], 'Commission Tier': String(70 + (i % 8) * 5), 'Licensed States': ['TX', 'TX, FL', 'TX, FL, GA, OH, NC, AZ, TN, SC, LA, AR'][i % 3], 'Outside Carriers': String(i % 9 === 3 ? 2 : 0), ...(inside.includes(p) ? { Americo: 'Completed', 'Mutual of Omaha': i % 2 ? 'Completed' : 'Sent to Carrier', Foresters: 'Completed' } : {}) })))
  await send('policies', Array.from({ length: 44 }, (_, i) => { const p = inside[i % inside.length], [c, pr] = GRID[i % GRID.length]; return { STATUS: ['UW IN PROCESS', 'ISSUED', 'UW IN PROCESS', 'DECLINED', 'ISSUED'][i % 5], 'POLICY #': `BOT-${1001 + i}`, 'CLIENT NAME': `${FIRST[(i * 7) % 30]} ${LAST[(i * 11 + 3) % 30]}`, AGENT: p.name, NPN: p.npn, CARRIER: c, PRODUCT: pr, ST: ['TX', 'FL', 'GA'][i % 3], AP: `$${600 + (i * 137) % 1900}`, REPORTED: us((i * 3) % 50), 'Draft Date': us((i * 3) % 50 - 4) } }))
  const [n] = await change(`select (select count(*) from team_people where team_id = ${q(TEAM)})::int people, (select count(*) from save_policies where team_id = ${q(TEAM)})::int policies, (select count(*) from pay_persons x join team_people p on p.id = x.person_id where p.team_id = ${q(TEAM)})::int levels, (select count(*) from deals d join profiles a on a.id = d.agent_id where a.email = 'agent1@example.com')::int deals`)
  console.log(`CC Test Agency: ${n.people} people, ${n.policies} policies, ${n.levels} comp levels. agent1 on Maple Street: ${n.deals} deals.`)
}
