// P1236 proof: waiting inside the open portal, on a mocked backend with live-like delays (no real project, no login).
//   node scripts/p1236-wait.mjs <distDir> <outDir> time|look|spots|clip
// The dist is a build made with VITE_SUPABASE_URL=https://mock.supabase.co. time = Team, click to content.
// look = the logo where it waits: sizes, middle, one at a time, light / dark / phone / Reduce Motion, 10 s give-up, Try again.
import process from 'node:process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'

const [DIST, OUT, WHAT = 'time'] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' }
const http = createServer((q, r) => {
  const f = join(DIST, decodeURIComponent(new URL(q.url, 'http://x').pathname))
  const p = existsSync(f) && statSync(f).isFile() ? f : join(DIST, 'index.html')
  r.writeHead(200, { 'content-type': TYPE[extname(p)] || 'application/octet-stream' }); r.end(readFileSync(p))
})
await new Promise(r => http.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${http.address().port}`
const SB = 'https://mock.supabase.co'
const ME = '11111111-1111-4111-8111-111111111111'
const PROFILE = { id: ME, role: 'agent', full_name: 'Test Agent', email: 'test.agent@example.com', phone: '+15125550100', timezone: 'America/Chicago', is_active: true, billing_exempt: true, billing_status: 'exempt', billing_tier: 'standard', intro_seen_at: '2026-01-01T00:00:00Z' }
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const nowS = Math.floor(Date.now() / 1000)
const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', aal: 'aal1', exp: nowS + 36000, iat: nowS })}.mock`
const session = { access_token: JWT, refresh_token: 'mock', token_type: 'bearer', expires_in: 36000, expires_at: nowS + 36000, user: { id: ME, aud: 'authenticated', role: 'authenticated', email: PROFILE.email, app_metadata: {}, user_metadata: {}, created_at: '2025-01-01T00:00:00Z' } }
const per = (a, s, ap) => ({ appointments: a, sales: s, ap, no_ap: 0 })
const agent = (n, name, o = {}) => ({ agent_id: n === 0 ? ME : `22222222-2222-4222-8222-22222222222${n}`, name, avatar_color: null, on: true, last_active: new Date().toISOString(), joined_at: '2026-10-01T00:00:00Z', today: per(1, 1, 1200), week: per(5, 2, 3600 - n * 400), month: per(18, 5, 11400 - n * 1500), all: per(60, 20, 52000 - n * 6000), dialer_minutes_week: 200, dialer_month: { dials: 600, connects: 60, talk_secs: 5000, sold: 4 }, ...o })
const TEAM = { id: 'team-1', name: 'CC Test Agency', kind: 'house', status: 'active' }
const RPC = {
  get_my_profile: PROFILE,
  my_team: { leader: true, team: TEAM, member_since: '2026-10-01' },
  team_page: { team: TEAM, role: 'leader', owner: true, agents: [agent(0, 'Test Agent', { leader: true, owner: true, you: true }), agent(1, 'Ana Rivera'), agent(2, 'Ben Carter'), agent(3, 'Cara Miles'), agent(4, 'Dev Patel')], wins: [], senders: [], linked: [], trend: { days: Array(30).fill(400), months: Array(12).fill(9000) } },
  team_invites: [], team_live: [], team_wa_roster: [], team_recruits: { me: ME, leaders: [], apps: [] }, team_tracker: { people: [], rules: {} }, recruit_calls: { me: ME, leader: true, calls: [] }, my_agency: { team: null }, my_bell: [],
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
// Live-like: each read about 0.3 s, the team page (the heaviest) 0.7 s. `slow` holds some calls longer.
async function mock(page, slow = {}, role = 'agent') {
  const RP = { ...RPC, get_my_profile: { ...PROFILE, role } }
  await page.route(`${SB}/**`, async route => {
    const q = route.request(), path = new URL(q.url()).pathname
    const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H })
    const fn = path.split('/').pop()
    await sleep(slow[fn] ?? (fn === 'team_page' ? 700 : 300))
    const one = (q.headers().accept || '').includes('vnd.pgrst.object')
    const body = path.includes('/rpc/') ? (fn in RP ? RP[fn] : null) : path.startsWith('/rest/') ? (fn === 'app_settings' ? (one ? { id: 1, agent_billing_enforced: false } : [{ id: 1, agent_billing_enforced: false }]) : one ? {} : []) : fn === 'user' ? session.user : {}
    return route.fulfill({ status: 200, headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
  })
}
const browser = await chromium.launch({ args: ['--hide-scrollbars'] })
async function open({ w = 1280, h = 800, theme = 'light', phone = false, still = false, slow = {}, video = null, at = '/agent', role = 'agent' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: still ? 'reduce' : 'no-preference', ...(phone ? { isMobile: true, hasTouch: true } : null), ...(video ? { recordVideo: { dir: OUT, size: { width: w, height: h } } } : null) })
  await ctx.addInitScript(([s, t, me]) => { localStorage.setItem('sb-mock-auth-token', JSON.stringify(s)); localStorage.setItem('ohvara-theme', t); localStorage.setItem('ohvara-account-last', me) }, [session, theme, ME])
  const page = await ctx.newPage(); page.errs = []
  page.on('pageerror', e => page.errs.push(String(e).slice(0, 200)))
  await mock(page, slow, role)
  await page.goto(base + at, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector(phone ? '.ma-viewport' : '.tp-main, .fx-main', { timeout: 20000 })
  await page.waitForFunction(() => !document.querySelector('.ol.is-on') && !document.documentElement.classList.contains('ol-hold'), null, { timeout: 30000 })
  return { page, ctx, done: async name => { const v = page.video(); await ctx.close(); if (v && name) renameSync(await v.path(), join(OUT, name)) } }
}
const TEAM_LINK = 'nav a[href="/agent/team"], a[href="/agent/team"]'
// Click → the team's own content on screen, in the page's clock; and whether plain "Loading…" or a logo ever showed.
const toTeam = page => page.evaluate(sel => new Promise(res => {
  const a = [...document.querySelectorAll(sel)].find(x => x.getBoundingClientRect().width)
  const t0 = performance.now(); let words = 0, logo = 0
  a.click()
  const go = () => {
    if (/Loading/.test([...document.querySelectorAll('.tp-main p')].map(p => p.textContent).join(' '))) words++
    if (document.querySelector('.lw.is-on, .ol-top')) logo++
    if (document.querySelector('#t59-name')) return res({ ms: Math.round(performance.now() - t0), wordsShown: words > 0, logoShown: logo > 0 })
    if (performance.now() - t0 > 12000) return res({ ms: null })
    requestAnimationFrame(go)
  }
  go()
}), TEAM_LINK)

if (WHAT === 'time') {
  const out = { atOnce: [], afterMoment: [], comingBack: [] }
  await Promise.all([0, 1, 2].map(async () => {
    const a = await open(); await a.page.waitForSelector(TEAM_LINK, { timeout: 15000 }); out.atOnce.push(await toTeam(a.page))
    await a.page.click('a[href="/agent/leads"]'); await a.page.waitForTimeout(900); out.comingBack.push(await toTeam(a.page))
    if (a.page.errs.length) out.errs = a.page.errs
    await a.done()
    const b = await open(); await b.page.waitForTimeout(4500); out.afterMoment.push(await toTeam(b.page)); await b.done()
  }))
  console.log(JSON.stringify(out, null, 1))
} else if (WHAT === 'clip') {
  // Two takes: normal speed (click Team), then a slow connection (the wait itself); desktop and phone.
  const take = async (name, o, slow, settle) => {
    const a = await open({ ...o, slow, video: true }); await a.page.waitForTimeout(settle)
    const at = await a.page.evaluate(() => performance.now())
    if (o.phone) await a.page.evaluate(() => { history.pushState({}, '', '/agent/team'); dispatchEvent(new PopStateEvent('popstate')) })
    else await a.page.click(TEAM_LINK)
    await a.page.waitForSelector('#t59-name', { timeout: 11000 }); await a.page.waitForTimeout(1500)
    const end = await a.page.evaluate(() => performance.now()); await a.done(`${name}.webm`)
    console.log(name, Math.round(end - at))
  }
  await take('fast', {}, {}, 4000)
  await take('slow', {}, { team_page: 7000 }, 2600)
  await take('phone', { w: 390, h: 800, theme: 'dark', phone: true }, { team_page: 7000 }, 2600)
} else {
  const look = () => {
    const on = [...document.querySelectorAll('.lw.is-on')]
    const m = on[0]?.querySelector('.lw-mark').getBoundingClientRect(), s = on[0]?.querySelector('svg').getBoundingClientRect()
    const title = document.querySelector('.tp-main h1, .fx-head h1, .ma-bigt h1, h1')
    return { moving: on.length, waits: document.querySelectorAll('.lw:not(.lw-ghost)').length, size: on[0]?.className, svg: s && [Math.round(s.width), Math.round(s.height)], mid: m && [Math.round(m.x + m.width / 2), Math.round(m.y + m.height / 2)], win: [innerWidth, innerHeight],
      full: !!document.querySelector('.ol.is-on'), title: title?.textContent, bg: on[0] && getComputedStyle(on[0]).backgroundColor, body: on[0] && getComputedStyle(on[0].querySelector('.olb')).fill, wing: on[0] && getComputedStyle(on[0].querySelector('.olw')).fill,
      wingMoves: on[0] && getComputedStyle(on[0].querySelector('.olw')).animationName, lineMoves: on[0] && getComputedStyle(on[0].querySelector('.ol-track i')).animationName, scrolls: document.documentElement.scrollWidth > innerWidth }
  }
  const slow = { team_page: 3500 }
  const goTeam = async (page, phone) => { if (phone) { await page.evaluate(() => { history.pushState({}, '', '/agent/team'); dispatchEvent(new PopStateEvent('popstate')) }) } else { await page.waitForSelector(TEAM_LINK); await page.click(TEAM_LINK) } }
  const res = {}
  if (WHAT === 'look') await Promise.all([
    ['desktop-light', { theme: 'light' }], ['desktop-dark', { theme: 'dark' }], ['phone-light', { w: 390, h: 844, theme: 'light', phone: true }], ['phone-dark', { w: 390, h: 844, theme: 'dark', phone: true }], ['still', { theme: 'light', still: true }],
  ].map(async ([name, o]) => {
    const a = await open({ ...o, slow })
    await goTeam(a.page, o.phone)
    await a.page.waitForTimeout(200); const early = await a.page.evaluate(() => document.querySelectorAll('.lw.is-on').length)
    await a.page.waitForSelector('.lw.is-on', { timeout: 6000 }).catch(() => {}); await a.page.waitForTimeout(350)
    res[name] = { at200ms: early, ...(await a.page.evaluate(look)), errs: a.page.errs }
    await a.page.screenshot({ path: join(OUT, `wait-${name}.png`) })
    await a.page.waitForSelector('#t59-name', { timeout: 9000 }).catch(() => { res[name].noContent = true })
    res[name].ghost = await a.page.evaluate(() => document.querySelectorAll('.lw-ghost').length)
    await a.page.waitForTimeout(400); res[name].left = await a.page.evaluate(() => document.querySelectorAll('.lw-ghost, .lw.is-on').length)
    await a.done()
  }))
  // Small spots on a page that has settled, and two waits at once: one moves, the one in the open drawer.
  if (WHAT === 'spots') await Promise.all([async () => {
    const s = await open({ slow: { team_tracker: 9000, team_live_calls: 9000 } })
    await s.page.waitForSelector(TEAM_LINK); await s.page.click(TEAM_LINK); await s.page.waitForSelector('#t59-name'); await s.page.waitForTimeout(1800)
    await s.page.click('[role="tab"]:has-text("Tracker"), .t65-tabs button:has-text("Tracker")'); await s.page.waitForTimeout(700)
    res.trackerTab = await s.page.evaluate(look); await s.page.screenshot({ path: join(OUT, 'spot-tracker.png') })
    await s.page.click('[data-settings-open]'); await s.page.waitForTimeout(900)
    res.drawerOver = { ...(await s.page.evaluate(look)), inDrawer: await s.page.evaluate(() => !!document.querySelector('[role="dialog"] .lw.is-on')), errs: s.page.errs }
    await s.page.screenshot({ path: join(OUT, 'spot-drawer.png') }); await s.done()
  }, async () => {
    const p = await open({ role: 'admin', at: '/admin', slow: { admin_deedstone_numbers: 9000, admin_number_bank: 9000 } })
    await p.page.waitForTimeout(500); await p.page.evaluate(() => { history.pushState({}, '', '/admin/numbers'); dispatchEvent(new PopStateEvent('popstate')) }); await p.page.waitForTimeout(1500)
    res.admin = { ...(await p.page.evaluate(look)), at: await p.page.evaluate(() => location.pathname), errs: p.page.errs, text: await p.page.evaluate(() => /Loading…/.test(document.body.innerText)) }
    await p.page.screenshot({ path: join(OUT, 'spot-admin.png') }); await p.done()
  }, async () => {
    const p = await open({ role: 'fulfillment', at: '/fulfillment' }); await p.page.waitForTimeout(2500)
    res.va = { ...(await p.page.evaluate(look)), at: await p.page.evaluate(() => location.pathname), errs: p.page.errs, text: await p.page.evaluate(() => /Loading/.test(document.querySelector('.tp-main')?.innerText || '')) }
    await p.page.screenshot({ path: join(OUT, 'spot-va.png') }); await p.done()
  }].map(f => f().catch(e => { res.fail = [...(res.fail || []), String(e).slice(0, 300)] })))
  // Never answers: about ten seconds, then the normal error; Try again brings the logo back.
  if (WHAT === 'look') {
  const slowForever = { team_page: 60000 }
  const a = await open({ slow: slowForever }); await goTeam(a.page)
  const t0 = Date.now(); await a.page.waitForSelector('.dz-err', { timeout: 15000 }); res.giveUp = { afterMs: Date.now() - t0, words: await a.page.textContent('.dz-err b') }
  await a.page.screenshot({ path: join(OUT, 'wait-gave-up.png') })
  slowForever.team_page = 900
  await a.page.click('.dz-err button'); await a.page.waitForSelector('.lw.is-on', { timeout: 3000 }).then(() => { res.giveUp.logoBack = true }, () => {})
  await a.page.waitForSelector('#t59-name', { timeout: 5000 }).then(() => { res.giveUp.recovered = true }, () => {})
  await a.done()
  }
  console.log(JSON.stringify(res, null, 1))
}
await browser.close(); http.close()
