// P1271 — on the test copy, signed in as made-up people: every Eterna word through the real door, then the leader's and the agent's lists on a
// computer and a phone, light and dark, the days a leader picks, the morning alert, and old lapses that aren't news.
// npm run copy -- keep supabase/migrations/398_p1271_saving_words.sql ; npm run copy -- portal ; node scripts/p1271-walk.mjs <pictures folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { change, keys, onlyOnCopy, q } from './copy/db.mjs'
import { signIn } from './copy/load.mjs'
const OUT = process.argv[2] || 'qa/p1271', PORT = 5271, base = `http://localhost:${PORT}`, MAPLE = 'c0c0c0c0-0000-4000-8000-0000000000a1', OAK = 'c0c0c0c0-1262-4000-8000-0000000000a1'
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
rows.push({ ...rows[0], STATUS: 'EFF RCB', 'POLICY #': 'CT9001', 'CLIENT NAME': 'Oldie A', REPORTED: '08/01/2026' }, { ...rows[0], STATUS: 'UW LAPSED', 'POLICY #': 'CT9002', 'CLIENT NAME': 'Oldie B', REPORTED: '08/01/2026' })
const post = async (run, rs) => { const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'policies', run, total: rs.length, rows: rs }) }); return { status: r.status, ...(await r.json()) } }
const save = async () => { const t = (await rpc(S.admin, 'door_admin')).find(x => x.team === MAPLE), x = t.runs[0]; ok('no word we don’t know', !/don’t know/.test(JSON.stringify(x.notes || x)), x.notes); if (x.status !== 'saved') await rpc(S.admin, 'door_run_answer', { p_run: x.id, p_save: true }) }
const one = await post('p1271-1', rows); ok('the door takes them', one.status === 200, one); await save()
const kept = await change(`select num, word, cls, open_on is not null and closed_on is null as open from save_policies where team_id = ${q(MAPLE)}`)
const want = { uwinprocess: 'underwriting', uwapproved: 'approved', uwdeclined: 'declined', uwlapsed: 'lapsed', uwactionneeded: 'underwriting', paymentprocessing: 'approved', effpaid: 'ok', effcancelled: 'lapsed', effrcb: 'lapsed' }
ok('all 38 kept', kept.length === 38, kept.length)
for (const r of kept) { const w = Object.keys(want).find(x => r.word.toLowerCase().replace(/[^a-z]/g, '').startsWith(x)); ok(`${r.word}: ${r.cls}`, r.cls === want[w] && r.open === (w !== 'effpaid') || /^CT900/.test(r.num) && !r.open, r) }
ok('the two old ones aren’t on the list', kept.filter(r => /^CT900/.test(r.num) && !r.open).length === 2, kept.filter(r => /^CT900/.test(r.num)))
// 2. the screens
const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]
const quick = async () => { for (let i = 0; i < 12; i++) { const t = Date.now(); await rpc(S.leader, 'my_team').catch(() => {}); if (Date.now() - t < 1200) return; await new Promise(r => setTimeout(r, 3000)) } }
async function walk(who, W, theme) {
  await quick()
  const phone = W < 768, at = `${who}-${W}-${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] })
  await c.addInitScript(([r, s, t]) => { localStorage.setItem(`sb-${r}-auth-token`, s); localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [ref, JSON.stringify(S[who]), theme])
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(20000); p.on('pageerror', e => errs.push(e.message))
  const shot = async (name, full) => { await p.waitForTimeout(500); ok(`${at} ${name}: nothing off the side`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await p.screenshot({ path: `${OUT}/${name}-${at}.png`, fullPage: !!full }) }
  try {
    if (who === 'agent') {
      await p.goto(`${base}/agent/clients?saving=1`); await p.waitForSelector('[data-saving=mine]')
      const more = p.locator('[data-saving=mine] >> text=/Show all/'); if (await more.count()) await more.click()
      const t = await p.locator('[data-saving=mine]').innerText()
      ok(`${at} Action needed is there though pending ones wait 20 days`, /Action needed/.test(t) && !/In underwriting|Approved/.test(t), t.slice(0, 400)); ok(`${at} lost is last`, t.lastIndexOf('Action needed') < t.indexOf('Lost,')); ok(`${at} the old ones aren’t`, !/Oldie/.test(t)); await shot('mine')
    } else {
      await p.goto(`${base}/agent/team?tab=agents&saving=1`); await p.waitForSelector('[data-saving-team]'); await p.waitForTimeout(700)
      const g = p.locator('[data-saving-group=lost]'); ok(`${at} no lost one among those to pick or being worked`, !/Lost,/.test((await p.locator('[data-saving-group]:not([data-saving-group=lost])').allInnerTexts()).join()))
      await g.locator('button').first().click(); await p.waitForTimeout(400); const l = g.locator('[data-saving-item]').first(), id = await l.getAttribute('data-saving-item'); await l.locator('.s40-open').click(); await p.waitForTimeout(300)
      const t = await l.innerText(); ok(`${at} a lost one: only take it off`, /Take it off the list/.test(t) && !/Offer|keeps trying|Give to our team/.test(t), t); await l.scrollIntoViewIfNeeded(); await shot('team')
      await l.getByText('Take it off the list').click(); await p.waitForSelector(`[data-saving-item="${id}"]`, { state: 'detached' }); ok(`${at} it’s off, saved`, (await change(`select closed_how from save_policies where id = ${q(id)}`))[0].closed_how === 'gone')
      if (W > 768 && theme === 'light') { await rpc(S.leader, 'save_days_set', { p_pending: 20, p_leader: 3, p_decide: 6 }) }
    }
  } catch (e) { ok(`${at} got to the end`, false, e.message); await p.screenshot({ path: `${OUT}/stuck-${at}.png` }) }
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
try {
  for (const W of [1440, 390]) for (const theme of ['light', 'dark']) for (const w of ['leader', 'agent']) await walk(w, W, theme)
  // the morning alert, as the 8:40 AM timer would send it: once with everything, once with only lost ones left
  const bell = async () => (await change(`delete from notifications where type in ('save_mine', 'save_team') and created_at > now() - interval '1 hour'; select save_daily(); select n.type, n.title, n.detail from notifications n where n.type in ('save_mine', 'save_team') and n.created_at > now() - interval '5 minutes'`))
  let x = await bell(), m = x.find(r => r.type === 'save_mine'); ok('the alert says what can be saved first, then what’s lost', /^\d+ policies need saving$/.test(m?.title) && /lapsed, and \d+ more\. \d+ others were lost\.$/.test(m?.detail), x); console.log(m?.title, '|', m?.detail)
  await change(`update save_policies set closed_on = current_date, closed_how = 'gone' where team_id = ${q(MAPLE)} and not (word ilike 'EFF RCB%' or word ilike 'EFF CANC%'); select 1 ok`)
  x = await bell(); m = x.find(r => r.type === 'save_mine'); ok('only lost ones left: said as lost', /policies were lost$/.test(m?.title) && /nothing to save/.test(m?.detail), x); ok('and their leader hears nothing', !x.some(r => r.type === 'save_team'), x); console.log(m?.title, '|', m?.detail)
} finally { await b.close(); await clean() }
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
