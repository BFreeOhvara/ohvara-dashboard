// P1285 — on the test copy: Admin › Agents › Our team next to a Team Leader's own Team page. Maple Street is our team there (agent_team_ours()),
// with the same switches ours has on live, and made-up people, policies, deals and recruits. A test team can't stand in: the database keeps it a test team.
//   npm run copy -- busy "P1285" ; npm run copy -- keep supabase/migrations/<n>_p1285_admin_team.sql ; npm run copy -- functions send-agent-invite fulfillment-call ; npm run copy -- portal
//   node scripts/p1285-walk.mjs set <folder>            fills Maple Street and turns its switches on; what was there is kept in <folder>/was.json
//   node scripts/p1285-walk.mjs in <folder>             signs the made-up people in
//   node scripts/p1285-walk.mjs <server|tabs|people|acts|news|shut> <folder>     each on its own, a minute or less
//   node scripts/p1285-walk.mjs back <folder>           puts everything back ; npm run copy -- free
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { change, keys, onlyOnCopy, q } from './copy/db.mjs'
import { AGENCY as MAPLE } from './copy/people.mjs'
import { signIn } from './copy/load.mjs'

const [part = 'server', OUT = 'qa/p1285', size] = process.argv.slice(2), SIZES = size ? [Number(size)] : [1280, 390], WAS = join(OUT, 'was.json')
mkdirSync(OUT, { recursive: true })
const k = await keys(); onlyOnCopy('This walk', k.url, k.service)
const M = q(MAPLE), J = x => `${q(JSON.stringify(x))}::jsonb`, at = d => new Date(Date.now() + d * 864e5), day = d => at(d).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
const who = e => `(select id from profiles where email = ${q(e)})`
const SWITCHES = ['pay_teams', 'retention_teams', 'save_teams', 'idea_teams', 'deal_teams', 'athena_teams', 'team_ai', 'team_tracker_settings', 'team_news_settings', 'door_teams']
const PEOPLE = ['step', 'step_at', 'step_dates', 'stats', 'carriers', 'out', 'out_at', 'npn', 'states', 'done', 'dates', 'handler', 'check_at', 'confirmed_at', 'confirmed_by', 'updated_at']

if (part === 'set') {
  if (existsSync(WAS)) throw new Error(`${WAS} is there already: run "back" first`)
  const was = { at: new Date().toISOString(), ...(await change(`select jsonb_build_object(${[...SWITCHES, 'team_people'].map(t => `'${t}', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from ${t} x where team_id = ${M})`).join(', ')}, 'members', (select jsonb_agg(to_jsonb(x)) from agent_team_members x where team_id = ${M}), 'team_join_links', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from team_join_links x where team_id = ${M})) j`))[0].j }
  writeFileSync(WAS, JSON.stringify(was))
  await change(`insert into pay_teams (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true; insert into retention_teams (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true;
    insert into save_teams (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true; insert into idea_teams (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true;
    insert into deal_teams (team_id, form_on) values (${M}, true) on conflict (team_id) do update set form_on = true; insert into athena_teams (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true;
    insert into team_ai (team_id, is_on, cfg) values (${M}, true, '{"tracker_notes": true}') on conflict (team_id) do update set is_on = true, cfg = '{"tracker_notes": true}'; insert into team_news_settings (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true;
    insert into door_teams (team_id, is_on) values (${M}, true) on conflict (team_id) do update set is_on = true;
    insert into team_tracker_settings (team_id, paths_on, own_updates, imports) values (${M}, true, true, ${J({ policies: { at: at(-0.2).toISOString() }, agent360: { at: at(-0.2).toISOString() } })}) on conflict (team_id) do update set paths_on = true, own_updates = true, imports = excluded.imports; select 1 as ok`)
  // the people: 14 sell, the rest are on their way, two without an account, one left
  const steps = i => (i < 14 ? 'selling' : ['studying', 'exam', 'passed', 'npn', 'contracting', 'academy', 'signoff'][i % 7])
  const rows = was.team_people.sort((a, b) => (b.name === 'Felix Ward') - (a.name === 'Felix Ward') || a.name.localeCompare(b.name)).map((p, i) => ({ id: p.id, step: steps(i), at: at(-3 - i), stats: i < 14 ? { d30: 97 - i * 2, m3: 91 - i * 3, rcb: 2 + i, calls: 150 - i * 7, close: 24 - i } : null,
    carriers: i < 12 ? [{ at: day(-20), name: 'Americo', status: 'Completed' }, { at: day(-18), name: 'Foresters', status: i % 3 ? 'Completed' : 'Partial' }] : [] }))
  await change(`update team_people p set step = x->>'step', step_at = (x->>'at')::timestamptz, step_dates = jsonb_build_object(x->>'step', x->>'at'), stats = nullif(x->'stats', 'null'), carriers = x->'carriers' from jsonb_array_elements(${J(rows)}) x where p.id = (x->>'id')::uuid;
    insert into team_people (team_id, name, phone, step) values (${M}, 'Walk Nora Noacct', '+15125550141', 'exam'), (${M}, 'Walk Otis Noacct', null, 'contracting'), (${M}, 'Walk Lou Leftus', '+15125550142', 'npn'); update team_people set out = 'left', out_at = now() - interval '2 days' where team_id = ${M} and name = 'Walk Lou Leftus'; select 1 as ok`)
  const cls = ['ok', 'ok', 'ok', 'missed', 'ok', 'lapsed', 'underwriting', 'ok', 'declined', 'missed'], pol = rows.slice(0, 14).flatMap((p, i) => Array.from({ length: i ? 4 + i % 4 : 10 }, (_, j) => ({ p: p.id, key: `p1285 ${i} ${j}`, first: ['Pat', 'Mona', 'Nels', 'Oda', 'Quin', 'Rae', 'Sol', 'Tess', 'Uma', 'Vic'][j], ap: 700 + i * 31 + j * 57,
    cls: cls[(i + j) % 10], on: day(-1 - (i + j) % 20), sold: day(-40 - i * 5 - j * 9), carrier: j % 2 ? 'Americo' : 'Foresters', draft: day(5 + j) })))
  await change(`insert into save_policies (team_id, person_id, key, num, first, last1, carrier, st, ap, cls, cls_on, open_on, sold_on, draft_on, moved_at) select ${M}, (x->>'p')::uuid, x->>'key', 'W' || (row_number() over ())::text, x->>'first', 'Q', x->>'carrier', 'TX', (x->>'ap')::numeric, x->>'cls', (x->>'on')::date, (x->>'on')::date, (x->>'sold')::date, (x->>'draft')::date, (x->>'on')::timestamptz from jsonb_array_elements(${J(pol)}) x;
    insert into door_runs (team_id, kind, run, day, status, got, settled_at) values (${M}, 'policies', 'p1285-policies', ${q(day(-27))}, 'saved', ${pol.length}, now()); select 1 as ok`)
  const seats = (await change(`select m.agent_id id, p.full_name n from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = ${M} order by p.email = 'full@ohvara.internal' desc, p.full_name limit 9`))
  const wins = Array.from({ length: 26 }, (_, i) => ({ id: `p1285-${i}`, a: i % 5 === 4 ? null : seats[(i * i) % seats.length].id, key: `+1512555${String(100 + i % 9).padStart(4, '0')}`, n: seats[(i * i) % seats.length].n, ap: 600 + (i * 137) % 1500, at: at(i < 4 ? -0.02 * (i + 1) : -((i - 3) * 1.15)).toISOString(), c: i % 2 ? 'Americo' : 'Mutual of Omaha' }))
  await change(`insert into team_wa_senders (team_id, sender_key, wa_name, real_name, agent_id) values (${M}, '+15125550130', 'Big Ray', null, null), (${M}, '+15125550131', 'opal c', 'Opal Cobb', ${who('agent2@example.com')}), (${M}, '+15125550132', 'V.', null, null);
    insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at, agent_id) select ${M}, case when x->>'a' is null then 'whatsapp' else 'portal' end, x->>'id', case when x->>'a' is null then '+15125550130' end, case when x->>'a' is null then 'Big Ray' else x->>'n' end, x->>'c', 'Whole life', (x->>'ap')::numeric, (x->>'at')::timestamptz, (x->>'a')::uuid from jsonb_array_elements(${J(wins)}) x;
    insert into team_applications (team_id, created_at, first_name, last_name, email, phone, state, licensed, stage, note, source) select ${M}, now() - n * interval '1 minute', 'Walk', l, 'p1285.' || lower(l) || '@example.com', '+1512555015' || n, 'TX', n % 2 = 0, s, 'Saw it on Instagram', 'walk' from (values ('Abel', 1, 'new'), ('Bess', 2, 'new'), ('Cole', 3, 'contacted'), ('Dora', 4, 'interview'), ('Egan', 5, 'studying')) v(l, n, s);
    insert into rep_invites (token, role, created_by, invited_email, channel, team_id, expires_at) values ('p1285' || md5(random()::text), 'agent', ${who('leader@ohvara.internal')}, 'p1285.waiting@example.com', 'email', ${M}, now() + interval '6 days'); select 1 as ok`)
  console.log('Maple Street is filled:', JSON.stringify((await change(`select (select count(*) from team_people where team_id = ${M}) people, (select count(*) from save_policies where team_id = ${M}) policies, (select count(*) from team_wins where team_id = ${M}) wins, (select count(*) from team_applications where team_id = ${M}) recruits`))[0])); process.exit(0)
}
if (part === 'back') {
  const was = JSON.parse(readFileSync(WAS, 'utf8')), keep = was.team_people.map(p => q(p.id)).join(',')
  await change(`delete from save_policies where team_id = ${M} and key like 'p1285 %'; delete from door_runs where team_id = ${M} and run like 'p1285%'; delete from team_wins where team_id = ${M} and (source_msg_id like 'p1285-%'); delete from team_wa_senders where team_id = ${M} and sender_key like '+1512555013%';
    delete from team_applications where team_id = ${M} and email like 'p1285.%'; delete from rep_invites where team_id = ${M} and created_at >= ${q(was.at)}; delete from team_people where team_id = ${M} and id not in (${keep}) and (name like 'Walk %' or name in ('Big Ray', 'Raymond Hill'));   -- a WhatsApp name that posted a deal is on the list too
    delete from team_people_log where at >= ${q(was.at)} and person_id in (${keep}); update team_people p set ${PEOPLE.map(c => `${c} = x.${c}`).join(', ')} from jsonb_populate_recordset(null::team_people, ${J(was.team_people)}) x where p.id = x.id;
    update agent_team_members m set role = x.role from jsonb_populate_recordset(null::agent_team_members, ${J(was.members)}) x where m.team_id = ${M} and m.agent_id = x.agent_id and m.role <> x.role;
    insert into agent_team_members select x.* from jsonb_populate_recordset(null::agent_team_members, ${J(was.members)}) x where not exists (select 1 from agent_team_members m where m.agent_id = x.agent_id); delete from team_join_links where team_id = ${M}; insert into team_join_links select * from jsonb_populate_recordset(null::team_join_links, ${J(was.team_join_links)});
    delete from pay_looks where at >= ${q(was.at)} and why like 'Walk %'; delete from notifications where created_at >= ${q(was.at)} and profile_id in (select id from profiles where email in ('full@ohvara.internal', 'leader@ohvara.internal', 'agent3@example.com') or full_name = 'Emery Stone'); delete from whats_new_visits where admin_id = ${who('admin@ohvara.internal')};
    ${SWITCHES.map(t => `delete from ${t} where team_id = ${M}; insert into ${t} select * from jsonb_populate_recordset(null::${t}, ${J(was[t])});`).join('\n    ')} select 1 as ok`)
  const left = (await change(`select (select count(*) from team_people where team_id = ${M})::int people, (select count(*) from save_policies where team_id = ${M})::int policies, (select count(*) from team_wins where team_id = ${M})::int wins, (select count(*) from team_applications where team_id = ${M})::int recruits, (select count(*) from agent_team_members where team_id = ${M})::int members`))[0]
  const right = left.people === was.team_people.length && !left.policies && !left.wins && left.members === was.members.length
  writeFileSync(WAS.replace('was.json', `was-${Date.now()}.json`), JSON.stringify(was)); const { rmSync } = await import('node:fs'); rmSync(WAS)
  console.log(right ? 'Put back:' : 'NOT ALL PUT BACK:', JSON.stringify(left)); process.exit(right ? 0 : 1)
}

// ── the checks ──
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 1100)) } }
const WHO = { admin: 'admin@ohvara.internal', leader: 'leader@ohvara.internal', agent: 'full@ohvara.internal', va: 'va@ohvara.internal' }
const NEED = { server: ['admin', 'leader'], tabs: ['admin', 'leader'], people: ['admin', 'leader', 'agent'], acts: ['admin', 'leader'], news: ['admin'], shut: ['admin', 'leader', 'agent', 'va'], looks: ['admin'] }[part]
// signed in once for all the parts (they run side by side, and a second link for the same person ends the first); good for an hour
const SEATS = join(OUT, 'seats.json')
if (part === 'in') { writeFileSync(SEATS, JSON.stringify(Object.fromEntries(await Promise.all(Object.entries(WHO).map(async ([w, e]) => [w, await signIn(e)]))))); console.log('signed in'); process.exit(0) }
const S = JSON.parse(readFileSync(SEATS, 'utf8')); if (Object.values(S).some(x => x.expires_at * 1000 < Date.now() + 3e5)) throw new Error('Signed in too long ago: run "in" again')
const db = Object.fromEntries(NEED.map(w => [w, createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${S[w].access_token}` } } })]))
const ask = async (w, f, a) => { const r = await db[w].rpc(f, a); return r.error ? { no: r.error.message } : { ok: r.data } }

const PORT = Number(process.env.PORT) || 5285 + Object.keys({ server: 1, tabs: 1, people: 1, acts: 1, news: 1, shut: 1, looks: 1 }).indexOf(part), base = `http://localhost:${PORT}`
const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const server = createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = part === 'server' ? null : await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]
const calls = []                                              // every save a page made: [who, what]
async function open(who, W, theme, path, look) {
  const phone = W < 768, tag = `${who}-${W}-${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' })
  await c.addInitScript(([r, s, t]) => { localStorage.setItem(`sb-${r}-auth-token`, s); localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [ref, JSON.stringify(S[who]), theme])
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(40000)
  p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { const m = /\/(?:rpc|functions\/v1)\/([a-z_0-9-]+)/.exec(r.url()); if (m && r.method() === 'POST') calls.push([who, m[1]]) })
  const began = Date.now(), took = new Map(); if (process.env.TIMES) { p.on('request', r => took.set(r, Date.now())); p.on('requestfinished', r => { const m = /\/v1\/((?:rpc\/)?[a-z_0-9-]+)/.exec(r.url()); if (m && r.method() !== "OPTIONS") console.log(`   ${tag} ${m[1]} from ${took.get(r) - began} took ${Date.now() - took.get(r)}`) }) }
  p.on('response', r => { if (r.status() >= 400 && /rpc|functions|rest/.test(r.url())) r.text().then(t => errs.push(`${r.url().split('/').pop().slice(0, 60)} ${r.status()} ${t.slice(0, 160)}`)).catch(() => {}) })
  const shot = (name, o = {}) => p.screenshot({ path: join(OUT, `${name}-${tag}.png`), ...o })
  try { await p.goto(base + path); await look(p, shot) } catch (e) { ok(`${tag} ${path} got to the end`, false, e.message.slice(0, 500)); await shot('stuck').catch(() => {}) }
  ok(`${tag} ${path}: no errors`, !errs.length, [...new Set(errs)]); await c.close()
}
const still = async p => { for (let was = '', same = 0, i = 0; same < 3 && i < 60; i++) { await p.waitForTimeout(400); const now = await p.evaluate(() => document.body.innerText); same = now === was ? same + 1 : 0; was = now } }
// the tab is there and nothing in it is still on its way
const there = async (p, tab) => { await p.waitForFunction(t => { const e = document.querySelector(`[data-tab="${t}"]`); return e && !/(^|\n)Loading($|\n)/.test(e.innerText) && !e.querySelector('[data-logo-wait], .lw, .fx-soft') && e.innerText.length > 20 }, tab, { timeout: 40000 }); await still(p) }
// a tab of the page: the one that's on can't be tapped, and on the phone the ones that don't fit are behind More
const tapTab = async (p, name) => {
  const it = p.locator('[role=tab]:not([data-ft-more])').filter({ hasText: new RegExp(`^${name}`) }).last(); if (await it.count()) { if (await it.getAttribute('aria-selected') !== 'true') await it.click(); return }
  const all = p.locator('[data-ft-more]'), n = await all.count()   // his page has another one lower down, for his own filters
  for (let k = 0; k < n; k++) if ((await all.nth(k).innerText()).startsWith(name)) return
  for (let k = 0; k < n; k++) { await all.nth(k).click(); await p.locator('.ft-sheet li button').first().waitFor(); const it_ = p.locator('.ft-sheet li button').filter({ hasText: new RegExp(`^${name}`) }), here = await it_.count(); if (here) await it_.click(); else await p.keyboard.press('Escape'); await p.locator('.ft-sheet').waitFor({ state: 'detached' }); if (here) return }
  throw new Error(`no ${name} tab`)
}
const sideways = p => p.evaluate(() => [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.right <= innerWidth + 1.5 || getComputedStyle(e).position === 'fixed') return false; for (let x = e.parentElement; x; x = x.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(x).overflowX)) return false; return true }).slice(0, 4).map(e => `${e.tagName}.${String(e.className).slice(0, 50)}`))
const lines = t => t.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
const apart = (a, c) => { const left = lines(a), only = []; for (const x of lines(c)) { const i = left.indexOf(x); if (i < 0) only.push(x); else left.splice(i, 1) } return { leader: left, admin: only } }
// what a leader has of their own there: their name tag, their call hours, their own sign-up link, and the filter for recruits they handle
const OWN = /^(You|Your call hours|Anyone handling|Mine|.*\(you\)|Everyone who applied on .*)$/i
const differ = (a, c, at = '') => a && c && typeof a === 'object' && typeof c === 'object' ? [...new Set([...Object.keys(a), ...Object.keys(c)])].flatMap(x => differ(a[x], c[x], Array.isArray(a) ? `${at}[]` : `${at}.${x}`)) : a === c ? [] : [`${at}: ${JSON.stringify(a)?.slice(0, 70)} / ${JSON.stringify(c)?.slice(0, 70)}`]

const PARTS = {
  // The same answers to both, but for who is asking.
  async server() {
    const tz = { p_tz: 'America/Chicago' }, READS = [['team_page', tz], ['team_live', tz], ['team_stats'], ['team_tracker'], ['team_tracker_asks', tz], ['retention_on'], ['retention_team'], ['team_recruits'], ['recruit_calls', tz], ['team_wa_roster'], ['team_invites'], ['team_join_link'], ['save_team'], ['team_live_calls'], ['leader_link'], ['handbook_for_leader'], ['team_ai_home', tz]]
    const got = await Promise.all(READS.map(async ([f, a]) => { const both = async x => Promise.all([ask('leader', f, x), ask('admin', f, x)]); let r = await both(a); if (a && /Could not find/.test(r[0].no || '')) r = await both(); return [f, ...r] }))
    for (const [f, l, m] of got) { if (l.no || m.no) { console.log(`  ${f}: leader ${l.no || 'yes'} · admin ${m.no || 'yes'}`); continue } const d = [...new Set(differ(l.ok, m.ok))]; console.log(`  ${f} (${JSON.stringify(m.ok)?.length} letters): ${d.length ? `${d.length} apart: ${d.slice(0, 7).join(' | ')}` : 'the same'}`) }
  },
  // Every tab next to the same tab as that team's leader: open the page, then tap from one to the next.
  async tabs() {
    const TABS = [['agents', 'Agents'], ['board', 'Leaderboard'], ['retention', 'Retention'], ['recruit', 'Recruiting']]
    for (const W of SIZES) {
      const got = { leader: {}, admin: {} }
      for (const [who, path] of [['leader', '/agent/team'], ['admin', '/admin/agents?tab=agents']]) await open(who, W, W === 390 ? 'dark' : 'light', path, async (p, shot) => {
        for (const [tab, name] of TABS) {
          await p.waitForSelector('[data-tab]:not([data-tab="none"])'); await tapTab(p, name)
          await there(p, tab); got[who][tab] = { tab: await p.locator(`[data-tab="${tab}"]`).first().innerText(), top: await p.evaluate(() => document.querySelector('[data-team-stats]')?.innerText || 'none'), over: await sideways(p) }; await shot(`tab-${tab}`, { fullPage: true })
        }
      })
      for (const [tab] of TABS) { const l = got.leader[tab], m = got.admin[tab]; if (!l || !m) continue
        const d = apart(l.tab, m.tab), more = d.leader.filter(x => !OWN.test(x)), his = d.admin.filter(x => !OWN.test(x)); ok(`${tab} at ${W}: the same as the leader's`, !more.length && !his.length, { leader: more, admin: his }); if (d.leader.length) console.log(`  ${tab} ${W}: only the leader's own:`, [...new Set(d.leader)].join(' / '))
        ok(`${tab} at ${W}: nothing sideways`, !m.over.length, m.over); ok(`${tab} at ${W}: the numbers above it`, l.top === m.top, [l.top, m.top]); console.log(`  ${tab} ${W}: ${lines(m.tab).length} lines, top: ${lines(m.top).slice(0, 8).join(' · ')}`) }
    }
  },
  // One person, everything: somebody with no Ohvara account, one with everything, one who left. All a leader sees, plus what only he has.
  async people() {
    const ids = Object.fromEntries((await change(`select name, id from team_people where team_id = ${M} and name in ('Felix Ward', 'Walk Nora Noacct', 'Walk Lou Leftus')`)).map(x => [x.name, x.id])), felix = (await change(`select id from profiles where email = 'full@ohvara.internal'`))[0].id
    for (const W of SIZES) for (const [name, what] of [['Walk Nora Noacct', 'none'], ['Felix Ward', 'all'], ['Walk Lou Leftus', 'left']].filter(x => !process.env.ONE || x[1] === process.env.ONE)) {
      // somebody who left isn't on the Agents page any more, for either of them: not from a link, not by searching
      if (what === 'left') { for (const [who, path] of [['leader', '/agent/team'], ['admin', '/admin/agents']]) await open(who, W, 'light', `${path}?tab=agents&person=${ids[name]}`, async p => { await there(p, 'agents'); const find = async t => { await p.getByPlaceholder('Find anyone').first().fill(t); await p.waitForTimeout(900); return p.locator('[data-tab="agents"] [data-person]').count() }
        ok(`${who} at ${W}: a link to somebody who left opens nothing`, !await p.locator('[data-tracker-person]').count()); const some = await find('Felix'); ok(`${who} at ${W}: searching works, and finds nobody who left`, some === 1 && await find('Leftus') === 0, some) }); continue }
      const got = {}
      for (const [who, path] of [['leader', '/agent/team'], ['admin', '/admin/agents']]) await open(who, W, W === 390 ? 'light' : 'dark', `${path}?tab=agents&person=${ids[name]}`, async (p, shot) => {
        await there(p, 'agents'); const d = p.locator(`[data-tracker-person="${ids[name]}"]`); await d.waitFor(); await still(p)
        got[who] = await d.evaluate(e => e.closest('[role=dialog]').innerText); await shot(`person-${what}`)
        if (who === 'leader') return
        const has = async q_ => await d.locator(q_).count(); ok(`${name} at ${W}: Ohvara account only when there is one`, (await has('[data-account]')) === (what === 'all' ? 1 : 0)); ok(`${name} at ${W}: Pay asks first`, (await has('[data-person-pay-ask]')) === (what === 'all' ? 1 : 0))
        ok(`${name} at ${W}: nothing sideways`, !(await sideways(p)).length, await sideways(p))
        const small = W < 768 ? await d.evaluate(e => [...e.querySelectorAll('.ac85 button, .p43-look, [data-person-keeps] button')].filter(x => { const r = x.getBoundingClientRect(); return r.width && r.height < 43 }).map(x => x.innerText.slice(0, 30))) : []; ok(`${name} at ${W}: what's new here is big enough to tap`, !small.length, small)
        if (what !== 'all') return
        const before = calls.filter(c => c[1] === 'pay_look').length; await d.locator('[data-person-pay-ask]').click(); await d.locator('.p43-ask input').fill('no'); ok('Pay: two letters are not a reason', await d.locator('.p43-ask button').isDisabled())
        await d.locator('.p43-ask input').fill(`Walk ${W}: they asked about a number`); ok('Pay: nothing was read before the reason', calls.filter(c => c[1] === 'pay_look').length === before)
        await d.locator('.p43-ask button').click(); const pay = p.locator('[role=dialog]').last(); await pay.getByText(/They can see that you opened it/).waitFor(); await still(p); await shot('pay')
        const mine = await ask('agent', 'my_pay', { p_month: null }), look = (mine.ok?.looks || []).find(x => x.why === `Walk ${W}: they asked about a number`); ok('Pay: Felix sees on his own page who looked, when and why', look?.by === 'Ada Admin' && Date.now() - new Date(look.at) < 18e5, mine.no || (mine.ok?.looks || []).slice(0, 2))
      })
      if (!got.leader || !got.admin) continue
      const d = apart(got.leader, got.admin), SHORT = /^(Policies that need saving|\d+ polic(y|ies), \$[\d,]+ AP at risk\.|.* hasn’t touched it in \d+ days?|And \d+ more on the Agents page\.)$/, risk = /(\d+) polic(?:y|ies), \$([\d,]+) AP at risk/.exec(got.leader), num = x => Number(x.replace(/,/g, ''))
      if (risk) { const part = got.admin.slice(got.admin.indexOf('Keeping their policies')), his = [...part.matchAll(/ · \$([\d,]+) AP\s*(?:\n|$)/g)]; const got_ = [his.length, his.reduce((t, x) => t + num(x[1]), 0)]; ok(`${name} at ${W}: the same policies to save, and the same money`, got_[0] === num(risk[1]) && Math.abs(got_[1] - num(risk[2])) <= his.length, { leader: risk.slice(1, 3), his: his.map(x => x[1]) }); console.log(`  ${name} ${W}: to save: leader ${risk[1]} for $${risk[2]}, his ${got_[0]} for $${got_[1]}`) }
      ok(`${name} at ${W}: he sees all a leader sees`, !d.leader.filter(x => !/^(You|.*\(you\)|.* stay theirs\.|.* last active .*)$/.test(x) && !SHORT.test(x)).length, d.leader); console.log(`  ${name} ${W}: only he has:`, d.admin.join(' / ').slice(0, 700))
      ok(`${name} at ${W}: no health answers, call sheet notes or private links`, !/health|medication|diabet|tobacco|\/r\/|\/sign\/|token=/i.test(got.admin), got.admin.match(/.*(health|medication|diabet|tobacco|\/r\/|\/sign\/|token=).*/i)?.[0])
    }
  },
  // What a leader can do, done by him from his page, and saved with his name on it.
  async acts() {
    const me = (await change(`select ${who(WHO.admin)} id`))[0].id, row = async s_ => (await change(s_))[0]
    await open('admin', 1280, 'light', '/admin/agents?tab=agents', async (p, shot) => {
      await there(p, 'agents'); const box = () => p.locator('[role=dialog]').last(), find = async name => { await p.locator('[data-tab=agents] input[type=search]').fill(name); await p.locator('[data-tab=agents] [data-person]').first().click() }, shut = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(350) }
      const until = async (w, sql, good) => { let r; for (let i = 0; i < 12; i++) { r = await row(sql); if (r && good(r)) return ok(w, true); await p.waitForTimeout(700) } ok(w, false, r) }
      const step = async (w, fn) => { if (process.env.ONLY && !new RegExp(process.env.ONLY).test(w)) return; try { await fn() } catch (e) { ok(w, false, e.message.split('\n')[0]); await shot(`act-${n}`); await shut(); await shut() } }
      const log = (name, by = 'by_id') => `select p.id, p.step, p.handler, (select count(*) from team_people_log l where l.person_id = p.id and l.${by} = ${q(me)})::int mine from team_people p where p.team_id = ${M} and p.name = ${q(name)}`
      await step('adds somebody by hand', async () => { await p.locator('[data-add-open]').first().click(); await p.locator('[data-add=add]').click(); await box().getByLabel('Name').fill('Walk Added Byhand'); await box().locator('.tp-primary').last().click(); await until('adds somebody by hand', log('Walk Added Byhand'), r => r.mine > 0); await p.waitForTimeout(600) })
      await step('who handles them', async () => { await find('Walk Added Byhand'); const d = p.locator('[data-tracker-person]'); await d.getByRole('combobox', { name: /^Who’s handling/ }).or(d.getByRole('button', { name: /^Who’s handling/ })).first().click(); await p.getByRole('option', { name: /^Lena/ }).first().click(); await until('who handles them', log('Walk Added Byhand'), r => !!r.handler); await shut() })
      await step('makes a Team Leader', async () => { await find('Vern Dunne'); await p.locator('[data-tracker-person] [data-make-leader]').click(); ok('it says what a leader can do', /We’ll let Vern know/.test(await p.locator('[data-lead-text]').innerText())); await p.locator('[data-confirm-lead=on]').click()
        await until('makes a Team Leader', `select role from agent_team_members where team_id = ${M} and agent_id = ${who('agent3@example.com')}`, r => r.role === 'leader'); await p.waitForTimeout(900) })
      await step('and takes it back', async () => { if (!await p.locator('[data-unmake-leader]').count()) await find('Vern Dunne'); await p.locator('[data-unmake-leader]').click(); await p.locator('[data-confirm-lead=off]').click(); await until('and takes it back', `select role from agent_team_members where team_id = ${M} and agent_id = ${who('agent3@example.com')}`, r => r.role === 'member'); await p.waitForTimeout(600); await shut() })
      await step('names a WhatsApp number', async () => { await find('Big Ray'); await p.locator('[role=dialog] .t88-name-in').fill('Raymond Hill'); await p.locator('[role=dialog] .t30-name button[type=submit]').click(); await until('names a WhatsApp number', `select real_name, named_by from team_wa_senders where team_id = ${M} and sender_key = '+15125550130'`, r => r.real_name === 'Raymond Hill' && r.named_by === me); await shut() })
      await step('takes somebody off the team', async () => { await find('Emery Stone'); await p.locator('[data-remove]').click(); await p.locator('[data-confirm-remove]').click(); await until('takes somebody off the team', `select count(*)::int n from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = ${M} and p.full_name = 'Emery Stone'`, r => r.n === 0); await p.waitForTimeout(600); await shut() })
      await step('invites by email', async () => { await p.locator('[data-tab=agents] input[type=search]').fill(''); await p.locator('[data-add-open]').first().click(); await p.locator('[data-add=invite]').click(); const d = p.locator('[data-invite-drawer]'); ok('it says whose name is on it', /It says Lena/.test(await d.locator('[data-invite-from]').innerText()), await d.innerText())
        await d.locator('input[type=email]').first().fill('p1285.new@example.com'); await d.locator('.tp-primary').first().click(); await until('the invite is Lena’s, sent by him', `select created_by = ${who(WHO.leader)} lena, sent_by = ${q(me)} his from rep_invites where team_id = ${M} and invited_email = 'p1285.new@example.com' order by created_at desc limit 1`, r => r.lena && r.his)
        await d.locator('[data-invite]').filter({ hasText: 'p1285.new@' }).getByRole('button', { name: /Cancel/ }).click(); await until('and cancels it', `select count(*)::int n from rep_invites where team_id = ${M} and invited_email = 'p1285.new@example.com' and used_at is null and expires_at > now()`, r => r.n === 0); await shut() })
      await step('the team’s sign-up link', async () => { await p.locator('[data-add-open]').first().click(); await p.locator('[data-add=link]').click(); const sw = box().getByRole('switch').first(), was = await sw.getAttribute('aria-checked'); await sw.click(); await until('turns the team’s sign-up link', `select active from team_join_links where team_id = ${M} and retired_at is null`, r => String(r.active) !== was); await p.waitForTimeout(500); await sw.click(); await p.waitForTimeout(700); await shut() })
      await step('deletes a WhatsApp deal', async () => { await p.locator('[role=tab]').filter({ hasText: /^Leaderboard/ }).last().click(); await p.locator('.t88-del').first().click(); await p.getByRole('button', { name: 'Delete win' }).click(); await until('deletes a WhatsApp deal', `select count(*)::int n from team_wins where team_id = ${M} and deleted_by = ${q(me)}`, r => r.n === 1) })
      await step('changes a goal', async () => { await p.locator('[role=tab]').filter({ hasText: /^Retention/ }).last().click(); await there(p, 'retention'); await p.locator('[data-goals-open]').click(); const goal = p.locator('[data-goal]').first(); if (await goal.locator('input').isDisabled()) await goal.getByRole('switch').click(); await goal.locator('input').fill('88'); await p.locator('form[data-goals]').evaluate(e => e.requestSubmit()); await until('changes a goal', `select goal_d30, goal_m3, goal_rcb, updated_by from retention_teams where team_id = ${M}`, r => [r.goal_d30, r.goal_m3, r.goal_rcb].includes(88) && r.updated_by === me); await p.waitForTimeout(500) })
      await step('moves a recruit', async () => { await p.locator('[role=tab]').filter({ hasText: /^Recruiting/ }).last().click(); await there(p, 'recruit'); await p.getByRole('combobox', { name: 'Stage for Walk Abel' }).or(p.getByRole('button', { name: 'Stage for Walk Abel' })).first().click(); await p.getByRole('option', { name: /^Contacted/ }).first().click()
        await until('moves a recruit', `select a.stage, (select by_name from team_application_log g where g.application_id = a.id order by g.at desc limit 1) by from team_applications a where team_id = ${M} and last_name = 'Abel'`, r => r.stage === 'contacted' && /^Ada/.test(r.by || ''))
        ok('and has no way to take a recruit call', !await p.locator('[data-rc-hours], [data-rc-claim]').count()) })
    })
    await open('leader', 1280, 'light', '/agent/team?tab=agents', async p => { await there(p, 'agents'); await p.locator('[data-tab=agents] input[type=search]').fill('Walk Added Byhand'); await p.locator('[data-tab=agents] [data-person]').first().waitFor(); ok('the leader has the person he added', await p.locator('[data-tab=agents] [data-person]').count() === 1) })
  },
  // Who has it, against the switches themselves; one turned off and on again; the visit is remembered.
  async news() {
    const { WHATS_NEW } = await import('../src/lib/whatsNew1285.js'), adm = q((await change(`select ${who(WHO.admin)} id`))[0].id)
    const real = async () => Object.fromEntries((await change(`select k, (select string_agg(case when t.is_test then 'Test team' else t.name end, ' and ' order by t.is_test desc, t.created_at) from agent_teams t where t.active and t.id in (select id from (${[['pay', 'pay_teams'], ['retention', 'retention_teams'], ['saving', 'save_teams'], ['eterna', 'door_teams'], ['ideas', 'idea_teams'], ['athena', 'athena_teams'], ['handbook', 'handbook_teams'], ['news', 'team_news_settings']].map(([a, t]) => `select '${a}' k, team_id id from ${t} where is_on`).join(' union all ')} union all select 'deals', team_id from deal_teams where form_on union all select 'sheet', id from agent_teams where call_sheets_on) z where z.k = x.k)) teams from (values ('pay'), ('retention'), ('saving'), ('eterna'), ('ideas'), ('athena'), ('handbook'), ('news'), ('deals'), ('sheet')) x(k)`)).map(x => [x.k, x.teams || 'Nobody yet']))
    const said = async p => { const f = p.locator('[data-whats-new-flip]'); await f.waitFor(); if (await f.getAttribute('aria-expanded') !== 'true') await f.click(); const all = p.locator('[data-whats-new-all]'); if (await all.count()) await all.click(); return Object.fromEntries(await p.locator('[data-new-row]').evaluateAll(l => l.map(e => [e.dataset.newRow, [...(e.querySelector('[data-who]')?.children || [])].map(x => x.innerText.trim()).join(' and ')]))) }
    const right = (w, r, sw) => { let m = 0; for (const x of WHATS_NEW) { if (typeof x.has !== 'string' || !(x.has in sw) || !(x.id in r)) continue; m++; const both = sw[x.has] === 'Test team and Maple Street Agency'; ok(`${w}: ${x.id} says who has it`, r[x.id] === sw[x.has] || both && r[x.id] === 'Everyone', [r[x.id], sw[x.has]]) } console.log(`  ${w}: ${Object.keys(r).length} rows, ${m} of them on a switch read here`) }
    await change(`delete from whats_new_visits where admin_id = ${adm}; select 1 as ok`)
    await open('admin', 1280, 'light', '/admin/agents', async (p, shot) => { const r = await said(p); right('first', r, await real()); ok('every row is there', Object.keys(r).length === WHATS_NEW.length, Object.keys(r).length); await shot('news'); await p.waitForTimeout(1800) })
    ok('the visit is remembered', (await change(`select seen_at is not null s from whats_new_visits where admin_id = ${adm}`))[0]?.s === true)
    const off = await ask('admin', 'retention_set', { p_team: MAPLE, p_on: false }); ok('Retention turned off for ours', !off.no, off.no)
    await change(`update whats_new_visits set seen_at = now() - interval '3 days', since = now() - interval '9 days' where admin_id = ${adm}; select 1 as ok`)
    await open('admin', 390, 'dark', '/admin/agents', async (p, shot) => { const f = p.locator('[data-whats-new-flip]'); await f.waitFor(); console.log('  three days later:', (await f.innerText()).replace(/\s+/g, ' ')); const r = await said(p); right('off', r, await real()); ok('ours has no Retention tab now', !await p.locator('[role=tab]').filter({ hasText: /^Retention/ }).count()); await shot('news')
      await p.locator('[data-new-row="deals"]').click(); await p.waitForSelector('[data-look-back] a');   /* not Athena's: her chat fills the phone until it's closed */ await still(p); await shot('looked'); await p.locator('[data-look-back] a').click(); await p.waitForSelector('[data-whats-new-flip]'); ok('back on Our team', /\/admin\/agents/.test(p.url()), p.url()) })
    const on = await ask('admin', 'retention_set', { p_team: MAPLE, p_on: true }); ok('and on again', !on.no, on.no)
    await change(`update whats_new_visits set seen_at = now() - interval '26 hours', since = now() - interval '3 days' where admin_id = ${adm}; select 1 as ok`)
    await open('admin', 1280, 'dark', '/admin/agents', async (p, shot) => { const f = p.locator('[data-whats-new-flip]'); await f.waitFor(); console.log('  the day after:', (await f.innerText()).replace(/\s+/g, ' '), '· open:', await f.getAttribute('aria-expanded')); right('on again', await said(p), await real()); await shot('news') })
  },
  // Nobody else gets in: a leader, an agent, a VA and somebody signed out.
  async shut() {
    db.nobody = createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false } })
    const FN = [['admin_whats_new', {}], ['admin_whats_new_seen', {}], ['pay_look', { p_agent: '00000000-0000-4000-8000-000000000000', p_why: 'because' }], ['admin_agent_overview', {}]], TEAM_ = [['team_page', {}], ['team_live', {}], ['team_live_calls', {}], ['team_invites', {}], ['team_join_link', {}], ['team_wa_roster', {}], ['team_recruits', {}], ['team_tracker', {}], ['save_team', {}], ['retention_team', {}]]
    for (const w of ['leader', 'agent', 'va', 'nobody']) for (const [f, a] of FN) { const r = await ask(w, f, a); ok(`${w} can't call ${f}`, !!r.no && !/statement timeout/.test(r.no), r) }
    for (const w of ['agent', 'va', 'nobody']) for (const [f, a] of TEAM_) { const r = await ask(w, f, a); ok(`${w} gets nothing from ${f}`, !!r.no || r.ok == null || (Array.isArray(r.ok) && !r.ok.length), JSON.stringify(r).slice(0, 200)) }
    for (const w of ['leader', 'agent', 'va']) await open(w, 1280, 'light', '/admin/agents', async p => { await p.waitForURL(u => !/^\/admin/.test(u.pathname), { timeout: 12000 }).catch(() => {}); await still(p); ok(`${w} opening Admin › Agents lands somewhere else`, !/^\/admin/.test(new URL(p.url()).pathname) && !await p.locator('[data-whats-new-flip], .ac85').count(), p.url()) })
    await open('agent', 1280, 'light', '/agent/team', async p => { await still(p); ok('an agent has none of it on their Team page', !await p.locator('[data-whats-new-flip], [data-add-open], [data-leader-acts], [data-account]').count()) })
    // listening in on a call of ours: he gets as far as "which call"; a VA is stopped before that
    const coach = async w => { const r = await fetch(`${k.url}/functions/v1/fulfillment-call`, { method: 'POST', headers: { apikey: k.anon, Authorization: `Bearer ${S[w].access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'team_coach', call_id: '00000000-0000-4000-8000-000000000000', mode: 'join', call_sid: 'CA0' }) }); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
    const [boss, va] = await Promise.all([coach('admin'), coach('va')]); console.log('  switching a call to Join: admin', JSON.stringify(boss), '· VA', JSON.stringify(va)); ok('the admin gets past the first door for a call', boss.code !== 'not_agent' && boss.status < 500, boss); ok('a VA doesn’t', va.code === 'not_agent', va)
    ok('nobody’s page asked for his list', !calls.some(([w, f]) => w !== 'admin' && /admin_whats_new/.test(f)), calls.filter(([w, f]) => w !== 'admin' && /admin_whats_new/.test(f)))
  },
}

try { await PARTS[part]() } catch (e) { ok(`${part} got to the end`, false, e.stack?.slice(0, 700)) } finally { await b?.close(); server.close() }
console.log(`${part}: ${n - bad} of ${n} right`); process.exit(bad ? 1 : 0)
