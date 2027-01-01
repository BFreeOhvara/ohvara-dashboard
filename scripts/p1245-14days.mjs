// P1245 — ten pretend people over 14 pretend days, on a throwaway database (p1246-stage.mjs). Every hour, day and night, the two real
// runs go (questions, then emails), and every message anybody gets is counted.
//   node scripts/p1245-14days.mjs
process.env.TZ = 'America/Chicago'
const Real = Date; let shift = 0
globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift) } static now() { return Real.now() + shift } }
const goto = iso => { shift = +new Real(iso) - Real.now() }
goto('2026-12-28T08:00:00-06:00')
const { CASEY, TEAM, stage } = await import('./p1246-stage.mjs')
const { linkApi, myPortal, portalApi } = await import('../src/lib/recruitApi1246.js')
const { tick } = await import('../supabase/functions/team-ai/core.js')
const { teamApi } = await import('../src/lib/team1120.js')
const { buildRows } = await import('../src/lib/tracker1223.js')
const { cardOf, goneQuiet, ownRows } = await import('../src/lib/own1245.js')
let n = 0, bad = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }
const w = await stage({ site: 'https://t.invalid' })
await w.sql(`insert into public.team_ai (team_id, is_on, cfg) values ($1, true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg`, [TEAM])
await w.sql(`delete from public.team_people where team_id = $1`, [TEAM])
await w.sql('insert into public.door_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true', [TEAM])   // jo’s contracts come from Eterna
const lead = w.client(await w.session(CASEY)), team = teamApi(lead).tracker, portal = portalApi(lead)
const day = (d, t = '') => { const x = new Date(2026, 11, 28 + d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}${t}` }

const P = {}
async function add(k, name, x) {
  const p = P[k] = { k, name, ...x }
  if (x.account) {
    p.uid = `a1245000-0000-4000-8000-0000000000${Object.keys(P).length + 10}`
    await w.sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now())`, [p.uid, `${k}@example.invalid`, JSON.stringify({ full_name: name })])
    await w.sql(`select public.agent_team_put($1, $2, 'admin', $3)`, [p.uid, TEAM, CASEY])
    if (x.tz) await w.sql('update public.profiles set timezone = $2 where id = $1', [p.uid, x.tz])
  }
  p.id = (await w.sql(`insert into public.team_people (team_id, agent_id, name, step, dates, npn, email, carriers, done, step_at, confirmed_at) values ($1, $2, $3, $4, $5, $6, $7, $8, '{}', now(), now()) returning id`,
    [TEAM, p.uid || null, name, x.step, JSON.stringify(x.dates || {}), x.npn || null, x.email || null, JSON.stringify(x.carriers || [])]))[0].id
  if (x.portal) { await portal.send(p.id, x.portal); p.db = w.client(); await linkApi(p.db).enter(w.linkIn(w.mails.at(-1))); p.api = myPortal(p.db); await p.api.home() }   // the page opens right behind the link (P1300: never opened is its own kind of quiet)
  else if (x.account) { p.db = w.client(await w.session(p.uid)) }
}
const exam = (d, h = '10:00') => ({ course_start: day(-9), exam_at: day(d, `T${h}`) })
await add('amy', 'Amy Fast', { account: true, step: 'exam', dates: exam(1), tz: 'America/New_York' })
await add('ben', 'Ben Wrong', { account: true, step: 'exam', dates: exam(1, '16:00'), tz: 'America/Los_Angeles' })
await add('cal', 'Cal Silent', { account: true, step: 'exam', dates: exam(2) })
await add('dee', 'Dee Portal', { portal: 'dee@example.invalid', step: 'exam', dates: exam(1) })
await add('eli', 'Eli Hushed', { portal: 'eli@example.invalid', step: 'exam', dates: exam(1) })
await add('flo', 'Flo Nowhere', { step: 'exam', dates: exam(1) })
await add('gus', 'Gus Unsent', { email: 'gus@example.invalid', step: 'passed', dates: { exam_result: 'passed', exam_result_at: day(-1) } })
await add('hal', 'Hal Twomail', { email: 'hal.old@example.invalid', portal: 'hal.new@example.invalid', step: 'passed', dates: { exam_result: 'passed', exam_result_at: day(-1) } })
await add('ivy', 'Ivy Nonpn', { account: true, step: 'exam', dates: exam(1) })
await add('jo', 'Jo Licensed', { account: true, step: 'contracting', npn: '20010050', carriers: [{ name: 'Americo', status: 'Sent to Producer', at: day(-3), src: 'eterna', on: day(-3) }] })
w.mails.length = 0; await w.sql('delete from notifications'); await w.sql('update team_path set mail_at = null')
// before it's on: one question waits for the leader, one was answered last week
await w.sql(`insert into team_ai_asks (team_id, ask_key, for_id, person_id, ask, asked_on, status) values ($1, $2, $3, $4, '{"key":"x"}', current_date, 'open')`, [TEAM, `${P.cal.id}|x`, CASEY, P.cal.id])
await w.sql(`select team_own_switch($1, true)`, [TEAM])

const heard = [] // [day, hour on their clock, who, how, text]
const wallOf = (at, tz) => { const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(new Date(at)).map(x => [x.type, x.value])); return [`${f.year}-${f.month}-${f.day}`, +f.hour] }
const byMail = m => Object.values(P).find(p => p.portal === m.to || p.email === m.to)
const view = async () => { const d = await team.load(); return ownRows(buildRows(d.people, d.rules), d.own, d.rules) }
const row = async k => (await view()).find(r => r.id === P[k].id)
const card = async p => cardOf((await w.rpc({ sub: p.uid, role: 'authenticated' }, 'my_next_step')))
const tap = (p, key, pick) => w.rpc({ sub: p.uid, role: 'authenticated' }, 'my_next_answer', { p_key: key, p_pick: pick })
const errors = []
for (let d = 0; d < 14; d++) {
  for (const h of [2, 6, 8, 9, 10, 11, 13, 14, 15, 17, 19, 20, 21, 23]) {
    goto(new Real(2026, 11, 28 + d, h, 5).toISOString())
    await tick({ admin: w.admin, log: (...a) => errors.push(a.join(' ')) }); const was = w.mails.length; await w.sweep(new Date())
    for (const m of w.mails.slice(was)) { const p = byMail(m), [on, hr] = wallOf(Date.now(), 'America/Chicago'); heard.push([on, hr, p.k, 'mail', m.subject]); p.last = m; ok(`${p.k}: only their portal's address`, m.to === p.portal, m.to) }
    for (const x of await w.sql(`select id, profile_id, type, title, created_at from notifications where profile_id = any($1) and not coalesce((data->>'seen')::boolean, false)`, [[CASEY, ...Object.values(P).filter(p => p.uid).map(p => p.uid)]])) {
      const p = Object.values(P).find(q => q.uid === x.profile_id), [on, hr] = wallOf(x.created_at, p?.tz || 'America/Chicago'); heard.push([on, hr, p?.k || 'LEADER', x.type, x.title])
      await w.sql(`update notifications set data = data || '{"seen":true}' where id = $1`, [x.id])
    }
    if (h !== 21 && h !== 14) continue
    // people answer in the afternoon or the evening, each their own way
    for (const k of ['amy', 'ben', 'ivy', 'jo']) {
      const p = P[k], c = await card(p); if (process.env.DBG === k) console.log(d, h, JSON.stringify(await w.rpc({ sub: p.uid, role: 'authenticated' }, 'my_next_step')).slice(0, 900), c?.key); if (!c || (c.kind === 'step' && k !== 'jo')) continue
      const has = id => c.answers.some(a => a.id === id)
      try {
        if (k === 'ben' && c.key.startsWith('result') && !p.fixed) { await tap(p, c.key, { id: 'failed' }); ok('ben: moved back', (await row('ben')).step === 'studying'); p.fixed = true
          await w.rpc({ sub: p.uid, role: 'authenticated' }, 'my_next_undo', { p_key: c.key }); await tap(p, c.key, { id: 'passed' }); ok('ben: fixed it', (await row('ben')).step === 'passed'); continue }
        if (k === 'ivy' && c.key.startsWith('npn')) { await tap(p, c.key, { id: 'not_yet' }); p.waits = (p.waits || 0) + 1; continue }
        if (has('npn')) await tap(p, c.key, { id: 'npn', npn: '20017777' })
        else { const a = c.answers.find(x => x.id === (has('passed') ? 'passed' : has('yes') ? 'yes' : 'booked')); await tap(p, c.key, { id: a.id, ...(a.date ? { date: day(d + 1) } : null) }) }
        p.taps = (p.taps || 0) + 1
      } catch (e) { ok(`${k} day ${d}: answers`, false, `${c.key} ${e.message}`) }
    }
    if (P.dee.last) { // taps the answer in the email itself
      const m = P.dee.last; P.dee.last = null; const id = /\.([a-z_]+)\s*$/m.exec(m.text)?.[1]
      if (id) { ok('dee: the link gets in', await linkApi(P.dee.db).enter(w.linkIn(m))); const h0 = await P.dee.api.save({ own: { key: null, pick: { id: m.text.includes('.passed') ? 'passed' : id === 'npn' ? 'not_yet' : id, date: day(d + 1) } } }); ok('dee: saved', !!h0.own.last, m.subject) }
    }
  }
  if (d === 5) { const q = await row('cal'); ok('cal: Watch, and says why', q.status === 'watch' && /^Hasn’t answered in 3 days$/.test(q.reason), `${q.status} ${q.reason}`)
    ok('gone quiet: the three who never answer', goneQuiet(await view()).map(p => p.name).filter(x => x !== 'Ben Agent').sort().join() === 'Cal Silent,Eli Hushed,Hal Twomail', goneQuiet(await view()).map(p => p.name).join()) }
  if (d === 3) { const a = await row('amy'); ok('amy: says passed until it’s proven', a.says.some(s => s.key === 'exam_passed') || a.npn, JSON.stringify(a.says)); ok('flo: no way to reach', (await row('flo')).know?.text === 'No way to reach Flo', (await row('flo')).know?.text); ok('gus: no portal yet', (await row('gus')).know?.text === 'Gus has no portal yet') }
}
// ── the count ──
const per = {}; for (const [on, , who, how] of heard) if (how === 'mail' || /^my_step|^tracker/.test(how)) (per[`${who} ${on}`] ||= []).push(how)
for (const [k, l] of Object.entries(per)) ok(`one a day: ${k}`, l.length === 1, l.join())
for (const [on, hr, who, how, text] of heard) ok(`never at night: ${who} ${on}`, hr >= 8 && hr < 21, `${hr} ${how} ${text}`)
const got = k => heard.filter(x => x[2] === k)
ok('cal: asked, two nudges, then left alone', got('cal').length === 3, JSON.stringify(got('cal')))
ok('eli: the same by email', got('eli').filter(x => /go\?$|test/i.test(x[4]) && !/Good luck|Tomorrow/.test(x[4])).length === 3, JSON.stringify(got('eli')))
ok('flo and gus: nothing', !got('flo').length && !got('gus').length)
ok('ivy: still says passed, no NPN', (await row('ivy')).says.some(s => s.key === 'exam_passed'), JSON.stringify((await row('ivy')).says)); ok('ivy: asked every 3 days, not every day', P.ivy.waits >= 2 && P.ivy.waits <= 5, P.ivy.waits)
const jo = (await row('jo')).carriers[0]; ok('jo: signed, next to what Eterna says, then the steps', jo.status === 'Sent to Producer' && !!jo.signed && P.jo.taps >= 3, `${P.jo.taps} ${JSON.stringify(jo)}`)
ok('the leader: never a question', !got('LEADER').some(x => /\?$/.test(x[4]) || x[3] === 'tracker_question'), JSON.stringify(got('LEADER').filter(x => /\?$/.test(x[4]))))
ok('the leader: told who went quiet', got('LEADER').some(x => /gone quiet/.test(x[4])))
ok('no question for a leader in the database', (await w.sql(`select count(*)::int n from team_ai_asks where status in ('open','unconfirmed')`))[0].n === 0)
ok('nothing failed quietly', !errors.length, errors.slice(0, 3).join(' | '))
if (process.argv.includes('-v')) for (const x of heard) console.log(x.join(' | '))
else { console.log('LEADER'); for (const x of got('LEADER')) console.log(' ', x[0], x[1], x[4]) }
console.log(`${n} checks, ${bad} bad. Messages: ${Object.keys(P).map(k => `${k} ${got(k).length}`).join(', ')}, leader ${got('LEADER').length}`)
process.exit(bad ? 1 : 0)
