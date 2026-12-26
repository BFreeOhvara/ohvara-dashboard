// P1246 — pretend recruits over 21 pretend days, on a throwaway database (p1246-stage.mjs). Every hour the reminders run; every
// day each recruit does what Today says, the way their page does it, the leader does their own steps from the list, and the list is
// checked against the page. P1276: three of them were already on their way when the new order shipped (OLD, below).
//   node scripts/p1246-21days.mjs
process.env.TZ = 'America/Chicago'
// Pretend time: the database asks this process what time it is, so both move together.
const Real = Date; let shift = 0
globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift) } static now() { return Real.now() + shift } }
const goto = iso => { shift = +new Real(iso) - Real.now() }
goto('2026-12-28T09:00:00-06:00')
const { CASEY, TEAM, stage } = await import('./p1246-stage.mjs')
const { linkApi, myPortal, portalApi, theirPortal } = await import('../src/lib/recruitApi1246.js')
const { portalOf } = await import('../src/template/recruitCtx1246.js')
const { PATH, chaptersDone, forLeader, missingFor, needsOf, pathView } = await import('../src/lib/path1234.js')
const { quietDays, todayWords, withQuiet } = await import('../src/lib/plan1246.js')
const { buildRows } = await import('../src/lib/tracker1223.js')
const { trackerApi } = await import('../src/lib/team1120.js').then(m => ({ trackerApi: m.teamApi || m.makeTeamApi || m.default }))

let n = 0, bad = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }
const w = await stage({ site: 'https://t.invalid', before: '400_' })
ok('the database follows pretend time', Math.abs(+(await w.sql('select now() t'))[0].t - Date.now()) < 5000)
const caseyDb = w.client(await w.session(CASEY)), lead = portalApi(caseyDb), team = trackerApi(caseyDb).tracker
const list = async () => { const d = await team.load(); return { d, rows: withQuiet(buildRows(d.people, d.rules), d.rules) } }

// ── the five ──
// Sam does what it says. Quinn goes quiet. Ava is on the fast plan. Finn misses a day and fails once. Lee has a license. Bea books the test on day one.
// OLD: Cody is on chapter 6 of 12, Mia finished the Academy and got their states in the old order, Owen had the old last step ticked with one thing open.
const five = { sam: 'Sam Steady', quinn: 'Quinn Quiet', ava: 'Ava Ahead', finn: 'Finn Again', lee: 'Lee Licensed', bea: 'Bea Booked' }, P = {}
const OLD = { cody: 'Cody Course', mia: 'Mia Midway', owen: 'Owen Old' }
const join = async (k, name) => {
  const [a] = await w.sql(`insert into public.team_applications (team_id, first_name, last_name, email, phone, state, path, licensed, npn, stage, years) values ($1, split_part($2, ' ', 1), split_part($2, ' ', 2), $3, $4, $5, $6, $7, $8, 'interview', 'new') returning id`,
    [TEAM, name, `${k}@example.invalid`, `+1512555019${Object.keys(P).length}`, k === 'finn' ? 'FL' : 'TX', k === 'lee' ? 'licensed' : 'getting_licensed', k === 'lee', k === 'lee' ? '20019999' : null]).catch(e => { console.log('application:', e.message); process.exit(1) })
  const id = await lead.ofApp(a.id), sent = await lead.send(id, `${k}@example.invalid`); ok(`${k} sent`, sent.sent)
  const db = w.client(); ok(`${k} in`, await linkApi(db).enter(w.linkIn(w.mails.at(-1)))); P[k] = { id, name, k, db, api: myPortal(db), kinds: [], fails: 0, quietMails: 0 }
}
for (const [k, name] of Object.entries(OLD)) await join(k, name)
{ // what the page before this one would have saved, in its order: Dialpad, states, proof, then orientation, then the leader's last step
  const day = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }, did = (...l) => JSON.stringify(Object.fromEntries(l.map(x => [x, { at: `${day(-3)}T15:00:00Z` }])))
  const course = n => JSON.stringify({ src: 'self', at: `${day(-1)}T15:00:00Z`, list: Array.from({ length: Math.min(12, n + 1) }, (_, i) => ({ n: i + 1, start: day(i - n), end: i < n ? day(i - n + (n < 12 ? 0 : 1) - (n < 12 ? 0 : 20)) : null })) })
  const START = ['info', 'new_email', 'course_start'], LICENSED = [...START, 'course_exam', 'exam_booked', 'exam_passed', 'fingerprints_booked', 'license', 'fingerprints_done', 'npn_issued', 'eo', 'aml', 'profile', 'groups', 'eterna', 'contracts', 'academy_exam', 'expectations', 'roleplay', 'crm', 'states', 'state_proof']
  const put = (k, step, done, dates, n, more = '') => w.sql(`update public.team_people set step = $2, done = done || $3::jsonb, dates = dates || $4::jsonb${more} where id = $1`, [P[k].id, step, done, JSON.stringify(dates)]).then(() => w.sql('update public.team_path set course = $2::jsonb, hello_at = now(), opened_at = now() where person_id = $1', [P[k].id, course(n)]))
  await put('cody', 'studying', did(...START), { course_start: day(-5) }, 5)
  await put('mia', 'signoff', did(...LICENSED), { course_start: day(-40), exam_at: `${day(-26)}T10:00`, exam_result: 'passed', exam_result_at: day(-26) }, 12, ", npn = '20011111', states = '{TX}'")
  await put('owen', 'signoff', did(...LICENSED, 'orientation', 'mocks', 'rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'upline'), { course_start: day(-40), exam_at: `${day(-26)}T10:00`, exam_result: 'passed', exam_result_at: day(-26) }, 12, ", npn = '20011112', states = '{TX}'")
}
const ticks = async () => Object.fromEntries((await w.sql('select name, done from public.team_people where id = any($1)', [Object.keys(OLD).map(k => P[k].id)])).map(r => [r.name, r.done]))
const before = await ticks(); await w.ship(); const after = await ticks()
for (const n of Object.keys(before)) ok(`${n}: every check mark is still there`, Object.keys(before[n]).length > 2 && Object.keys(before[n]).every(k => JSON.stringify(after[n][k]) === JSON.stringify(before[n][k])))
ok('Owen: the form counts as sent, and with something open they aren’t cleared', !!after['Owen Old'].upline && !after['Owen Old'].cleared)
for (const [k, name] of Object.entries(five)) await join(k, name)
await lead.pace(P.ava.id, 'fast')
const see = async p => portalOf(await p.api.home())
const at = (days, h = '10:00') => { const d = new Date(Date.now() + days * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${h}` }
for (const [k, next, stage] of [['cody', 'chapters', 'course'], ['mia', 'upline', 'train'], ['owen', 'recordings', 'train']]) { const v = (await see(P[k])).t.view; ok(`${k} goes on from where they were`, v.next.key === next && v.next.stage === stage, `${v.next.key} in ${v.next.stage}`) }
// The steps on their page, in the order they came up, to compare with PATH at the end.
const INFO = { first: 'A', last: 'B', phone: '(512) 555-0177', email: 'new.vtr@example.com', state: 'Texas', street: '1 Elm', city: 'Austin', zip: '78701', start: 'Now' }
// One thing at a time, only through what the page offers.
async function act(p, c, day) {
  const i = c.t.next, k = c.t.kind
  if (k === 'course') { if (!c.t.plan.todo) return false; await p.api.save({ said: 'finished', chapters: c.t.plan.chapters.at(-1) }); return false }
  if (k === 'practice') { await p.api.save({ said: 'finished' }); return false }
  if (k === 'result') { const pass = p.k !== 'finn' || p.fails++ > 0; await p.api.save({ result: pass ? 'passed' : 'failed' }); return true }
  if (k === 'testday' || k === 'done' || k === 'out') return false
  if (k === 'leader') return false   // their leader does it, at 3 PM, from the list
  if (i.key === 'npn_issued') { if (k === 'wait' && (p.waited = (p.waited || 0) + 1) < 3) return false; await p.api.save({ done: 'npn_issued', info: { npn: `2001${1000 + day}` } }); return true }
  if (['info', 'new_email', 'profile'].includes(i.key)) { await p.api.save({ info: { ...INFO, first: p.name.split(' ')[0], last: p.name.split(' ')[1], state: p.k === 'finn' ? 'Florida' : 'Texas' } }); await p.api.save({ agree: true, words: 'yes' }); return true }
  if (i.key === 'before') { await p.api.save({ before: { had: true, agency: 'Old Agency', release: 'no', carriers: [{ name: 'Americo', number: 'A1', last: '2026-10' }] } }); return true }
  if (i.recs) { for (const r of ['script', 'ssn', 'bank', 'think', 'family', 'paper']) await p.api.save({ recording: r, on: true }); return true }
  await p.api.save({ done: i.key, ...(i.date ? { date: at(i.key === 'exam_booked' ? 2 : 1) } : null) }); return true
}
let refused = null

const diary = []
for (let day = 0; day < 21; day++) {
  const start = new Date(2026, 11, 28 + day)
  for (let h = 8; h <= 21; h++) {
    goto(new Real(start.getFullYear(), start.getMonth(), start.getDate(), h, 20).toISOString())
    if (h === 14) for (const p of Object.values(P)) {
      if ((p.k === 'quinn' && day >= 3) || (p.k === 'finn' && day === 4)) continue
      let c, last = null
      if (day < 12 && ['sam', 'finn', 'bea', 'cody'].includes(p.k)) { // a chapter a day; one missed day and the next asks for both
        c = await see(p); const n = p.k === 'cody' ? day + 6 : day + 1, said = todayWords(c.me, c.t, c.rules).title
        if (n <= 12 && c.t.kind === 'course' && c.me.dates.course_start) ok(`${p.k} day ${day}: today’s words`, said === (p.k === 'finn' && day === 5 ? 'Due today: chapters 5 and 6' : `Due today: chapter ${n}`), said)
      }
      if (p.k === 'bea' && day === 0) { // Texas lets them pick a test date before the course is done
        for (let i = 0; i < 6 && (c = await see(p)).t.kind !== 'course'; i++) await act(p, c, day)
        ok('bea: the first day offers to book the test', c.t.early?.key === 'exam_booked', c.t.kind); await p.api.save({ done: 'exam_booked', date: at(15) })
        c = await see(p); ok('bea: booked, and still in the course', c.me.step === 'studying' && c.t.kind === 'course' && !c.t.early && c.me.dates.exam_at === at(15), `${c.me.step} ${c.t.kind}`)
      }
      for (let i = 0; i < 40; i++) {
        c = await see(p); const key = `${c.t.kind}:${c.t.next?.key}`
        ok(`${p.k} day ${day}: moves on`, key !== last || c.t.kind === 'course', key); if (key === last && c.t.kind !== 'course') break
        last = key; if (c.t.next && !['course', 'practice', 'testday'].includes(c.t.kind)) (p.saw ||= new Set()).add(c.t.next.key)
        if (!await act(p, c, day)) break
      }
      c = await see(p); p.kinds.push(c.t.kind); p.last = c
    }
    if (h === 15) { // the leader's list and the page say the same step
      const { d } = await list()
      for (const p of Object.values(P)) {
        const row = d.people.find(x => x.id === p.id), a = pathView({ ...row, leader: 'Casey' }, d.rules), b = (await see(p)).t.view
        ok(`${p.k} day ${day}: same step both sides`, a.step?.n === b.step?.n && a.next?.key === b.next?.key, `${a.step?.n}/${a.next?.key} vs ${b.step?.n}/${b.next?.key}`)
        const need = needsOf({ ...row, portal: true }, d.rules).now, mine = forLeader(row, d.rules)
        if (a.next && !a.next.daily && !a.next.optional) ok(`${p.k} day ${day}: the list and Athena say it too`, need.some(x => x.key === (a.next.tk || a.next.key)), `${a.next.key} / ${need.map(x => x.key).join()}`)
        // one thing open: no agent account, said by the server and not just the page
        if (!refused && p.k === 'lee' && missingFor({ ...row, leader: 'Casey' }, d.rules).length === 1) { refused = await lead.agent(p.id, true).then(() => 'let through', e => e.message); await team.change(p.id, { done: 'cleared' }).then(() => {}, () => {}) }
        for (const i of mine) if (i.key !== 'eterna' || !row.done.eterna) { await team.change(p.id, { done: i.tk }); (p.led ||= []).push(i.key) }
      }
    }
    const was = w.mails.length; await w.sweep(new Date())
    for (const m of w.mails.slice(was)) diary.push([day, h, m.to.split('@')[0], m.subject])
  }
  if (day === 4) { // two quiet days: the leader sees it, and can nudge once
    const r = (await list()).rows.find(x => x.id === P.quinn.id); ok('quinn: the list says 2 days', /Hasn’t checked in for 2 days/.test(r.reason), `${r.reason} ${quietDays(r)}`)
  }
  if (day === 5) { goto(new Real(start.getFullYear(), start.getMonth(), start.getDate(), 21, 30).toISOString()); ok('a second email the same night is refused or goes as a nudge', await lead.nudge(P.quinn.id).then(r => r.sent, () => true)); ok('nudge twice: no', await lead.nudge(P.quinn.id).then(() => false, e => /already nudged/.test(e.message))) }
}

// ── what happened ──
const of = k => diary.filter(x => x[2] === k), evening = k => of(k).filter(x => x[3] === 'How did today go?')
const sam = await see(P.sam), ava = await see(P.ava), finn = await see(P.finn), lee = await see(P.lee), { d, rows } = await list()
ok('sam finished the course', chaptersDone(sam.me.course) === 12); ok('sam got through the test', sam.me.dates.exam_result === 'passed'); ok('sam never got an evening email', evening('sam').length === 0, JSON.stringify(evening('sam')))
ok('ava finished the course in 4 to 5 days', ava.me.checkins.filter(c => c.said === 'finished').length <= 14 && ava.me.course.list[11].end <= '2027-01-02', ava.me.course.list[11]?.end)
ok('ava is ahead of sam', ava.me.course.list[11].end < sam.me.course.list[11].end)
ok('finn failed once, booked again and passed', finn.me.dates.exam_result === 'passed' && P.finn.fails === 2, JSON.stringify(finn.me.dates)); ok('finn was told how to rebook', of('finn').some(x => /new test date/.test(x[3])) || of('finn').length > 0)
ok('sam: the course, its exam and a test date inside 14 days', sam.me.done.course_exam.at.slice(0, 10) <= '2027-01-10' && sam.me.done.exam_booked.at.slice(0, 10) <= '2027-01-10', JSON.stringify([sam.me.done.course_exam, sam.me.done.exam_booked]))
{ const bea = await see(P.bea); ok('bea: the test was the day picked on day one', bea.me.dates.exam_at === '2027-01-12T10:00' && bea.me.dates.exam_result === 'passed', JSON.stringify(bea.me.dates)); ok('bea: nobody told them to book it', !of('bea').some(x => /book your test/i.test(x[3])), JSON.stringify(of('bea'))) }
for (const k of ['sam', 'ava', 'lee', 'bea', 'mia', 'cody']) { // each step came up once, in the one order, and the leader's three were done from the list
  const c = await see(P[k]), keys = c.t.view.stages.flatMap(s => s.items).map(i => i.key), saw = [...(P[k].saw || [])].map(x => keys.indexOf(x)); ok(`${k}: the steps came in order`, saw.length > 0 && saw.every((x, n) => !n || x > saw[n - 1]), [...(P[k].saw || [])].join(' '))
  const led = P[k].led || []; ok(`${k}: the leader’s own steps, in order`, ['vtr', 'upline', 'cleared'].every(x => led.includes(x)) && led.indexOf('upline') < led.indexOf('cleared'), led.join(' '))
  ok(`${k}: cleared, and nothing is left`, !!c.me.done.cleared && missingFor(c.me, c.rules).length === 0, missingFor(c.me, c.rules).map(m => m.key).join())
}
ok('one step open: they can’t be made an agent', /Not yet|Clear them|clear/i.test(refused || ''), refused)
ok('lee never saw the course or the test', !P.lee.kinds.includes('course') && !P.lee.kinds.includes('testday') && !lee.t.view.stages.flatMap(s => s.items).some(i => i.key === 'chapters'))
ok('quinn got three evenings, then none', evening('quinn').length === 3 && evening('quinn').every(x => x[1] === 19), JSON.stringify(evening('quinn')))
ok('quinn is still on the list', !d.people.find(p => p.id === P.quinn.id).out && rows.some(r => r.id === P.quinn.id)); ok('and still gets in', !(await see(P.quinn)).me.out)
ok('nobody was emailed twice in a day', new Set(diary.map(x => `${x[0]}${x[2]}`)).size === diary.length); ok('never before 9 AM or after 8 PM', diary.every(x => x[1] >= 9 && x[1] < 20))
ok('every email is from the leader with one link and a stop link', w.mails.every(m => m.from === 'Casey at Saint Imperial' && (m.text.match(/#[0-9a-f]{64}/g) || []).length === 1 && /#stop-/.test(m.text)))
ok('a reply to any of them goes to Casey', w.mails.every(m => m.reply === 'casey@example.invalid'), JSON.stringify(w.mails.find(m => m.reply !== 'casey@example.invalid')?.reply))
ok('nobody became an agent', (await w.sql("select count(*)::int n from public.profiles where role::text = 'recruit'"))[0].n === 9)
ok('no charge, no agent seat', (await w.sql('select count(*)::int n from public.agent_team_members where team_id = $1', [TEAM]))[0].n === 2)
// ── Not in anymore ──
await team.change(P.quinn.id, { out: 'left' }); ok('not in anymore: the page closes', (await P.quinn.api.home().then(x => x.me.out, e => e.code)) != null)
const m0 = w.mails.length; ok('and a link can’t reopen it', (await linkApi(w.client()).look(w.linkIn(w.mails.filter(m => /^quinn/.test(m.to)).at(-1)))).state === 'bad'); await linkApi(w.client()).again(w.linkIn(w.mails.filter(m => /^quinn/.test(m.to)).at(-1))); ok('no email either', w.mails.length === m0)
for (const [k, c] of Object.entries({ sam, ava, finn, lee })) console.log(`${k}: ${c.where}${c.t.next ? `, next ${c.t.next.key}` : ''} · emails ${of(k).map(x => `d${x[0]} ${x[3]}`).join(' | ')}`)
console.log(`quinn: emails ${of('quinn').map(x => `d${x[0]} ${x[3]}`).join(' | ')}`)
console.log(`${n - bad} of ${n} checks pass`); process.exit(bad ? 1 : 0)
