// P1289 — random made-up agencies in Eterna: people with the same name, couples with one email, license numbers that are missing on one page or come later, names
// Eterna writes another way, people a leader has already, people who left, who sign up, who are followed or taken off, runs that are undone. The pages are read again
// and again, and a leader answers what they're asked, truthfully. Every policy's AP says whose it is, so a mix-up can't hide.
// Some have another name on Policies than on Contracting, some type a license number nobody checked or haven't confirmed their email, and somebody with the sign-up link
// types an agent's name with that agent's number or email.
// Some delete their account again, and Eterna still has them.
// Never: two people on one row, a second row for somebody a number or an email proves, a policy lost, doubled or on somebody else, gone while Eterna shows it, or moved off its own row, the same question
// twice with nobody new, anything of Eterna's on the page of somebody who only typed a name and a number, a question, message or note about somebody nobody follows, somebody back who was taken off. In memory only, never live.
//   node scripts/p1289-fuzz.mjs [seed] [seconds]       several at once: a different seed each
//   node scripts/p1289-fuzz.mjs 1 1 <team number>      one team, step by step
import { handle } from '../supabase/functions/eterna-door/core.js'
import { keyOf } from '../src/lib/door1237.js'
import { sameInEterna } from '../src/lib/eterna1289.js'
import { teamPeople } from '../src/lib/team1244.js'
import { U, as, call, day, db, deps, likeLive, sql, today, us } from './p1284-kit.mjs'

const [SEED, SECS, ONE] = [Number(process.argv[2] || 1), Number(process.argv[3] || 40), process.argv[4]]
let state = 0; const rnd = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p, hex = (n, w) => n.toString(16).padStart(w, '0')
const FIRST = ['Abel', 'Bea', 'Cal', 'Dee', 'Eli', 'Fay', 'José', 'Mike', 'Michael', 'Jon', 'Jonathan', 'Ann', 'Anna', 'Zoë', 'Robert', 'Gale', 'Hollis', 'Ira', 'Juno', 'Kip', 'Lou', 'Mabel', 'Nell', 'Opal', '李', 'Иван']
const LAST = ['Carter', 'Carterly', 'Stone', 'Lopez', 'Lopez-Garcia', 'Smith', 'O’Neil', 'Vance', 'Quill', 'Umber', 'Ashdown', 'Birchby', 'Cloverly', 'Dunmore', 'Elmcote', 'Fernhill']
const oops = {}, many = {}, note = (what, where) => { many[what] = (many[what] || 0) + 1; (oops[what] = oops[what] || []).length < 4 && oops[what].push(where) }
const LOOK = ['notifications', 'team_ai_asks', 'team_own_asks', 'team_tracker_news', 'team_path', 'recruit_links', 'recruit_checkins'], WORDS = ['notifications']
const cols = (await sql(`select table_name t from information_schema.columns where table_schema = 'public' and column_name = 'person_id' and udt_name = 'uuid' and table_name in (select relname from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace)`)).map(x => x.t)
const MAY = ['save_policies', 'team_people_log', 'save_log', 'door_asks', 'door_calls', 'team_call_days']   // what Eterna says about them, and where it came from
let teams = 0, reads = 0, steps = 0, asked = 0, signs = 0, undone = 0, joined = 0, deleted = 0
await sql('insert into app_settings default values on conflict do nothing').catch(() => 0); await sql('update app_settings set delete_clears_all = true')   // as on live

async function world(w) {
  state = SEED * 100003 + w * 7919; const T = `f1289${hex(SEED % 4096, 3)}-${hex(w % 65536, 4)}-4000-8000-000000000001`, L = `f1289${hex(SEED % 4096, 3)}-${hex(w % 65536, 4)}-4000-8000-0000000000ff`, uid = i => `f1289${hex(SEED % 4096, 3)}-${hex(w % 65536, 4)}-4000-8000-0000000001${hex(i + 32 * (P[i]?.dels || 0), 2)}`, tag = `${SEED}.${w}`
  const say = (...a) => { if (ONE) console.log(...a) }, P = [], truth = new Map(), AP = new Map(), fakes = new Map(), told = new Map(); let ap = 200 + (w % 7), run = 0, answers = 0, saidAt = 0
  const keys = p => [p.en, p.pn || p.en].map(keyOf)
  const user = async (id, email, name, npn, { sure = true, checked = false } = {}) => { await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, email_confirmed_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now(), case when $4 then now() end)`, [id, email, JSON.stringify({ full_name: name }), sure]); await sql(`alter table profiles disable trigger user`); await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, full_name = $2, npn = $3, npn_status = $4 where id = $1`, [id, name, npn || null, checked ? 'verified' : 'unchecked']); await sql(`alter table profiles enable trigger user`) }
  await user(L, `lead${tag}@x.example`, 'Olive Keeperson'); await sql(`insert into agent_teams (id, name, leader_id, kind, status, active, created_at) values ($1, $2, $3, 'house', 'active', true, now())`, [T, `Crew ${tag}`, L]); await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'leader', 'admin')`, [T, L])
  await likeLive(T)   // every switch Saint Imperial has on
  await call(U.hal, 'door_set', T, true); const KEY = (await call(U.hal, 'door_key_new', T)).key; await sql(`update door_teams set oks = '{"contracting":3,"onboarding":3,"calls":3,"policies":3}' where team_id = $1`, [T])

  // ── who there is, and how Eterna and Ohvara each write them ──
  const n = 5 + Math.floor(rnd() * 12), used = new Set()
  const eternas = (f, l) => pick([`${f} ${l}`, `${f} ${l}`, `${f} ${l}`, `${f} ${l}`.toUpperCase(), `${f} Q ${l}`, `${f} ${l} Jr`, `${f} ${l}`.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), `${{ Mike: 'Michael', Jon: 'Jonathan' }[f] || f} ${l}`])
  for (let i = 0; i < n; i++) {
    let f, l; do { f = pick(FIRST); l = pick(LAST) } while (used.has(`${f} ${l}`)); used.add(`${f} ${l}`)
    const p = { i, f, l, nm: `${f} ${l}`, en: eternas(f, l), npn: String(26000000 + (w % 9000) * 1000 + SEED % 9 * 100 + i), mail: `p${tag}.${i}@x.example`, con: chance(0.85), onb: chance(0.6), cal: chance(0.4), pol: chance(0.45), noCon: chance(0.08), noOnb: chance(0.25), noMail: chance(0.1), bad: chance(0.08) }
    if (i && chance(0.1) && P.some(x => !x.twin)) { const o = pick(P.filter(x => !x.twin)); Object.assign(p, { f: o.f, l: o.l, nm: o.nm, en: o.en, twin: o }); o.twin = p; const one = chance(0.6) ? pick([o, p]) : null; for (const x of [o, p]) Object.assign(x, { con: true, pol: x === one, noCon: false, noOnb: false, pols: undefined, pn: undefined }) }          // the very same name, two people: only their numbers tell them apart
    else if (i && chance(0.1)) { const o = pick(P); if (o.f[0] !== f[0] && !o.twin && !o.pair) { p.mail = o.mail; p.pair = o; o.pair = p; if (chance(0.6) && !used.has(`${f} ${o.l}`)) { used.add(`${f} ${o.l}`); l = o.l; Object.assign(p, { l, nm: `${f} ${l}`, en: eternas(f, l) }) } } }              // a couple with one email
    if (!p.twin && P.some(x => keys(x).includes(keyOf(p.en)))) p.en = `${p.f} W ${p.l}`   // (one name by accident, and one of them without a number anywhere: nothing in Eterna tells them apart)
    if (!p.twin && chance(0.15)) p.pn = pick([`${p.f} ${pick(LAST)}`, `${p.f} Z ${p.l}`, p.nm]); if (p.pn && (keyOf(p.pn) === keyOf(p.en) || P.some(x => keys(x).includes(keyOf(p.pn))))) p.pn = undefined   // Policies writes them another way
    P.push(p)
  }
  // somebody Eterna shows on one page only, and nowhere else
  for (const p of P) if (!p.con && !p.onb && !p.cal && !p.pol) p.con = true
  for (const p of P) if (p.pn && P.some(x => x !== p && keys(x).includes(keyOf(p.pn)))) p.pn = undefined   // (two agents under one name on Policies: nothing there says which)
  const sayP = p => `${p.i} "${p.en}"${p.nm !== p.en ? ` (${p.nm})` : ''} ${p.npn}${p.twin ? ` twin of ${p.twin.i}` : ''}${p.pair ? ` couple with ${p.pair.i}` : ''}${p.bad ? ' INVALID' : ''} ${['con', 'onb', 'cal', 'pol'].filter(k => p[k]).join('+')}${p.noCon ? ' no-number-on-con' : ''}${p.noOnb ? ' no-number-on-onb' : ''}${p.pn ? ` on Policies "${p.pn}"` : ''}`
  const joins = async id => { await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'member', 'link')`, [T, id]); await sql(`insert into agent_team_log (team_id, agent_id, what) values ($1, $2, 'joined')`, [T, id]) }
  const nameOf = p => (chance(0.08) && !p.twin && !P.some(x => x !== p && x.f[0] === p.f[0]) ? `${p.f} Newlast` : chance(0.15) ? p.nm.toLowerCase() : chance(0.1) ? `${p.f} ${p.l} Sr`.replace(' Sr', '') : p.nm)
  for (const p of P) {   // who a leader has already
    const k = rnd(); if (k > 0.45) continue
    const npn = chance(0.5) ? p.npn : null, mail = chance(0.4) ? p.mail : null, how = { sure: chance(0.8), checked: chance(0.4) }
    if (k < 0.2) { const id = (await sql(`insert into team_people (team_id, name, step, npn, email) values ($1, $2, 'selling', $3, $4) returning id`, [T, nameOf(p), npn, mail]))[0].id; truth.set(id, p.i); p.had = id; p.how = 'row' }
    else if (k < 0.27) { const id = (await sql(`insert into team_people (team_id, name, step, npn, email, out, out_at) values ($1, $2, 'selling', $3, $4, 'left', now() - interval '20 days') returning id`, [T, nameOf(p), npn, mail]))[0].id; truth.set(id, p.i); p.had = id; p.how = 'left'; p.left = id }
    else { p.acc = uid(p.i); const by = chance(0.5) && !P.some(x => x.acc && x !== p && x.mail === p.mail) ? p.mail : `own${tag}.${p.i}@x.example`; p.open = !how.sure; p.checked = how.checked && !!npn; await user(p.acc, by, nameOf(p), npn, how); await joins(p.acc); p.how = 'acc' }
  }
  // somebody with the sign-up link, who types an agent's name with that agent's number, or with their email
  const fake = async () => { const p = pick(P.filter(x => !x.acc && !['row', 'left'].includes(x.how))); if (!p || fakes.size > 2) return;   // (somebody a leader wrote down themselves before Eterna: older rules)
    // P1300: on a leader's link on the website, as somebody who isn't licensed yet. Their page opens right there, and they type the number on it. No account, and nobody opened a link we sent
    if (chance(0.4)) { const nm = pick([p.nm, p.en, 'Zed Stranger']), num = chance(0.8) ? p.npn : null, mail = !num || chance(0.4) ? p.mail : `fake${tag}.r${fakes.size}@x.example`, id = (await sql(`insert into team_people (team_id, name, step, npn, email) values ($1, $2, 'studying', $3, $4) returning id`, [T, nm, num, mail]))[0].id
      await sql(`insert into team_path (person_id, team_id, token, email, unproven, auto_at, opened_at, info) values ($1, $2, encode(extensions.gen_random_bytes(32), 'hex'), $3, true, now(), now(), jsonb_strip_nulls(jsonb_build_object('npn', $4::text, 'email', $3::text)))`, [id, T, mail, num]); fakes.set(id, p); say(`  somebody who isn't ${p.en} fills in the website form as ${nm}${num ? ', and types that number' : ''}${mail === p.mail ? ', with their email' : ''}`); return }
    const id = `f1289${hex(SEED % 4096, 3)}-${hex(w % 65536, 4)}-4000-8000-0000000002${hex(fakes.size, 2)}`, mail = chance(0.5) && !P.some(x => x.acc && x.mail === p.mail) && ![...fakes.values()].includes(p); fakes.set(id, p); await user(id, mail ? p.mail : `fake${tag}.${fakes.size}@x.example`, pick([p.nm, p.en, 'Zed Stranger']), mail && chance(0.5) ? null : p.npn, { sure: !mail }); await joins(id); say(`  somebody who isn't ${p.en} signs up as them${mail ? ' with their email, not confirmed' : ''}`) }
  if (chance(0.3)) await fake()
  for (const p of P) say(`  ${sayP(p)}${p.how ? ` [${p.how}${p.acc ? `, account` : ''}]` : ''}`)

  // ── the pages ──
  const rowsOf = { contracting: () => P.filter(p => p.con && !p.away).map(p => ({ 'Agent Name': p.en, 'Agent NPN': p.noCon ? '' : p.npn, 'Program Type': 'Limitless', 'Commission Tier': '95', 'Licensed States': 'TX, FL', Americo: 'Completed' })),
    onboarding: () => P.filter(p => p.onb && !p.away).map(p => ({ 'Agent Name': p.en, NPN: p.noOnb ? '' : p.npn, Email: p.noMail ? '' : p.mail, Status: p.bad ? 'Invalid' : 'Onboarding Complete', 'Days in Status': 4, 'Last Updated': us(day(-90)) })),
    calls: () => P.filter(p => p.cal && !p.away && !(p.twin && p.i > p.twin.i)).map(p => ({ '#': 1, Agent: p.en, Comp: '110', Grade: 'B', 'Inbound calls': 40, Subs: 4, Closing: '10%', 'AP/Call': '$41.50', 'Hrs/wk': '22.5', '3-Mo Persist.': '81%' })),
    policies: () => P.filter(p => p.pol && !p.away).flatMap(p => (p.pols || []).map(x => ({ STATUS: x.st, 'POLICY #': x.num, 'CLIENT NAME': x.client, AGENT: p.pn || p.en, CARRIER: 'Acorn Life', PRODUCT: 'Term 20', ST: 'TX', AP: `$${x.ap}`, REPORTED: us(x.sold), 'Draft Date': us(x.sold) }))) }
  const sells = p => { const x = { ap: ++ap, num: `P${tag.replace('.', '')}-${ap}`, client: `Client${String.fromCharCode(65 + ap % 26)} Tester`, st: pick(['Active', 'UW IN PROCESS', 'Approved Not in Force', 'LAPSED - 12/4/2026']), sold: day(-Math.floor(rnd() * 80)) }; AP.set(x.ap, p.i); (p.pols = p.pols || []).push(x) }
  for (const p of P) if (p.pol) for (let k = 1 + Math.floor(rnd() * 3); k--;) sells(p)

  const people = () => sql('select * from team_people where team_id = $1 order by created_at, id', [T]), pols = () => sql('select id, person_id, num, ap::int ap, gone_on from save_policies where team_id = $1', [T])
  const sure = r => (!r.agent_id && !fakes.has(r.id)) || r.eterna_seen?.npn || P.some(p => p.acc === r.agent_id && p.checked)   // a number somebody with an account only typed proves nothing
  const evidence = (r, pl) => new Set([...(truth.has(r.id) ? [truth.get(r.id)] : []), ...(fakes.has(r.agent_id || r.id) ? [`somebody else (as ${fakes.get(r.agent_id || r.id).i})`] : []), ...(r.npn && sure(r) ? P.filter(p => p.npn === r.npn).map(p => p.i) : []), ...(r.agent_id ? P.filter(p => p.acc === r.agent_id).map(p => p.i) : []), ...pl.filter(x => x.person_id === r.id).map(x => AP.get(x.ap))])
  const bells = async () => (await sql(`select concat_ws(' ', title, detail, message) t from notifications where profile_id in (select agent_id from agent_team_members where team_id = $1) or profile_id = any ($2)`, [T, [U.hal, L]])).map(x => x.t)
  const core = async () => JSON.stringify([(await sql(`select to_jsonb(p) - 'eterna_seen' - 'updated_at' - 'imported_at' - 'eterna_as' - 'followed_at' - 'eterna_kept' x from team_people p where team_id = $1 order by id`, [T])).map(r => r.x), (await sql(`select to_jsonb(s) - 'updated_at' - 'moved_at' - 'told_at' - 'decide_at' x from save_policies s where team_id = $1 order by id`, [T])).map(r => r.x)])

  // ── what must hold after every step ──
  async function check(at) {
    const t = await call(L, 'team_tracker'), e = t.eterna, rows = await people(), pl = await pols(), asks = await sql(`select * from door_asks where team_id = $1 and status = 'open'`, [T])
    for (const r of rows) {
      const e = evidence(r, pl); if (e.size > 1 && [...e].some(i => P[i]?.away && P[i].twin && e.has(P[i].twin.i))) { const k = '(two under one name, one of them gone from Eterna: nobody can tell)'; many[k] = (many[k] || 0) + 1 } else if (e.size > 1) { note('two people on one row', `${tag} ${at}: ${r.name} is ${[...e].join('+')}`); say('   !!', r.name, r.id, [...e]) }
      if (e.size === 1) truth.set(r.id, [...e][0])
      if (!truth.has(r.id)) { const l = P.filter(p => r.eterna_as.some(k => keys(p).includes(k)) && (!r.email || p.mail === r.email)); if (l.length === 1) truth.set(r.id, l[0].i) }
      if (r.out === 'eterna' && (r.agent_id || r.application_id || r.out_at)) note('somebody quiet who isn’t', `${tag} ${at}: ${r.name}`)
      const p = P[truth.get(r.id)]; if (p?.off && p.off === r.id && r.out !== 'left' && !p.acc) note('back after a leader took them off', `${tag} ${at}: ${r.name}`)
      if (p?.bad && !p.con && !p.pol && r.out === 'eterna') note('somebody Invalid came in', `${tag} ${at}: ${r.name}`)
    }
    for (const p of P) {   // (a name in other letters is asked, also with the same number: the database can't tell how alike those are)
      const l = rows.filter(r => truth.get(r.id) === p.i && r.out !== 'left'); if (l.length < 2) continue
      const open = asks.some(a => l.some(r => a.options.includes(r.id)) || (a.who || []).includes(p.acc)), num = l.filter(r => r.npn && sure(r)).map(r => r.npn), typed = l.filter(r => r.npn).map(r => r.npn), ems = l.filter(r => r.email && !(p.open && r.agent_id === p.acc)).map(r => r.email.toLowerCase()), two = v => v.some((x, i) => v.indexOf(x) !== i)
      const team = teamPeople({ rows: t.people.filter(x => l.some(r => r.id === x.id)) }), page = open || team.some(x => x.same.length) || (e?.people || []).some(q => l.some(r => r.id === q.id) && team.some(x => sameInEterna(x, { ...e, people: [q] }).length)) || team.some(x => sameInEterna(x, { ...e, people: [] }, team).length)
      if ((two(num) && !(page && /[^\0-\u024f]/.test(p.nm))) || (!page && two(typed)) || (!page && two(ems) && !p.pair && !l.some(r => (r.not_same || []).length))) { note('two rows for one person, and something proves it', `${tag} ${at}: ${p.en}`); say('   !!', l.map(r => [r.name, r.npn, r.email, r.out, r.agent_id && 'acc'])) } else {
        const k = page ? '(two rows, and only a name says so: the page asks)' : `(two rows, and nothing says so)`; many[k] = (many[k] || 0) + 1; if (!page) { const w = `${tag} ${at}: ${l.map(r => `${r.name}/${r.npn || ''}/${r.email || ''}/${r.out || (r.agent_id ? 'acc' : 'row')}`).join(' + ')}`; (oops[k] = oops[k] || []).length < 6 && oops[k].push(w) }
      }
    }
    for (const [id, p] of fakes) { const m = [(await call(id, 'save_mine'))?.items?.length || 0, (await call(id, 'my_eterna'))?.contracting?.carriers?.length || 0, rows.filter(r => r.agent_id === id && pl.some(x => x.person_id === r.id)).length]; if (m.some(Boolean)) { note('somebody else sees what Eterna has for an agent', `${tag} ${at}: ${p.en} ${m}`); say('   !! fake', p.en, m) } }
    const seen = new Set(); for (const x of pl) { if (seen.has(x.ap)) note('a policy twice', `${tag} ${at}: ${x.num}`); seen.add(x.ap) }
    const quiet = rows.filter(r => r.out === 'eterna'); if (quiet.length) {
      const ids = quiet.map(r => r.id); for (const t of cols) if (!MAY.includes(t) && (await sql(`select 1 from public."${t}" where person_id = any ($1)${t === 'activity_log' ? " and what not like '%Moved by itself%'" : ''} limit 1`, [ids])).length) note(`something about somebody quiet in ${t}`, `${tag} ${at}`)
      const b = await bells(); for (const r of quiet) if (b.some(x => x.includes(r.name)) && !P.some(p => p.acc && p.nm === r.name) && rows.filter(z => z.name === r.name).length === 1) { note('a message about somebody quiet', `${tag} ${at}: ${b.find(x => x.includes(r.name))}`) }
    }
    if (!e) { note('no Eterna on the page', `${tag} ${at}`); return }
    if (e.people.some(x => t.people.some(y => y.id === x.id))) note('somebody on both lists', `${tag} ${at}`); if (e.people.length !== (await people()).filter(r => r.out === 'eterna').length) note('somebody quiet isn’t on the page', `${tag} ${at}`)
    if (Math.abs(Object.values(e.subs).reduce((s, x) => s + Number(x[5]), 0) - Number(e.sums.all[1])) > 0.01) note('the people don’t add up to the total', `${tag} ${at}`)
    return { rows: await people(), asks: t.door?.asks || [], t }
  }
  // KEY=lopez node scripts/p1289-fuzz.mjs <seed> 1 <number>: the questions and rows with that name after every read
  const tell = async key => {
    for (const a of await sql(`select key, npn, status, person_id, unsure, options, rows from door_asks where team_id = $1 and key ~ $2`, [T, key])) say('      ask', a.key, a.npn, a.status, a.unsure ? 'unsure' : '', String(a.person_id).slice(0, 4), a.options.map(x => x.slice(0, 4)).join(), Object.keys(a.rows).join())
    for (const r of (await people()).filter(r => new RegExp(key, 'i').test(r.name))) say('      row', r.id.slice(0, 4), r.name, r.npn, r.email, r.out, r.agent_id ? 'acc' : '', r.eterna_as.join('/'), Object.keys(r.eterna_seen).join())
  }
  const post = async (type, rows) => { reads++; const r = await handle(deps, { auth: `Bearer ${KEY}`, raw: JSON.stringify({ type, run: `f-${tag}-${++run}`, total: rows.length, rows }), ip: '1.1.1.1' }); if (r.status !== 200) note(`a read failed: ${r.status}`, `${tag} ${type} ${JSON.stringify(r.body).slice(0, 200)}`); return r }
  const held = async save => { for (const x of await sql(`select id from door_runs where team_id = $1 and status in ('waiting', 'odd') order by at`, [T])) await call(U.hal, 'door_run_answer', x.id, save) }
  async function read(type, { again = true } = {}) {
    const rows = rowsOf[type](); if (!rows.length) return; const own = type === 'policies' ? new Map((await pols()).map(x => [x.ap, x.person_id])) : null, quietly = saidAt === answers; const undo = chance(0.12), was = undo ? await core() : null, r = await post(type, rows); let saved = r.body.result === 'saved'
    if (!saved && r.status === 200) { const yes = chance(0.8); await held(yes); saved = yes }
    say(`  read ${type} (${rows.length}) -> ${r.body.result}${saved ? '' : ' (not saved)'} ${(r.body.notes || []).join(' | ')}`); if (ONE && process.env.KEY) await tell(process.env.KEY); await check(`after ${type}`); if (!saved) return
    if (type === 'policies') {   // every policy is here once and on its own agent, or a leader is still being asked, or wasn't sure
      const pl = await pols(), now = new Set((await people()).map(r => r.id)), hid = new Set((await people()).filter(r => r.out === 'left').map(r => r.id)), wait = new Set((await sql(`select key from door_asks where team_id = $1 and (status = 'open' or person_id is null)`, [T])).map(x => x.key)); saidAt = answers
      for (const p of P) if (p.pol && !p.away) for (const x of p.pols || []) { const l = pl.filter(z => z.ap === x.ap); const was = own.get(x.ap); if (l[0]?.gone_on) { note('a policy on the page is gone here', `${tag}: ${p.en} ${x.num}`); say('   !! gone', p.en, x.num) } if (quietly && l[0] && was && was !== l[0].person_id && now.has(was) && truth.get(was) === p.i && !hid.has(was)) { note('a policy moved off its own row', `${tag}: ${p.en} ${x.num}`); say('   !! moved', p.en, x.num) }
        if (!l.length && !wait.has(keyOf(p.pn || p.en)) && !/^held/.test(r.body.result)) {   // (what a held one would have asked comes with the next read)
          note('a policy got lost', `${tag}: ${p.en} ${x.num}`); say('   !! lost', p.en, x.num) } }
    }
    for (const a of await sql(`select key, coalesce(npn, '') npn from door_asks where team_id = $1 and status = 'open'`, [T])) { const k = `${a.key}|${a.npn}`, was = told.get(k), like = (await people()).filter(r => r.eterna_as.includes(a.key) || keyOf(r.name) === a.key).map(r => r.id); if (was && like.every(id => was.has(id))) { note('the same question again, with nobody new', `${tag} ${type}: ${k}`); say('   !! asked again', k) } }
    if (again && r.body.result === 'saved' && chance(0.3)) {   // (one that was held says who's gone with the next read)
      const a = await core(); const r2 = await post(type, rows); if (r2.body.result === 'saved' && a !== await core()) { note('the same read again changed something', `${tag} ${type}: ${JSON.stringify(r2.body)}`); if (ONE) { const [x, y] = [JSON.parse(a), JSON.parse(await core())]; y.flat().forEach(z => { const o = x.flat().find(v => v.id === z.id); if (JSON.stringify(o) !== JSON.stringify(z)) say('   WAS', JSON.stringify(o), '\n   NOW', JSON.stringify(z)) }) } } }
    else if (undo) {
      const x = (await sql(`select id, before from door_runs where team_id = $1 and status = 'saved' order by at desc limit 1`, [T]))[0], rows0 = new Set(JSON.parse(was)[0].map(z => z.id)), rows1 = await people()
      if ([...rows0].every(id => rows1.some(z => z.id === id))) { await call(U.hal, 'door_run_undo', x.id); undone++; if (type === 'policies') saidAt = -1; const now = await core(); if (now !== was) { const [a, b] = [JSON.parse(was), JSON.parse(now)], diff = b.flat().filter(z => JSON.stringify(a.flat().find(v => v.id === z.id)) !== JSON.stringify(z)), lost = a.flat().filter(z => !b.flat().some(v => v.id === z.id)); const real = diff.filter(z => { const o = a.flat().find(v => v.id === z.id); if (!o) return true; const k = Object.keys(z).filter(q => JSON.stringify(z[q]) !== JSON.stringify(o[q])); return k.some(q => q !== 'eterna_gone' && !(z.out === 'eterna' && /^step/.test(q) && !b.flat().some(v => v.person_id === z.id))) }); if (lost.length || real.length) { note(`undo of ${type} left something`, `${tag}: ${lost.length} lost, ${real.length} other`); say('   !! undo', lost.map(z => z.name || z.num), real.map(z => { const o = a.flat().find(v => v.id === z.id); return [z.name || z.num, o ? Object.keys(z).filter(q => JSON.stringify(z[q]) !== JSON.stringify(o[q])).map(q => [q, o[q], z[q]]) : 'new'] }).map(z => JSON.stringify(z))) } } say(`  undone (${type})`); await check(`after undoing ${type}`) }
    }
  }
  // A leader who knows everybody. Two with one name and nothing to tell them apart: they aren't sure, or they know it's the one who sells
  async function answer(asks) {
    for (const a of asks) {
      if (chance(0.25)) continue
      const ask = (await sql('select * from door_asks where id = $1', [a.id]))[0]; if (!ask || ask.status !== 'open') continue
      const who = ask.npn ? P.filter(p => p.npn === ask.npn) : P.filter(p => keys(p).includes(ask.key)), sell = who.filter(p => p.pol), him = who.length === 1 ? who[0] : sell.length === 1 && 'policies' in ask.rows && Object.keys(ask.rows).length === 1 ? sell[0] : null
      const all = async () => new Set(ask.options), k = `${ask.key}|${ask.npn || ''}`
      if (!him && who.length > 1) { if (chance(0.5)) { await call(L, 'door_ask_answer', a.id, null); told.set(k, await all()); answers++; asked++; say(`  "${a.name}"? not sure`) } continue }
      const hit = him && a.options.find(o => truth.get(o.id) === him.i || o.id === him.acc); await call(L, 'door_ask_answer', a.id, hit ? hit.id : null); told.set(k, await all()); answers++; asked++; say(`  "${a.name}" ${ask.npn || ''}? ${hit ? `it's ${hit.name}` : 'someone else'} (of ${a.options.map(o => o.name).join(', ')})`)
      await check('after an answer')
    }
  }

  let s = await check('at the start'); for (const k of chance(0.7) ? ['contracting', 'onboarding', 'calls', 'policies'] : ['policies', 'onboarding', 'contracting', 'calls']) await read(k)
  for (let i = 0; i < 9; i++) {
    steps++; s = await check('between'); if (!s) return; if (s.asks.length && chance(0.7)) { await answer(s.asks); s = await check('between'); if (!s) return }
    const k = rnd(), quiet = s.rows.filter(r => r.out === 'eterna'), known = quiet.filter(r => truth.has(r.id))
    if (k < 0.4) await read(pick(['contracting', 'onboarding', 'calls', 'policies', 'policies']))
    else if (k < 0.55) {   // somebody signs up
      const p = pick(P.filter(x => !x.acc && !x.twin)); if (!p) continue; p.acc = uid(p.i); signs++; const byMail = chance(0.5) && !P.some(x => x.acc && x !== p && x.mail === p.mail) && ![...fakes.values()].some(x => x.mail === p.mail), num = chance(0.5) ? p.npn : null, how = { sure: chance(0.7), checked: !!num && chance(0.4) }; p.open = !how.sure; p.checked = how.checked; await user(p.acc, byMail ? p.mail : `own${tag}.${p.i}@x.example`, nameOf(p), num, how); await joins(p.acc)
      say(`  ${p.en} signs up${byMail ? ' with their Eterna email' : ''}${num ? ` and their number${how.checked ? ', checked' : ''}` : ''}${how.sure ? '' : ' (email not confirmed)'}`); const c = await check('after a sign-up'), mine = c?.rows.filter(r => truth.get(r.id) === p.i && r.out !== 'left') || [], on = c?.rows.find(r => r.agent_id === p.acc)
      if (!on) note('somebody who signed up has no row', `${tag} ${p.en}`); else if (mine.length > 1 && how.checked && mine.filter(r => r.npn === num).length > 1) note('signed up with their number, and still two rows', `${tag} ${p.en}`)
    } else if (k < 0.62) {   // their number is typed, or checked; their email is confirmed
      const p = pick(P.filter(x => x.acc)); if (chance(0.2)) { await fake(); await check('after somebody else signed up'); continue } if (!p) continue
      if (p.open && chance(0.5)) { await sql('update auth.users set email_confirmed_at = now() where id = $1', [p.acc]); p.open = false; say(`  ${p.en} confirms their email`); await check('after confirming an email') }
      else { p.checked = chance(0.5); await sql(`alter table profiles disable trigger user`); await sql('update profiles set npn = $2, npn_status = $3 where id = $1', [p.acc, p.npn, p.checked ? 'verified' : 'unchecked']); await sql(`alter table profiles enable trigger user`); say(`  ${p.en} types their number${p.checked ? ', and it’s checked' : ''}`); await check('after typing a number') }
    }
    else if (k < 0.66 && P.some(x => x.acc)) {   // they delete their account. Eterna may still have them: then they're one more person from Eterna, with the next read
      const p = pick(P.filter(x => x.acc)), rows0 = await people(), mine = rows0.filter(r => r.agent_id === p.acc), pl0 = await pols()
      // a line with nobody's account on it that's theirs too goes as well (P1260). One with the same email and a name in other letters can: it comes in again
      const may = new Set(rows0.filter(r => !r.agent_id && (truth.get(r.id) === p.i || (r.email && p.mail === r.email && /[^\0-\u024f]/.test(p.nm + r.name)))).map(r => r.id)), rest = l => JSON.stringify(l.filter(r => !may.has(r.id) && !mine.some(m => m.id === r.id)).map(({ updated_at, ...r }) => r))
      await as(undefined, 'select account_delete($1)', [p.acc]); await sql(`update auth.users set email = 'gone-' || id, deleted_at = now() where id = $1`, [p.acc]); deleted++; say(`  ${p.en} deletes their account`)
      const now = await people(); for (const m of mine) { const r = now.find(x => x.id === m.id); if (r && (r.out !== 'left' || r.npn || r.email || r.phone || r.eterna_as.length || Object.keys(r.eterna_seen).length || r.eterna_new || r.eterna_gone || r.stats || r.carriers.length || r.states || r.program || r.name !== 'Deleted user')) { note('something of Eterna’s stayed on a deleted row', `${tag}: ${JSON.stringify(r).slice(0, 300)}`); say('   !! stayed', JSON.stringify(r)) } }
      if (rest(rows0) !== rest(now)) { note('somebody else’s row changed when an account was deleted', `${tag}: ${p.en}`); say('   !! before', rest(rows0), '\n   !! after ', rest(now)) } if ((await pols()).length !== pl0.length) note('a policy went away with an account', `${tag}: ${p.en}`)
      p.acc = null; p.dels = (p.dels || 0) + 1; p.open = p.checked = false; p.how = p.had = null; saidAt = -1; for (const k of [...told.keys()]) if (keys(p).includes(k.split('|')[0])) told.delete(k)   // what a leader said about them went too
      const off = (await sql(`select a.name from door_asks a, team_people q where a.team_id = $1 and a.status = 'open' and q.id = any (a.options) and q.out = 'left' and q.name = 'Deleted user'`, [T])); if (off.length) note('a question offers somebody who deleted their account', `${tag}: ${off[0].name}`)
      await check('after deleting an account'); if (p.twin) await read('contracting')   // (every morning starts with Contracting)
    }
    else if (k < 0.74 && known.length) { const r = pick(known); await call(L, 'eterna_set', r.id, 'follow'); say(`  follow ${r.name}`); await check('after following'); if (chance(0.3)) { await call(L, 'eterna_set', r.id, 'quiet').catch(e => { if (!/undone/.test(e.message)) throw e }); say('  undo'); await check('after unfollowing') } }
    else if (k < 0.81 && known.length) { const r = pick(known), p = P[truth.get(r.id)]; await call(L, 'eterna_set', r.id, 'off'); p.off = r.id; say(`  off ${r.name}`); await check('after taking off') }
    else if (k < 0.88) {   // the leader puts two rows that are one person together
      const theirs = x => s.rows.filter(r => truth.get(r.id) === x.i && r.name !== 'Deleted user'), p = P.find(x => theirs(x).length > 1); if (!p) continue; const [a, b] = theirs(p).sort(() => rnd() - 0.5); joined++; await call(L, 'team_people_same', a.id, b.id, true).then(() => say(`  same person: ${a.name} + ${b.name}`), e => { if (!/already|gone/.test(e.message)) note(`Same person fails: ${e.message}`, tag) }); if (p.off && [a.id, b.id].includes(p.off)) p.off = null; await check('after Same person')
    } else { const p = pick(P); const what = pick(['away', 'back', 'number', 'sells', 'spelling']); if (what === 'away') p.away = true; else if (what === 'back') P.forEach(x => { x.away = false }); else if (what === 'number') p.noCon = p.noOnb = false; else if (what === 'sells' && !p.twin?.pol) { p.pol = true; sells(p) } else if (what === 'spelling' && !p.twin && !p.noCon) { const v = p.en === p.nm ? `${p.f} R ${p.l}` : p.nm; if (!P.some(x => x !== p && keys(x).includes(keyOf(v)))) p.en = v } say(`  Eterna: ${p.en} ${what}`) }
  }
  for (const k of ['contracting', 'onboarding', 'policies']) await read(k, { again: false })
}

const T0 = Date.now()
if (ONE) await world(Number(ONE)); else for (let w = 1; Date.now() - T0 < SECS * 1000; w++) { teams++; try { await world(w) } catch (e) { note(`it stopped: ${e.message}`.slice(0, 200), `${SEED}.${w}`); await db.exec('rollback').catch(() => {}) } }
console.log(`seed ${SEED}: ${teams} agencies, ${reads} reads, ${steps} steps, ${asked} answers, ${signs} sign-ups, ${joined} "Same person", ${undone} undone, ${deleted} deleted, ${((Date.now() - T0) / 1000).toFixed(0)} s`)
for (const [k, v] of Object.entries(many).sort((a, b) => b[1] - a[1])) console.log(`  ${k.startsWith('(') ? '    ' : 'BAD '} ${v} x ${k}${oops[k] ? `\n        ${oops[k].join('\n        ')}` : ''}`)
process.exit(Object.keys(oops).some(k => !k.startsWith('(')) ? 1 : 0); void today
