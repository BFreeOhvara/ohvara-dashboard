// P1179 — Test Agent, Nate and Avery Demo signed in, every Supabase call mocked with the shape of their live rows
// (nothing real is called). node scripts/p1179-shots.mjs <root> <outDir> <tag> [servicingOff]
// root = checkout to serve (master = "before"). servicingOff = Test Agent's has_servicing false (migration 337).
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const ROOT = resolve(process.argv[2] || '.')
const OUT = resolve(process.argv[3] || 'qa/p1179')
const TAG = process.argv[4] || 'after'
const FIXED = process.argv[5] === 'fixed'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const ago = d => new Date(Date.now() - d * 864e5).toISOString()
const uid = n => `${n}0000000-0000-4000-8000-000000000001`

const PEOPLE = {
  test: { id: uid(1), full_name: 'Test Agent', billing_exempt: true, billing_status: 'exempt', has_servicing: !FIXED, picked: ['leads'], clients: 6 },
  nate: { id: uid(2), full_name: 'Nate Hester', billing_exempt: false, billing_status: 'none', has_servicing: true, picked: null, clients: 0 },
  avery: { id: uid(3), full_name: 'Avery Demo', billing_exempt: true, billing_status: 'exempt', has_servicing: true, picked: null, clients: 6 },
}
const NAMES = ['Denise Walker', 'Kevin Shaw', 'Paul Greene', 'Janelle Price', 'Ruth Sims', 'Marla Hayes']
const policies = p => NAMES.slice(0, p.clients).map((n, i) => {
  const [first, last] = n.split(' ')
  return { id: `c000000${i}-0000-4000-8000-000000000001`, agent_id: p.id, client_first_name: first, client_last_name: last, client_phone: `+1813555012${i}`, carrier_name: 'Mutual of Omaha', policy_number: `MO-10${i}`, monthly_premium: 62, draft_day: 3 + i, state: 'FL', city: 'Tampa', status: 'active', created_at: ago(60 + i), archived_at: null, submitted_at: ago(60 + i) }
})
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }

async function open(who, path, width, height) {
  const p = PEOPLE[who]
  const profile = { id: p.id, role: 'agent', full_name: p.full_name, email: `${who}@example.com`, timezone: 'America/Chicago', is_active: true, signup_source: 'invite', billing_exempt: p.billing_exempt, billing_status: p.billing_status, billing_tier: 'standard', has_servicing: p.has_servicing, leads_status: 'none', leads_weekly_cents: 0, cell_gate: false, created_at: ago(90), timezone_confirmed_at: ago(80), training_completed: true }
  const now = Math.floor(Date.now() / 1000)
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, role: 'authenticated', aal: 'aal1', exp: now + 36000, iat: now, session_id: 'mock' })}.mock`
  const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: now + 36000, user: { id: p.id, aud: 'authenticated', role: 'authenticated', email: profile.email, app_metadata: {}, user_metadata: {}, created_at: ago(90) } }
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(s => { try { localStorage.setItem('sb-mock-auth-token', JSON.stringify(s)); localStorage.setItem('ohvara-theme', 'light') } catch { /* */ } }, session)
  await page.route('https://mock.supabase.co/**', async r => {
    const req = r.request()
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS })
    const u = new URL(req.url())
    const single = (req.headers().accept || '').includes('vnd.pgrst.object')
    const send = body => r.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(single && Array.isArray(body) ? body[0] ?? null : body) })
    if (u.pathname.startsWith('/auth/')) return send(u.pathname.endsWith('/user') ? session.user : {})
    if (u.pathname.startsWith('/functions/')) return send({})
    const name = u.pathname.split('/').pop()
    if (u.pathname.includes('/rpc/')) {
      const rpc = {
        get_my_profile: profile,
        agent_portal_access: { self: false, servicing: false, leads: false, unlocked: false },
        servicing_open: false,
        fresh_leads_open: false,
        my_deedstone_phone: { must: false, phone: '+18135550100' },
        device_sign_in: {}, agent_intro_state: { live: false, seen: true },
      }
      return send(name in rpc ? rpc[name] : [])
    }
    if (name === 'profiles') return send([profile])
    if (name === 'policies') return send(policies(p))
    if (name === 'agent_billing_plans') return send(p.picked ? [{ agent_id: p.id, picked: p.picked }] : [])
    return send([])
  })
  await page.goto(base + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2200)
  return { page, errors, context }
}

const read = page => page.evaluate(() => {
  const t = document.body.innerText
  const has = re => re.test(t)
  return {
    path: location.pathname,
    forServicing: has(/Clients is for servicing/), soon: has(/Coming soon/), addServicing: has(/Add servicing/i), submit: has(/Submit a policy/), chips: has(/Needs attention/), showClosed: has(/Show closed/),
    yourBook: !!document.querySelector('.fx-ovl-book, [aria-label="Your book"]'),
    billingServicing: document.querySelector('[data-product="servicing"]')?.innerText.replace(/\n+/g, ' | ').slice(0, 200) || (document.querySelector('[data-row="servicing"]')?.innerText || null),
    addRow: document.querySelector('[data-add="servicing"]')?.innerText || (document.querySelector('[data-soon="servicing"]')?.innerText.slice(0, 40) ?? null),
    head: [...document.querySelectorAll('.fx-stats > *, .fx-head-stats > *')].map(e => e.innerText.replace(/\n+/g, ' ')),
    sideways: document.scrollingElement.scrollWidth - window.innerWidth,
  }
})

const PAGES = [['clients', '/agent/clients'], ['billing', '/agent/billing'], ['overview', '/agent'], ['submit', '/agent/submit'], ['more', '/agent/more']]
const out = []
for (const who of Object.keys(PEOPLE)) {
  for (const [size, w, h] of [['desk', 1440, 900], ['phone', 390, 844]]) {
    for (const [name, path] of PAGES) {
      if (size === 'desk' && name === 'more') continue
      const { page, errors, context } = await open(who, path, w, h)
      out.push({ view: `${who} ${size} ${name}`, ...(await read(page)), errors: errors.slice(0, 3) })
      await page.screenshot({ path: join(OUT, `${TAG}-${who}-${size}-${name}.png`) })
      await context.close()
    }
  }
}
writeFileSync(join(OUT, `${TAG}-checks.json`), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
await browser.close()
await server.close()
