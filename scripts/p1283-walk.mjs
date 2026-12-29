// P1283 — on the TEST COPY, a made-up team shaped like Saint Imperial: an agent three times in one Eterna update, a leader Eterna spells longer,
// Retention before and after its first policies, Pay with mostly carriers nobody checked, and the bot signed out. Leader, agent and admin, computer
// and phone, light and dark. npm run copy -- keep 404 and 406 ; -- functions eterna-door athena notify-email notify-push ; -- portal
//   node scripts/p1283-walk.mjs dist-copy <pictures>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { change, keys, onlyOnCopy } from './copy/db.mjs'
import { signIn as link } from './copy/load.mjs'
import { turn, free } from './copy/turn.mjs'
import { fits, good } from './p1243-lib.mjs'
const [DIST, OUT] = process.argv.slice(2), PORT = 5283, WEB = `http://127.0.0.1:${PORT}`, k = await keys(); onlyOnCopy('This walk', k.url, k.service); mkdirSync(OUT, { recursive: true })
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 700)) } }
await turn('P1283 walk'); setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 560000)
const id = x => `e1283099-0000-4000-8000-00000000000${x}`, U = { boss: id(1), nate: id(2), roos: id(3), pat: id(4), late: id(5) }, NAME = { boss: 'Bo Owner', nate: 'Nate Walker', roos: 'Roos Sample', pat: 'Pat Sample', late: 'Lou Later' }, T = 'b1283099-0000-4000-8000-000000000001', mail = w => `p1283-99-${w}@example.com`, CHAT = 'https://grok.com/bot/00000000-0000-4000-8000-000000001283'
const clean = `alter table profiles disable trigger user; update profiles set is_owner = false where id = '${U.boss}'; alter table profiles enable trigger user; delete from athena_people where agent_id::text like 'e1283099%'; delete from save_policies where team_id = '${T}'; delete from agent_teams where id = '${T}'; delete from auth.users where email like 'p1283-99-%'; delete from pay_proof where day = '2025-05-06'; delete from pay_rates where source = 'p1283'; delete from pay_rules where source = 'p1283'; delete from pay_carriers where name in ('Acorn Life', 'Elm Mutual', 'Oak Life', 'Pine Life'); select 1 as done`
await change(clean); const [{ today }] = await change('select door_today()::text today'), day = x => new Date(Date.parse(`${today}T12:00:00Z`) + x * 86400000).toISOString().slice(0, 10)
await change(`${Object.keys(U).map(w => `select copy.person('${U[w]}', '${mail(w)}', '${NAME[w]}', '${w === 'boss' ? 'admin' : 'agent'}')`).join('; ')};
  alter table profiles disable trigger user; update profiles set is_owner = true where id = '${U.boss}'; alter table profiles enable trigger user;
  insert into agent_teams (id, name, leader_id, kind, status, active) values ('${T}', 'P1283 walk', '${U.nate}', 'house', 'active', true); insert into agent_team_members (team_id, agent_id, role, how) values ('${T}', '${U.nate}', 'leader', 'admin'), ('${T}', '${U.roos}', 'leader', 'admin'), ('${T}', '${U.pat}', 'member', 'admin') on conflict do nothing; update agent_team_members set role = 'leader' where agent_id = '${U.roos}';
  delete from team_people where team_id = '${T}'; insert into team_people (team_id, agent_id, name, step) values ('${T}', '${U.pat}', 'Pat Sample', 'selling');
  insert into pay_carriers (name, also, need) values ('Acorn Life', '{}', 1), ('Elm Mutual', '{}', 3), ('Oak Life', '{}', 3), ('Pine Life', '{}', 3); insert into pay_rates (carrier, product, level, pct, from_day, source) values ('Acorn Life', 'Level 50-80', 80, 80, '2020-01-01', 'p1283');
  insert into pay_rules (carrier, product, kind, val, from_day, source) values ('Acorn Life', null, 'advance', 50, '2020-01-01', 'p1283'), ('Acorn Life', null, 'reserve', 5, '2020-01-01', 'p1283');
  insert into pay_proof (who, day, carrier, product, kind, entry, level, ap, gross) values ('Me', '2025-05-06', 'Acorn Life', 'Level 50-80', 'own', 'advance', 80, 2500, 1000);
  insert into team_wa_senders (team_id, sender_key, wa_name, agent_id) values ('${T}', '+15125550183', 'Pat', '${U.pat}'), ('${T}', '+15125550184', 'Nate', '${U.nate}');
  insert into team_wins (team_id, source, source_msg_id, sender_key, carrier, ap, posted_at, draft_date) select '${T}', 'whatsapp', 'p1283-99-' || p || g, case p when 'a' then '+15125550183' else '+15125550184' end, (array['Elm Mutual', 'Oak Life', 'Elm Mutual', 'Pine Life', 'Acorn Life'])[g], 900 + g * 110, '${day(-3)}T16:00:00Z', '${day(1)}'::date + g from generate_series(1, 5) g, unnest(array['a', 'b']) p; select 1 as done`)
const S = {}; for (const w of Object.keys(U)) S[w] = await link(mail(w))
const rpc = async (w, fn, a = {}) => { const r = await fetch(`${k.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: k.anon, Authorization: `Bearer ${S[w].access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(a) }), x = await r.json().catch(() => null); if (!r.ok) throw new Error(`${fn}: ${x?.message || r.status}`); return x }
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((q, s) => { let f = join(DIST, new URL(q.url, WEB).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), LOOKS = [[1440, 'light'], [390, 'dark'], [390, 'light'], [1440, 'dark']]
async function open(w, W, theme, path, look) {
  const phone = W < 768, at = `${w}-${W}-${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' })
  await c.route(/grok\.com/, r => r.fulfill({ body: 'the bot’s chat' }))
  await c.addInitScript(([key, v, t]) => { localStorage.setItem('ohvara-keep-signed-in', '1'); localStorage.setItem(key, v); localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [`sb-${new URL(k.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(S[w]), theme])
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(60000); p.on('pageerror', e => errs.push(e.message))
  const shot = async name => { await p.waitForTimeout(600); const side = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${at} ${name}: nothing off the side`, side <= 1, side); await p.screenshot({ path: `${OUT}/${name}-${at}.png` }) }
  try { await p.goto(WEB + path); await look(p, shot, at, c) } catch (e) { ok(`${at} ${path} got to the end`, false, e.message.split('\n').slice(0, 3).join(' ')); await p.screenshot({ path: `${OUT}/stuck-${at}.png` }) }
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
const TAB = '/agent/team?tab=retention', part = p => p.locator('[data-tab=retention]')
const runs = async () => (await rpc('boss', 'door_admin')).find(t => t.team === T).runs, save = async kind => rpc('boss', 'door_run_answer', { p_run: (await runs()).find(r => r.kind === kind && r.status === 'waiting').id, p_save: true })
try {
  // the switches, by their own admin buttons, and Athena for the team, then somebody who joins later
  await rpc('boss', 'door_set', { p_team: T, p_on: true }); await rpc('boss', 'save_set', { p_team: T, p_on: true }); await rpc('boss', 'retention_set', { p_team: T, p_on: true }); await rpc('boss', 'pay_set', { p_team: T, p_on: true }); await rpc('boss', 'athena_team_set', { p_team: T, p_on: true })
  await change(`insert into agent_team_members (team_id, agent_id, role, how) values ('${T}', '${U.late}', 'member', 'admin'); select 1 as ok`); ok('Athena is on for somebody who joined later', (await rpc('late', 'athena_home')).on === true)
  const { key } = await rpc('boss', 'door_key_new', { p_team: T }), post = async x => { const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(x) }); return { status: r.status, body: await r.json() } }
  if (!process.env.LAST) {   // LAST=1: only Pay, the bell and the ideas
  // 1. Retention before anything was read
  for (const [W, theme] of LOOKS) await open('nate', W, theme, TAB, async (p, shot, at) => { await p.waitForSelector('[data-read=never]'); const t = await part(p).innerText(); ok(`${at} one line, no zeros, no list, no admin’s step`, /Nothing from Eterna yet/.test(t) && !/\b0\b|0%|Pat|waiting for a Save/.test(t) && await p.locator('.r70-kpis, .r70-card, [data-next]').count() === 0, t); await shot('ret-empty') })
  // 2. the door: Pat three times, the finished row in the middle; a leader under a longer name
  const O = (a, s, npn) => ({ 'Agent Name': a, NPN: npn, Status: s, 'Last Updated': day(-3) }), sent = await post({ type: 'onboarding', run: 'p1283-o1', total: 4, rows: [O('Pat Sample', 'Invalid', '20012831'), O('Pat Sample', 'Onboarding Complete', '20012831'), O('Pat Sample', 'Invalid', '20012831'), O('Roosens Sample', 'Approved', '20012832')] })
  ok('the door takes it and says what it put together', sent.status === 200 && /put together/.test(sent.body.notes.join()), sent); let r = (await runs()).find(x => x.kind === 'onboarding'); ok('one change for Pat, the furthest step', r.status === 'waiting' && r.items.length === 1 && /Onboarding Complete/.test(r.items[0].words.join()), r)
  await save('onboarding'); ok('saved so', (await change(`select eterna ->> 'status' s from team_people where team_id = '${T}' and agent_id = '${U.pat}'`))[0].s === 'Onboarding Complete')
  // 3. policies come in and wait
  const Q = (a, num, st, ap, f) => ({ STATUS: st, 'POLICY #': num, 'CLIENT NAME': `${f} Q`, AGENT: a, CARRIER: 'Elm Mutual', ST: 'TX', AP: `$${ap}.00` }), rows = [...Array.from({ length: 12 }, (_, i) => Q('Pat Sample', `P83${i}0`, 'EFF PAID', 800 + i, 'Ann')), Q('Pat Sample', 'P83X1', 'EFF MISSED PAYMENT', 1500, 'Mona'), Q('Roosens Sample', 'R83X1', 'EFF PAID', 700, 'Rae')]
  ok('the leader’s own policy is left out, said', /1 policy left out/.test((await post({ type: 'policies', run: 'p1283-p1', total: 14, rows })).body.notes.join()))
  await open('nate', 390, 'light', TAB, async (p, shot, at) => { await p.waitForSelector('[data-read=never]'); ok(`${at} says one is waiting`, /A newer update is waiting for a check/.test(await part(p).innerText()), await part(p).innerText()); await shot('ret-waiting') })
  await open('boss', 1440, 'light', '/admin/agents?tab=tracker&eterna=1', async (p, shot, at) => { await p.locator('.e37 button[aria-label^="Team"]').click(); await p.locator('[role=option]', { hasText: 'P1283 walk' }).click(); await p.waitForSelector(`[data-eterna-admin="${T}"] [data-eterna-next]`); await p.locator('[data-eterna-next]').scrollIntoViewIfNeeded(); await shot('admin-waiting') })
  // 4. a leader answers about the name
  for (const [W, theme] of [[390, 'light'], [1440, 'dark']]) await open('nate', W, theme, '/agent/team?tab=agents', async (p, shot, at) => { await p.waitForSelector('[data-eterna-ask]'); const t = await p.locator('[data-eterna-ask]').innerText(); ok(`${at} asks about the longer name, and says when it counts`, /Roosens Sample/.test(t) && /It’s Roos Sample/.test(t) && /after Eterna’s next read/.test(t), t); await p.locator('[data-eterna-ask]').scrollIntoViewIfNeeded(); await shot('ask'); if (W === 1440) { await p.getByRole('button', { name: 'It’s Roos Sample' }).click(); await p.waitForSelector('[data-eterna-ask]', { state: 'detached' }) } })
  ok('Roos has a row now', (await change(`select count(*)::int n from team_people where team_id = '${T}' and agent_id = '${U.roos}'`))[0].n === 1)
  await save('policies'); await post({ type: 'policies', run: 'p1283-p2', total: 14, rows }); r = (await runs()).find(x => x.kind === 'policies' && x.status === 'waiting'); ok('the next read counts Roos’s', r?.items.length === 1 && r.items[0].name === 'Roos Sample', r); await save('policies')
  for (const [W, theme] of LOOKS) await open('nate', W, theme, TAB, async (p, shot, at) => { await p.waitForSelector('[data-person]'); const t = await part(p).innerText(); ok(`${at} real numbers`, /Pat Sample/.test(t) && /Roos Sample/.test(t) && await p.locator('[data-read=ok]').count() === 1, t.slice(0, 500)); if (theme === 'light') await shot('ret-full') })
  // 5. how old it is goes by the policies, whatever the calls did
  await change(`update team_tracker_settings set imports = imports || jsonb_build_object('policies', jsonb_build_object('at', now() - interval '50 hours'), 'agent360', jsonb_build_object('at', now())) where team_id = '${T}'; select 1 as ok`)
  await open('nate', 390, 'dark', TAB, async (p, shot, at) => { await p.waitForSelector('[data-read=late]'); ok(`${at} 2 days old`, /last read 2 days ago/.test(await p.locator('[data-read=late]').innerText())); await shot('ret-late') })
  }
  // 6. Pay, mostly carriers nobody has checked: a leader and a plain agent
  for (const who of ['pat', 'nate']) for (const [W, theme] of who === 'pat' ? LOOKS : [[1440, 'light'], [390, 'light']]) await open(who, W, theme, '/agent/pay', async (p, shot, at) => {
    await p.waitForSelector('[data-pay-cover]'); const t = await p.locator('[data-pay-cover]').innerText(), all = await p.locator('.p43').innerText(); ok(`${at} which carriers, once`, /Acorn Life so far/.test(t) && /Elm Mutual, Oak Life and Pine Life are coming/.test(t) && all.split('We haven’t checked enough').length === 1, t); await shot('pay-top')
    const f = await p.evaluate(fits); ok(`${at} pay: fits, readable, big enough to tap`, good(f), f)
    await p.locator('[data-pay-fold=unsure] button').first().click(); await p.locator('[data-pay-fold=unsure] [data-pay-deal]').first().scrollIntoViewIfNeeded(); await shot('pay-list'); ok(`${at} no line said on every deal`, !/can’t estimate this one/.test(await p.locator('[data-pay-fold=unsure]').innerText()), await p.locator('[data-pay-fold=unsure]').innerText())
    // 5 posted in the group, and Pat's 13 from Eterna
    for (const [v, re] of [['Submitted', who === 'pat' && !process.env.LAST ? /18 policies/ : /5 policies/], ['Drafts', /[1-9]\d* polic/]]) { await p.locator('.p43-views').getByText(v, { exact: true }).click(); await p.waitForTimeout(300); ok(`${at} ${v} has every deal`, re.test(await p.locator('.p43-key').innerText()), await p.locator('.p43-key').innerText()) }
  })
  // 7. signed out: the admin's bell, and it opens the bot's chat
  await change(`update door_teams set chat = '${CHAT}' where team_id = '${T}'; select 1 as ok`); ok('the bot is told to stop', (await post({ type: 'stopped', why: 'signed_out' })).status === 200)
  for (const [W, theme] of [[1440, 'light'], [390, 'dark']]) await open('boss', W, theme, '/admin', async (p, shot, at, c) => {
    await p.locator('button:has(svg.lucide-bell):visible').first().click(); const row = p.getByText('Sign the Eterna bot in again').first(); await row.waitFor(); await shot('bell'); const [pop] = await Promise.all([c.waitForEvent('page'), row.click()]); ok(`${at} one tap opens the bot’s chat`, pop.url() === CHAT, pop.url()) })
  const e = await change(`select subject, link, status::text s from notification_emails where profile_id = '${U.boss}' and type = 'eterna_stop'`).catch(async () => change(`select subject, link from notification_emails where profile_id = '${U.boss}' and type = 'eterna_stop'`)); ok('and an email, once', e.length === 1 && e[0].link === CHAT && /Sign the Eterna bot in again/.test(e[0].subject), e)
  // 8. too many ideas: the real reason
  const I = n => ({ type: 'ideas', rows: Array.from({ length: n }, (_, i) => ({ title: `Watcher: p1283 ${n} ${i}`, saw: 'made up' })) }); ok('ten get in', (await post(I(10))).status === 200); const no = await post(I(1)); ok('the eleventh hears why', no.status === 429 && /10 ideas a day/.test(no.body.error), no); await change(`delete from ideas where title like 'Watcher: p1283%'; select 1 as ok`)
} catch (e) { ok('got to the end', false, e.stack) } finally { await b.close(); await change(clean); await free() }
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
