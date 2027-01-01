// P1300 — the database and the pages have to agree on three things, or a leader rings for nothing and somebody waits for nobody:
//   1. what's still open for somebody, and what waits for a carrier   (team_steps_rows   ↔ path1234.js pathView)
//   2. when it's the leader's turn                                     (path_turns_now    ↔ path1234.js forLeader)
//   3. what their contracts say                                        (contract_state, contract_ready ↔ contracts1300.js)
//   4. P1301: what Eterna shows about a step, and when it beats a tick  (packet_says, packet_no, packet_done ↔ tracker1223.js) and what it wants fixed (packet_turn ↔ packet1301.js)
// Random made-up people at every step, with every word Eterna has, with and without Eterna, licensed or not. In memory only, never live.
//   node scripts/p1300-fuzz.mjs [seed] [seconds]          several at once: a different seed each
import { readFileSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { contractState, anyReady } from '../src/lib/contracts1300.js'
import { forLeader, missingFor, forState, pathView } from '../src/lib/path1234.js'
import { ETERNA_OK, FORM_OPEN, SIGNED, SIGN_OPEN, eternaSays, eternaSaysNo, failedExam, isItemDone } from '../src/lib/tracker1223.js'
import { FIX, fixOf } from '../src/lib/packet1301.js'

const [SEED, SECS] = [Number(process.argv[2] || 1), Number(process.argv[3] || 40)]
let db
if (process.env.TAR) db = await PGlite.create({ extensions: EXTENSIONS, loadDataDir: new Blob([readFileSync(process.env.TAR)]) })
else { db = await PGlite.create({ extensions: EXTENSIONS }); await db.exec(SUPABASE_STANDIN); await replay(db, new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))) }
await db.exec('set search_path = "$user", public, extensions')

let state = SEED * 7919 + 13; const rnd = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p, some = (a, p) => a.filter(() => chance(p))
const q = async (s, p) => (await db.query(s, p)).rows
const day = n => { const d = new Date(Date.now() - n * 86400000); return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d) }
const T = ['c1300000-0000-4000-8000-0000000000f1', 'c1300000-0000-4000-8000-0000000000f2'], P = 'd1300000-0000-4000-8000-0000000000f1', O = ['a1300000-0000-4000-8000-0000000000f1', 'a1300000-0000-4000-8000-0000000000f2']
await db.exec(`insert into agent_team_settings (id) values (true) on conflict do nothing; insert into app_settings (id) values (1) on conflict do nothing;
  ${O.map((id, i) => `insert into pending_signups (email, role) values ('olive${i}@x.example', 'agent');
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated', 'olive${i}@x.example', now(), '{"provider":"email"}', '{"full_name":"Olive Keeperson"}', now(), now());
  insert into agent_teams (id, name, leader_id, created_by, kind, status, active) values ('${T[i]}', 'Crew ${i}', '${id}', '${id}', 'house', 'active', true);`).join('\n')}
  insert into door_teams (team_id, is_on) values ('${T[0]}', true); insert into team_tracker_settings (team_id, paths_on) values ('${T[0]}', true), ('${T[1]}', true) on conflict (team_id) do update set paths_on = true;`)

const STEPS = ['studying', 'exam', 'passed', 'npn', 'contracting', 'academy', 'signoff'], WORDS = ['Not Started', 'Sent to Producer', 'Sent to Carrier', 'Partial', 'Completed', 'Rejected', 'Discarded', 'N/A'], CARRIERS = ['Mutual of Omaha', 'TransAmerica', 'Americo', 'Corebridge', 'Ethos', 'Foresters', 'Aflac']
const TRACKER = ['eterna_form', 'eterna_sign', 'course_start', 'exam_booked', 'exam_passed', 'fingerprints_booked', 'license', 'npn_applied', 'fingerprints_done', 'npn_issued', 'eterna', 'vtr', 'prework', 'expectations', 'carrier_proof', 'academy_exam', 'roleplay', 'crm', 'upline', 'orientation', 'state_proof', 'mocks', 'signoff', 'cleared', 'sign_off']
const OWN = ['info', 'new_email', 'course_exam', 'eo', 'aml', 'profile', 'groups', 'before', 'old_contracts', 'states', 'contracts', 'no_fingerprints', 'rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper']
const DATES = [['exam_at', 3], ['fingerprints_at', 2], ['license_at', 4], ['npn_at', 2], ['eterna_at', 2], ['orientation_at', 2], ['signoff_at', 1], ['npn_applied_at', 3]]
const LEADS = ['AL', 'AZ', 'CO', 'FL', 'GA', 'MD', 'MI', 'MS', 'NV', 'NM', 'NC', 'OH']
const WHERE = [...new Set([...FORM_OPEN, ...SIGN_OPEN, ...SIGNED, ...ETERNA_OK, 'Invalid', 'Deferred Agents', 'Something New'])]   // every word Eterna has for somebody's own start, and one it doesn't have yet
const ago = h => new Date(Date.now() - h * 3600000).toISOString(), EIGHT = ['eterna', 'eterna_form', 'eterna_sign', 'old_contracts', 'new_email', 'license', 'fingerprints_done', 'crm']
const marks = l => Object.fromEntries(l.map(k => [k, { at: new Date(Date.now() - Math.floor(rnd() * 9) * 86400000).toISOString() }]))
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

let n = 0; const bad = {}, seen = {}, t0 = Date.now()
const say = (what, x) => { (bad[what] ||= { times: 0, first: x }).times++ }
while (Date.now() - t0 < SECS * 1000) {
  n++
  const team = chance(0.75) ? T[0] : T[1], lic = chance(0.45), step = pick(STEPS), lots = pick([0.3, 0.85, 1, 1, 1]), without = lots < 1 ? [] : some([...TRACKER, ...OWN], pick([0, 0.03, 0.07])), st = pick(['TX', 'TX', 'OH', 'NC', 'CT', 'FL', 'CA', 'NY', 'GA'])
  const rules = pick([{}, {}, { states_now: 3 }, { tier1: ['Americo'], carriers_total: 2 }, { partial_counts: ['Ethos', 'Americo'] }, { states: ['TX', 'OK'], states_now: 2 }])
  const carriers = chance(0.4) ? [] : some(CARRIERS, 0.6).map(name => ({ name, status: pick(WORDS), src: pick(['eterna', 'eterna', 'leader']), ...(chance(0.8) ? { at: day(Math.floor(rnd() * 20)) } : null), ...(chance(0.25) ? { signed: day(Math.floor(rnd() * 14)) } : null) }))
  const row = { step, npn: chance(lots < 1 ? 0.5 : 0.93) ? '12345678' : null, done: marks(some(TRACKER, lots).filter(k => !without.includes(k))), dates: Object.fromEntries(some(DATES, 0.3).map(([k, d]) => [k, day(Math.floor(rnd() * d))])), carriers, states: chance(0.5) ? some(LEADS, 0.7) : null }
  // P1301: what Eterna shows. Mostly somewhere in the middle, or through; sometimes nothing at all
  const st8 = chance(0.3) ? null : chance(0.3) ? pick(ETERNA_OK) : pick(WHERE), since = Math.floor(rnd() * 40), look = st8 === FIX || (SIGNED.includes(st8) && chance(0.7))
  row.eterna = st8 && { status: st8, at: day(since), on: day(since), ...(look ? { signed: day(since + Math.floor(rnd() * 9)) } : {}), ...(st8 === FIX && chance(0.8) ? { fix: 'The deposit form is missing its second page.' } : {}), ...(st8 === FIX && chance(0.8) ? { asked: ago(rnd() * 24 * since) } : {}) }
  row.kept = { ...(st8 && chance(0.9) ? { onboarding: ago(rnd() * 60) } : {}), ...(chance(0.7) ? { contracting: ago(rnd() * 60) } : {}) }; row.more = chance(0.5) ? { outside: pick([0, 0, 1, 2]), out_at: ago(rnd() * 200) } : {}
  row.seen = row.npn && chance(0.7) ? { npn: true } : {}; row.calls = chance(0.3); const fixed = st8 === FIX && chance(0.5) ? ago(rnd() * 24 * 8) : null
  if (step === 'studying' && chance(0.2)) { row.dates.exam_result = pick(['failed', 'no_show']); row.dates.exam_result_at = day(1) }
  const path = { done: marks(some(OWN, lots).filter(k => !without.includes(k))), info: row.npn && chance(0.5) ? { npn: row.npn } : {}, before: chance(0.5) ? { had: chance(0.6), release: pick(['yes', 'no', 'unsure']), still: pick(['yes', 'no']) } : null, licensed_at: lic ? new Date().toISOString() : null, course: chance(0.6) ? { src: 'self', list: Array.from({ length: pick([3, 12]) }, (_, i) => ({ n: i + 1, start: day(9), end: day(8) })) } : null }
  await db.exec('begin')
  try {
    await q('update team_tracker_settings set rules = $2 where team_id = $1', [team, rules])
    const app = (await q(`insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage, path, years) values ($1, 'Nora', 'Walker', 'nora@x.example', '+12145550199', $2, $3, 'pending', $4, $5, 'new') returning id`, [team, st, lic, step, lic ? 'licensed' : 'getting_licensed']))[0].id
    await q(`insert into team_people (id, team_id, application_id, name, step, npn, done, dates, carriers, states, eterna, eterna_kept, eterna_more, eterna_seen, fixed_at) values ($1, $2, $3, 'Nora Walker', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`, [P, team, app, row.step, row.npn, row.done, row.dates, JSON.stringify(row.carriers), row.states, row.eterna, row.kept, row.more, row.seen, fixed])
    await q(`insert into team_path (person_id, team_id, token, email, made_by, done, info, before, licensed_at, course) values ($1, $2, repeat('f', 64), 'nora@x.example', $3, $4, $5, $6, $7, $8)`, [P, team, O[T.indexOf(team)], path.done, path.info, path.before, path.licensed_at, path.course])
    if (row.calls) await q(`insert into team_call_days (person_id, day, mtd_calls, calls) values ($1, $2, 0, 0), ($1, $3, 6, 6)`, [P, day(4), day(3)])
    if (chance(0.4)) await q(`insert into path_turns (person_id, key, team_id) values ($1, 'mocks', $2) on conflict do nothing`, [P, team]) // their leader had the practice calls already
    const [s] = await q(`select recruit_view(p.id, false) v, contract_state(p.carriers, t.rules, (now() at time zone 'America/Chicago')::date) cs, contract_ready(p.carriers, t.rules) and not (path_eterna(p.team_id) and contract_state(p.carriers, t.rules, current_date) = 'hand' and coalesce(packet_stage(p.eterna ->> 'status') in ('form', 'sign', 'look'), false) and not coalesce(w.done || p.done, p.done) ? 'contracts') ready,
      (select jsonb_object_agg(k, jsonb_build_array(packet_says(packet_json(p), p.carriers, k), packet_no(packet_json(p), p.carriers, coalesce(w.done, '{}') || p.done, k))) from unnest('{eterna_form,eterna_sign,old_contracts}'::text[]) k) says,
      coalesce((select jsonb_agg(jsonb_build_object('k', r.k, 'waits', r.waits) order by r.i) from team_steps_rows(p) r), '[]') steps, coalesce((select jsonb_agg(r.key) from path_turns_now(p) r), '[]') turns from team_people p join team_tracker_settings t on t.team_id = p.team_id join team_path w on w.person_id = p.id where p.id = $1`, [P])
    const me = forState({ ...s.v.me, files: [], dates: s.v.me.dates || {}, done: s.v.me.done || {}, info: s.v.me.info || {} }), r = s.v.rules, about = () => ({ team: team === T[0] ? 'with Eterna' : 'without', rules, st, lic, ...row, done: Object.keys(row.done), path: { ...path, done: Object.keys(path.done), course: path.course?.list.length } })
    const cs = contractState(me, r); seen[cs] = (seen[cs] || 0) + 1
    if (cs !== s.cs) say('what their contracts say', { page: cs, database: s.cs, ...about() })
    if (anyReady(me, r) !== s.ready) say('did a carrier say yes', { page: anyReady(me, r), database: s.ready, ...about() })
    const retake = k => k === 'exam_booked' && failedExam(me)
    const items = pathView(me, r).stages.flatMap(x => x.items), key = i => i.tk || i.key, open = missingFor(me, r).map(m => items.find(i => i.key === m.key) || { key: 'npn_issued' }).filter(i => !/^fingerprints/.test(i.key) && i.key !== 'cleared' && !retake(i.key))
    // (fingerprints: it depends on the state, only the page knows. A failed test: the page asks for the new date, the list keeps the old one)
    const a = open.map(key), b = s.steps.map(x => x.k).filter(k => !retake(k))
    if (!same(a, b)) say('what is still open', { page_only: a.filter(k => !b.includes(k)), database_only: b.filter(k => !a.includes(k)), ...about() })
    const wa = open.filter(i => i.waits && i.key !== 'upline').map(key), wb = s.steps.filter(x => x.waits && x.k !== 'upline').map(x => x.k); if (same(a, b) && !same(wa, wb)) say('what waits for a carrier', { page: wa, database: wb, ...about() })
    // P1301
    if ((me.packet == null) !== (team === T[1])) say('a team without Eterna has nothing of this', { packet: me.packet, ...about() })
    for (const [k, [yes, no]] of Object.entries(s.says)) { if (eternaSays(me, k) !== yes) say(`what Eterna says about ${k}`, { page: eternaSays(me, k), database: yes, packet: me.packet, ...about() }); if (eternaSaysNo(me, k) !== no) say(`does Eterna say no to ${k}`, { page: eternaSaysNo(me, k), database: no, packet: me.packet, ...about() }) }
    for (const k of EIGHT) if (team === T[0] && isItemDone(me, k)) seen[`done ${k}`] = (seen[`done ${k}`] || 0) + 1
    const f = fixOf(me, r), ft = s.turns.includes('fix'); if (ft !== !!(f && !f.said)) say('does their leader hear what Eterna wants', { page: f, database: s.turns, packet: me.packet, ...about() })
    for (const k of ['fix', 'relink', 'late']) if (s.turns.includes(k)) seen[k] = (seen[k] || 0) + 1
    const la = forLeader(me, r).map(x => x.tk), lb = s.turns.filter(k => ['eterna', 'vtr', 'upline', 'mocks', 'cleared'].includes(k)); for (const k of lb) seen[k] = (seen[k] || 0) + 1
    if (!same(la, lb)) say('whose turn it is', { page: la, database: lb, next: pathView(me, r).next?.key, ...about() })
  } finally { await db.exec('rollback') }
}
console.log(`${n} people, ${Math.round((Date.now() - t0) / 1000)} s. Seen: ${Object.entries(seen).map(([k, v]) => `${k} ${v}`).join(', ')}`)
for (const [k, v] of Object.entries(bad)) console.log(`DIFFERENT: ${k}, ${v.times} times. First: ${JSON.stringify(v.first).slice(0, 1500)}`)
if (!Object.keys(bad).length) console.log('The database and the pages agree.')
process.exit(Object.keys(bad).length ? 1 : 0)
