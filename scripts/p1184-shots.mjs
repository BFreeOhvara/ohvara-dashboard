// P1184 — the permanent team sign-up link: the leader's card on the sample Team page and /join/<code> with mocked
// server answers. node scripts/p1184-shots.mjs [outDir] (default qa/p1184). Writes checks.json + PNGs. Nothing real is
// called (Supabase is https://mock.supabase.co, every request answered here).
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1184'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = []
const ok = (name, pass, info = '') => { checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }
const PHONE = [390, 844]
const USER = { id: 'u-1184', aud: 'authenticated', role: 'authenticated', email: 'pat@example.com', created_at: '2026-01-01T00:00:00Z', app_metadata: { role: 'agent' }, user_metadata: { full_name: 'Pat Rivers' } }

// links: code → state. sent: every claim-invite body. join: what team_link_join answers.
async function open(url, { width = 1440, height = 900, theme = 'light', signedIn = false, join: joinAns = { state: 'ask', team: 'Saint Imperial', from: null } } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = [], sent = [], rpcs = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(([t, s, u]) => {
    try {
      localStorage.setItem('ohvara-theme', t)
      if (s) localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: u }))
    } catch { /* */ }
  }, [theme, signedIn, USER])
  await page.route('https://mock.supabase.co/**', async r => {
    const u = r.request().url()
    const json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) })
    if (u.includes('/functions/v1/claim-invite')) {
      const b = JSON.parse(r.request().postData() || '{}'); sent.push(b)
      const off = b.token === 'saint-imperial-old'
      if (b.action === 'check') return json(off ? { valid: false, reason: 'off' } : { valid: true, role: 'agent', link: true, team: 'Saint Imperial', team_kind: 'house', team_owner: null, oauth: true, email: null, phone: null, prefill: null })
      if (b.action === 'claim') return json({ success: true })
      return json({ error: 'nope' }, 400)
    }
    if (u.includes('/functions/v1/self-signup')) return json({ open: false, bot_check: false })
    if (u.includes('/rest/v1/rpc/team_link_join')) { const b = JSON.parse(r.request().postData() || '{}'); rpcs.push(b); return json(b.p_confirm ? { state: 'joined', team: 'Saint Imperial', from: joinAns.from } : joinAns) }
    if (u.includes('/auth/v1/token')) return json({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400)
    if (u.includes('/auth/v1/user')) return signedIn ? json(USER) : json({}, 401)
    if (u.includes('/rest/v1/profiles')) return signedIn ? json(r.request().headers().accept?.includes('vnd.pgrst.object') ? { id: USER.id, role: 'agent', full_name: 'Pat Rivers', is_active: true, phone: '+12145550199' } : [{ id: USER.id, role: 'agent', full_name: 'Pat Rivers', is_active: true, phone: '+12145550199' }]) : json([])
    return json(u.includes('/auth/') ? {} : [])
  })
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1400)
  return { page, errors, sent, rpcs }
}
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) })
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
const has = (page, sel) => page.evaluate(s => !!document.querySelector(s), sel)
const body = page => page.evaluate(() => document.body.innerText)

// ── 1. Leader card (sample: our Team Leader) ───────────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?agency=house', { theme })
  await page.locator('[data-join-link]').scrollIntoViewIfNeeded()
  const url = await page.locator('[data-join-url]').innerText()
  ok(`leader ${theme}: Team sign-up link card on the Agents tab`, await has(page, '[data-join-link]'))
  ok(`leader ${theme}: link is portal.ohvara.com/join/saint-imperial`, url === 'portal.ohvara.com/join/saint-imperial', url)
  ok(`leader ${theme}: Copy, QR code, On/Off, Make a new link`, await has(page, '[data-copy-link]') && await has(page, '[data-qr-open]') && await has(page, '[data-join-link] [role="switch"]') && await has(page, '[data-new-link]'))
  ok(`leader ${theme}: no sideways scroll`, (await sideways(page)) <= 0)
  ok(`leader ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await shot(page, `leader-card-${theme}`)
  if (theme === 'light') {
    await page.click('[data-qr-open]'); await page.waitForTimeout(500)
    ok('leader: QR code opens', await page.evaluate(() => !!document.querySelector('.t84-qr img')?.src?.startsWith('data:image/png')))
    await shot(page, 'leader-qr')
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    await page.click('[data-join-link] [role="switch"]'); await page.waitForTimeout(700)
    ok('leader: switched off (Copy disabled, says off)', await page.evaluate(() => document.querySelector('[data-copy-link]').disabled) && /link shows “no longer active”/.test(await body(page)))
    await page.click('[data-join-link] [role="switch"]'); await page.waitForTimeout(700)
    await page.click('[data-new-link]'); await page.waitForTimeout(400)
    await page.click('[data-confirm-new]'); await page.waitForTimeout(800)
    const now = await page.locator('[data-join-url]').innerText()
    ok('leader: Make a new link gives a new code', /^portal\.ohvara\.com\/join\/saint-imperial-[0-9a-f]{4}$/.test(now), now)
  }
  await page.close()
}
{
  const { page } = await open('/template/team?agency=house', { width: PHONE[0], height: PHONE[1] })
  await page.locator('[data-join-link]').scrollIntoViewIfNeeded()
  ok('leader phone: card fits (no sideways scroll)', (await sideways(page)) <= 0)
  await page.locator('[data-join-link]').screenshot({ path: join(OUT, 'leader-card-phone.png') })
  await page.close()
}

// ── 2. Members and solo agents never see it ─────────────────────────────────────────────────────────────────────────
for (const q of ['teammember=house', 'teammember=agency']) {
  const { page } = await open(`/template/team?${q}`)
  ok(`${q}: no sign-up link card`, !(await has(page, '[data-join-link]')) && !/Team sign-up link/.test(await body(page)))
  await page.close()
}

// ── 3. /join/saint-imperial, signed out ────────────────────────────────────────────────────────────────────────────
for (const [w, h, name] of [[1440, 900, 'desktop'], [PHONE[0], PHONE[1], 'phone']]) {
  for (const theme of name === 'desktop' ? ['light', 'dark'] : ['light']) {
    const { page, errors, sent } = await open('/join/saint-imperial', { width: w, height: h, theme })
    const t = await body(page)
    ok(`join ${name} ${theme}: "You're joining Saint Imperial"`, /You’re joining Saint Imperial/.test(t))
    ok(`join ${name} ${theme}: normal Create account fields + Google/Apple`, await page.evaluate(() => ['given-name', 'family-name', 'email', 'tel', 'new-password'].every(n => document.querySelector(`[name="${n}"]`))) && /Create with Google/.test(t))
    ok(`join ${name} ${theme}: asked claim-invite with the code`, sent.some(b => b.action === 'check' && b.token === 'saint-imperial'))
    ok(`join ${name} ${theme}: no sideways scroll, no errors`, (await sideways(page)) <= 0 && errors.length === 0, errors.join(' | '))
    await shot(page, `join-${name}-${theme}`)
    await page.close()
  }
}

// ── 4. Create account: the claim carries the code; an existing email with the wrong password gets the sign-in line ─
{
  const { page, sent } = await open('/join/saint-imperial')
  await page.fill('[name="given-name"]', 'pat'); await page.fill('[name="family-name"]', 'rivers')
  await page.fill('[name="email"]', 'pat@example.com'); await page.fill('[name="tel"]', '2145550199')
  await page.fill('[name="new-password"]', 'hunter2hunter')
  await page.click('.sx-check input, [role="checkbox"]').catch(() => {})
  await page.evaluate(() => { const c = document.querySelector('input[type="checkbox"]'); if (c && !c.checked) c.click() })
  await page.click('button[type="submit"]'); await page.waitForTimeout(1500)
  const claim = sent.find(b => b.action === 'claim')
  ok('create: claim sent with the code, cased name, E.164 phone', claim?.token === 'saint-imperial' && claim?.full_name === 'Pat Rivers' && claim?.phone === '+12145550199', JSON.stringify(claim && { ...claim, password: '•' }))
  ok('create: wrong password for an existing email → "use Sign in"', /We couldn’t sign you in/.test(await body(page)))
  await shot(page, 'join-existing-email')
  await page.close()
}

// ── 5. Link off / replaced ─────────────────────────────────────────────────────────────────────────────────────────
for (const [w, h, name] of [[1440, 900, 'desktop'], [PHONE[0], PHONE[1], 'phone']]) {
  const { page } = await open('/join/saint-imperial-old', { width: w, height: h })
  const t = await body(page)
  ok(`off ${name}: "This link is no longer active, ask your team leader"`, /This link is no longer active/.test(t) && /Ask your team leader/.test(t))
  await shot(page, `join-off-${name}`)
  await page.close()
}

// ── 6. Signed in: Join Saint Imperial? (solo, and on another team) ──────────────────────────────────────────────────
for (const [from, name] of [[null, 'solo'], ['Rivera Agency', 'other-team']]) {
  const { page, rpcs, errors } = await open('/join/saint-imperial', { signedIn: true, join: { state: 'ask', team: 'Saint Imperial', from } })
  const t = await body(page)
  ok(`signed in ${name}: asks "Join Saint Imperial?"`, /Join Saint Imperial\?/.test(t), t.slice(0, 120).replace(/\n/g, ' '))
  if (from) ok(`signed in ${name}: says they'll leave ${from}`, t.includes(`You’re on ${from} now`) && /takes you off Rivera Agency/.test(t))
  ok(`signed in ${name}: preview only until the tap`, rpcs.length >= 1 && rpcs.every(b => b.p_confirm === false))
  await shot(page, `join-ask-${name}`)
  if (await has(page, '[data-link-join]')) {
    await page.click('[data-link-join]'); await page.waitForTimeout(900)
    ok(`signed in ${name}: one tap joins`, rpcs.some(b => b.p_confirm === true) && /You’re on Saint Imperial/.test(await body(page)))
    if (!from) await shot(page, 'join-joined')
  }
  ok(`signed in ${name}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
await browser.close()
await server.close()
const failed = checks.filter(c => !c.pass).length
console.log(`${checks.length - failed}/${checks.length} passed`)
process.exit(failed ? 1 : 0)
