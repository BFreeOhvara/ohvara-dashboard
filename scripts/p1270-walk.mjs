// P1270 — on the test copy, with made-up people and made-up Eterna updates through the real door: Retention for a leader who also sells,
// a second leader, agents, an empty team, one policy, 60 agents, and Eterna not read for 3 days; computer and phone, light and dark.
// npm run copy -- functions eterna-door athena team-ai ; npm run copy -- portal ; node scripts/p1270-walk.mjs <pictures folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { change, keys, onlyOnCopy, q } from './copy/db.mjs'
import { signIn } from './copy/load.mjs'
const OUT = process.argv[2] || 'qa/p1270', PORT = 5271, base = `http://localhost:${PORT}`, MAPLE = 'c0c0c0c0-0000-4000-8000-0000000000a1'
mkdirSync(OUT, { recursive: true })
const k = await keys(); onlyOnCopy('This walk', k.url, k.service)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 500)) } }
const T = q(MAPLE), id = e => `(select id from profiles where email = ${q(e)})`
const clean = () => change(`delete from save_policies where team_id = ${T}; delete from save_teams where team_id = ${T}; delete from team_call_days where person_id in (select id from team_people where team_id = ${T}); delete from team_people where team_id = ${T} and name in (select x from jsonb_array_elements_text(${q(JSON.stringify(ALL))}::jsonb) x);
  delete from door_runs where team_id = ${T}; delete from door_teams where team_id = ${T}; update team_people set stats = stats - 'm3' - 'd30' - 'rcb' where team_id = ${T}; update retention_teams set is_on = false, goal_d30 = 90, goal_m3 = 80, goal_rcb = 10, updated_by = null where team_id = ${T}; update agent_team_members set role = 'member' where team_id = ${T} and agent_id = ${id('agent2@example.com')}; select 1 as ok`)
// Felix Ward is full@; Lee is the leader, who also sells; Dee leads under Lee; Una has one policy; the other 57 fill the list
const F = ['Alma', 'Bram', 'Cleo', 'Dino', 'Etta', 'Fritz', 'Greta', 'Hugo', 'Isla', 'Joel'], L = ['Archer', 'Bishop', 'Castle', 'Dalton', 'Easton', 'Fowler']
const MANY = F.flatMap((f, i) => L.map((l, j) => `${f} ${l}${i * 6 + j < 57 ? '' : '!'}`)).filter(x => !x.endsWith('!')), ALL = ['Lee Sellers', 'Una Single', ...MANY]
const WAS = JSON.stringify((await change(`select imports from team_tracker_settings where team_id = ${T}`))[0]?.imports ?? null)   // put back at the end
await clean()
const DEE = (await change(`select name from team_people where team_id = ${T} and agent_id = ${id('agent2@example.com')}`))[0].name
await change(`insert into team_people (team_id, name, step, agent_id) select ${T}::uuid, x->>'n', 'selling', (select id from profiles where email = x->>'e') from jsonb_array_elements(${q(JSON.stringify([{ n: 'Lee Sellers', e: 'leader@ohvara.internal' }, ...['Una Single', ...MANY].map(n => ({ n }))]))}::jsonb) x where not exists (select 1 from team_people t where t.agent_id = (select id from profiles where email = x->>'e') and t.team_id = ${T});
  update team_people set step = 'selling' where team_id = ${T} and name = 'Felix Ward' or team_id = ${T} and agent_id = ${id('agent2@example.com')}; update agent_team_members set role = 'leader' where team_id = ${T} and agent_id = ${id('agent2@example.com')}; update team_tracker_settings set imports = '{}' where team_id = ${T}; select 1 as ok`)
const S = Object.fromEntries(await Promise.all(Object.entries({ admin: 'admin@ohvara.internal', leader: 'leader@ohvara.internal', second: 'agent2@example.com', agent: 'full@ohvara.internal', other: 'agent3@example.com' }).map(async ([w, e]) => [w, await signIn(e)])))
const as = s => createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } })
const rpc = async (s, f, a) => { const r = await as(s).rpc(f, a); if (r.error) throw new Error(`${f}: ${r.error.message}`); return r.data }
const no = async (w, p, re) => { try { await p; ok(w, false, 'it let them') } catch (e) { ok(w, re.test(e.message), e.message) } }
const quick = async () => { for (let i = 0; i < 12; i++) { const t = Date.now(); await rpc(S.leader, 'my_team').catch(() => {}); if (Date.now() - t < 1200) return; await new Promise(r => setTimeout(r, 3000)) } }

const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]
async function open(who, W, theme, path, look) {
  await quick()
  const phone = W < 768, at = `${who}-${W}-${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
  await c.addInitScript(([r, s, t]) => { localStorage.setItem(`sb-${r}-auth-token`, s); localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [ref, JSON.stringify(S[who]), theme])
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(70000)   // the copy is small: a page asks 40 things at once and they queue
 ; p.on('pageerror', e => errs.push(e.message)); const slow = new Map(); p.on('request', r => /rpc/.test(r.url()) && slow.set(r, Date.now())); p.on('requestfinished', r => slow.delete(r)); p.on('requestfailed', r => { console.log(at, 'failed', r.url().split('/rpc/')[1], r.failure()?.errorText) })
  const shot = async (name, el) => { await p.waitForTimeout(600)
    const over = await p.evaluate(() => { const v = innerWidth, l = [...document.querySelectorAll('.r70 *, .r70-mine *, .r70-person *, .r70-gform *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > v + 1 && !e.closest('.r70-scroll') }).slice(0, 3).map(e => String(e.className || e.tagName)); return document.documentElement.scrollWidth > v + 1 ? ['page', ...l] : l }); ok(`${at} ${name}: nothing off the side`, !over.length, over)
    if (phone) { const small = await p.evaluate(() => [...document.querySelectorAll('.r70 button, .r70-gform button, .r70-gform input')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 40 && !e.closest('[role=switch]') && e.getAttribute('role') !== 'switch' }).slice(0, 4).map(e => `${e.className}:${Math.round(e.getBoundingClientRect().height)}`)); ok(`${at} ${name}: big enough to tap`, !small.length, small) }
    if (el) await p.locator(el).screenshot({ path: `${OUT}/${name}-${at}.png` }); else await p.screenshot({ path: `${OUT}/${name}-${at}.png` }) }
  try { await p.goto(base + path); await look(p, shot, at) } catch (e) { ok(`${at} ${path} got to the end`, false, e.message); console.log('still waiting on:', [...slow.keys()].map(r => r.url().split('/rpc/')[1]).join(', ')); await p.screenshot({ path: `${OUT}/stuck-${at}.png` }) }
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
const TAB = '/agent/team?tab=retention', text = p => p.locator('[data-tab=retention]').innerText()

try {
  // 1. off: nothing anywhere
  ok('off: nobody has it', (await rpc(S.leader, 'retention_on')) === null && (await rpc(S.leader, 'retention_team')) === null && (await rpc(S.agent, 'retention_mine')) === null)
  await open('leader', 1440, 'light', TAB, async (p, shot, at) => { await p.waitForSelector('[data-tab=agents], [data-agents], .t30-rows'); ok(`${at} off: no tab, and the page opens on Agents`, await p.locator('[role=tab]', { hasText: 'Retention' }).count() === 0 && await p.locator('[data-tab=retention]').count() === 0) })
  // 2. an admin turns it on
  await rpc(S.admin, 'door_set', { p_team: MAPLE, p_on: true }); await rpc(S.admin, 'save_set', { p_team: MAPLE, p_on: true })
  for (const w of ['leader', 'agent']) await no(`${w} can’t turn it on`, rpc(S[w], 'retention_set', { p_team: MAPLE, p_on: true }), /Admins only/)
  ok('an admin can', (await rpc(S.admin, 'retention_set', { p_team: MAPLE, p_on: true })).find(t => t.team === MAPLE).retention === true)
  // 3. never read
  await open('leader', 390, 'light', TAB, async (p, shot, at) => { await p.waitForSelector('[data-read=never]'); const t = await text(p); ok(`${at} empty says so`, /Nothing from Eterna yet/.test(t) && !/\b0%/.test(t), t.slice(0, 400)); await shot('empty') })
  await open('agent', 1440, 'light', '/agent/team', async (p, shot, at) => { await p.waitForTimeout(4000); ok(`${at} an agent sees nothing until there’s something`, await p.locator('[data-retention=mine]').count() === 0) })
  // 4. Eterna's updates, through the door
  const { key } = await rpc(S.admin, 'door_key_new', { p_team: MAPLE })
  const send = async body => { const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json(); ok(`the door takes ${body.run}`, r.status === 200, j)
    const x = (await rpc(S.admin, 'door_admin')).find(t => t.team === MAPLE).runs.find(y => ['waiting', 'odd'].includes(y.status)); if (x) await rpc(S.admin, 'door_run_answer', { p_run: x.id, p_save: true }); return j }
  const P = (agent, num, st, ap, first, carrier = 'Americo') => ({ STATUS: st, 'POLICY #': num, 'CLIENT NAME': `${first} Q`, AGENT: agent, CARRIER: carrier, ST: 'TX', AP: `$${ap}.00` })
  const paid = (agent, tag, n) => Array.from({ length: n }, (_, i) => P(agent, `${tag}${100 + i}`, 'EFF PAID', 800 + i, 'Pat'))
  const first = [...paid('Felix Ward', 'FW', 14), P('Felix Ward', 'FWX1', 'EFF PAID', 1500, 'Mona'), P('Felix Ward', 'FWX2', 'UW IN PROCESS', 900, 'Nels'), P('Felix Ward', 'FWX3', 'EFF PAID', 1200, 'Oda'), ...paid('Lee Sellers', 'LS', 12), P('Lee Sellers', 'LSX1', 'EFF PAID', 700, 'Rae', 'Ethos'), ...paid(DEE, 'DS', 4), P('Una Single', 'US1', 'EFF PAID', 650, 'Kit'), ...MANY.flatMap((m, i) => paid(m, `M${i}N`, 1 + (i % 13)))]
  await send({ type: 'policies', run: 'p1270-1', total: first.length, rows: first })
  const now = first.map(r => ({ FWX1: { ...r, STATUS: 'EFF MISSED PAYMENT' }, FWX2: { ...r, STATUS: 'UW DECLINED' }, FWX3: { ...r, STATUS: 'EFF LAPSED' }, LSX1: { ...r, STATUS: 'EFF MISSED PAYMENT' }, M3N100: { ...r, STATUS: 'EFF LAPSED' }, M5N100: { ...r, STATUS: 'EFF MISSED PAYMENT' } }[r['POLICY #']] || r))
  await send({ type: 'policies', run: 'p1270-2', total: now.length, rows: now })
  const C = (a, i, d30, m3, rcb) => ({ '#': i, Agent: a, Comp: '110', Grade: 'B', 'Inbound calls': 5, Subs: 1, Closing: '20%', 'AP/Call': '$41.50', 'Hrs/wk': '22.5', '30-D Persist.': d30, '3-Mo Persist.': m3, 'RCB %': rcb, 'RCB AP': '$9,999', Tags: 'x' })
  const calls = [C('Felix Ward', 1, '84%', '71%', '12%'), C('Lee Sellers', 2, '96%', '88%', '3%'), C(DEE, 3, '100%', '100%', '0%'), C('Una Single', 4, '100%', '', '0%'), ...MANY.slice(0, 50).map((m, i) => C(m, i + 5, `${80 + (i % 20)}%`, `${70 + (i % 29)}%`, `${i % 16}%`))]
  await send({ type: 'calls', run: 'p1270-3', total: calls.length, rows: calls })
  const kept = JSON.stringify(await change(`select * from team_call_days where person_id in (select id from team_people where team_id = ${T})`)) + JSON.stringify(await change(`select items, notes from door_runs where team_id = ${T}`))
  ok('comp and chargeback money never came in', !/9,?999|Comp|"110"/.test(kept))
  const d = await rpc(S.leader, 'retention_team'), who = x => d.people.find(p => p.name === x)
  ok('the three numbers are in', who('Felix Ward').d30 === 84 && who('Felix Ward').m3 === 71 && who('Felix Ward').rcb === 12, who('Felix Ward')); ok('an empty cell is empty', who('Una Single').m3 === null, who('Una Single'))
  ok('three about to fall off, three fell off', d.items.filter(x => x.state === 'risk').length === 3 && d.items.filter(x => x.state === 'off').length === 3, d.items.map(x => [x.first, x.cls, x.state, x.paid]))
  ok('before or after the first payment', d.items.find(x => x.first === 'Nels')?.paid === false && d.items.find(x => x.first === 'Oda')?.paid === true, d.items.filter(x => x.state === 'off'))
  ok('no full client name', !/ Q"/.test(JSON.stringify(d.items)) && d.items.every(x => x.last1.length <= 1))
  if (process.env.SEED) { console.log('seeded'); process.exit(0) }
  // 5. who sees what
  const mine = await rpc(S.agent, 'retention_mine'); ok('an agent gets only their own', mine.people.length === 1 && mine.people[0].name === 'Felix Ward' && mine.items.every(x => x.person === mine.people[0].id) && await rpc(S.agent, 'retention_team').then(() => false, e => /Team Leaders only/.test(e.message)))
  ok('an agent can’t set goals', await rpc(S.agent, 'retention_goals_set', { p_d30: 1, p_m3: 1, p_rcb: 1 }).then(() => false, () => true)); ok('a second leader sees the team', (await rpc(S.second, 'retention_team')).people.length === d.people.length)
  ok('somebody with no policies gets nobody else’s', !JSON.stringify(await rpc(S.other, 'retention_mine')).includes('Felix'))
  for (const f of ['retention_on', 'retention_team', 'save_team', 'team_tracker', 'my_team']) { const t = []; for (let i = 0; i < 3; i++) { const a = Date.now(); await rpc(S.leader, f); t.push(Date.now() - a) } console.log(f, t.join(' '), 'ms') }
  // 6. the screens
  for (const W of [1440, 390]) for (const theme of ['light', 'dark']) await open('leader', W, theme, TAB, async (p, shot, at) => {
    await p.waitForSelector('[data-person]'); const t = await text(p), rows = () => p.locator('[data-person]')
    ok(`${at} the tab is on`, await p.locator('[role=tab][aria-selected=true]', { hasText: 'Retention' }).count() === 1); ok(`${at} first 20, then all`, await rows().count() === 20, await rows().count())
    ok(`${at} who needs help first`, /Felix Ward/.test(await rows().first().innerText()), await rows().first().innerText()); ok(`${at} “You” on the leader’s own row`, await p.locator('[data-person]', { hasText: 'Lee Sellers' }).getByText('You', { exact: true }).count() === 1)
    ok(`${at} last read`, /Eterna was last read (today|just now|\d)/i.test(t), t.slice(0, 300)); await shot('top')
    await p.getByText(/^Show all \d+ agents$/).click(); const all = await rows().count(); ok(`${at} all of them`, all === d.people.filter(x => x.k.all || x.d30 != null || x.m3 != null || x.rcb != null).length, all)
    const una = await p.locator('[data-person]', { hasText: 'Una Single' }).innerText(); ok(`${at} one policy is a count, never a percent`, /1 policy|Too few/.test(una) && !/%/.test(una), una)
    await p.locator('[data-carriers]').scrollIntoViewIfNeeded(); await shot('carriers', '[data-carriers]')
    await rows().first().click(); await p.waitForSelector('[data-retention-person]'); const dr = await p.locator('[data-retention-person]').innerText(); ok(`${at} their policies: what, when, what to do`, /Mona/.test(dr) && /Payment missed/i.test(dr) && /Oda/.test(dr) && /Fell off this month \(2\)/.test(dr), dr); await shot('person')
    const item = p.locator('[data-retention-person] .s40-open').first(); await item.waitFor(); await item.click(); await p.waitForTimeout(500); await shot('person-open')
    await p.keyboard.press('Escape'); await p.waitForTimeout(500); await p.locator('[data-goals-open]').click(); await p.waitForSelector('[data-goals]'); await shot('goals')
    if (W === 1440 && theme === 'light') {
      await p.locator('[data-goal=d30] input.tp-input').fill('95'); await p.locator('[data-goal=rcb] [role=switch]').click(); await p.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForSelector('[data-goals]', { state: 'detached' })
      const g = (await change(`select goal_d30, goal_m3, goal_rcb from retention_teams where team_id = ${T}`))[0]; ok(`${at} goals saved, one off`, g.goal_d30 === 95 && g.goal_m3 === 80 && g.goal_rcb === null, g)
      ok(`${at} and the list says so at once`, /Goal 95%/.test(await text(p)) && !/Goal under/.test(await text(p))); await rpc(S.leader, 'retention_goals_set', { p_d30: 90, p_m3: 80, p_rcb: 10 })
    }
  })
  await open('second', 1440, 'light', TAB, async (p, shot, at) => { await p.waitForSelector('[data-person]'); ok(`${at} a leader under a leader has it too, as You`, await p.locator('[data-person]').count() === 20); await p.getByText(/^Show all/).click(); ok(`${at} You`, await p.locator('[data-person]', { hasText: DEE }).getByText('You', { exact: true }).count() === 1) })
  for (const [W, theme] of [[1440, 'light'], [390, 'dark']]) await open('agent', W, theme, '/agent/team', async (p, shot, at) => { await p.waitForSelector('[data-retention=mine]'); const t = await p.locator('[data-retention=mine]').innerText(); ok(`${at} their own`, /84%/.test(t) && !/Lee Sellers|Una/.test(t), t); ok(`${at} no Retention tab`, await p.locator('[role=tab]', { hasText: 'Retention' }).count() === 0); await p.locator('[data-retention=mine]').scrollIntoViewIfNeeded(); await shot('mine') })
  // 7. a leader's button in the drawer is the real one
  await open('leader', 1440, 'dark', TAB, async (p, shot, at) => { await p.locator('[data-person]', { hasText: 'Felix Ward' }).click(); await p.waitForSelector('[data-retention-person] .s40-open'); await p.locator('[data-retention-person] .s40-open').first().click(); await p.waitForTimeout(500)
    const before = await change(`select num, closed_how, holder, state from save_policies where team_id = ${T} and num = 'FWX1'`).catch(() => null); const btn = p.locator('[data-retention-person] [data-saving-item] button').filter({ hasNotText: 'Mona' }); const names = await btn.allInnerTexts(); ok(`${at} the buttons are there`, names.length > 0, { names, before }); console.log('buttons:', names.join(' | ')) })
  // 8. not read for 3 days
  await change(`update door_runs set at = at - interval '76 hours', settled_at = settled_at - interval '76 hours', seen = seen where team_id = ${T}; update team_tracker_settings set imports = (select jsonb_object_agg(key, value || jsonb_build_object('at', (value ->> 'at')::timestamptz - interval '76 hours')) from jsonb_each(imports)) where team_id = ${T}; select 1 as ok`)
  console.log('read:', JSON.stringify((await rpc(S.leader, 'retention_team')).read))
  for (const W of [1440, 390]) await open('leader', W, 'light', TAB, async (p, shot, at) => { await p.waitForSelector('[data-person]'); ok(`${at} says it may be behind`, await p.locator('[data-read=late]').count() === 1 && /3 days ago/.test(await p.locator('[data-read=late]').innerText()), await p.locator('.r70-read').innerText()); await shot('late') })
  // 9. the admin's switch
  await open('admin', 1440, 'light', '/admin/agents?tab=tracker&eterna=1', async (p, shot, at) => { await p.waitForSelector('[data-eterna-retention]'); ok(`${at} the switch is there, on`, await p.locator('[data-eterna-retention=on]').count() === 1); await p.locator('[data-eterna-retention]').scrollIntoViewIfNeeded(); await shot('admin')
    await p.locator('[data-eterna-retention] [role=switch]').click(); await p.waitForSelector('[data-eterna-retention=off]'); ok(`${at} one tap turns it off`, (await change(`select is_on from retention_teams where team_id = ${T}`))[0].is_on === false) })
  await rpc(S.admin, 'retention_set', { p_team: MAPLE, p_on: false }); ok('off again: gone at once', (await rpc(S.leader, 'retention_team')) === null && (await rpc(S.agent, 'retention_mine')) === null)
} catch (e) { ok('got to the end', false, e.stack) } finally { await b.close(); await clean(); await change(`update team_tracker_settings set imports = ${q(WAS)}::jsonb where team_id = ${T}; select 1 as ok`) }
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
