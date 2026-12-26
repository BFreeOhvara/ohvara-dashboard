// P1264 — on the test copy, for real: a Team Leader adds two brothers with one phone and sends each their portal, both open it and fill things in, the
// list is looked at again (both still there, and "Same person?" is asked), then the leader says it's one person. One portal with both sets of answers,
// the other's old link opens it, the other sign-in is told plainly, and deleting the account takes both sign-ins (light) or, on the other sign-in, only
// what came from it (dark). Computer and phone. First, on the list itself: brothers, a couple, somebody added twice, an applicant, one portal, two portals.
//   npm run copy -- keep supabase/migrations/395_p1264_one_phone.sql ; npm run copy -- functions recruit-path ; npm run copy -- portal
//   node scripts/p1264-walk.mjs <pictures folder> [desk-light,phone-dark,... only these]
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { change, keys, onlyOnCopy, q } from './copy/db.mjs'
import { signIn } from './copy/load.mjs'
import { TEAM } from './copy/people.mjs'
import { holding } from './copy/turn.mjs'

const OUT = process.argv[2] || 'qa/p1264', ONLY = process.argv[3]?.split(','), PORT = 5264, base = `http://localhost:${PORT}`
mkdirSync(OUT, { recursive: true })
const k = await keys(); onlyOnCopy('This walk', k.url, k.service)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 500)) } }
const PHONES = `phone like '+1214555016_'`   // nobody on the copy has these
const clean = () => change(`delete from auth.users where email like 'p1264.%@example.com'; delete from team_people where team_id = ${q(TEAM)} and (name like 'Jordan P1264%' or ${PHONES}); delete from team_applications where team_id = ${q(TEAM)} and email like 'p1264.%@example.com'; delete from copy.caught where to_whom like '%p1264.%'; delete from leader_links where slug = 'p1264-walk'; delete from notifications where body like '%Quenby%' or title like '%Quenby%'; select 1 as ok`)
const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]

const mine = token => createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } })

// The list itself: rows with a check-in, a question from us and one from Athena each (and a link, a file and answers where there's a portal), the leader opens
// the page twice, and everything is counted again.
async function list() {
  await clean(); const db = mine((await signIn('test-leader-2@ohvara.internal')).access_token), sql = [], put = {}, ids = {}; let day = 0
  const add = (who, name, n, { mail, portal, days = 5 } = {}) => {
    const id = randomUUID(), at = `2026-12-${String(++day).padStart(2, '0')}`; (ids[who] ??= []).push(id); const c = put[who] ??= { rows: 0, portals: 0, checkins: 0, own: 0, athena: 0, links: 0, files: 0 }; c.rows++; c.checkins++; c.own++; c.athena++
    sql.push(`insert into team_people (id, team_id, name, phone, email, step, created_at) values (${q(id)}, ${q(TEAM)}, ${q(name)}, '+1214555016${n}', ${q(mail)}, 'studying', now() - interval '${days} days')`,
      `insert into recruit_checkins (person_id, on_day, said) values (${q(id)}, '${at}', 'finished')`, `insert into team_own_asks (person_id, ask_key, team_id, ask) values (${q(id)}, 'p1264:${day}', ${q(TEAM)}, '{"person_id":"${id}","text":"x"}')`,
      `insert into team_ai_asks (team_id, ask_key, person_id, ask, asked_on) values (${q(TEAM)}, '${id}|p1264:${day}', ${q(id)}, '{"person_id":"${id}","text":"x"}', current_date)`)
    if (portal) { c.portals++; c.links++; c.files++; sql.push(`insert into team_path (person_id, team_id, token, email, made_by, sent_at, opened_at, info) values (${q(id)}, ${q(TEAM)}, encode(extensions.gen_random_bytes(32), 'hex'), ${q(portal)}, (select leader_id from agent_teams where id = ${q(TEAM)}), now() - interval '5 days', now() - interval '${days} days', '{"street":"${day} ${who} St"}')`,
      `insert into recruit_links (hash, person_id, how) values (encode(extensions.gen_random_bytes(32), 'hex'), ${q(id)}, 'copy')`, `insert into team_path_files (person_id, kind, name, path, ready) values (${q(id)}, 'Certificate', '${day}.pdf', 'p1264/${id}.pdf', true)`) }
  }
  add('brothers', 'Chris Bellamar', 1); add('brothers', 'Christian Bellamar', 1); add('couple', 'Ann Smithson', 2, { mail: 'p1264.smithson@example.com' }); add('couple', 'Bob Smithson', 2, { mail: 'p1264.smithson@example.com' })
  add('twice', 'Sam Reedley', 3); add('twice', 'sam reedley', 3); add('mail', 'Rob Doylesford', 7, { mail: 'p1264.rob@example.com' }); add('mail', 'Rob Marshbank', 8, { mail: 'P1264.Rob@example.com' }); add('near', 'Dan Harrowgate', 9, { mail: 'p1264.dan@example.com' }); add('near', 'Danielle Harrowgate', 0, { mail: 'p1264.dan@example.com' }); add('applicant', 'Mia Torrance', 4)
  add('both', 'Kai Mossman', 5, { portal: 'p1264.kai1@example.com', days: 9 }); add('both', 'Kai Mossman', 5, { portal: 'p1264.kai2@example.com', days: 2 }); add('one', 'Lea Norwood', 6, { days: 20 }); add('one', 'Lea Norwood', 6, { portal: 'p1264.lea@example.com' })
  sql.push(`insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage) values (${q(TEAM)}, 'Mia', 'Torrance', 'p1264.mia@example.com', '+12145550164', 'TX', false, 'pending', 'studying')`)
  await change([...sql, 'select 1 as ok'].join(';\n'))
  const has = async who => (await change(`select count(*)::int rows, count(w.person_id)::int portals, sum((select count(*) from recruit_checkins x where x.person_id = p.id))::int checkins, sum((select count(*) from team_own_asks x where x.person_id = p.id and ask_key like 'p1264%'))::int own, sum((select count(*) from team_ai_asks x where x.person_id = p.id and ask_key like '%|p1264%'))::int athena,
    sum((select count(*) from recruit_links x where x.person_id = p.id))::int links, sum((select count(*) from team_path_files x where x.person_id = p.id))::int files, count(p.application_id)::int applied from team_people p left join team_path w on w.person_id = p.id where p.team_id = ${q(TEAM)} and p.id in (${ids[who].map(q)}) or (p.team_id = ${q(TEAM)} and ${who === 'applicant'} and p.name = 'Mia Torrance')`))[0]
  for (let i = 0; i < 2; i++) { const r = await db.rpc('team_tracker'); if (r.error) throw new Error(r.error.message) }
  for (const [who, rows, what] of [['brothers', 2, 'brothers, first names start the same, one phone: two people'], ['couple', 2, 'a couple with one phone and one email: two people'], ['twice', 1, 'the same person twice: one row'], ['mail', 1, 'one email and the same first name: one row'], ['near', 2, 'Dan and Danielle with one email: two people'], ['applicant', 1, 'an applicant already on the list: one row'], ['both', 2, 'one name and phone, a portal each: two rows'], ['one', 1, 'one of the two with a portal: one row']]) {
    const now = await has(who), want = { ...put[who], rows, applied: who === 'applicant' ? 1 : 0 }; ok(`list: ${what}, and nothing lost`, Object.keys(want).every(x => now[x] === want[x]), { now, want }) }
  const r = await db.rpc('team_people_same', { p_id: ids.both[0], p_other: ids.both[1], p_same: true }); ok('list: a leader says the two are one', !r.error, r.error); const now = await has('both')
  ok('list: one portal, both check-ins, links (and the other one’s emailed one), files and questions', now.rows === 1 && now.portals === 1 && now.checkins === 2 && now.links === 3 && now.files === 2 && now.own === 2 && now.athena === 2, now)
  const w = (await change(`select email, info ->> 'street' street, was from team_path where person_id in (${ids.both.map(q)})`))[0]; ok('list: the one used last, and the other one’s answers kept', w?.email === 'p1264.kai2@example.com' && w.was.some(x => /^\d+ both St$/.test(x.own?.info?.street?.v) && x.own.info.street.v !== w.street) && /^\d+ both St$/.test(w.street), w)
  // a couple with one email signs up with a leader's link: both get in, one application (there can only be one open one per email)
  const slug = (await change(`insert into leader_links (slug, leader_id, team_id) select 'p1264-walk', leader_id, id from agent_teams where id = ${q(TEAM)} on conflict do nothing; select slug from leader_links l join agent_teams t on t.id = l.team_id and t.leader_id = l.leader_id where t.id = ${q(TEAM)} and l.retired_at is null and l.is_on limit 1`))[0].slug
  const up = async (first, ph) => (await change(`select leader_link_apply('${slug}', '${first}', 'Quenby', 'p1264.quenby@example.com', '+1214555016${ph}', 'TX', false, 'new') r`))[0].r
  const [r1, r2] = [await up('Nora', 1), await up('Luis', 2)], both = await change(`select p.name, a.first_name, (select g.text from team_people_log g where g.person_id = p.id order by g.id limit 1) said from team_people p left join team_applications a on a.id = p.application_id where p.team_id = ${q(TEAM)} and p.name like '% Quenby' order by p.name desc`)
  ok('list: a couple with one email signs up: both get in, on their own rows', r1.ok && r2.ok && both.length === 2 && both[0].first_name === 'Nora' && both[1].first_name === null && /Nora Quenby has an open application with the same email/.test(both[1].said), [r1, r2, both])
  await clean()
}

async function walk(W, theme) {
  const phone = W < 768, at = `${phone ? 'phone' : 'desk'}-${theme}`; if (ONLY && !ONLY.includes(at)) return
  await clean()
  const lead = await signIn('test-leader-2@ohvara.internal'), db = mine(lead.access_token)
  const ctx = async s => { const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme }); await c.addInitScript(([r, t, v]) => { try { if (v && !sessionStorage.getItem('in')) { localStorage.setItem(`sb-${r}-auth-token`, v); sessionStorage.setItem('in', '1') } localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* about:blank */ } }, [ref, theme, s ? JSON.stringify(s) : null]); const p = await c.newPage(); p.errs = []; p.setDefaultTimeout(25000); p.on('pageerror', e => p.errs.push(e.message)); p.no = []
    p.on('response', async r => { if (r.status() >= 400 && r.url().includes(ref)) p.no.push(`${r.status()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => '')).slice(0, 300)}`) }); p.on('requestfailed', r => { if (r.url().includes(ref) && !/ABORTED/.test(r.failure()?.errorText || '')) p.no.push(`${r.failure()?.errorText} ${new URL(r.url()).pathname}`) }); return p }
  const shot = async (p, name) => { await p.waitForTimeout(600); ok(`${at} ${name}: nothing off the side`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await p.screenshot({ path: `${OUT}/${name}-${at}.png` }) }
  const has = async (p, s) => { try { await p.waitForFunction(x => document.body.innerText.includes(x), s, { timeout: 20000 }); return true } catch { return false } }
  const fn = async body => { const { data, error } = await db.functions.invoke('recruit-path', { body }); if (error) throw new Error(await error.context?.text?.() || error.message); return data }
  const L = await ctx(lead), A = await ctx(), B = await ctx()
  try {
    // 1. the leader adds two brothers with one phone, by hand
    await L.goto(`${base}/agent/team?tab=agents`); await L.waitForSelector('[data-add-open]'); await L.waitForTimeout(1500)
    for (const [name, mail] of [['Jordan P1264 Lopezza', 'p1264.lopezza@example.com'], ['Jordan P1264 Quillman', null]]) {
      await L.click('[data-add-open]'); await L.click('[data-add=add]'); await L.getByLabel('Name', { exact: true }).fill(name); await L.getByLabel('Phone (optional)').fill('(214) 555-0164'); if (mail) await L.getByLabel('Email (optional)').fill(mail)
      await L.getByRole('button', { name: mail ? 'Add and send their portal' : 'Add to the list' }).click(); await L.getByRole('dialog').waitFor({ state: 'detached' }).catch(() => {}); await L.waitForTimeout(1800)
    }
    const row = async s => (await change(`select p.id, p.name, w.user_id, w.email from team_people p left join team_path w on w.person_id = p.id where p.team_id = ${q(TEAM)} and p.name like ${q(`Jordan P1264 ${s}%`)}`))[0]
    let one = await row('Lopezza'), two = await row('Quillman'); ok(`${at} both brothers are on the list`, one && two, [one, two])
    if (!one || !two) throw new Error('not both on the list')
    ok(`${at} the first got his portal by email`, one.email === 'p1264.lopezza@example.com' && one.user_id, one)
    // 2. each opens his own link and fills things in. A second link of the first stays unopened: it's the "old link" later
    const linkA = (await fn({ action: 'copy', id: one.id })).link.split('#')[1], linkB = (await fn({ action: 'copy', id: two.id, email: 'p1264.quillman@example.com' })).link.split('#')[1], spare = (await fn({ action: 'copy', id: one.id })).link.split('#')[1]
    for (const [p, l] of [[A, linkA], [B, linkB]]) { await p.goto(`${base}/path#${l}`); const go = p.locator('[data-lets-start], [data-open-mine]').first(); await go.waitFor(); await go.click(); await p.waitForURL('**/recruit**'); await p.waitForSelector('[data-recruit], [data-lets-start]') ; if (await p.locator('[data-lets-start]').count()) await p.locator('[data-lets-start]').click(); await p.waitForTimeout(800) }
    const as = async p => { const s = await p.evaluate(r => JSON.parse(localStorage.getItem(`sb-${r}-auth-token`)), ref); return mine(s.access_token) }
    const save = async (p, c) => { const r = await (await as(p)).rpc('recruit_save', { p_change: c, p_tz: 'America/Chicago' }); if (r.error) throw new Error(r.error.message) }
    await save(A, { info: { street: '12 Oak St', city: 'Dallas', zip: '75001' } }); await save(A, { said: 'finished' }); await save(B, { info: { street: '99 Elm St' } }); await save(B, { said: 'stuck' })
    await change(`update recruit_checkins set on_day = on_day - 1 where person_id = ${q(one.id)}; insert into team_path_files (person_id, kind, name, path, ready) values (${q(one.id)}, 'Certificate', 'first.pdf', 'p1264/${one.id}.pdf', true), (${q(two.id)}, 'Certificate', 'second.pdf', 'p1264/${two.id}.pdf', true); select 1 as ok`)
    // 3. everybody looks at the list again: both still have everything, and the leader is asked
    await L.goto(`${base}/agent/team?tab=agents&person=${one.id < two.id ? two.id : one.id}`);   // it's asked on one of the two (sameAs in team1244.js)
    await L.waitForSelector('[data-same]'); await L.waitForTimeout(700)
    const now = (await change(`select (select count(*)::int from team_path w join team_people p on p.id = w.person_id where p.name like 'Jordan P1264%') portals, (select count(*)::int from recruit_checkins c join team_people p on p.id = c.person_id where p.name like 'Jordan P1264%') checkins, (select count(*)::int from recruit_links l join team_people p on p.id = l.person_id where p.name like 'Jordan P1264%') links`))[0]
    ok(`${at} two portals, two check-ins, every link`, now.portals === 2 && now.checkins === 2 && now.links === 4, now)
    ok(`${at} "Same person?"`, /Same person as Jordan P1264/.test(await L.locator('[data-same]').first().innerText()) && await has(L, 'Same phone number'), await L.locator('[data-same]').first().innerText()); await L.locator('[data-same]').first().scrollIntoViewIfNeeded(); await shot(L, 'asked')
    // 4. it's one person after all
    await L.locator('[data-same-yes]').first().click(); ok(`${at} says what happens to two portals`, await has(L, 'They each have a portal: the one used last stays, with the answers and files from both.')); await shot(L, 'sure')
    await L.locator('[data-same-join]').first().click(); ok(`${at} one row now`, await has(L, 'One row now')); await L.waitForTimeout(1500)
    const w = await change(`select p.name, p.aliases, w.email, w.user_id, w.info, w.was, (select count(*)::int from recruit_checkins c where c.person_id = p.id) checkins, (select count(*)::int from team_path_files f where f.person_id = p.id) files, (select string_agg(text, ' | ' order by id) from team_people_log g where g.person_id = p.id and kind = 'note') notes from team_people p join team_path w on w.person_id = p.id where p.name like 'Jordan P1264%'`)
    ok(`${at} one portal, the one used last`, w.length === 1 && w[0].email === 'p1264.quillman@example.com', w.map(x => [x.name, x.email]))
    const kept = w[0].was.find(x => x.here), other = w[0].was.find(x => !x.here)
    ok(`${at} both sets of answers`, w[0].info.street === '99 Elm St' && w[0].info.city === 'Dallas' && other?.own.info.street?.v === '12 Oak St' && kept?.own.info.street?.v === '99 Elm St' && w[0].checkins === 2 && w[0].files === 2, [w[0].info, w[0].was, w[0].checkins, w[0].files]); ok(`${at} History says it`, /Two rows became one\./.test(w[0].notes) && /Their two portals are one now/.test(w[0].notes), w[0].notes)
    await L.locator('details.t23-log summary').first().click().catch(() => {}); await L.locator('details.t23-log').first().scrollIntoViewIfNeeded().catch(() => {}); await shot(L, 'history')
    // 5. the other sign-in, still open on his phone
    await A.goto(`${base}/recruit`); ok(`${at} the other sign-in is told`, await has(A, 'You have one portal now') && await has(A, 'Casey made your two portals one'), (await A.evaluate(() => document.body.innerText)).slice(0, 200)); await shot(A, 'told')
    await A.locator('[data-delete-account]').click(); ok(`${at} deleting there says it's only this sign-in`, await has(A, 'This sign-in and every link we emailed it') && await has(A, 'Your portal, with everything from your other email') && !(await A.evaluate(() => document.body.innerText)).includes('as someone who left')); await shot(A, 'box')
    if (theme === 'dark') {
      // 6. he deletes only this sign-in: what came from it goes, the portal that stayed is the other's again
      await A.locator('[data-delete-word]').fill('DELETE'); await A.locator('[data-delete-yes]').click(); await A.waitForURL('**/login**')
      const left = (await change(`select w.info, w.was, w.email, (select string_agg(f.name, ',') from team_path_files f where f.person_id = p.id) files, (select count(*)::int from recruit_checkins c where c.person_id = p.id) checkins, (to_jsonb(p)::text || to_jsonb(w)::text || coalesce((select string_agg(text, ' ') from team_people_log g where g.person_id = p.id), '')) ~* 'oak st|lopezza@|dallas|75001|first.pdf' trace, (select count(*)::int from auth.users where id = ${q(other.user_id)} and deleted_at is null or email = 'p1264.lopezza@example.com') login, (select deleted_at is not null from profiles where id = ${q(other.user_id)}) gone from team_people p join team_path w on w.person_id = p.id where p.name like 'Jordan P1264%'`))[0]
      ok(`${at} what came from it is gone, and nothing else`, left.info.street === '99 Elm St' && !left.info.city && left.files === 'second.pdf' && left.checkins === 1 && !left.trace && !left.login && left.gone && !left.was.length && left.email === 'p1264.quillman@example.com', left)
      await B.goto(`${base}/recruit/info`); await B.waitForSelector('[data-recruit]'); const me = (await (await as(B)).rpc('recruit_home', { p_tz: 'America/Chicago' })).data?.me; ok(`${at} the portal that stayed still opens`, me?.info?.street === '99 Elm St' && me?.checkins?.length === 1, me?.info)
      const C = await ctx(); await C.goto(`${base}/path#${spare}`); await C.locator('[data-old-link]').click(); await C.waitForTimeout(1500); ok(`${at} the deleted one's links open nothing, and mail nobody`, await has(C, 'Check your email') && !(await change(`select 1 as x from copy.caught where to_whom like '%p1264.quillman%'`)).length); await C.context().close()
    } else {
      await A.getByRole('button', { name: 'Keep my account' }).click()
      // 6. his old link opens the one that stayed, even from there
      await A.goto('about:blank'); await A.goto(`${base}/path#${spare}`); await A.locator('[data-open-mine]').waitFor(); await A.locator('[data-open-mine]').click(); await A.waitForURL('**/recruit**'); await A.waitForSelector('[data-recruit]')
      const me = (await (await as(A)).rpc('recruit_home', { p_tz: 'America/Chicago' })).data?.me; ok(`${at} the old link opens the kept portal`, me?.info?.street === '99 Elm St' && me?.info?.city === 'Dallas' && me?.checkins?.length === 2, [me?.info, me?.checkins]); await shot(A, 'opened')
      // 7. a used one says there's one portal now, and the new one really comes, to the kept email
      const C = await ctx(); await C.goto(`${base}/path#${linkA}`); ok(`${at} a used link says there's one portal, and whom to ask`, await has(C, 'You have one portal now') && await has(C, 'Casey made your two portals one') && await has(C, 'Ask Casey')); await shot(C, 'moved')
      await C.locator('[data-old-link]').click(); ok(`${at} it offers a new one`, await has(C, 'Check your other email')); await C.waitForTimeout(1200)
      const mail = await change(`select to_whom from copy.caught where to_whom like '%p1264.%' order by id desc limit 1`); ok(`${at} which goes out, to the email that stayed`, /p1264\.quillman/.test(mail[0]?.to_whom || ''), mail); await C.context().close()
      // 8. he deletes his account: both sign-ins go
      await A.goto(`${base}/recruit/info`); await A.waitForTimeout(1500); if (!phone) await A.locator('.fx-me').click(); const del = A.locator('[data-delete-account]').first(); await del.scrollIntoViewIfNeeded(); await del.click(); await A.locator('[data-delete-word]').fill('DELETE'); await A.locator('[data-delete-yes]').click(); await A.waitForURL('**/login**')
      const gone = (await change(`select (select count(*)::int from profiles where id in (${q(w[0].user_id)}, ${q(other.user_id)}) and deleted_at is not null) profiles, (select count(*)::int from auth.users where email like 'p1264.%') logins, (select count(*)::int from team_path t join team_people p on p.id = t.person_id where p.name like 'Jordan P1264%') portals`))[0]
      ok(`${at} deleting takes both sign-ins, and frees both emails`, gone.profiles === 2 && gone.logins === 0 && gone.portals === 0, gone)
    }
    for (const [w_, p] of [['leader', L], ['first', A], ['second', B]]) ok(`${at} ${w_}: no errors`, !p.errs.length, p.errs)
  } catch (e) { ok(`${at} got to the end`, false, e.message); for (const [x, p] of [['L', L], ['A', A], ['B', B]]) if (p.errs.length || p.no.length) console.log(`   ${x}:`, JSON.stringify([p.errs, p.no.slice(-6)]).slice(0, 1500)); for (const [x, p] of [['L', L], ['A', A], ['B', B]]) await p.screenshot({ path: `${OUT}/stuck-${x}-${at}.png` }).catch(() => {}) }
  for (const p of [L, A, B]) await p.context().close()
}
// one at a time: others use the copy too
await holding('P1264 clicking through two recruits on one phone', async () => { try { if (!ONLY || ONLY.includes('list')) await list(); for (const W of [1440, 390]) for (const theme of ['light', 'dark']) await walk(W, theme) } finally { await b.close(); await clean() } })
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
