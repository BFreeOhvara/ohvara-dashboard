// P1285 — on the test copy: Admin › Agents › Our team next to a Team Leader's own Team page, with the test team standing in for ours.
//   npm run copy -- keep supabase/migrations/<n>_p1285_admin_team.sql ; npm run copy -- functions send-agent-invite ; npm run copy -- portal
//   npm run copy -- busy "P1285" ; node scripts/p1285-walk.mjs <numbers|people|acts|news|shut> [pictures folder] ; npm run copy -- free
// Everything is put back at the end: the two teams' flags, the people it made, every switch it turned.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'
import { change, keys, onlyOnCopy, q } from './copy/db.mjs'
import { AGENCY as MAPLE, TEAM } from './copy/people.mjs'
import { signIn } from './copy/load.mjs'

const [part = 'numbers', OUT = 'qa/p1285'] = process.argv.slice(2), PORT = 5285, base = `http://localhost:${PORT}`
mkdirSync(OUT, { recursive: true })
const k = await keys(); onlyOnCopy('This walk', k.url, k.service)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 900)) } }
const T = q(TEAM), wait = ms => new Promise(r => setTimeout(r, ms))
const one = async s => (await change(s))[0]

// ── the test team is ours for now, and Maple Street the test team ──
const flags = on => change(`update agent_teams set is_test = ${on ? 'false' : 'true'} where id = ${T}; update agent_teams set is_test = ${on ? 'true' : 'false'} where id = ${q(MAPLE)}`)
const WHO = { admin: 'admin@ohvara.internal', leader: 'test.agent@ohvara.internal', second: 'test-leader-2@ohvara.internal', agent: 'full@ohvara.internal', va: 'va@ohvara.internal' }
const need = { numbers: ['admin', 'leader'], people: ['admin', 'leader'], acts: ['admin', 'leader', 'second'], news: ['admin'], shut: ['admin', 'leader', 'agent', 'va'] }[part]
const S = {}
for (const w of need) { S[w] = await signIn(WHO[w]) }
const as = s => createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } })
const db = Object.fromEntries(need.map(w => [w, as(S[w])]))
const rpc = async (w, f, a) => { const r = await db[w].rpc(f, a); if (r.error) throw new Error(`${f}: ${r.error.message}`); return r.data }
const says = async (w, f, a) => { try { return { ok: await rpc(w, f, a) } } catch (e) { return { no: e.message } } }

// ── the pages ──
const DIST = 'dist-copy', TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const server = createServer((a, s) => { let f = join(DIST, new URL(a.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const b = await chromium.launch(), ref = new URL(k.url).hostname.split('.')[0]
async function open(who, W, theme, path, look) {
  const phone = W < 768, at = `${who}-${W}-${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' })
  await c.addInitScript(([r, s, t]) => { localStorage.setItem(`sb-${r}-auth-token`, s); localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [ref, JSON.stringify(S[who]), theme])
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(45000)
  p.on('pageerror', e => errs.push(e.message)); p.on('response', r => { if (r.status() >= 400 && /rpc|functions/.test(r.url())) r.text().then(t => errs.push(`${r.url().split('/').pop()} ${r.status()} ${t.slice(0, 160)}`)).catch(() => {}) })
  const shot = (name, o = {}) => p.screenshot({ path: `${OUT}/${name}-${at}.png`, ...o })
  try { await p.goto(base + path); await look(p, shot, at) } catch (e) { ok(`${at} ${path} got to the end`, false, e.message.slice(0, 400)); await shot('stuck').catch(() => {}) }
  ok(`${at} ${path}: no errors`, !errs.length, [...new Set(errs)]); await c.close()
}
const still = async p => { for (let was = '', same = 0; same < 3;) { await p.waitForTimeout(500); const now = await p.evaluate(() => document.body.innerText); same = now === was ? same + 1 : 0; was = now } }
const sideways = p => p.evaluate(() => [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.right > innerWidth + 1.5 && getComputedStyle(e).position !== 'fixed' && !e.closest('[aria-hidden=true]') && ![...function* () { for (let x = e.parentElement; x; x = x.parentElement) yield x }()].some(x => /auto|scroll|hidden|clip/.test(getComputedStyle(x).overflowX)) }).slice(0, 4).map(e => `${e.tagName}.${String(e.className).slice(0, 50)}`))
const lines = t => t.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
const apart = (a, c) => { const A = lines(a), B = lines(c), left = [...A], only = []; for (const x of B) { const i = left.indexOf(x); if (i < 0) only.push(x); else left.splice(i, 1) } return { leader: left, admin: only } }

// The same answer to both, but for who is asking. ok(): paths that may differ.
function differ(a, c, may, at = '') {
  if (may.some(r => r.test(at))) return []
  if (a && c && typeof a === 'object' && typeof c === 'object') return [...new Set([...Object.keys(a), ...Object.keys(c)])].flatMap(x => differ(a[x], c[x], may, Array.isArray(a) ? `${at}[]` : `${at}.${x}`))
  return a === c ? [] : [`${at}: ${JSON.stringify(a)?.slice(0, 80)} / ${JSON.stringify(c)?.slice(0, 80)}`]
}

const PARTS = {
  // Every tab next to the same tab as that team's leader: the same numbers, on the server and on the page.
  async numbers() {
    const READS = [['team_page'], ['team_live'], ['team_stats'], ['team_tracker'], ['team_tracker_asks', { p_tz: 'America/Chicago' }], ['retention_on'], ['retention_team'], ['team_recruits'], ['recruit_calls'], ['team_wa_roster'], ['team_invites'], ['team_join_link'], ['save_team'], ['team_live_calls'], ['leader_link'], ['handbook_for_leader']]
    for (const [f, a] of READS) {
      let [l, m] = await Promise.all([says('leader', f, a), says('admin', f, a)])
      if (l.no && a) [l, m] = await Promise.all([says('leader', f), says('admin', f)])
      if (l.no || m.no) { console.log(`  ${f}: leader ${l.no || 'yes'} · admin ${m.no || 'yes'}`); continue }
      const d = differ(l.ok, m.ok, [])
      console.log(`  ${f}: ${d.length ? `${d.length} apart: ${[...new Set(d)].slice(0, 6).join(' | ')}` : 'the same'}`)
    }
    const TABS = [['agents', 'agents'], ['board', 'board'], ['retention', 'retention'], ['recruit', 'recruiting']]
    for (const W of [1280, 390]) for (const [tab, at] of TABS) {
      const got = {}
      await Promise.all([['leader', '/agent/team'], ['admin', '/admin/agents']].map(([who, path]) => open(who, W, W === 390 ? 'dark' : 'light', `${path}?tab=${at}`, async (p, shot) => {
        await p.waitForSelector(`[data-tab="${tab}"]`); await still(p); const box = who === 'admin' ? '.am-ours, [data-tab]' : '[data-tab]'
        got[who] = { tab: await p.locator(`[data-tab="${tab}"]`).first().innerText(), top: await p.locator('.t30-stats, .tm-stats1230, [data-team-stats]').first().innerText().catch(() => ''), over: await sideways(p), box }
        await shot(`tab-${tab}`)
      })))
      if (!got.leader || !got.admin) continue
      const d = apart(got.leader.tab, got.admin.tab); ok(`${tab} at ${W}: the same as the leader's`, !d.leader.length && !d.admin.length, d)
      ok(`${tab} at ${W}: nothing sideways`, !got.admin.over.length, got.admin.over); ok(`${tab} at ${W}: the numbers above it`, got.leader.top === got.admin.top, [got.leader.top, got.admin.top])
      console.log(`  ${tab} ${W}: ${lines(got.admin.tab).length} lines`)
    }
  },
}

try {
  await flags(true); ok('the test team is ours', (await one('select agent_team_ours() id')).id === TEAM)
  await PARTS[part]()
} catch (e) { ok(`${part} got to the end`, false, e.stack?.slice(0, 600)) } finally {
  await flags(false).catch(e => console.log('NOT PUT BACK:', e.message)); await b.close(); server.close()
}
console.log(`${part}: ${n - bad} of ${n} right`); process.exit(bad ? 1 : 0)
