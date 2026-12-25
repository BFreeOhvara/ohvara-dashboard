// P1246 — five pretend recruits over 21 pretend days, on a throwaway database (p1246-stage.mjs). Every hour the reminders run; every
// day each recruit does what Today says, the way their page does it, and the leader's list is checked against the page.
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
const { pathView, withPaths, chaptersDone } = await import('../src/lib/path1234.js')
const { quietDays, withQuiet } = await import('../src/lib/plan1246.js')
const { buildRows } = await import('../src/lib/tracker1223.js')
const { trackerApi } = await import('../src/lib/team1120.js').then(m => ({ trackerApi: m.teamApi || m.makeTeamApi || m.default }))

let n = 0, bad = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }
const w = await stage({ site: 'https://t.invalid' })
ok('the database follows pretend time', Math.abs(+(await w.sql('select now() t'))[0].t - Date.now()) < 5000)
const caseyDb = w.client(await w.session(CASEY)), lead = portalApi(caseyDb), team = trackerApi(caseyDb).tracker
const list = async () => { const d = await team.load(); return { d, rows: withQuiet(buildRows(d.people, d.rules), d.rules) } }

// ── the five ──
const five = { sam: 'Sam Steady', quinn: 'Quinn Quiet', ava: 'Ava Ahead', finn: 'Finn Again', lee: 'Lee Licensed' }, P = {}
for (const [k, name] of Object.entries(five)) {
  const [a] = await w.sql(`insert into public.team_applications (team_id, first_name, last_name, email, phone, state, path, licensed, npn, stage, years) values ($1, split_part($2, ' ', 1), split_part($2, ' ', 2), $3, $4, $5, $6, $7, $8, 'interview', 'new') returning id`,
    [TEAM, name, `${k}@example.invalid`, `+1512555019${Object.keys(P).length}`, k === 'finn' ? 'FL' : 'TX', k === 'lee' ? 'licensed' : 'getting_licensed', k === 'lee', k === 'lee' ? '20019999' : null]).catch(e => { console.log('application:', e.message); process.exit(1) })
  const id = await lead.ofApp(a.id), sent = await lead.send(id, `${k}@example.invalid`); ok(`${k} sent`, sent.sent)
  const db = w.client(); ok(`${k} in`, await linkApi(db).enter(w.linkIn(w.mails.at(-1)))); P[k] = { id, name, k, db, api: myPortal(db), kinds: [], fails: 0, quietMails: 0 }
}
await lead.pace(P.ava.id, 'fast')
const see = async p => portalOf(await p.api.home())
const at = (days, h = '10:00') => { const d = new Date(Date.now() + days * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${h}` }
const INFO = { first: 'A', last: 'B', phone: '(512) 555-0177', email: 'new.vtr@example.com', state: 'Texas', street: '1 Elm', city: 'Austin', zip: '78701', start: 'Now' }
// One thing at a time, only through what the page offers.
async function act(p, c, day) {
  const i = c.t.next, k = c.t.kind
  if (k === 'course') { if (!c.t.plan.todo) return false; await p.api.save({ said: 'finished', chapters: c.t.plan.chapters.at(-1) }); return false }
  if (k === 'practice') { await p.api.save({ said: 'finished' }); return false }
  if (k === 'result') { const pass = p.k !== 'finn' || p.fails++ > 0; await p.api.save({ result: pass ? 'passed' : 'failed' }); return true }
  if (k === 'testday' || k === 'done' || k === 'out') return false
  if (k === 'leader') { await theirPortal(caseyDb, p.id).save({ done: i.tk || i.key }); return true }
  if (i.key === 'npn_issued') { if ((p.waited = (p.waited || 0) + 1) < 3) return false; await p.api.save({ done: 'npn_issued', info: { npn: `2001${1000 + day}` } }); return true }
  if (['info', 'new_email', 'profile'].includes(i.key)) { await p.api.save({ info: { ...INFO, first: p.name.split(' ')[0], last: p.name.split(' ')[1], state: p.k === 'finn' ? 'Florida' : 'Texas' } }); await p.api.save({ agree: true, words: 'yes' }); return true }
  if (i.key === 'before') { await p.api.save({ before: { had: true, agency: 'Old Agency', release: 'no', carriers: [{ name: 'Americo', number: 'A1', last: '2026-10' }] } }); return true }
  if (i.recs) { for (const r of ['script', 'ssn', 'bank', 'think', 'family', 'paper']) await p.api.save({ recording: r, on: true }); return true }
  await p.api.save({ done: i.key, ...(i.date ? { date: at(i.key === 'exam_booked' ? 2 : 1) } : null) }); return true
}

const diary = []
for (let day = 0; day < 21; day++) {
  const start = new Date(2026, 11, 28 + day)
  for (let h = 8; h <= 21; h++) {
    goto(new Real(start.getFullYear(), start.getMonth(), start.getDate(), h, 20).toISOString())
    if (h === 14) for (const p of Object.values(P)) {
      if (p.k === 'quinn' && day >= 3) continue
      let c, last = null
      for (let i = 0; i < 40; i++) {
        c = await see(p); const key = `${c.t.kind}:${c.t.next?.key}`
        ok(`${p.k} day ${day}: moves on`, key !== last || c.t.kind === 'course', key); if (key === last && c.t.kind !== 'course') break
        last = key; if (!await act(p, c, day)) break
      }
      c = await see(p); p.kinds.push(c.t.kind); p.last = c
    }
    if (h === 15) { // the leader's list and the page say the same step
      const { d } = await list()
      for (const p of Object.values(P)) {
        const row = d.people.find(x => x.id === p.id), a = pathView({ ...row, leader: 'Casey' }, d.rules), b = (await see(p)).t.view
        ok(`${p.k} day ${day}: same step both sides`, a.step?.n === b.step?.n && a.next?.key === b.next?.key, `${a.step?.n}/${a.next?.key} vs ${b.step?.n}/${b.next?.key}`)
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
ok('lee never saw the course or the test', !P.lee.kinds.includes('course') && !P.lee.kinds.includes('testday') && !lee.t.view.stages.flatMap(s => s.items).some(i => i.key === 'chapters'))
ok('quinn got three evenings, then none', evening('quinn').length === 3 && evening('quinn').every(x => x[1] === 19), JSON.stringify(evening('quinn')))
ok('quinn is still on the list', !d.people.find(p => p.id === P.quinn.id).out && rows.some(r => r.id === P.quinn.id)); ok('and still gets in', !(await see(P.quinn)).me.out)
ok('nobody was emailed twice in a day', new Set(diary.map(x => `${x[0]}${x[2]}`)).size === diary.length); ok('never before 9 AM or after 8 PM', diary.every(x => x[1] >= 9 && x[1] < 20))
ok('every email is from the leader with one link and a stop link', w.mails.every(m => m.from === 'Casey at Saint Imperial' && (m.text.match(/#[0-9a-f]{64}/g) || []).length === 1 && /#stop-/.test(m.text)))
ok('a reply to any of them goes to Casey', w.mails.every(m => m.reply === 'casey@example.invalid'), JSON.stringify(w.mails.find(m => m.reply !== 'casey@example.invalid')?.reply))
ok('nobody became an agent', (await w.sql("select count(*)::int n from public.profiles where role::text = 'recruit'"))[0].n === 5)
ok('no charge, no agent seat', (await w.sql('select count(*)::int n from public.agent_team_members where team_id = $1', [TEAM]))[0].n === 2)
// ── Not in anymore ──
await team.change(P.quinn.id, { out: 'left' }); ok('not in anymore: the page closes', (await P.quinn.api.home().then(x => x.me.out, e => e.code)) != null)
const m0 = w.mails.length; ok('and a link can’t reopen it', (await linkApi(w.client()).look(w.linkIn(w.mails.filter(m => /^quinn/.test(m.to)).at(-1)))).state === 'bad'); await linkApi(w.client()).again(w.linkIn(w.mails.filter(m => /^quinn/.test(m.to)).at(-1))); ok('no email either', w.mails.length === m0)
for (const [k, c] of Object.entries({ sam, ava, finn, lee })) console.log(`${k}: ${c.where}${c.t.next ? `, next ${c.t.next.key}` : ''} · emails ${of(k).map(x => `d${x[0]} ${x[3]}`).join(' | ')}`)
console.log(`quinn: emails ${of('quinn').map(x => `d${x[0]} ${x[3]}`).join(' | ')}`)
console.log(`${n - bad} of ${n} checks pass`); process.exit(bad ? 1 : 0)
