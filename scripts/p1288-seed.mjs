// P1288 — a made-up team with everything on, for walking the portal on the TEST COPY as a look-only account next to a leader.
//   node scripts/p1288-seed.mjs            makes it        node scripts/p1288-seed.mjs clean      takes it away again
// Every name, client, rate and amount is made up. The team is the oldest one on the copy while this runs, so it's "our team" there.
import { change, keys, onlyOnCopy } from './copy/db.mjs'
import { pathToFileURL } from 'node:url'

export const id = x => `e1288099-0000-4000-8000-0000000000${x}`, T = id('99')
export const U = { boss: id('01'), lead: id('02'), co: id('03'), ana: id('04'), ben: id('05'), cy: id('06'), dee: id('07'), rec: id('08'), solo: id('09'), look: 'c0c0c0c0-0000-4000-8000-000000000013' }
export const NAME = { boss: 'Bo Owner', lead: 'Nora Lead', co: 'Wilmer Colead', ana: 'Ana Agent', ben: 'Ben Mate', cy: 'Cy Seller', dee: 'Dee Newer', rec: 'Rae Recruit', solo: 'Sol Alone', look: 'Sky Monroe' }
export const mail = w => (w === 'look' ? 'looks@ohvara.internal' : `p1288-99-${w}@example.com`)
export const SECRET = 'Zanzibar'   // in everything that's the leader's own: a lead, a client, a message, a talk with Athena, a payment

export const CLEAN = `alter table profiles disable trigger user; update profiles set is_owner = false where id = '${U.boss}'; alter table profiles enable trigger user;
  do $c$ declare r record; ids uuid[] := array(select id from profiles where email like 'p1288-99-%' or email = '${mail('look')}'); begin   -- what isn't taken along when an account goes
    for r in select c.conrelid::regclass t, a.attname col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_class k on k.oid = c.conrelid and k.relnamespace = 'public'::regnamespace
              where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) and c.confdeltype in ('a', 'r') loop
      execute format('alter table %s disable trigger user', r.t); execute format('delete from %s where %I = any ($1)', r.t, r.col) using ids; execute format('alter table %s enable trigger user', r.t);
    end loop; end $c$;
  delete from agent_teams where id = '${T}'; delete from auth.users where email like 'p1288-99-%' or email = '${mail('look')}'; delete from pending_signups where email like 'p1288-99-%' or email = '${mail('look')}';
  delete from pay_rates where source = 'p1288'; delete from pay_carriers where name in ('Acorn Life', 'Cedar'); select 1 as done`

const people = Object.keys(U).map(w => `select copy.person('${U[w]}', '${mail(w)}', '${NAME[w]}', '${w === 'boss' ? 'admin' : w === 'rec' ? 'recruit' : 'agent'}'${w === 'look' ? ', true, true' : ''})`).join(';\n')
const row = (p, k, cls, word, ap, car, sold, x = {}) => `jsonb_build_object('p', ${p}, 'row', jsonb_build_object('key', '${k}', 'num', '${k}', 'first', '${x.first || 'Client'}', 'last1', 'Q', 'cls', '${cls}', 'word', '${word}', 'ap', ${ap}, 'car', '${car}', 'st', 'TX', 'rep', door_today() - ${sold}${x.at === undefined ? '' : `, 'at', door_today() - ${x.at}`}))`
const tp = w => `(select id from team_people where team_id = '${T}' and agent_id = '${U[w]}' limit 1)`
const run = (n, kind, ago, items) => `insert into door_runs (id, team_id, kind, run, day, got, items, status, at) values ('${id(n)}', '${T}', '${kind}', 'walk-${n}', door_today() - ${ago}, 1, jsonb_build_array(${items.join(', ')}), 'waiting', now() - make_interval(days => ${ago})); perform door_save('${id(n)}');`

export const MAKE = `${people};
  alter table profiles disable trigger user; update profiles set is_owner = true, also_writes_business = true where id = '${U.boss}'; alter table profiles enable trigger user;
  insert into agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values ('${T}', 'Cedar House', '${U.lead}', '${U.lead}', 'house', 'active', true, '2020-01-01');
  insert into door_teams (team_id, is_on) values ('${T}', true) on conflict (team_id) do update set is_on = true;
  select agent_team_put('${U.lead}', '${T}', 'leader', '${U.lead}'); ${['co', 'ana', 'ben', 'cy', 'dee'].map(w => `select agent_team_put('${U[w]}', '${T}', 'admin', '${U.lead}')`).join('; ')};
  update agent_team_members set role = 'leader' where team_id = '${T}' and agent_id in ('${U.lead}', '${U.co}');
  -- the agents list: the test team's made-up people, and the ones with an account
  insert into team_people select (jsonb_populate_record(null::team_people, to_jsonb(p) || jsonb_build_object('id', gen_random_uuid(), 'team_id', '${T}', 'agent_id', null, 'application_id', null, 'sender_keys', '[]'::jsonb, 'phone', copy.phone(7000 + n::int), 'email', null, 'npn', null,
    'handler', case when n % 3 = 0 then '${U.co}' when n % 3 = 1 then '${U.lead}' end))).* from (select p.*, row_number() over (order by name) n from team_people p where p.team_id = test_team_id() and p.agent_id is null and p.out is null) p;
  delete from team_people where team_id = '${T}' and agent_id is not null;
  insert into team_people (team_id, agent_id, name, step, step_at, npn, email, stats, handler) values ${['lead', 'co', 'ana', 'ben', 'cy', 'dee'].map((w, i) => `('${T}', '${U[w]}', '${NAME[w]}', '${w === 'dee' ? 'academy' : 'selling'}', now() - interval '${30 + i * 9} days', '4000000${i}', '${mail(w)}', null, '${i % 2 ? U.co : U.lead}')`).join(', ')};
  insert into team_people (id, team_id, name, step, step_at, email, phone, handler, dates) values ('${id('28')}', '${T}', '${NAME.rec}', 'studying', now() - interval '6 days', '${mail('rec')}', copy.phone(7100), '${U.lead}', jsonb_build_object('course_start', current_date - 6));
  insert into team_path (person_id, team_id, email, token, made_by, reminders) values ('${id('28')}', '${T}', '${mail('rec')}', encode(extensions.gen_random_bytes(32), 'hex'), '${U.lead}', false);
  select recruit_account('${id('28')}', '${U.rec}');
  insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, years, assigned_to, stage) values ('${id('31')}', '${T}', 'Pia', 'Applied', 'pia@example.com', copy.phone(7201), 'TX', false, 'new', null, 'new'), ('${id('32')}', '${T}', 'Quin', 'Called', 'quin@example.com', copy.phone(7202), 'FL', true, '1-2', '${U.lead}', 'contacted');
  insert into team_wa_senders (team_id, sender_key, wa_name) values ('${T}', '+15125557301', 'whats wanda');
  insert into team_wins (team_id, source_msg_id, sender_key, sender_name, ap, carrier, posted_at, agent_id) values ('${T}', 'p1288-1', '+15125557301', 'whats wanda', 1200, 'Aetna', now() - interval '2 hours', null), ('${T}', 'p1288-2', '+15125557301', 'whats wanda', 900, 'Aetna', now() - interval '3 days', null);
  insert into team_news (team_id, title, body, by_id, by_name, count_from) values ('${T}', 'Friday push', 'Two more each before the weekend', '${U.lead}', '${NAME.lead}', now() - interval '1 day');
  insert into policies (agent_id, client_first_name, client_last_name, client_phone, client_city, state, client_timezone, policy_sold_date, effective_date, monthly_premium, status, product_name, carrier_name, source, draft_day, fulfillment_assigned)
    select a, case when a = '${U.lead}' then '${SECRET}' else copy.first(c * 5) end, copy.last(c * 3), copy.phone(7400 + c), 'Austin', 'TX', 'America/Chicago', current_date - c * 3, current_date - c * 3, 60 + c * 9, 'In Effect', 'Whole Life', 'Americo', 'agent_added', 1 + c, false from unnest(array['${U.lead}', '${U.ana}', '${U.ben}', '${U.cy}']::uuid[]) a, generate_series(1, 6) c;
  -- the leader's own things. Nobody else may see any of them
  insert into leads (source, business_name, contact_name, phone, city, state, status, lead_type, inbound_stage, assigned_rep_id, delivered_at, from_sheet) select 'google_maps', '${SECRET} ' || g, '${SECRET} Lead ' || g, copy.phone(7500 + g), 'Austin', 'TX', 'New', 'general_life', 'new', '${U.lead}', now() - make_interval(days => g), true from generate_series(1, 4) g;
  insert into direct_messages (agent_id, peer_id, sender_id, sender_name, sender_role, body) values ('${U.ana}', '${U.lead}', '${U.lead}', '${NAME.lead}', 'agent', '${SECRET} secret message');
  insert into athena_messages (agent_id, role, text) values ('${U.lead}', 'you', '${SECRET} question for Athena'), ('${U.lead}', 'athena', '${SECRET} answer');
  insert into pay_carriers (name, also, need, self) values ('Acorn Life', '{}', 3, false), ('Cedar', '{}', 3, false) on conflict do nothing;
  insert into pay_rates (carrier, product, level, pct, from_day, source) select c, p, l, l * 0.9, '2020-01-01', 'p1288' from (values ('Acorn Life', 'Shelter Level'), ('Cedar', 'Cedar IUL Plus')) v(c, p), generate_series(50, 145, 5) l on conflict do nothing;
  do $walk$ begin
    ${run('41', 'policies', 9, [row(tp('ana'), 'AN-1', 'ok', 'EFF PAID', 1000, 'Americo', 100, { first: 'Paid' }), row(tp('ana'), 'AN-2', 'ok', 'EFF PAID', 1200, 'Americo', 40, { first: 'Later' }), row(tp('ana'), 'AN-3', 'underwriting', 'UW ACTION NEEDED', 700, 'Corebridge', 12, { first: 'Acty' }), row(tp('ben'), 'BE-1', 'missed', 'NSF', 800, 'Americo', 60, { first: 'Missy' }), row(tp('ben'), 'BE-2', 'ok', 'EFF PAID', 1500, 'Foresters', 130, { first: 'Kept' }), row(tp('lead'), 'NO-1', 'ok', 'EFF PAID', 2000, 'Americo', 100, { first: 'Good' }), row(tp('lead'), 'NO-2', 'missed', 'NSF', 640, 'Americo', 45, { first: 'Bounce' }), row(tp('cy'), 'CY-1', 'lapsed', 'EFF CANCELLED', 900, 'Americo', 210, { first: 'Gone' })])}
    ${run('42', 'policies', 0, [row(tp('ana'), 'AN-1', 'ok', 'EFF PAID', 1000, 'Americo', 100, { first: 'Paid' }), row(tp('ana'), 'AN-2', 'lapsed', 'Lapsed', 1200, 'Americo', 40, { first: 'Later' }), row(tp('ana'), 'AN-3', 'underwriting', 'UW ACTION NEEDED', 700, 'Corebridge', 12, { first: 'Acty' }), row(tp('ben'), 'BE-1', 'missed', 'NSF', 800, 'Americo', 60, { first: 'Missy' }), row(tp('ben'), 'BE-2', 'ok', 'EFF PAID', 1500, 'Foresters', 130, { first: 'Kept' }), row(tp('lead'), 'NO-1', 'ok', 'EFF PAID', 2000, 'Americo', 100, { first: 'Good' }), row(tp('lead'), 'NO-2', 'missed', 'NSF', 640, 'Americo', 45, { first: 'Bounce' }), row(tp('cy'), 'CY-1', 'lapsed', 'EFF CANCELLED', 900, 'Americo', 210, { first: 'Gone' }), row(tp('cy'), 'CY-2', 'declined', 'UW DECLINED', 600, 'Americo', 3, { first: 'Deck' })])}
    ${run('43', 'calls', 1, ['ana', 'ben', 'cy', 'lead'].map((w, i) => `jsonb_build_object('p', ${tp(w)}, 'row', jsonb_build_object('calls', jsonb_build_object('calls', ${40 + i * 7}, 'close', ${12 + i}, 'm3', ${81 + i * 3}, 'd30', ${93 - i * 4}, 'rcb', ${4.5 + i})))`))}
  end $walk$;
  insert into pay_people (agent_id, levels) values ('${U.boss}', jsonb_build_array(jsonb_build_object('from', current_date - 60, 'level', 120, 'program', null))), ('${U.lead}', jsonb_build_array(jsonb_build_object('from', current_date - 60, 'level', 95, 'program', null))) on conflict (agent_id) do update set levels = excluded.levels;
  insert into pay_policies (agent_id, team_id, key, num, first, last1, carrier, product, ap, draft_on, sold_on, word, cls) values ('${U.boss}', '${T}', 'OW-1', 'OW-1', 'Bossy', 'Q', 'Cedar', 'Cedar IUL Plus', 1000, current_date + 4, current_date - 3, 'EFF PAID', 'ok'), ('${U.boss}', '${T}', 'OW-2', 'OW-2', 'Owned', 'R', 'Acorn Life', 'Shelter Level', 1500, current_date - 9, current_date - 14, 'EFF PAID', 'ok'), ('${U.lead}', '${T}', 'NO-9', 'NO-9', '${SECRET}', 'Q', 'Cedar', 'Cedar IUL Plus', 1300, current_date + 5, current_date - 2, 'EFF PAID', 'ok');
  update pay_teams set real_seen = now() where team_id = '${T}';
  insert into pay_balances (agent_id, balance, reserve, debt) values ('${U.boss}', 310, 55, 0), ('${U.lead}', 777.77, 66.66, 0);
  insert into pay_slips (agent_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve) values ('${U.boss}', 'w1', current_date - 6, 'own', 'advance', 'OW-2', 'Acorn Life', 'Shelter Level', 1500, 810, 729, 81), ('${U.lead}', 'w2', current_date - 6, 'own', 'advance', 'NO-8', 'Acorn Life', '${SECRET}', 1000, 777.77, 700, 77.77);
  insert into athena_people (agent_id, is_on, team_id) values ('${U.look}', true, null), ('${U.co}', true, '${T}'), ('${U.lead}', true, '${T}') on conflict (agent_id) do update set is_on = true;
  insert into athena_messages (agent_id, role, text) values ('${U.look}', 'you', 'how is the team doing'); insert into athena_usage (agent_id, model, micros) values ('${U.look}', 'm', 4000); insert into agent_presence (agent_id, seen_at) values ('${U.look}', now()) on conflict (agent_id) do update set seen_at = now();
  select copy.looks('${U.look}'); select 1 as done`

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const k = await keys(); onlyOnCopy('This made-up team', k.url, k.service)
  await change(CLEAN); if (process.argv[2] === 'clean') console.log('Taken away again.')
  else { await change(MAKE); console.log((await change(`select (select count(*) from team_people where team_id = '${T}')::int people, (select agent_team_ours() = '${T}') ours, (select count(*) from save_policies where team_id = '${T}')::int saves, (select ghost_real_at is not null from profiles where id = '${U.look}') looks`))[0]) }
}
