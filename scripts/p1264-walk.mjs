// P1264 — on the test copy, for real: a Team Leader adds two brothers with one phone and sends each their portal, both open it and fill things in, the
// list is looked at again (both still there, and "Same person?" is asked), then the leader says it's one person. One portal with both sets of answers,
// the other's old link opens it, the other sign-in is told plainly, and deleting the account takes both sign-ins. Computer and phone, light and dark.
//   npm run copy -- keep supabase/migrations/395_p1264_one_phone.sql ; npm run copy -- functions recruit-path ; npm run copy -- portal
//   node scripts/p1264-walk.mjs <pictures folder> [desk-light,phone-dark,... only these]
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
const clean = () => change(`delete from auth.users where email like 'p1264.%@example.com'; delete from team_people where team_id = ${q(TEAM)} and name like 'Jordan P1264%'; delete from copy.caught where to_whom like '%p1264.%'; select 1 as ok`)
const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]

async function walk(W, theme) {
  const phone = W < 768, at = `${phone ? 'phone' : 'desk'}-${theme}`; if (ONLY && !ONLY.includes(at)) return
  await clean()
  const lead = await signIn('test-leader-2@ohvara.internal'), db = createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${lead.access_token}` } } })
  const ctx = async s => { const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme }); await c.addInitScript(([r, t, v]) => { if (v && !sessionStorage.getItem('in')) { localStorage.setItem(`sb-${r}-auth-token`, v); sessionStorage.setItem('in', '1') } localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [ref, theme, s ? JSON.stringify(s) : null]); const p = await c.newPage(); p.errs = []; p.setDefaultTimeout(25000); p.on('pageerror', e => p.errs.push(e.message)); p.no = []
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
    const as = async p => { const s = await p.evaluate(r => JSON.parse(localStorage.getItem(`sb-${r}-auth-token`)), ref); return createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } }) }
    const save = async (p, c) => { const r = await (await as(p)).rpc('recruit_save', { p_change: c, p_tz: 'America/Chicago' }); if (r.error) throw new Error(r.error.message) }
    await save(A, { info: { street: '12 Oak St', city: 'Dallas', zip: '75001' } }); await save(A, { said: 'finished' }); await save(B, { info: { street: '99 Elm St' } }); await save(B, { said: 'stuck' })
    // 3. everybody looks at the list again: both still have everything, and the leader is asked
    await L.goto(`${base}/agent/team?tab=agents&person=${two.id}`); await L.waitForSelector('[data-same]'); await L.waitForTimeout(700)
    const now = (await change(`select (select count(*)::int from team_path w join team_people p on p.id = w.person_id where p.name like 'Jordan P1264%') portals, (select count(*)::int from recruit_checkins c join team_people p on p.id = c.person_id where p.name like 'Jordan P1264%') checkins, (select count(*)::int from recruit_links l join team_people p on p.id = l.person_id where p.name like 'Jordan P1264%') links`))[0]
    ok(`${at} two portals, two check-ins, every link`, now.portals === 2 && now.checkins === 2 && now.links === 4, now)
    ok(`${at} "Same person?"`, /Same person as Jordan P1264/.test(await L.locator('[data-same]').first().innerText()) && await has(L, 'Same phone number'), await L.locator('[data-same]').first().innerText()); await L.locator('[data-same]').first().scrollIntoViewIfNeeded(); await shot(L, 'asked')
    // 4. it's one person after all
    await L.locator('[data-same-yes]').first().click(); ok(`${at} says what happens to two portals`, await has(L, 'They each have a portal: the one used last stays, with the answers and files from both.')); await shot(L, 'sure')
    await L.locator('[data-same-join]').first().click(); ok(`${at} one row now`, await has(L, 'One row now')); await L.waitForTimeout(1500)
    const w = await change(`select p.name, p.aliases, w.email, w.user_id, w.info, w.was, (select count(*)::int from recruit_checkins c where c.person_id = p.id) checkins, (select string_agg(text, ' | ' order by id) from team_people_log g where g.person_id = p.id and kind = 'note') notes from team_people p join team_path w on w.person_id = p.id where p.name like 'Jordan P1264%'`)
    ok(`${at} one portal, the one used last`, w.length === 1 && w[0].email === 'p1264.quillman@example.com', w.map(x => [x.name, x.email]))
    ok(`${at} both sets of answers`, w[0].info.street === '99 Elm St' && w[0].info.city === 'Dallas' && w[0].was[0].info.street === '12 Oak St', w[0].info); ok(`${at} History says it`, /Two rows became one\./.test(w[0].notes) && /Their two portals are one now/.test(w[0].notes), w[0].notes)
    await L.locator('details.t23-log summary').first().click().catch(() => {}); await L.locator('details.t23-log').first().scrollIntoViewIfNeeded().catch(() => {}); await shot(L, 'history')
    // 5. the other sign-in, still open on his phone
    await A.goto(`${base}/recruit`); ok(`${at} the other sign-in is told`, await has(A, 'You have one portal now') && await has(A, 'Casey made your two portals one'), (await A.evaluate(() => document.body.innerText)).slice(0, 200)); await shot(A, 'told')
    // 6. his old link opens the one that stayed, even from there
    await A.goto('about:blank'); await A.goto(`${base}/path#${spare}`); await A.locator('[data-open-mine]').waitFor(); await A.locator('[data-open-mine]').click(); await A.waitForURL('**/recruit**'); await A.waitForSelector('[data-recruit]')
    const me = (await (await as(A)).rpc('recruit_home', { p_tz: 'America/Chicago' })).data?.me; ok(`${at} the old link opens the kept portal`, me?.info?.street === '99 Elm St' && me?.info?.city === 'Dallas' && me?.checkins?.length === 1, [me?.info, me?.checkins]); await shot(A, 'opened')
    // 7. a used one says so, and the new one really comes, to the kept email
    const C = await ctx(); await C.goto(`${base}/path#${linkA}`); await C.locator('[data-old-link]').click(); ok(`${at} a used link offers a new one`, await has(C, 'Check your email')); await C.waitForTimeout(1200)
    const mail = await change(`select to_whom from copy.caught where to_whom like '%p1264.%' order by id desc limit 1`); ok(`${at} which goes out, to the email that stayed`, /p1264\.quillman/.test(mail[0]?.to_whom || ''), mail); await C.context().close()
    // 8. he deletes his account: both sign-ins go
    await A.goto(`${base}/recruit/info`); await A.waitForTimeout(1500); const del = A.locator('[data-delete-account]').first(); await del.scrollIntoViewIfNeeded(); await del.click(); await A.locator('[data-delete-word]').fill('DELETE'); await A.locator('[data-delete-yes]').click(); await A.waitForURL('**/login**')
    const gone = (await change(`select (select count(*)::int from profiles where id in (${q(w[0].user_id)}, ${q(w[0].was[0].user_id)}) and deleted_at is not null) profiles, (select count(*)::int from auth.users where email like 'p1264.%') logins, (select count(*)::int from team_path t join team_people p on p.id = t.person_id where p.name like 'Jordan P1264%') portals`))[0]
    ok(`${at} deleting takes both sign-ins, and frees both emails`, gone.profiles === 2 && gone.logins === 0 && gone.portals === 0, gone)
    for (const [w_, p] of [['leader', L], ['first', A], ['second', B]]) ok(`${at} ${w_}: no errors`, !p.errs.length, p.errs)
  } catch (e) { ok(`${at} got to the end`, false, e.message); for (const [x, p] of [['L', L], ['A', A], ['B', B]]) if (p.errs.length || p.no.length) console.log(`   ${x}:`, JSON.stringify([p.errs, p.no.slice(-6)]).slice(0, 1500)); for (const [x, p] of [['L', L], ['A', A], ['B', B]]) await p.screenshot({ path: `${OUT}/stuck-${x}-${at}.png` }).catch(() => {}) }
  for (const p of [L, A, B]) await p.context().close()
}
// one at a time: others use the copy too
await holding('P1264 clicking through two recruits on one phone', async () => { try { for (const W of [1440, 390]) for (const theme of ['light', 'dark']) await walk(W, theme) } finally { await b.close(); await clean() } })
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
