// P1260 — the real built app against a throwaway Ohvara (p1246-stage.mjs): someone who was a recruit and became an agent deletes their account
// from Settings, a recruit deletes from their portal, and their leader opens every page that used to show them. Then the leader deletes too.
// The delete runs through the real delete-account and recruit-path rules. Nothing touches live.
//   VITE_SUPABASE_URL=http://127.0.0.1:5260 VITE_SUPABASE_ANON_KEY=walk npx vite build --outDir <dir>
//   node scripts/p1260-walk.mjs <dir> [shots dir]
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { AGENT, CASEY, TEAM, readJwt, stage } from './p1246-stage.mjs'
import { handle as deleteAccount } from '../supabase/functions/delete-account/core.ts'

const [DIST, SHOTS] = process.argv.slice(2), PORT = 5260, HOME = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 110000)
let bad = 0, n = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }
const w = await stage({ site: HOME })

// ── the server ──
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const removeFiles = async files => { for (const f of files) await w.sql('delete from storage.objects where bucket_id = $1 and name = $2', [f.bucket, f.path]) }
createServer(async (q, s) => {
  const u = new URL(q.url, HOME), chunks = []; for await (const c of q) chunks.push(c)
  const buf = Buffer.concat(chunks), json = (code, x) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(x === undefined ? '' : JSON.stringify(x)) }
  const claims = readJwt(String(q.headers.authorization || '').slice(7)), body = () => { try { return JSON.parse(buf.toString() || '{}') } catch { return {} } }
  if (u.pathname === '/functions/v1/delete-account') {
    const r = await deleteAccount(new Request(HOME + u.pathname, { method: q.method, headers: { Authorization: String(q.headers.authorization || '') }, body: q.method === 'POST' ? buf : undefined }), {
      userFromJwt: async t => readJwt(t)?.sub ?? null, profile: async id => (await w.sql('select id, role::text, is_demo, is_owner, billing_exempt, billing_status, stripe_subscription_id, deleted_at from public.profiles where id = $1', [id]))[0] ?? null,
      stripeReady: false, cancelSubscription: async () => 'gone', also: id => w.admin('account_also', { p_uid: id }), files: id => w.admin('account_files', { p_uid: id }), removeFiles, deleteData: id => w.admin('account_delete', { p_uid: id }), removePhoto: async () => {},
      deleteLogin: async id => { await w.sql(`update auth.users set email = 'gone-' || id, deleted_at = now() where id = $1`, [id]); await w.sql('delete from auth.sessions where user_id = $1', [id]) } })
    return json(r.status, await r.json())
  }
  if (u.pathname === '/functions/v1/recruit-path') { const r = await w.fn(claims, body()); return json(r.status, r.body) }
  if (u.pathname === '/auth/v1/token') { const x = await w.refresh(body().refresh_token); return x ? json(200, x) : json(400, { msg: 'gone', error_code: 'refresh_token_not_found' }) }
  if (u.pathname === '/rest/v1/profiles' && claims?.role === 'authenticated' && u.searchParams.get('id') === `eq.${claims.sub}`) { const x = (await w.sql('select * from public.profiles where id = $1', [claims.sub]))[0]; return json(200, /object/.test(q.headers.accept) ? x : [x]) }
  if (u.pathname === '/auth/v1/user') { const x = claims && (await w.sql('select id, email, role from auth.users where id = $1', [claims.sub]))[0]; return x ? json(200, { ...x, aud: 'authenticated', app_metadata: {}, user_metadata: {} }) : json(401, {}) }
  if (u.pathname === '/auth/v1/logout') { if (claims) await w.sql('delete from auth.sessions where id = $1', [claims.session_id]); return json(204) }
  const f1 = /^\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname)
  if (f1) {
    try { let r = await w.rpc(claims?.sub ? claims : null, f1[1], body()); if (/object/.test(q.headers.accept) && Array.isArray(r)) r = r[0]; return json(200, r ?? null) }
    catch (e) { return json(e.code === 'PT401' ? 401 : 400, { message: e.message, hint: e.hint, code: e.code }) }
  }
  if (/^\/(auth|rest|functions|storage|realtime)\//.test(u.pathname)) return json(/^\/rest/.test(u.pathname) ? 200 : 404, /^\/rest/.test(u.pathname) ? (/object/.test(q.headers.accept) ? null : []) : {})
  let f = join(DIST, u.pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html')
  s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f))
}).listen(PORT)

// ── the people: Zoe was a recruit and is an agent now, Tess is a recruit, Rory is a recruit who stays ──
const ZOE = 'a1260000-0000-4000-8000-0000000000e1', TESS = 'a1260000-0000-4000-8000-0000000000e2', RORY = 'a1260000-0000-4000-8000-0000000000e3', id = {}
await w.sql('update public.agent_teams set is_test = true where id = $1', [TEAM])
await w.sql(`insert into public.team_ai (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [TEAM])
await w.sql('delete from public.team_people where team_id = $1', [TEAM])
for (const [uid, name, email, phone] of [[ZOE, 'Zoe Zephyrine', 'zoe.z@example.invalid', '+12145558801'], [TESS, 'Tess Testaverde', 'tess.t@example.invalid', '+12145558802'], [RORY, 'Rory Remains', 'rory.r@example.invalid', '+12145558803']]) {
  const [p] = await w.sql(`insert into public.team_people (team_id, name, step, email, phone, handler, npn) values ($1, $2, 'studying', $3, $4, $5, $6) returning id`, [TEAM, name, email, phone, CASEY, uid === ZOE ? '20770881' : null]); id[name.split(' ')[0]] = p.id
  await w.sql(`insert into public.team_path (person_id, team_id, token, email, info, agreed_at, before) values ($1, $2, encode(extensions.gen_random_bytes(32), 'hex'), $3, $4, now(), '{"had":true,"agency":"Zzold Agency","release":"no","carriers":[]}')`, [p.id, TEAM, email, JSON.stringify({ first: name.split(' ')[0], last: name.split(' ')[1], email, phone, street: '9 Zzstreet', city: 'Dallas', state: 'TX', zip: '75001' })])
  await w.sql(`insert into public.pending_signups (email, role) values ($1, 'recruit')`, [email])
  await w.sql(`insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'recruit', $2, now(), '{}', '{}', now(), now())`, [uid, email])
  await w.sql('select public.recruit_account($1, $2)', [p.id, uid]); await w.sql('update public.profiles set full_name = $2, phone = $3, terms_accepted_at = now() where id = $1', [uid, name, phone])
  await w.sql(`insert into public.team_path_files (person_id, kind, name, path, ready) values ($1, 'Certificate', 'zzcert.pdf', $2, true)`, [p.id, `${TEAM}/${p.id}/zzcert.pdf`]); await w.sql(`insert into storage.objects (bucket_id, name) values ('recruit-files', $1)`, [`${TEAM}/${p.id}/zzcert.pdf`])
  await w.sql(`select public.team_people_say($1, $2, 'Casey Rivers', 'note', $3)`, [p.id, CASEY, `Called ${name}, good talk`]); await w.sql(`select public.team_people_say($1, null, $2, 'note', $3)`, [p.id, `${name.split(' ')[0]} (their page)`, `I'm stuck: zz${name.slice(0, 3).toLowerCase()}car trouble`])
  await w.sql('update public.team_path set hello_at = now() where person_id = $1', [p.id])   // past the welcome screen
}
await w.sql(`update public.team_people set done = done || '{"upline":{"by":"Casey Rivers"},"cleared":{"by":"Casey Rivers"}}' where id = $1`, [id.Zoe])
await w.admin('recruit_to_agent', { p_person: id.Zoe, p_by: CASEY }); await w.sql('update public.profiles set terms_accepted_at = now() where id = $1', [ZOE])
await w.sql(`insert into public.athena_todos (agent_id, text) values ($1, 'zztodo')`, [ZOE]); await w.sql(`insert into public.team_wa_senders (team_id, sender_key, wa_name) values ($1, '+12145558801', 'Zoe Z')`, [TEAM]); await w.sql(`insert into public.team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at) values ($1, 'whatsapp', 'w1', '+12145558801', 'Zoe Z', 'Americo', 'IUL', 1500, now() - interval '1 minute')`, [TEAM]); await w.sql('select public.team_people_sync($1)', [TEAM])
const left = async re => { const out = []; for (const { t } of await w.sql(`select c.oid::regclass::text t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'storage')`)) { const [{ c }] = await w.sql(`select count(*)::int c from ${t} x where x::text ~* $1`, [re]); if (c) out.push(`${t} ${c}`) } return out.join(', ') }

// ── the browser ──
const b = await chromium.launch()
const device = async (wide, s, theme) => {
  const c = await b.newContext({ viewport: { width: wide, height: wide < 800 ? 780 : 900 }, isMobile: wide < 800, hasTouch: wide < 800, timezoneId: 'America/Chicago' })
  if (s) await c.addInitScript(x => { if (!sessionStorage.getItem('walked')) { sessionStorage.setItem('walked', '1'); localStorage.setItem('sb-127-auth-token', x) } }, JSON.stringify(s))
  await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(9000); return p
}
const text = p => p.evaluate(() => document.body.innerText)
const fine = async (p, what) => { const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${what}: fits`, x <= 0, `${x}px over`); const odd = /.{0,40}(undefined|NaN|\bnull\b|Invalid Date).{0,40}/.exec(await text(p)); ok(`${what}: no odd words`, !odd, odd?.[0]); ok(`${what}: no crash`, !p.errs.length, p.errs[0]) }
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, `${name}.png`) }) }
const confirm = async (p, what) => { await p.waitForSelector('#del-title'); await p.fill('.ov-invite input', 'DELETE'); await shot(p, `${what}-confirm`); await p.click('.ov-invite button[type=submit]'); await p.waitForFunction(() => /account was deleted/i.test(document.body.innerText), null, { timeout: 15000 }); ok(`${what}: says it's deleted`, true) }

async function zoe() { // an agent, on her phone
  const p = await device(390, await w.session(ZOE), 'dark'); await p.goto(`${HOME}/settings?set=account`); await p.waitForSelector('.ma-quiet-danger', { timeout: 15000 }); await p.waitForTimeout(600)
  await p.click('.ma-quiet-danger'); await confirm(p, 'zoe')
  const l = await left('zephyrine|zoe\\.z|2145558801|20770881|zzzoecar|zztodo'); ok('zoe: nothing left in any table', l === '', l)
}
async function tess() { // a recruit, in the portal, on a phone
  const p = await device(390, await w.session(TESS), 'light'); await p.goto(`${HOME}/recruit/info`); await p.waitForFunction(() => /Tess|info/i.test(document.body.innerText), null, { timeout: 15000 }); await p.waitForTimeout(1200)
  if (!await p.locator('[data-delete-account]:visible').count()) for (const t of ['info', 'more', 'me', 'steps']) { await p.goto(`${HOME}/recruit/${t}`); await p.waitForTimeout(900); if (await p.locator('[data-delete-account]:visible').count()) break }
  if (SHOTS) await shot(p, 'tess-before')
  await p.locator('[data-delete-account]:visible').first().click(); await p.waitForSelector('[data-delete-me]'); await shot(p, 'tess-confirm'); await p.locator('input:visible').last().fill('DELETE'); await p.waitForTimeout(200); await p.locator('button:visible', { hasText: /^Delete/ }).last().click()
  await p.waitForFunction(() => /account was deleted/i.test(document.body.innerText), null, { timeout: 15000 }); const l = await left('tess\\.t|2145558802'); ok('tess: her contact details are gone', l === '', l)
}
async function casey(wide, theme) { // the leader looks, computer and phone
  const s = await w.session(CASEY)
  {
    const p = await device(wide, s, theme); await p.goto(`${HOME}/agent/team?tab=agents`); await p.waitForSelector('[data-person]', { timeout: 15000 }); await p.waitForTimeout(700); let t = await text(p)
    ok(`casey ${wide}: Zoe's name is nowhere on the list`, !/Zoe|Zephyrine/.test(t)); ok(`casey ${wide}: Rory is still there`, /Rory/.test(t)); await fine(p, `casey ${wide} list`); await shot(p, `casey-list-${wide}`)
    ok(`casey ${wide}: nobody called Deleted user to look after`, !/Deleted user/.test(t), /.{0,60}Deleted user.{0,60}/s.exec(t)?.[0].replace(/\n/g, ' '))
    for (const who of ['Zoe', 'Tess']) { await p.goto(`${HOME}/agent/team?tab=agents&person=${id[who]}`); await p.waitForTimeout(1300); t = await text(p); ok(`casey ${wide}: an old link to ${who} opens the list, not a ghost`, /Rory/.test(t) && !/Zoe|Zephyrine|Deleted user/.test(t), t.slice(0, 300).replace(/\n/g, ' ')); await fine(p, `casey ${wide} ${who}`) }
    await p.goto(`${HOME}/agent/team?tab=board`); await p.waitForTimeout(1500); t = await text(p); ok(`casey ${wide}: the $1,500 sale stays, under "Deleted user"`, /Deleted user/.test(t) && /1,500|1\.5K/i.test(t), t.slice(0, 400).replace(/\n/g, ' ')); ok(`casey ${wide}: and Zoe's name isn't on the board`, !/Zoe|Zephyrine/.test(t)); await fine(p, `casey ${wide} board`); await shot(p, `casey-board-${wide}`)
    await p.goto(`${HOME}/agent/team`); await p.waitForTimeout(1500); t = await text(p); ok(`casey ${wide}: the $1,500 sale still counts`, /1,500|1\.5K/i.test(t), t.slice(0, 400).replace(/\n/g, ' ')); ok(`casey ${wide}: team page has no Zoe`, !/Zoe|Zephyrine/.test(t)); await fine(p, `casey ${wide} team`)
    await p.goto(`${HOME}/agent/activity`); await p.waitForTimeout(1300); ok(`casey ${wide}: Activity has no Zoe`, !/Zoe|Zephyrine/.test(await text(p))); await fine(p, `casey ${wide} activity`)
    await p.context().close()
  }
}
async function ben() { // an ordinary teammate's own team page
  const p = await device(390, await w.session(AGENT), 'dark'); await p.goto(`${HOME}/agent/team`); await p.waitForSelector('[data-team-view=member]', { timeout: 15000 }); await p.waitForTimeout(900); const t = await text(p)
  ok('ben: two members, not three', /\b2 members/.test(t), /\d+ members?/.exec(t)?.[0]); ok('ben: no Zoe', !/Zoe|Zephyrine/.test(t)); await fine(p, 'ben'); await shot(p, 'ben-team')
}
async function owner() { // the leader deletes too; the recruit who stays still has a portal that makes sense
  const p = await device(1440, await w.session(CASEY), 'light'); await p.goto(`${HOME}/settings`); await p.waitForTimeout(1500); if (!await p.locator('button', { hasText: /Delete my account|Delete account/ }).count()) { await p.goto(`${HOME}/agent/settings`); await p.waitForTimeout(1500) }
  const tab = p.getByText(/Sign-in|Security|Account/).first(); if (!await p.locator('button:visible', { hasText: /Delete my account|Delete account/ }).count() && await tab.count()) { await tab.click(); await p.waitForTimeout(500) }
  await p.locator('button:visible', { hasText: /Delete my account|Delete account/ }).first().click(); await confirm(p, 'casey')
  const l = await left('Casey Rivers|casey@example'); ok('casey: nothing left in any table', l === '', l)
  const r = await device(390, await w.session(RORY), 'dark'); await r.goto(`${HOME}/path`); await r.waitForTimeout(1800); if (!/Rory/.test(await text(r))) { await r.goto(HOME); await r.waitForTimeout(1800) }
  const t = await text(r); ok('rory: his portal still opens', /Step \d of 7/.test(t) && /Your leader/.test(t), t.slice(0, 200).replace(/\n/g, ' ')); ok('rory: nobody called Deleted', !/Deleted/.test(t)); await fine(r, 'rory'); await shot(r, 'rory-after')
}
const run = (what, f) => f().catch(e => ok(what, false, e.message.split('\n').slice(0, 3).join(' ')))
await Promise.all([run('zoe', zoe), run('tess', tess)]); await run('casey 1440', () => casey(1440, 'dark')); await run('casey 390', () => casey(390, 'light')); await run('ben', ben); await run('owner', owner)
console.log(`${n} checks, ${bad} bad`); await b.close(); process.exit(bad ? 1 : 0)
