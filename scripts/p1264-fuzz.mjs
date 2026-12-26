// P1264 — random made-up teams where people share phones, emails and first names, the way couples and families do. The list syncs again and again,
// numbers get names and accounts, some type somebody else's name in their own portal, some sign up with a leader's link, a leader says "Same person" or
// "Two people", and some delete their account. Nothing anybody has may be lost, two people who are clearly two may never end up on one row by themselves,
// a second look at the list may not change it, and who deletes their account takes exactly what was theirs.
// Run it after changing team_people_match, team_people_merge or team_people_sync. In memory only, never live.
//   node scripts/p1264-fuzz.mjs [seed] [seconds]          several at once: a different seed each
//   node scripts/p1264-fuzz.mjs 1 1 <team number>         one team, step by step
//   OLD=1 node scripts/p1264-fuzz.mjs                     the same teams on the list as it was before P1264
import { readFileSync, readdirSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
const [SEED, SECS, ONE] = [Number(process.argv[2] || 1), Number(process.argv[3] || 45), process.argv[4]], OLD = !!process.env.OLD
const DIR = new URL('../supabase/migrations/', import.meta.url), FILE = readdirSync(DIR).find(f => /_p1264_/.test(f))
const db = await PGlite.create({ extensions: EXTENSIONS }); await db.exec(SUPABASE_STANDIN)
await replay(db, new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name)), { skip: f => OLD && (f === FILE || f > FILE) }); await db.exec('set search_path = "$user", public, extensions')
const U = k => `a2640000-0000-4000-8000-0000000000${k}`, T = 'c2640000-0000-4000-8000-000000000001', LEAD = U('01')
const q = async (s, p) => (await db.query(s, p)).rows, one = async (s, p) => Object.values((await q(s, p))[0] || {})[0]
const as = async (uid, role) => db.exec(`select set_config('request.jwt.claims', '${uid ? JSON.stringify({ sub: uid, role, session_id: uid }) : ''}', false), set_config('role', '${role || 'postgres'}', false)`)
const user = (id, email, role, name) => q(`insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, now(), $3, $4, now(), now())`, [id, email, JSON.stringify({ provider: 'email', role }), JSON.stringify(name ? { full_name: name } : {})])
await user(LEAD, 'lead@x.example', 'agent', 'Olive Keeperson')
await db.exec(`insert into agent_team_settings (id) values (true) on conflict do nothing; update agent_teams set active = false where kind = 'house';
  insert into agent_teams (id, name, leader_id, created_by, kind, status, active) values ('${T}', 'Crew', '${LEAD}', '${LEAD}', 'house', 'active', true); select agent_team_put('${LEAD}', '${T}', 'leader', null);
  insert into leader_links (slug, leader_id, team_id) values ('fuzz', '${LEAD}', '${T}') on conflict do nothing; insert into team_tracker_settings (team_id, paths_on) values ('${T}', true) on conflict (team_id) do update set paths_on = true; insert into team_ai (team_id, is_on, cfg) values ('${T}', true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true`)

let state = 0; const rnd = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p
const FIRST = ['Ann', 'Bob', 'Mike', 'Michael', 'Jon', 'Jonathan', 'Maria', 'Zed', 'Иван', 'Jean-Luc'], LAST = ['Carter', 'Carterly', 'Stone', 'Lopez', 'Lopez-Garcia', 'Smith', 'Smith Jr', 'O’Neil', ''], KINDS = ['agent', 'agent', 'recruit', 'recruit', 'recruit', 'applicant', 'listed', 'listed', 'whatsapp', 'whatsapp', 'link', 'again', 'again']

// ── what a careful person would say about two of them, written again here so it doesn't just repeat the database's own answer ──
const parts = n => { const w = n.normalize('NFD').toLowerCase().replace(/[^\p{L}\s-]/gu, '').trim().split(/\s+/).filter(Boolean), tail = ['jr', 'sr', 'ii', 'iii'].includes(w.at(-1)) ? w.pop() : ''; return { first: (w[0] || '').replace(/-/g, ''), last: w.slice(1).flatMap(x => x.split('-')), tail } }
const near = (a, b) => { if (a === b) return true; if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) }
const firsts = (a, b) => { const x = parts(a).first, y = parts(b).first; return a.trim().toLowerCase() === b.trim().toLowerCase() || (x.length > 1 && y.length > 1 && (x.startsWith(y) || y.startsWith(x))) }
const lasts = (a, b) => { const x = parts(a), y = parts(b); if (!x.last.length || !y.last.length) return null; if (x.tail !== y.tail) return false; return x.last.includes(y.last.at(-1)) || y.last.includes(x.last.at(-1)) || near(x.last.at(-1), y.last.at(-1)) }
const shares = (a, b, k) => [...a[k]].some(v => b[k].has(v))
const tie = (a, b) => { // why these two may be on one row, by any name they go by (a leader said that number is this account's: its name is theirs too)
  for (const n of [a.name, ...(a.also || [])]) for (const m of [b.name, ...(b.also || [])]) { const why = tieBy({ ...a, name: n }, { ...b, name: m }); if (why) return why }
  return null
}
const tieBy = (a, b) => {
  if (a.who === b.who || a.said?.has(b.i) || b.said?.has(a.i)) return 'same'
  if (a.name && b.name && a.name.toLowerCase() === b.name.toLowerCase()) return 'name'
  const x = parts(a.name), y = parts(b.name)
  if (firsts(a.name, b.name) && shares(a, b, 'npns')) return 'license'
  if (x.first === y.first && !(x.last.length && y.last.length && x.tail !== y.tail) && shares(a, b, 'emails')) return 'email'      // a couple (Jon, Jonathan) or a father and son can have one email too
  if (a.nick || b.nick) return shares(a, b, 'phones') ? 'number' : null
  // brothers' first names can start the same (Jon, Jonathan): by the phone alone it has to be the same one
  // somebody with an account or an open application who signs up again with the leader's link may use another email
  return shares(a, b, 'phones') && x.first === y.first && lasts(a.name, b.name) !== false && (!(a.emails.size && b.emails.size) || a.link || b.link) ? 'phone' : null
}

// what they type as their own name in their portal: often right, sometimes somebody else's
const wrote = (p, people) => { const n = chance(0.4) ? p.name : chance(0.6) && people.length ? pick(people).name : `${pick(FIRST)} ${pick(LAST)}`; return { first: n.split(' ')[0], last: n.split(' ').slice(1).join(' ') } }

let bad = {}, worlds = 0, joins = 0, told = 0, left = 0
const oops = (w, x) => { (bad[w] ||= []).push(x) }
async function world(id) {
  state = id * 7919 + 13; const log = [], say = x => log.push(x), phones = [1, 2, 3].map(n => `+1214555${1000 + n}`), shared = ['fam1@x.example', 'fam2@x.example'], used = new Set(), people = []
  const list = async () => JSON.stringify(await q(`select id, name, aliases, phone, email, npn, agent_id, application_id, sender_keys, not_same, (select user_id from team_path w where w.person_id = p.id) portal from team_people p where team_id = $1 order by id`, [T]))
  const rowOf = p => one(p.at, p.key)
  const kept = async when => { // everything they were given is still there, once
    const n = JSON.stringify(await q(`select (select count(*)::int from team_path where team_id = $1) portals, (select count(*)::int from team_path_files) files, (select count(*)::int from recruit_checkins) checkins, (select count(*)::int from recruit_links) links, (select count(*)::int from team_own_asks) own, (select count(*)::int from team_ai_asks) athena, (select count(*)::int from team_call_days) calls, (select count(*)::int from team_people_log where text like 'zz%') notes, (select count(*)::int from team_applications where team_id = $1) applied`, [T]))
    const want = JSON.stringify([{ portals: has.portals, files: has.files, checkins: has.portals, links: has.portals, own: has.rows, athena: has.rows, calls: has.rows, notes: has.rows, applied: has.applied }])
    if (n !== want) { oops('something was lost', `${id} ${when}`); say(`   HAS ${n}\n   HAD ${want}`) }
  }
  const has = { portals: 0, files: 0, rows: 0, applied: 0 }
  const sync = async () => { await q('select team_people_sync($1)', [T]); say('sync'); await kept('after a sync') }
  await db.exec('begin')
  try {
    const n = 2 + Math.floor(rnd() * 5)
    for (let i = 0; i < n; i++) {
      const k = (16 + i).toString(16), tag = `zz${k}tag`; let kind = pick(KINDS); const old = kind === 'again' && people.length ? pick(people) : null; if (kind === 'again') kind = old ? pick(['listed', 'applicant', 'recruit', 'link']) : 'listed'
      const name = old ? old.name : `${pick(FIRST)} ${pick(LAST)}`.trim(), phone = old && chance(0.7) ? [...old.phones][0] || pick(phones) : chance(0.75) ? pick(phones) : `+1214556${2000 + i}`; let email = old && chance(0.5) ? [...old.emails][0] || null : chance(0.4) ? pick(shared) : chance(0.5) ? `own${k}@x.example` : null
      const p = { i, k, kind, name, who: old ? old.who : i, phones: new Set(), emails: new Set(), npns: new Set(), tag }, pid = `d2640000-0000-4000-8000-0000000000${k}`
      const withPhone = chance(0.85), npn = chance(0.25) ? `20${pick([11, 22])}77` : null
      if (kind === 'listed' || kind === 'recruit') {
        if (kind === 'recruit' && (!email || used.has(email))) email = `own${k}@x.example`
        const onRow = kind === 'listed' ? email : chance(0.6) ? email : null
        await q(`insert into team_people (id, team_id, name, phone, email, npn, step, created_at) values ($1, $2, $3, $4, $5, $6, 'studying', now() - make_interval(hours => $7))`, [pid, T, name, withPhone ? phone : null, onRow, npn, 500 - i])
        await q(`insert into team_people_log (person_id, by_name, kind, text) values ($1, 'Olive Keeperson', 'step', 'Added at Studying'), ($1, 'Olive Keeperson', 'note', $2)`, [pid, tag]); if (withPhone) p.phones.add(phone); if (email && (onRow || kind === 'recruit')) p.emails.add(email); if (npn) p.npns.add(npn)
        await q(`insert into team_own_asks (person_id, ask_key, team_id, ask) values ($1, $2, $3, '{}')`, [pid, tag, T]); await q(`insert into team_ai_asks (team_id, ask_key, person_id, ask, asked_on) values ($1, $2, $3, '{}', current_date)`, [T, `${pid}|${tag}`, pid]); await q(`insert into team_call_days (person_id, day, mtd_calls) values ($1, date '2026-01-01' + $2::int, 5)`, [pid, i]); has.rows++
        p.at = 'select person_id from team_people_log where text = $1'; p.key = [tag]
        if (kind === 'recruit') {
          used.add(email); await q(`insert into team_path (person_id, team_id, token, email, info, sent_at) values ($1, $2, encode(extensions.gen_random_bytes(32), 'hex'), $3, $4, now())`, [pid, T, email, JSON.stringify({ street: tag, ...(chance(0.5) ? wrote(old || p, people) : null) })])
          await user(U(k), email, 'recruit'); await q('insert into auth.sessions (id, user_id) values ($1, $1)', [U(k)]); await q('select recruit_account($1, $2)', [pid, U(k)]); if (chance(0.7)) await q(`update team_path set opened_at = now() - interval '9 days', expires_at = now() + make_interval(days => $2) where person_id = $1`, [pid, 171 + i])
          await q(`insert into recruit_links (hash, person_id, how) values (recruit_hash($1), $2, 'mail')`, [tag, pid]); await q(`insert into recruit_checkins (person_id, on_day, said) values ($1, date '2026-01-01' + $2::int, 'finished')`, [pid, i]); await q(`insert into team_path_files (person_id, kind, name, path, ready) values ($1, 'Other', $2, $2, true)`, [pid, tag]); has.portals++; has.files++; p.portal = true; p.email = email
        }
      } else if (kind === 'applicant') {
        let em = email || `own${k}@x.example`; if (used.has(`app:${em}`)) em = `own${k}@x.example`; used.add(`app:${em}`); if (!parts(name).first) { p.kind = 'none'; continue }
        await q(`insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage, note) values ($1, $2, $3, $4, $5, 'TX', false, 'pending', 'studying', $6)`, [T, name.split(' ')[0], name.split(' ').slice(1).join(' ') || 'Solo', em, phone, tag]); has.applied++
        p.name = `${name.split(' ')[0]} ${name.split(' ').slice(1).join(' ') || 'Solo'}`; p.phones.add(phone); p.emails.add(em); p.at = 'select p.id from team_people p join team_applications a on a.id = p.application_id where a.note = $1'; p.key = [tag]
      } else if (kind === 'link') {
        const em = email || `own${k}@x.example`, [f, ...l] = name.split(' '), was = await one(`select coalesce(max(id), 0) from team_application_log where note like 'Signed up%'`), had = await one('select count(*)::int from team_applications where team_id = $1', [T])
        if (!parts(name).first) { p.kind = 'none'; continue }
        p.name = `${f} ${l.join(' ') || 'Solo'}`; const r = await one(`select leader_link_apply('fuzz', $1, $2, $3, $4, 'TX', false, 'new')`, [f, l.join(' ') || 'Solo', em, phone]); if (!r?.ok) oops('a sign-up was turned away', `${id} ${p.name}`)
        const row = (await q(`select p.id from team_application_log g join team_people p on p.application_id = g.application_id where g.id > $1 and g.note like 'Signed up%'`, [was]))[0]?.id || await one(`select person_id from team_people_log where text like 'Signed up%' order by id desc limit 1`)
        const now = await one('select count(*)::int from team_applications where team_id = $1', [T]); if (now < had || now > had + 1) oops('a sign-up made more than one application', String(id)); has.applied = now
        await q(`insert into team_people_log (person_id, by_name, kind, text) values ($1, 'x', 'note', $2)`, [row, `link ${tag}`]); p.link = true; used.add(`app:${em}`); p.phones.add(phone); p.emails.add(em); p.at = 'select person_id from team_people_log where text = $1'; p.key = [`link ${tag}`]
      } else if (kind === 'agent') {
        if (!email || used.has(email)) email = `own${k}@x.example`; used.add(email); await user(U(k), email, 'agent', name); await q('update profiles set full_name = $2, phone = $3, npn = $4 where id = $1', [U(k), name, withPhone ? phone : null, npn]); await q(`select agent_team_put($1, $2, 'admin', null)`, [U(k), T])
        if (withPhone) p.phones.add(phone); p.emails.add(email); if (npn) p.npns.add(npn); p.at = 'select id from team_people where agent_id = $1'; p.key = [U(k)]
      } else {
        if (await one('select count(*)::int from team_wa_senders where team_id = $1 and sender_key = $2', [T, phone])) { p.kind = 'none'; continue }
        const real = chance(0.5) ? name : null; p.nick = !real; await q('insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values ($1, $2, $3, $4)', [T, phone, real ? 'x' : name, real]); await q(`insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values ($1, 'whatsapp', $2, $3, 'x', 'Americo', $4, now() - interval '2 days')`, [T, `m${k}`, phone, 1000 + i])
        p.phones.add(phone); p.at = 'select id from team_people where $1 = any(sender_keys)'; p.key = [phone]
      }
      people.push(p); say(`${p.who === i ? '' : `(again: ${p.who}) `}${i} ${p.kind} "${p.name}" ${[...p.phones].join()} ${[...p.emails].join()} ${[...p.npns].join()}${p.nick ? ' nick' : ''}`)
      if (chance(0.55)) await sync()
      if (chance(0.15)) { const s = (await q(`select sender_key from team_wa_senders where team_id = $1 and real_name is null order by sender_key limit 1`, [T]))[0], w = s && people.find(x => x.kind === 'whatsapp' && x.phones.has(s.sender_key)); if (w) { const nm = chance(0.5) ? pick(people).name : `${pick(FIRST)} ${pick(LAST)}`.trim(); if (parts(nm).first) { await q('update team_wa_senders set real_name = $3 where team_id = $1 and sender_key = $2', [T, s.sender_key, nm]); w.named = nm; say(`   ${w.i}'s number is named "${nm}"`) } } }
      if (chance(0.12)) { const a = people.find(x => x.kind === 'agent'), w = people.find(x => x.kind === 'whatsapp'); if (a && w) { await q('update team_wa_senders set agent_id = $3, linked_by = $4 where team_id = $1 and sender_key = $2', [T, [...w.phones][0], U(a.k), LEAD]); (w.said ||= new Set()).add(a.i); w.linked = true; if (!w.nick) (a.also ||= []).push(w.name); say(`   ${w.i}'s number is ${a.i}'s account`) } }
      if (chance(0.12) && people.length > 1) { const [a, b] = [pick(people), pick(people)], [x, y] = [await rowOf(a), await rowOf(b)]; if (x && y && x !== y) { await as(LEAD, 'authenticated'); await q('select team_people_same($1, $2, false)', [x, y]).catch(() => {}); await as(); (a.not ||= new Set()).add(b.i); say(`   leader: ${a.i} and ${b.i} are two people`) } }
    }
    // what only names a row: her question's card in a leader's chat, and whose deals pay the leader an override
    const paid = new Map(); for (const p of people) { const r = await rowOf(p); if (r) paid.set(p, r) }
    await q('insert into pay_people (agent_id, over) values ($1, $2)', [LEAD, JSON.stringify(Object.fromEntries([...paid.values()].map((r, i) => [r, 1 + i % 7])))])
    await q(`insert into team_ai_messages (team_id, leader_id, role, cards) select $1, $2, 'athena', coalesce(jsonb_agg(jsonb_build_object('type', 'ask', 'ask_id', ask_key)), '[]') from team_ai_asks where team_id = $1`, [T, LEAD])
    const named = async when => {
      const over = await one('select over from pay_people where agent_id = $1', [LEAD]), rows = new Set((await q('select id from team_people where team_id = $1', [T])).map(r => r.id))
      for (const p of paid.keys()) { const r = await rowOf(p); if (r && !(r in over) && !p.named) { oops('a leader’s override was lost', `${id} ${when} ${p.name}`); say(`   no override on ${p.i} (${r}): ${JSON.stringify(over)}`) } }
      if (Object.keys(over).some(r => !rows.has(r))) oops('an override names a row that’s gone', `${id} ${when}`)
      if (await one(`select count(*)::int from team_ai_messages m, jsonb_array_elements(m.cards) c where m.team_id = $1 and not exists (select 1 from team_ai_asks a where a.team_id = $1 and a.ask_key = c ->> 'ask_id')`, [T])) oops('a question in the chat turned blank', `${id} ${when}`)
    }
    const deals = () => one('select coalesce(sum(ap), 0)::text from team_deal_amounts($1)', [T]), d0 = await deals()
    await sync(); await sync(); const a = await list(); await sync(); if (a !== await list()) { oops('a second look changed the list', String(id)); say(`   WAS ${a}\n   NOW ${await list()}`) }
    if (d0 !== await deals()) oops('the team’s deals moved', String(id))
    await named('after a sync')
    // who ended up together, and is there a reason for it?
    const rows = new Map(); for (const p of people) { p.row = await rowOf(p); if (!p.row) { if (!(p.kind === 'whatsapp')) { oops(`${p.kind} is not on the list`, `${id} ${p.name}`) } continue } rows.set(p.row, [...(rows.get(p.row) || []), p]) }
    for (const l of rows.values()) if (l.length > 1) {
      joins++; const seen = new Set([l[0]]); for (let grew = true; grew;) { grew = false; for (const p of l) if (!seen.has(p) && [...seen].some(s => tie(s, p) || p.named || s.named)) { seen.add(p); grew = true } }
      if (seen.size < l.length) { oops('two people on one row, for no reason', `${id} ${l.map(p => `${p.i}:${p.name}`).join(' + ')}`) }
      for (const x of l) for (const y of l) if (x.i < y.i && x.who !== y.who && x.not?.has(y.i) && l.length === 2) oops('a leader said two people', `${id} ${x.name} + ${y.name}`)
      if (l.filter(p => p.portal).length > 1) oops('two portals on one row', `${id}`)
    }
    // now a leader says two of them are one person
    if (!OLD) for (let turn = 0; turn < 2; turn++) {
      const r = await q(`select p.id, p.name, p.agent_id is not null acct, p.application_id is not null app, w.user_id, w.email, w.info ->> 'street' street from team_people p left join team_path w on w.person_id = p.id where p.team_id = $1 and p.name <> 'Olive Keeperson' order by md5(p.id::text || $2)`, [T, String(turn)]), x = r.find(v => v.user_id && !v.acct) || r[0], y = r.find(v => v.id !== x?.id && v.user_id && !(v.acct && x.acct)) || r.find(v => v.id !== x?.id && !(v.acct && x?.acct))
      if (!x || !y || (x.app && y.app)) break
      await as(LEAD, 'authenticated'); try { await q('select team_people_same($1, $2, true)', [x.id, y.id]) } catch (e) { oops(`Same person fails: ${e.message}`, String(id)); break } finally { await as() } told++; say(`leader: "${x.name}" is "${y.name}"`)
      if (x.user_id && y.user_id) { has.portals--; const w = (await q('select user_id, email, info, was from team_path where person_id = $1', [y.id]))[0], gone = w.user_id === x.user_id ? y : x
        if (!w || !JSON.stringify(w.was).includes(gone.street) || !w.info.street) oops('an answer from the other portal is gone', String(id))
        await as(gone.user_id, 'recruit'); const h = await one('select recruit_home()'); await as(); if (!h?.me?.none) oops('the other sign-in isn’t told', String(id)) }
      const c = await q(`select (select count(*)::int from team_path where team_id = $1) portals, (select count(*)::int from team_path_files) files, (select count(*)::int from recruit_checkins) checkins, (select count(*)::int from recruit_links where how = 'mail' and hash in (select recruit_hash(x) from unnest($2::text[]) x)) links`, [T, people.map(p => p.tag)])
      if (JSON.stringify(c[0]) !== JSON.stringify({ portals: has.portals, files: has.files, checkins: has.files, links: has.files })) { oops('something was lost when a leader joined two', String(id)); say(`   ${JSON.stringify(c[0])} ${JSON.stringify(has)}`) }
      for (const p of people.filter(p => p.portal)) { const s = (await one('select recruit_link_look($1)', [p.tag]))?.state; if (s === 'bad') oops('an old link is a dead end', `${id} ${p.name}`) }
      await q('select team_people_sync($1)', [T]); await named('after a leader joined two')
    }
    // and one or two of them delete their account: everything of theirs goes, wherever a join put it, and nothing of anybody else
    if (!OLD) for (let turn = 0; turn < 2; turn++) {
      const those = people.filter(p => p.portal && !p.gone), p = those.length && chance(0.8) ? pick(those) : null; if (!p) break
      const w = (await q('select user_id, was from team_path where user_id = $1 or was @> $2', [U(p.k), JSON.stringify([{ user_id: U(p.k) }])]))[0]; if (!w) break      // an account now
      const here = w.user_id === U(p.k), mates = those.filter(m => m !== p && (w.user_id === U(m.k) || JSON.stringify(w.was).includes(U(m.k)))), others = those.filter(m => m !== p && !mates.includes(m))
      const what = async () => await one(`select concat_ws(' ', (select string_agg(w::text, ' ') from team_path w where w.team_id = $1), (select string_agg(name, ' ') from team_path_files), (select string_agg('day' || (on_day - date '2026-01-01'), ' ') from recruit_checkins))`, [T])
      await q('select recruit_delete($1)', [U(p.k)]); p.gone = true; left++; const now = await what(), has_ = (m, x) => now.includes(m.tag) === x && new RegExp(`day${m.i}\\b`).test(now) === x; say(`${p.i} deletes the account${here ? ', the one in use' : mates.length ? `, the other one of ${mates.map(m => m.i)}` : ''}`)
      if (!has_(p, false)) { oops('something of a deleted account is still there', String(id)); say(`   ${now}`) }
      if (mates.some(m => !has_(m, !here)) || others.some(m => !has_(m, true))) { oops('a deleted account took somebody else’s', String(id)); say(`   ${now}`) }
      if (here) for (const m of mates) m.gone = true
      await q('select team_people_sync($1)', [T])
    }
    worlds++
  } catch (e) { oops('the script itself: ' + e.message.slice(0, 140), String(id)) }
  await db.exec('rollback').catch(() => {}); await as()
  return log
}
if (ONE) { console.log((await world(Number(ONE))).join('\n')); console.log(bad) }
else { const end = Date.now() + SECS * 1000; for (let i = SEED * 100000; Date.now() < end; i++) await world(i)
  console.log(`${OLD ? 'BEFORE P1264: ' : ''}${worlds} teams, ${joins} rows holding more than one, ${told} joined by a leader, ${left} accounts deleted`); for (const [w, l] of Object.entries(bad)) console.log(`${l.length} x ${w}: ${l.slice(0, 6).join(' | ')}`) }
process.exit(Object.keys(bad).length ? 1 : 0)
