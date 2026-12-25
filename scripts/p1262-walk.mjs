// P1262 — on the test copy, signed in as made-up people: a leader, an agency owner and an agent open Add, on a computer and a phone,
// light and dark; and every Eterna word goes through the real door and is read on the agent's and the leader's screens.
// npm run copy -- functions eterna-door athena team-ai ; npm run copy -- portal ; node scripts/p1262-walk.mjs <pictures folder> [leader-390-light,... only these]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { change, keys, onlyOnCopy, q } from './copy/db.mjs'
import { signIn } from './copy/load.mjs'
const OUT = process.argv[2] || 'qa/p1262', ONLY = process.argv[3]?.split(','), PORT = 5262, base = `http://localhost:${PORT}`, MAPLE = 'c0c0c0c0-0000-4000-8000-0000000000a1', OAK = 'c0c0c0c0-1262-4000-8000-0000000000a1'
mkdirSync(OUT, { recursive: true })
const k = await keys(); onlyOnCopy('This walk', k.url, k.service)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 500)) } }
const clean = () => change(`delete from agent_teams where id = ${q(OAK)}; delete from save_policies where team_id = ${q(MAPLE)}; delete from save_teams where team_id = ${q(MAPLE)}; delete from team_people where team_id = ${q(MAPLE)} and name = 'Felix Ward'; delete from door_runs where team_id = ${q(MAPLE)}; delete from door_teams where team_id = ${q(MAPLE)}; delete from notifications where type in ('save_mine', 'save_team') and profile_id in (select agent_id from agent_team_members where team_id = ${q(MAPLE)}); select 1 as ok`)
await clean()
await change(`insert into agent_teams (id, name, leader_id, kind, status) select ${q(OAK)}, 'Oak Hill Agency', id, 'agency', 'active' from profiles where email = 'agent1@example.com'; insert into agent_team_members (team_id, agent_id, role, how) select ${q(OAK)}, id, 'leader', 'admin' from profiles where email = 'agent1@example.com' on conflict do nothing; insert into save_teams (team_id, is_on) values (${q(MAPLE)}, true); insert into team_people (team_id, name, step, agent_id) select ${q(MAPLE)}, full_name, 'selling', id from profiles where email = 'full@ohvara.internal'; select 1 as ok`)
const S = Object.fromEntries(await Promise.all(Object.entries({ admin: 'admin@ohvara.internal', leader: 'leader@ohvara.internal', owner: 'agent1@example.com', agent: 'full@ohvara.internal' }).map(async ([w, e]) => [w, await signIn(e)])))
const as = s => createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } })
const rpc = async (s, f, a) => { const r = await as(s).rpc(f, a); if (r.error) throw new Error(`${f}: ${r.error.message}`); return r.data }

// 1. every word, through the real door
await rpc(S.admin, 'door_set', { p_team: MAPLE, p_on: true })
const { key } = await rpc(S.admin, 'door_key_new', { p_team: MAPLE })
const T = ['', 'Action', 'Action Conservation', 'CHARGEBACK'], WORDS = ['UW IN PROCESS', 'uw approved', 'UW DECLINED', 'UW LAPSED', 'UW ACTION NEEDED', 'Payment Processing', 'EFF PAID', 'EFF CANCELLED', 'EFF RCB']
const rows = WORDS.flatMap((w, i) => T.map((t, j) => ({ STATUS: `${w} ${t}`.trim(), 'POLICY #': `CT${i}${j}00`, 'CLIENT NAME': `${['Maria', 'Tom', 'Ann', 'Lee', 'Joy', 'Sam', 'Zoe', 'Ed', 'Nia'][i]} ${'ABCD'[j]}`, AGENT: 'Felix Ward', CARRIER: 'Americo', ST: 'TX', AP: `$${900 + i * 10 + j}.00` })))
const post = async (run, rs) => { const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'policies', run, total: rs.length, rows: rs }) }); return { status: r.status, ...(await r.json()) } }
const save = async () => { const t = (await rpc(S.admin, 'door_admin')).find(x => x.team === MAPLE), x = t.runs[0]; ok('no word we don’t know', !/don’t know/.test(JSON.stringify(x.notes || x)), x.notes); if (x.status !== 'saved') await rpc(S.admin, 'door_run_answer', { p_run: x.id, p_save: true }) }
const one = await post('p1262-1', rows); ok('the door takes them', one.status === 200, one); await save()
const kept = await change(`select word, cls, open_on is not null and closed_on is null as open from save_policies where team_id = ${q(MAPLE)}`)
const want = { uwinprocess: 'underwriting', uwapproved: 'approved', uwdeclined: 'declined', uwlapsed: 'lapsed', uwactionneeded: 'underwriting', paymentprocessing: 'approved', effpaid: 'ok', effcancelled: 'lapsed', effrcb: 'lapsed' }
ok('all 36 kept', kept.length === 36, kept.length)
for (const r of kept) { const w = Object.keys(want).find(x => r.word.toLowerCase().replace(/[^a-z]/g, '').startsWith(x)); ok(`${r.word}: ${r.cls}`, r.cls === want[w] && r.open === (w !== 'effpaid'), r) }
// paid again clears it
await post('p1262-2', rows.map(r => (r['POLICY #'] === 'CT3200' ? { ...r, STATUS: 'EFF PAID Conservation' } : r))); await save()
ok('EFF PAID clears a lapse', (await change(`select cls, closed_on is not null as shut from save_policies where team_id = ${q(MAPLE)} and num = 'CT3200'`))[0].shut)

// 2. the screens
const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]
const quick = async () => { for (let i = 0; i < 12; i++) { const t = Date.now(); await rpc(S.leader, 'my_team').catch(() => {}); if (Date.now() - t < 1200) return; await new Promise(r => setTimeout(r, 3000)) } }
async function walk(who, W, theme) {
  if (ONLY && !ONLY.includes(`${who}-${W}-${theme}`)) return
  await quick()
  const phone = W < 768, at = `${who}-${W}-${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] })
  await c.addInitScript(([r, s, t]) => { localStorage.setItem(`sb-${r}-auth-token`, s); localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [ref, JSON.stringify(S[who]), theme])
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(20000); p.on('pageerror', e => errs.push(e.message))
  const shot = async (name, full) => { await p.waitForTimeout(500); ok(`${at} ${name}: nothing off the side`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await p.screenshot({ path: `${OUT}/${name}-${at}.png`, fullPage: !!full }) }
  try {
    if (who === 'agent') {
      await p.goto(`${base}/agent/team`); await p.waitForTimeout(3500); ok(`${at} no Add for an agent`, await p.locator('[data-add-open]').count() === 0)
      await p.goto(`${base}/agent/clients?saving=1`); await p.waitForSelector('[data-saving=mine]')
      const more = p.locator('[data-saving=mine] >> text=/Show all/'); if (await more.count()) await more.click()
      const t = await p.locator('[data-saving=mine]').innerText()
      for (const s of ['Action needed since', 'Lapsed', 'Lost, charged back', 'Lost, cancelled', 'Declined']) ok(`${at} says ${s}`, t.includes(s), t.slice(0, 300))
      ok(`${at} lost is last`, t.lastIndexOf('Lapsed') < t.indexOf('Lost,') && t.lastIndexOf('In underwriting') < t.indexOf('Lost,'))
      const lost = p.locator('[data-saving-item]', { hasText: 'Lost, charged back' }).first(), id = await lost.getAttribute('data-saving-item')
      ok(`${at} a lost one has no Fixed`, !/Fixed|Working on it/.test(await lost.innerText()), await lost.innerText()); await lost.scrollIntoViewIfNeeded(); await shot('saving')
      if (theme === 'light') { await lost.getByText('Take it off my list').click(); await p.waitForSelector(`[data-saving-item="${id}"]`, { state: 'detached' }); ok(`${at} off the list, saved`, (await change(`select closed_how from save_policies where id = ${q(id)}`))[0].closed_how === 'gone') }
    } else {
      await p.goto(`${base}/agent/team?tab=agents`); await p.waitForSelector('[data-add-open]'); await p.waitForTimeout(who === 'leader' ? 2500 : 1500)
      await p.click('[data-add-open]'); await p.click('[data-add=link]')
      await p.waitForSelector('[data-join-url]'); await p.waitForTimeout(700)
      const code = (await rpc(S[who], 'team_join_link')).code, url = await p.locator('[data-join-url]').innerText()
      ok(`${at} the team’s link is there`, url.endsWith(`/join/${code}`), url)
      const heads = await p.locator('[role=dialog] h2:visible, [role=dialog] h3:visible').allInnerTexts()
      if (who === 'leader') {
        ok(`${at} My link and Team link`, heads.includes('My link') && heads.includes('Team link'), heads); ok(`${at} two different links`, !(await p.locator('[data-leader-url]').innerText()).includes(code)); await shot('link-top')
        await p.locator('[data-team-link]').scrollIntoViewIfNeeded(); await shot('link-team')
        const box = p.locator('[data-team-link]'); await box.locator('[data-copy-link]').click(); ok(`${at} Copy copies the team’s link`, (await p.evaluate(() => navigator.clipboard.readText())).endsWith(`/join/${code}`))
        if (theme === 'light') { await box.locator('[role=switch], input[type=checkbox]').first().click(); await p.waitForTimeout(1200); ok(`${at} off saves`, (await change(`select is_on from team_join_links where code = ${q(code)}`).catch(async () => [{ is_on: (await rpc(S[who], 'team_join_link')).on }]))[0].is_on === false); await box.locator('[role=switch], input[type=checkbox]').first().click(); await p.waitForTimeout(1200); ok(`${at} on again`, (await rpc(S[who], 'team_join_link')).on === true) }
        await box.locator('[data-qr-open]').click(); await p.waitForTimeout(600); ok(`${at} QR opens`, await p.locator('.t84-qr img').isVisible()); await shot('link-qr')
        if (W > 768 && theme === 'light') { await p.goto(`${base}/agent/team?tab=agents&saving=1`); await p.waitForSelector('[data-saving-team]'); await p.waitForTimeout(600); const l = p.locator('[data-saving-team] [data-saving-item]', { hasText: 'Lost,' }).first(); await l.locator('.s40-open').click(); await p.waitForTimeout(400); const t = await l.innerText(); ok(`${at} a lost one: only take it off`, /Take it off the list/.test(t) && !/Offer|keeps trying|Give to our team/.test(t), t); await l.scrollIntoViewIfNeeded(); await shot('saving-team') }
      } else { ok(`${at} the owner sees what they saw`, heads.includes('Team sign-up link') && !heads.includes('My link'), heads); await shot('link') }
    }
  } catch (e) { ok(`${at} got to the end`, false, e.message); await p.screenshot({ path: `${OUT}/stuck-${at}.png` }) }
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
// one at a time: others use the copy too
try { for (const W of [1440, 390]) for (const theme of ['light', 'dark']) for (const w of ['leader', 'owner', 'agent']) await walk(w, W, theme) } finally { await b.close(); await clean() }
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
