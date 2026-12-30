// P1260 — random made-up teams where people share phones, emails and first names, the way couples and families do. The list joins some of them. One
// person deletes their account. Nobody else may lose a portal, a file, an application or their place on the list, the team's total may not move, and nothing
// of the leaver may stay. Every oddity is compared with the same team WITHOUT the clean-up, so only what the clean-up causes is printed.
// Run it after changing account_people, team_people_sync or team_people_merge. In memory only, never live.
//   node scripts/p1260-fuzz.mjs [seed] [seconds]          several at once: a different seed each
//   node scripts/p1260-fuzz.mjs 1 1 <team number>         one team, step by step
import { readFileSync, readdirSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const [SEED, SECS, ONE] = [Number(process.argv[2] || 1), Number(process.argv[3] || 45), process.argv[4]]
const DIR = new URL('../supabase/migrations/', import.meta.url), FILE = readdirSync(DIR).find(f => f.endsWith('_p1260_delete_clears_all.sql')), MIG = readFileSync(new URL(FILE, DIR), 'utf8').replace(/\r/g, '')
const first = await PGlite.create({ extensions: EXTENSIONS }); await first.exec(SUPABASE_STANDIN)
const { failures } = await replay(first, new Set((await first.query('select name from pg_available_extensions')).rows.map(r => r.name)), { skip: f => f === FILE }); const blank = await first.dumpDataDir('none')
// what was built on top of the clean-up since then (P1289: these were left out without a word, so nothing newer was tested here)
const LATER = failures.map(f => readFileSync(new URL(f.file, DIR), 'utf8').replace(/\r/g, ''))
const fn = n => MIG.match(new RegExp('create function public\\.' + n + '\\([\\s\\S]*?\\n\\$\\$;', 'g')).join('\n')
let db
const make = async today => { db = await PGlite.create({ extensions: EXTENSIONS, loadDataDir: blank }); await db.exec('set search_path = "$user", public, extensions'); await db.exec(today ? fn('account_first') + fn('account_same') + `create function public.account_files(uuid) returns jsonb language sql as $$ select '[]'::jsonb $$;` : MIG); if (!today) for (const m of LATER) { await db.exec(m); await db.exec('set search_path = "$user", public, extensions') } await base(); return db }
const U = k => `a2600000-0000-4000-8000-0000000000${k}`, T = 'c2600000-0000-4000-8000-000000000001'
const q = async (s, p) => (await db.query(s, p)).rows, one = async (s, p) => Object.values((await q(s, p))[0] || {})[0]
const role = r => db.exec(r ? `select set_config('request.jwt.claims', '{"role":"service_role"}', false), set_config('role', 'service_role', false)` : `select set_config('role', 'postgres', false), set_config('request.jwt.claims', '', false)`)
const account = async (k, name, email, phone, job = 'agent') => {
  if (job === 'recruit') await q(`insert into pending_signups (email, role) values ($1, 'recruit')`, [email])
  await q(`insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', $2, $3, now(), $4, $5, now(), now())`, [U(k), job === 'recruit' ? 'recruit' : 'authenticated', email, JSON.stringify(job === 'recruit' ? {} : { provider: 'email', role: job }), JSON.stringify(job === 'recruit' ? {} : { full_name: name })])
  if (job !== 'recruit') await q('update profiles set full_name = $2, phone = $3 where id = $1', [U(k), name, phone])
}
const base = async () => {
await account('a1', 'Adria Minford', 'adria@x.example', null, 'admin'); await account('a2', 'Boris Secondadmin', 'boris@x.example', null, 'admin'); await account('b1', 'Olive Keeperson', 'olive@x.example', null)
await db.exec(`insert into app_settings (id) select 1 where not exists (select 1 from app_settings); insert into agent_team_settings (id) values (true) on conflict do nothing;
  insert into agent_teams (id, name, leader_id, created_by, kind, status, active, is_test) values ('${T}', 'Test Crew', '${U('b1')}', '${U('b1')}', 'house', 'active', true, true); select agent_team_put('${U('b1')}', '${T}', 'admin', null);
  insert into team_tracker_settings (team_id, paths_on) values ('${T}', true) on conflict (team_id) do update set paths_on = true; insert into team_ai (team_id, is_on, cfg) values ('${T}', true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true`)
if (process.env.ALL_ON && await one("select count(*)::int from information_schema.columns where column_name = 'delete_clears_all'")) await db.exec('update app_settings set delete_clears_all = true')
}

let state = 0; const rnd = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p
const FIRST = ['Ann', 'Bob', 'Mike', 'Michael', 'John', 'Johnny', 'Maria', 'Zed', 'Bea', 'Иван'], LAST = ['Carterly', 'Stoneham', 'Lopezza', 'Smithers', 'Smithers Jr', 'Quillan'], KINDS = ['agent', 'agent', 'recruit', 'applicant', 'listed', 'whatsapp']
let bad = {}; let worlds = 0, skipped = 0
const world = async id => {
  state = id * 7919 + 13; const log = [], say = x => log.push(x)
  const phones = [1, 2, 3].map(n => `+1214555${String(1000 + n)}`), emails = ['fam1@x.example', 'fam2@x.example'], used = new Set(), people = []
  const sync = async () => { await q('select team_people_sync($1)', [T]); say('sync') }
  await db.exec('begin')
  try {
    const n = 2 + Math.floor(rnd() * 4)
    for (let i = 0; i < n; i++) {
      const k = (16 + i).toString(16), kind = i === 0 ? pick(['agent', 'agent', 'recruit']) : pick(KINDS), name = `${pick(FIRST)} ${pick(LAST)}`, p = { i, k, kind, name, tag: `zz${k}tag`, phones: new Set(), emails: new Set() }
      const phone = chance(0.75) ? pick(phones) : `+1214556${2000 + i}`; let email = chance(0.45) ? pick(emails) : `own${k}@x.example`; if (['agent', 'recruit'].includes(kind) && used.has(email)) email = `own${k}@x.example`
      if (['agent', 'recruit'].includes(kind)) used.add(email); p.phones.add(phone); p.emails.add(email); say(`${kind} ${name} ${phone} ${email}`)
      if (kind === 'agent') {
        if (chance(0.3)) { const ln = chance(0.7) ? name : name.split(' ')[0], a1 = chance(0.7) ? phone : null, a2 = chance(0.5) ? email : null; if (!a1 && !a2) p.far = true; await q(`insert into team_people (team_id, name, phone, email, step, created_at) values ($1, $2, $3, $4, 'exam', now() - interval '9 days')`, [T, ln, a1, a2]); p.bare = true; say(`  on the leader's list before: ${ln}`); if (chance(0.6)) await sync() }
        if (chance(0.3)) { const ap = chance(0.5) ? email : `old${k}@x.example`; if (!used.has('app:' + ap)) { used.add('app:' + ap); const ap2 = chance(0.7) ? phone : `+1214557${3000 + i}`; p.far ||= ap !== email; p.oldApp = ap !== email && ap2; await q(`insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage, note) values ($1, $2, $3, $4, $5, 'TX', false, 'pending', 'studying', $6)`, [T, name.split(' ')[0], name.split(' ').slice(1).join(' '), ap, ap2, 'own ' + p.tag]); say(`  applied before with ${ap} ${ap2}`); if (chance(0.6)) await sync() } }
        await account(k, name, email, phone); await q('update profiles set npn = $2 where id = $1', [U(k), p.npn = `2099${k}77`])
        if (chance(0.4)) { try { await db.exec('savepoint c'); await q(`insert into deedstone_agent_lines (agent_id, call_phone) values ($1, $2) on conflict (agent_id) do update set call_phone = excluded.call_phone`, [U(k), phone]); say('  cell confirmed') } catch { await db.exec('rollback to c') } }
        await q(`select agent_team_put($1, $2, 'admin', null)`, [U(k), T]); if (chance(0.2)) { await q(`update agent_team_members set role = 'leader' where agent_id = $1`, [U(k)]); p.lead = true; say('  leader') }
      } else if (kind === 'recruit') {
        const pid = `d2600000-0000-4000-8000-0000000000${k}`; await q(`insert into team_people (id, team_id, name, step, phone, email) values ($1, $2, $3, 'studying', $4, $5)`, [pid, T, name, chance(0.8) ? phone : null, email])
        await q(`insert into team_path (person_id, team_id, token, email, info) values ($1, $2, encode(extensions.gen_random_bytes(32), 'hex'), $3, $4)`, [pid, T, email, JSON.stringify({ street: p.tag })]); await account(k, name, email, null, 'recruit'); await q('select recruit_account($1, $2)', [pid, U(k)])
        await q(`insert into team_path_files (person_id, kind, name, path, ready) values ($1, 'Certificate', $2, $3, true)`, [pid, p.tag, `${T}/${pid}/${p.tag}.pdf`]); await q(`insert into storage.objects (bucket_id, name) values ('recruit-files', $1)`, [`${T}/${pid}/${p.tag}.pdf`])
        if (i === 0 && chance(0.6)) {      // P1264: a second portal of the same person, with another email and maybe another first name. A leader joins the two
          const pid2 = `d2600000-0000-4000-8000-0000000001${k}`, two = p.two = { id: U('e0'), name: chance(0.4) ? name : `${pick(FIRST)} ${name.split(' ').slice(1).join(' ')}`, email: `two${k}@x.example`, tag: `zz2${k}tag` }, ph2 = chance(0.4) ? phone : `+1214558${4000 + i}`
          await q(`insert into team_people (id, team_id, name, step, phone, email) values ($1, $2, $3, 'studying', $4, $5)`, [pid2, T, two.name, chance(0.8) ? ph2 : null, two.email]); await q(`insert into team_path (person_id, team_id, token, email, info) values ($1, $2, encode(extensions.gen_random_bytes(32), 'hex'), $3, $4)`, [pid2, T, two.email, JSON.stringify({ street: two.tag })])
          await account('e0', two.name, two.email, null, 'recruit'); await q('select recruit_account($1, $2)', [pid2, two.id]); await q(`insert into team_path_files (person_id, kind, name, path, ready) values ($1, 'Certificate', $2, $3, true)`, [pid2, two.tag, `${T}/${pid2}/${two.tag}.pdf`]); await q(`insert into storage.objects (bucket_id, name) values ('recruit-files', $1), ('avatars', $2)`, [`${T}/${pid2}/${two.tag}.pdf`, `${two.id}/${two.tag}.jpg`])
          await q(`insert into account_devices (user_id, session_id, kind, label) values ($1, gen_random_uuid(), 'web', $2)`, [two.id, two.tag]); if (chance(0.5)) { two.app = pick(['pending', 'invited']); await q(`insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage, note) values ($1, $2, $3, $4, $5, 'TX', false, $6, 'studying', $7)`, [T, two.name.split(' ')[0], two.name.split(' ').slice(1).join(' '), two.email, chance(0.5) ? ph2 : `+1214559${5000 + i}`, two.app, two.tag]) }
          if (chance(0.7)) await sync(); if (chance(0.5)) await q(`insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values ($1, $2, 'wa2', $3) on conflict do nothing`, [T, `+1214558${4000 + i}`, two.name]); if (chance(0.6)) await sync()
          await q('update team_path set opened_at = now() where user_id = $1', [U(k)]); await q(`select team_people_merge((select person_id from team_path where user_id = $1), (select person_id from team_path where user_id = $2), true)`, [U(k), two.id]); two.joined = await one('select count(*)::int from team_path where user_id = $1 and was @> $2::jsonb', [U(k), JSON.stringify([{ user_id: two.id }])]); say(`  a second portal: ${two.name} ${ph2} ${two.email}${two.app ? ', applied (' + two.app + ')' : ''}, ${two.joined ? 'joined by a leader' : 'NOT joined'}`)
        }
        if (chance(0.45)) { try { await db.exec('savepoint r'); await role(true); await q('select recruit_to_agent($1, $2)', [pid, U('b1')]); await role(false); p.kind = 'agent'; p.portal = true; if (chance(0.7)) await q('update profiles set phone = $2 where id = $1', [U(k), phone]); await q('update profiles set npn = $2 where id = $1', [U(k), p.npn = `2099${k}77`]); say('  made an agent') } catch (e) { await db.exec('rollback to r'); await role(false); say('  not made an agent: ' + e.message.slice(0, 80)) } }
      } else if (kind === 'applicant') await q(`insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage, note) values ($1, $2, $3, $4, $5, 'TX', false, 'pending', 'studying', $6)`, [T, name.split(' ')[0], name.split(' ').slice(1).join(' '), p.appEmail = used.has('app:' + email) ? `own${k}@x.example` : email, phone, p.tag]).then(() => { used.add('app:' + p.appEmail); p.emails.add(p.appEmail) })
      else if (kind === 'listed') await q(`with l as (insert into team_people (team_id, name, phone, email, step) values ($1, $2, $3, $4, 'exam') returning id) insert into team_people_log (person_id, by_id, by_name, kind, text) select id, $5, 'Olive Keeperson', 'note', $6 from l`, [T, name, chance(0.8) ? phone : null, chance(0.6) ? email : null, U('b1'), `Said ${p.tag}`])
      else { if (await one('select count(*)::int from team_wa_senders where team_id = $1 and sender_key = $2', [T, phone])) { p.kind = 'none'; continue } await q(`insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values ($1, $2, $3, $4)`, [T, phone, name.split(' ')[0], p.real = chance(0.5) ? name : null]); p.ap = 1000 + i
        await q(`insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values ($1, 'whatsapp', $2, $3, $4, 'Americo', $5, now() - interval '2 days')`, [T, `m${k}`, phone, name.split(' ')[0], p.ap]); if (p.real) say('  real name set') }
      people.push(p); if (chance(0.6)) await sync()
    }
    for (const p of people.filter(p => p.kind === 'agent')) if (chance(0.3)) { const ph = pick(phones); await q('update profiles set phone = $2 where id = $1', [U(p.k), ph]); p.phones.add(ph); if (p.oldApp && p.oldApp !== ph) p.far = true; say(`${p.name} types ${ph}`); if (chance(0.7)) await sync() }
    for (const p of people.filter(p => p.kind === 'agent')) if (chance(0.25)) { const k = await one(`select sender_key from team_wa_senders where team_id = $1 and agent_id is null and sender_key not like 'gone:%' order by md5(sender_key) limit 1`, [T]).catch(() => null); if (k) { await q(`update team_wa_senders set agent_id = $2, linked_by = $3, linked_at = now() where team_id = $1 and sender_key = $4`, [T, U(p.k), U('b1'), k]); say(`${p.name} linked by hand to ${k}`) } }
    if (chance(0.9)) await sync()
    const L = people[0], others = people.slice(1), t0 = await one('select coalesce(sum(ap), 0)::text from team_deal_amounts($1)', [T])
    const same = async p => { const ph = [...p.phones].some(x => L.phones.has(x)), em = [...p.emails].some(x => L.emails.has(x)); return p.name === L.name || (ph && em) || ((ph || em) && await one('select account_same($1, $2)', [p.name, L.name])) }
    for (const p of others) { p.same = await same(p); for (const x of others) if (x !== p && !p.same && ([...p.phones].some(y => x.phones.has(y)) || [...p.emails].some(y => x.emails.has(y))) && await one('select account_same($1, $2)', [p.name, x.name])) p.same = true
      if (p.kind === 'recruit' || p.portal) p.was = JSON.stringify(await q(`select (select count(*) from team_path where user_id = $1)::int w, (select count(*) from team_path_files where name = $2)::int f`, [U(p.k), p.tag]))
      if (p.kind === 'applicant') p.was = JSON.stringify(await q(`select first_name, last_name, email, phone, status from team_applications where note = $1`, [p.tag]))
      if (p.kind === 'listed') p.line = (await q(`select p.id, p.name from team_people p join team_people_log l on l.person_id = p.id where l.text = $1`, [`Said ${p.tag}`]))[0] }
    const list = async w => { if (ONE) for (const r of await q(`select p.name, p.aliases, p.phone, p.email, p.out, p.sender_keys k, (select full_name from profiles where id = p.agent_id) acct, (select first_name || ' ' || last_name || ' ' || email from team_applications a where a.id = p.application_id) app, (select user_id from team_path w where w.person_id = p.id) portal, (select string_agg(text, ' | ') from team_people_log g where g.person_id = p.id) log from team_people p where team_id = $1 and name <> 'Olive Keeperson' order by created_at, id`, [T])) say(`   LIST ${w} ` + JSON.stringify(r)) }
    await list('before'); say(`-- ${L.name} (${L.kind}) deletes`)
    L.lost = (L.kind === 'recruit' || L.portal) && !await one('select count(*)::int from team_path where user_id = $1', [U(L.k)])
    // the application they sent with the other email got a line of its own, because nothing had tied it to them before the join: it may be somebody added again
    if (L.two) L.two.apart = await one('select count(*)::int from team_people p join team_applications a on a.id = p.application_id where a.email = $1 and p.id not in (select person_id from team_path where user_id = $2)', [L.two.email, U(L.k)])
    const files = JSON.stringify(await one('select account_files($1)', [U(L.k)])), oops = (w, x = '') => { (bad[w] ||= []).push(`${id} ${x}`) }
    for (const p of others) if ((p.kind === 'recruit' || p.portal) && files.includes(p.tag)) oops('file of somebody else on the list to remove', p.name)
    await role(true); let r; try { r = await one(`select ${L.kind === 'recruit' ? 'recruit_delete' : 'account_delete'}($1)`, [U(L.k)]) } catch (e) { await db.exec('rollback'); await role(false); oops('delete fails: ' + e.message.slice(0, 90)); return log }
    await role(false); await list('after'); await sync(); await sync(); await list('synced')
    for (const p of others) {
      if ((p.kind === 'recruit' || p.portal) && p.was !== JSON.stringify(await q(`select (select count(*) from team_path where user_id = $1)::int w, (select count(*) from team_path_files where name = $2)::int f`, [U(p.k), p.tag]))) oops('a recruit lost their portal or file', p.name)
      if (p.kind === 'recruit' && !await one(`select count(*)::int from team_people p join team_path w on w.person_id = p.id where w.user_id = $1 and p.out is null and p.name <> 'Deleted user'`, [U(p.k)])) oops('a recruit is off the list', p.name)
      if (p.kind === 'applicant') { if (p.same) skipped++; else if (p.was !== JSON.stringify(await q(`select first_name, last_name, email, phone, status from team_applications where note = $1`, [p.tag]))) oops('an application was changed', p.name); else if (!await one(`select count(*)::int from team_people p join team_applications a on a.id = p.application_id where a.note = $1 and p.out is null and p.name <> 'Deleted user'`, [p.tag])) oops('an applicant is off the list', p.name) }
      if (p.kind === 'agent' && !p.lead && !await one(`select count(*)::int from team_people where team_id = $1 and agent_id = $2 and out is null and name <> 'Deleted user'`, [T, U(p.k)])) oops('a teammate is off the list', p.name)
      if (p.kind === 'agent' && await one('select full_name from profiles where id = $1', [U(p.k)]) !== p.name) oops('a teammate lost their name', p.name)
      if (p.kind === 'listed' && p.line && p.line.name === p.name) { if (p.same) skipped++; else { const l = (await q(`select p.name, p.out from team_people p join team_people_log g on g.person_id = p.id where g.text = $1`, [`Said ${p.tag}`]))[0]; if (!l || l.out || (l.name !== p.name && !others.some(x => x.real === l.name))) oops('a person on the leader\'s list was changed', `${p.name} -> ${l?.name} ${l?.out}`) } }
    }
    if (t0 !== await one('select coalesce(sum(ap), 0)::text from team_deal_amounts($1)', [T])) oops('the team\'s total moved')
    if (await one(`select count(*)::int from team_people where team_id = $1 and name = 'Deleted user' and out is null`, [T])) oops('"Deleted user" on the list as if they were here')
    // nothing of the leaver's: their license number, and their sign-in email when nobody else uses it
    const email = [...L.emails][0], shared = others.some(p => p.emails.has(email)), re = [L.npn, shared ? null : email].filter(Boolean)
    for (const { t } of await q(`select c.oid::regclass::text t from pg_class c where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`)) for (const w of L.lost ? [] : re) if (await one(`select exists (select 1 from ${t} z where position($1 in z::text) > 0)`, [w])) { oops(`${w === L.npn ? 'license number' : 'email'} left in ${t}`); if (ONE) for (const r of await q(`select z::text x from ${t} z where position($1 in z::text) > 0`, [w])) say('   LEFT ' + r.x.slice(0, 700)) }
    if (L.kind === 'recruit' || L.portal) { if (await one(`select (select count(*) from team_path where user_id = $1)::int + (select count(*) from team_path_files where name = $2)::int`, [U(L.k), L.tag])) oops(L.lost ? 'known: the list had dropped their portal before' : 'their portal or file stayed'); if (L.portal && await one('select count(*)::int from team_people where position($1 in name) > 0 and out is null', [L.name]) && !others.some(p => p.name.includes(L.name) || L.name.includes(p.name))) oops('an ex-recruit is still on the list') }
    if (L.two?.joined && !L.lost) {
      const w2 = L.two; if (await one('select count(*)::int from profiles where id = $1 and deleted_at is null', [w2.id])) oops('second sign-in: its account stayed'); if (!files.includes(w2.tag + '.pdf') || !files.includes(w2.tag + '.jpg')) oops('second sign-in: a file of it stayed')
      const alone = L.kind === 'agent' && !others.some(p => p.name.includes(w2.name) || w2.name.includes(p.name))      // a recruit's name and application stay, as they're told
      for (const { t } of await q(`select c.oid::regclass::text t from pg_class c where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`)) for (const w of w2.apart ? [] : [w2.email, w2.tag, alone ? w2.name : null].filter(Boolean)) if (!(t === 'team_applications' && L.kind === 'recruit') && await one(`select exists (select 1 from ${t} z where position($1 in z::text) > 0)`, [w])) { oops(`second sign-in: ${w === w2.email ? 'email' : w === w2.tag ? 'what they typed' : 'name'} left in ${t}`); if (ONE) for (const r of await q(`select z::text x from ${t} z where position($1 in z::text) > 0`, [w])) say(`   LEFT ${t} ${r.x.slice(0, 420)}`) }
    }
    if (L.kind === 'agent' && !L.far && !others.some(p => p.name.includes(L.name) || L.name.includes(p.name))) {
      const go = await one(`select count(*)::int from team_people p join team_people_log l on l.person_id = p.id where l.text = 'An account matched to this person was deleted' and position($1 in p.name) > 0`, [L.name])
      for (const { t } of await q(`select c.oid::regclass::text t from pg_class c where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`)) if (await one(`select exists (select 1 from ${t} z where position($1 in z::text) > 0)`, [L.name])) { oops(go ? 'a line under their own name was let go' : `full name left in ${t}`); if (ONE) for (const r of await q(`select z::text x from ${t} z where position($1 in z::text) > 0`, [L.name])) say(`   LEFT ${t} ${r.x.slice(0, 420)}`) }
      if (await one("select count(*)::int from team_applications where note = $1 and first_name <> 'Deleted'", ['own ' + L.tag])) oops('their own application stayed')
    }
    worlds++
  } catch (e) { (bad['the script itself: ' + e.message.slice(0, 120)] ||= []).push(String(id)) }
  await db.exec('rollback').catch(() => {}); await role(false)
  return log
}
const mine = await make(false), today = await make(true)
const both = async id => { bad = {}; db = mine; const log = await world(id), a = bad; if (!Object.keys(a).length) return { log, a }; const n = worlds, k = skipped; bad = {}; db = today; await world(id); worlds = n; skipped = k; for (const w of Object.keys(bad)) if (!/left in|let go|stayed|still on/.test(w)) delete a[w]; return { log, a } }
if (ONE) { const { log, a } = await both(Number(ONE)); console.log(log.join('\n')); console.log(a) }
else { const all = {}, end = Date.now() + SECS * 1000; for (let i = SEED * 100000; Date.now() < end; i++) for (const [w, l] of Object.entries((await both(i)).a)) (all[w] ||= []).push(...l)
  console.log(`${worlds} teams, ${skipped} skipped as the same person`); for (const [w, l] of Object.entries(all)) console.log(`${l.length} x ${w}: ${l.slice(0, 5).join(' | ')}`) }
process.exit(0)
