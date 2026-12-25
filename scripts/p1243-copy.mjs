// P1243 — the office side of the Pay page on the TEST COPY, signed in for real: an owner turns it on and off, opens somebody's page with a
// reason, lets real numbers in, makes the key; a bot sends slips and balances through eterna-pay with it; the agent says yes, sees them,
// says no, and they're gone. A VA and a plain admin get nothing they shouldn't. People made for it, gone after.
//   npm run copy -- keep supabase/migrations/394_p1243_pay.sql ; npm run copy -- functions eterna-pay --open ; npm run copy -- portal
//   node scripts/p1243-copy.mjs dist-copy [pictures]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { change, keys, onlyOnCopy } from './copy/db.mjs'
import { signIn as link } from './copy/load.mjs'
import { free, turn } from './copy/turn.mjs'
import { fits, good } from './p1243-lib.mjs'
const [DIST, OUT] = process.argv.slice(2), PORT = 5246, WEB = `http://127.0.0.1:${PORT}`, k = await keys(); onlyOnCopy('This walk', k.url, k.service); if (OUT) mkdirSync(OUT, { recursive: true })
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 700)) } }
const soon = async (f, ms = 12000) => { for (const end = Date.now() + ms; ;) { if (await f().catch(() => false)) return true; if (Date.now() > end) return false; await new Promise(r => setTimeout(r, 200)) } }
await turn('the office side of the Pay page')
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 280000)
const id = x => `e1243099-0000-4000-8000-00000000000${x}`, U = { boss: id(1), nate: id(2), ana: id(3), ben: id(4), help: id(5) }, NAME = { boss: 'Bo Owner', nate: 'Nate Lead', ana: 'Ana Agent', ben: 'Ben Mate', help: 'Hal Helper' }, T = 'b1243099-0000-4000-8000-000000000001', mail = w => `p1243-99-${w}@example.com`
const clean = `alter table profiles disable trigger user; update profiles set is_owner = false where id = '${U.boss}'; alter table profiles enable trigger user; delete from agent_teams where id = '${T}'; delete from auth.users where email like 'p1243-99-%'; delete from pay_proof where day = '2025-05-05'; delete from pay_rates where source = 'made up'; delete from pay_rules where source = 'made up'; delete from pay_carriers where name in ('Acorn Life', 'Overrides'); select 1 as done`
await change(clean); const [{ today }] = await change('select door_today()::text today'), day = x => new Date(Date.parse(`${today}T12:00:00Z`) + x * 86400000).toISOString().slice(0, 10)
await change(`${Object.keys(U).map(w => `select copy.person('${U[w]}', '${mail(w)}', '${NAME[w]}', '${['boss', 'help'].includes(w) ? 'admin' : 'agent'}')`).join('; ')};
  alter table profiles disable trigger user; update profiles set is_owner = true where id = '${U.boss}'; alter table profiles enable trigger user;
  insert into agent_teams (id, name, leader_id, kind, status, active) values ('${T}', 'Pay walk office', '${U.nate}', 'house', 'active', true); insert into agent_team_members (team_id, agent_id, role, how) values ('${T}', '${U.nate}', 'leader', 'admin'), ('${T}', '${U.ana}', 'member', 'admin'), ('${T}', '${U.ben}', 'member', 'admin');
  insert into team_people (team_id, agent_id, name) values ('${T}', '${U.nate}', 'Nate Lead'), ('${T}', '${U.ana}', 'Ana Agent'), ('${T}', '${U.ben}', 'Ben Mate') on conflict do nothing;
  insert into pay_carriers (name, also, need) values ('Acorn Life', '{ACN}', 1), ('Overrides', '{}', 1); insert into pay_rates (carrier, product, level, pct, from_day, source) values ('Acorn Life', 'Level 50-80', 80, 80, '2020-01-01', 'made up');
  insert into pay_rules (carrier, product, kind, val, from_day, source) values ('*', null, 'advance', 50, '2020-01-01', 'made up'), ('*', null, 'reserve', 5, '2020-01-01', 'made up'), ('*', null, 'lag', 1, '2020-01-01', 'made up'), ('*', null, 'bank', 1, '2020-01-01', 'made up');
  insert into pay_proof (who, day, carrier, product, kind, entry, level, ap, gross) values ('Me', '2025-05-05', 'Acorn Life', 'Level 50-80', 'own', 'advance', 80, 2500, 1000);
  insert into team_wa_senders (team_id, sender_key, wa_name, agent_id) values ('${T}', '+15125550199', 'Ana', '${U.ana}');
  insert into team_wins (team_id, source, source_msg_id, sender_key, carrier, ap, posted_at, draft_date) values ('${T}', 'whatsapp', 'p1243-99-1', '+15125550199', 'ACN', 1000, '${day(-1)}T16:00:00Z', '${today}'); select 1 as done`)
const S = {}; for (const w of Object.keys(U)) S[w] = await link(mail(w)); S.va = await link('va@ohvara.internal')
const rpc = async (w, fn, a = {}) => { const r = await fetch(`${k.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: k.anon, ...(w ? { Authorization: `Bearer ${S[w].access_token}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(a) }), x = await r.json().catch(() => null); if (!r.ok) throw Object.assign(new Error(x?.message || `${r.status}`), { code: x?.code }); return x }
const no = async (w, p, re = /./) => { try { const r = await p; ok(w, false, ['was allowed', r]) } catch (e) { ok(w, re.test(e.message), e.message) } }
const door = async (body, key, method = 'POST') => { const r = await fetch(`${k.url}/functions/v1/eterna-pay`, { method, headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => null) } }

const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const site = createServer((q, s) => { let f = join(DIST, new URL(q.url, WEB).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT), b = await chromium.launch()
async function open(w, W, theme, path) {
  const phone = W < 768, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago', permissions: ['clipboard-read', 'clipboard-write'] })
  await c.addInitScript(([k, v, t]) => { if (top === window && !localStorage.getItem(k)) { localStorage.setItem('ohvara-keep-signed-in', '1'); localStorage.setItem(k, v) } localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [`sb-${new URL(k.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(S[w]), theme])
  const p = await c.newPage(); p.setDefaultTimeout(20000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto(WEB + path); return p
}
const shot = async (p, at) => { await p.waitForTimeout(700); const r = await p.evaluate(fits); ok(`${at}: fits, readable, big enough to tap`, good(r), r); if (OUT) await p.screenshot({ path: `${OUT}/${at.replace(/\W+/g, '-')}.png` }) }
const shut = p => p.locator('.tp-layer [aria-label="Close"].fx-x').last().click(), txt = (p, s) => p.locator(s).first().innerText()
const gear = async p => { await p.locator('.t65-gear').first().click(); await p.click('[data-gear="pay"]'); await p.waitForSelector('[data-pay-admin]'); await p.locator('[data-pay-admin] button[aria-label^="Team"]').click(); await p.locator('[role="option"]', { hasText: 'Pay walk office' }).click(); await p.waitForSelector(`[data-pay-admin="${T}"]`) }
const stop = async (e, at) => ok(`${at} got to the end`, false, e.message.split('\n').slice(0, 4).join(' '))

try {
  // nobody it isn't for
  ok('off: nothing for the agent', await rpc('ana', 'my_pay') === null); for (const w of ['va', 'ana', 'nate']) await no(`${w} can’t open the admin side`, rpc(w, 'pay_admin').then(x => { if (x === null) throw new Error('nothing'); return x })); for (const w of ['va', 'ana', 'nate']) await no(`${w} can’t open somebody’s page`, rpc(w, 'pay_look', { p_agent: U.ana, p_why: 'curious' }))
  await no('signed out: no my_pay', rpc(null, 'my_pay')); for (const t of ['pay_people', 'pay_rates', 'pay_slips', 'pay_proof', 'pay_looks']) for (const w of ['ana', 'boss']) { const r = await fetch(`${k.url}/rest/v1/${t}?select=*`, { headers: { apikey: k.anon, Authorization: `Bearer ${S[w].access_token}` } }); ok(`${w} can’t read ${t}`, r.status >= 400, r.status) }
  for (const [t, key] of [['nobody', null], ['a wrong key', `epay_${'0'.repeat(64)}`], ['the other door’s key', `edoor_${'0'.repeat(64)}`]]) ok(`the door: ${t} gets nothing`, (await door({ type: 'who' }, key)).status === 401); ok('the door only takes POST', (await door(null, null, 'GET')).status === 405)

  // the owner turns it on, on a computer
  let p = await open('boss', 1440, 'light', '/admin/agents?tab=tracker'), key
  try {
    await gear(p); await p.getByRole('switch', { name: 'Agents see their Pay page' }).click(); ok('the owner turns it on', await soon(async () => !!(await rpc('ana', 'my_pay'))?.on)); await shot(p, 'owner 1440 light')
    await no('a plain admin can’t let real numbers in', rpc('help', 'pay_real_set', { p_team: T, p_on: true }), /owner/); await no('or make a key', rpc('help', 'pay_key_new', { p_team: T }), /owner/)
    await p.getByRole('switch', { name: 'Let agents bring in their real pay' }).click(); await p.click('[data-pay-newkey]'); await p.waitForSelector('[data-pay-key]'); key = (await txt(p, '[data-pay-key] code')).trim(); ok('the key shows once', /^epay_[0-9a-f]{64}$/.test(key)); await p.click('[data-pay-text]'); ok('the bot’s instructions copy, without the key', await soon(async () => { const t = await p.evaluate(() => navigator.clipboard.readText()); return /OHVARA_PAY_KEY/.test(t) && t.includes('/functions/v1/eterna-pay') && !t.includes(key) })); await p.locator('[data-pay-newkey]').dblclick(); await p.waitForTimeout(400); ok('a double tap on a new key doesn’t stop the one that works', (await door({ type: 'who' }, key)).status === 200); if (!await p.getByText('Keep this one').isVisible()) await p.click('[data-pay-newkey]'); await p.getByText('Keep this one').click(); ok('nor does asking and keeping it', (await door({ type: 'who' }, key)).status === 200); ok('no errors', !p.errs.length, p.errs)
  } catch (e) { await stop(e, 'owner'); if (OUT) await p.screenshot({ path: `${OUT}/stuck-owner.png` }) } await p.context().close()
  let r = await door({ type: 'who' }, key); ok('the bot: nobody has said yes', r.status === 200 && r.body.read.length === 0, r)

  // the agent says yes, on a phone
  p = await open('ana', 390, 'dark', '/agent/pay?open=how')
  try {
    await p.waitForSelector('[data-pay-howto]'); await p.getByRole('switch', { name: 'Bring in my real pay' }).click(); await p.waitForSelector('[data-pay-real=yes]'); r = await door({ type: 'who' }, key); ok('now the bot reads that one person', JSON.stringify(r.body.read) === '["Ana Agent"]', r)
    const row = (o = {}) => ({ 'Processed At': `${today.slice(5, 7)}/${today.slice(8)}/${today.slice(0, 4)} 12:05 PM`, 'Entry Type': 'Advance', 'Policy #': 'AC-1', 'Writing Agent': 'Ana Agent', Carrier: 'ACN', Product: 'Level 50-80', 'Payment Type': 'Advance', 'Commission Type': 'Own', 'Annual Premium': '$1,000.00', 'Gross Amount': '$400.00', 'Commission Change': '$377.00', 'Reserve Change': '$23.00', ...o })
    r = await door({ type: 'slips', run: 'walk-0001', agent: 'Ana Agent', rows: [row(), row({ 'Policy #': 'AC-2', 'Entry Type': 'Chargeback', 'Commission Change': '($50.00)', 'Gross Amount': '($50.00)', 'Reserve Change': '$0.00' })] }, key); ok('slips come in', r.status === 200, r); r = await door({ type: 'slips', run: 'walk-0002', agent: 'Ana Agent', rows: [row()] }, key); ok('the same line again adds nothing', (await change('select count(*)::int c from pay_slips'))[0].c === 2, r)
    r = await door({ type: 'slips', run: 'walk-0003', agent: 'Ben Mate', rows: [row({ 'Writing Agent': 'Ben Mate' })] }, key); ok('somebody who didn’t say yes: nothing kept', (await change(`select count(*)::int c from pay_slips where agent_id <> '${U.ana}'`))[0].c === 0, r); r = await door({ type: 'slips', run: 'walk-0004', agent: 'Ana Agent', rows: [row({ SSN: '123-45-6789' })] }, key); ok('a Social Security number refuses the whole message', r.status === 422, r)
    r = await door({ type: 'balances', run: 'walk-0001', rows: [{ Agent: 'Ana Agent', 'Commission Balance': '($12.50)', Reserve: '$412.50', 'Carrier Debt': '$0.00' }] }, key); ok('the balance comes in', r.status === 200, r)
    const lands = (await change(`select pay_workday('${today}'::date, 1)::text d`))[0].d; await p.goto(`${WEB}/agent/pay?view=paid&month=${lands.slice(0, 7)}&open=how`); await p.waitForSelector('[data-pay-real=yes] .p43-real'); ok('their balance and reserve show', /-\$12\.50/.test(await txt(p, '.p43-real')) && /\$377\.68/.test(await txt(p, '.p43-real')), await txt(p, '.p43-real')); await p.locator('[data-pay-real=yes]').scrollIntoViewIfNeeded(); await shot(p, 'agent real 390 dark'); await shut(p); await p.waitForTimeout(400)
    ok('Paid is Eterna’s own number', await txt(p, '[data-pay-paid]') === '$327.00', await txt(p, '[data-pay-paid]')); await p.click(`[data-day="${lands}"]`); await p.waitForSelector('[data-pay-event]'); const t = await txt(p, '[data-pay-day]'); ok('each line says it’s from Eterna’s slip, and what was taken back', /Eterna’s slip/.test(t) && /\$23\.00 went to your reserve/.test(t) && /Eterna took this back/.test(t), t); await shot(p, 'agent slips 390 dark'); await shut(p); ok('no errors', !p.errs.length, p.errs)
  } catch (e) { await stop(e, 'agent'); if (OUT) await p.screenshot({ path: `${OUT}/stuck-agent.png` }) } await p.context().close()
  for (const w of ['nate', 'ben']) { const d = JSON.stringify(await rpc(w, 'my_pay')); ok(`${w} sees nothing of Ana’s`, !/327|377|12\.5|Ana/.test(d.replace(/"people":\[[^\]]*\]/, '')), d.slice(0, 400)) }

  // somebody opens her page, on a phone, and she sees that
  p = await open('help', 390, 'light', '/admin/agents?tab=tracker')
  try {
    await gear(p); await p.locator('[data-pay-open] button[aria-label^="Who"]').click(); await p.locator('[role="option"]', { hasText: 'Ana Agent' }).click(); await p.fill('[data-pay-open] input', 'She asked about a slip'); await p.locator('[data-pay-open] .tp-primary').click(); await p.waitForSelector('.tp-sheet [data-pay]'); ok('it opens, to look only', /They can see that you opened this/.test(await p.locator('.tp-sheet').last().innerText()) && await p.locator('.tp-sheet .p43-change, .tp-sheet .p43-form').count() === 0); await shot(p, 'admin look 390 light')
    const me = await rpc('ana', 'my_pay'); ok('she sees who and why, once', me.looks.length === 1 && me.looks[0].by === 'Hal Helper' && me.looks[0].why === 'She asked about a slip', me.looks); const log = await change(`select action, new_values::text d from admin_audit_log where actor = '${U.help}' order by at desc limit 5`); ok('and it’s in the audit log, with why and no amount', log.some(l => l.action === 'pay_looked' && /She asked about a slip/.test(l.d) && !/\d{2}\.\d{2}/.test(l.d)), log); ok('no errors', !p.errs.length, p.errs)
  } catch (e) { await stop(e, 'look'); if (OUT) await p.screenshot({ path: `${OUT}/stuck-look.png` }) } await p.context().close()

  // she says no: gone. Then the owner turns the lot off
  p = await open('ana', 1440, 'dark', '/agent/pay?open=how')
  try { await p.waitForSelector('[data-pay-real=yes]'); ok('she reads who opened it', /Hal Helper/.test(await txt(p, '[data-pay-looks]')) && /She asked about a slip/.test(await txt(p, '[data-pay-looks]'))); await shot(p, 'agent how 1440 dark'); await p.getByRole('switch', { name: 'Bring in my real pay' }).click(); await p.waitForSelector('[data-pay-real=no]'); ok('no means erased', (await change('select (select count(*) from pay_slips)::int + (select count(*) from pay_balances)::int c'))[0].c === 0); r = await door({ type: 'slips', run: 'walk-0009', agent: 'Ana Agent', rows: [] }, key); ok('and nothing more comes in', (await door({ type: 'who' }, key)).body.read.length === 0) } catch (e) { await stop(e, 'no'); console.log('  on screen:', (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400), p.url(), p.errs, JSON.stringify((await rpc('ana', 'my_pay')).real)); if (OUT) await p.screenshot({ path: `${OUT}/stuck-no.png` }) } await p.context().close()
  await rpc('boss', 'pay_real_set', { p_team: T, p_on: false }); ok('off: the key stops', [401, 409].includes((await door({ type: 'who' }, key)).status)); await rpc('boss', 'pay_set', { p_team: T, p_on: false }); ok('and off is off', await rpc('ana', 'my_pay') === null)

  // a VA
  p = await open('va', 1440, 'light', '/va'); await p.waitForTimeout(3500); ok('a VA has no Pay anywhere', !/\bPay page\b|Bring in my real pay/.test(await p.locator('body').innerText())); await p.goto(`${WEB}/agent/pay`); await p.waitForTimeout(2500); ok('not by its address either', await p.locator('[data-pay]').count() === 0, p.url()); ok('no errors', !p.errs.length, p.errs); await p.context().close(); ok('and my_pay gives a VA nothing', await rpc('va', 'my_pay') === null)
} catch (e) { await stop(e, 'the walk') } finally { await b.close(); site.close(); await change(clean).catch(e => console.log('NOT CLEANED UP', e.message)); await free() }
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
